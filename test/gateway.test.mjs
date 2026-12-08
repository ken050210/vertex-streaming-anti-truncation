import test from "node:test";
import assert from "node:assert/strict";
import { once } from "node:events";
import { setTimeout as delay } from "node:timers/promises";
import http from "node:http";
import { presetTextTool } from "./fixtures/preset-text-tool.mjs";
import { createGatewayServer, upstreamDispatcher } from "../src/gateway.mjs";
import { buildConfig, DEFAULT_SETTINGS, loadConfig, MODEL_ID, UPSTREAM_MODEL } from "../src/config.mjs";

import numbered from "./fixtures/meow-numbered-deep.json" with { type: "json" };

const key = "synthetic-local-key-for-tests";
const token = "synthetic-oauth-token";
const payload = { model: MODEL_ID, messages: [{ role: "user", content: "Write a line about a river." }], max_tokens: 512 };
const sse = data => new TextEncoder().encode("data: " + JSON.stringify(data) + "\n\n");
const call = functionCall => sse({ candidates: [{ content: { parts: [{ functionCall }] } }] });
const part = (stringValue, willContinue = true) => call({ partialArgs: [{ jsonPath: "$.content", stringValue, willContinue }], willContinue: true });
const finish = reason => sse({ candidates: [{ finishReason: reason }], usageMetadata: { promptTokenCount: 12, candidatesTokenCount: 8, totalTokenCount: 20, trafficType: "ON_DEMAND" } });
const records = wire => wire.split("\n").filter(line => line.startsWith("data:") && !line.includes("[DONE]")).map(line => JSON.parse(line.slice(5)));
const visible = wire => records(wire).map(record => record.choices?.[0]?.delta?.content ?? "").join("");
const completion = (name, reason = "tool_calls") => ({
  id: "chatcmpl-fixture", object: "chat.completion", model: UPSTREAM_MODEL,
  choices: [{ index: 0, message: { role: "assistant", content: null, tool_calls: [{ id: "call_fixture", type: "function", function: { name, arguments: JSON.stringify({ content: "OK" }) } }] }, finish_reason: reason }],
  usage: { prompt_tokens: 12, completion_tokens: 8, total_tokens: 20 },
});

async function fixture(t, upstream, override = {}) {
  const events = [], requests = [];
  const config = { ...await loadConfig({ GATEWAY_API_KEY: key, VERTEX_PROJECT_ID: "example-project", VERTEX_ACCESS_TOKEN: token }), ...override };
  const server = createGatewayServer(config, { logger: event => events.push(event), fetchImpl: async (url, options) => {
    const request = { url, ...options, json: JSON.parse(options.body) };
    requests.push(request);
    return upstream(request);
  } });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => new Promise(resolve => { server.close(resolve); server.closeAllConnections(); }));
  const base = `http://127.0.0.1:${server.address().port}`;
  const get = (path, auth = key) => fetch(base + path, { headers: auth ? { authorization: "Bearer " + auth } : {} });
  const post = body => fetch(base + "/v1/chat/completions", {
    method: "POST", headers: { authorization: "Bearer " + key, "content-type": "application/json" }, body: typeof body === "string" ? body : JSON.stringify(body),
  });
  return { events, requests, base, get, post };
}

test("native gateway sends Meowssiah story text over HTTP before the planning field arrives", { timeout: 5000 }, async t => {
  const name = "soliumbra_reply";
  const parameters = { type: "object", properties: { think_nya: { type: "string" }, game_content: { type: "string" } }, required: ["think_nya", "game_content"] };
  let source;
  const upstream = new ReadableStream({ start(controller) { source = controller; } });
  const f = await fixture(t, () => new Response(upstream), { nativeOnly: true, transportToolName: name });
  const send = (key, value, last) => source.enqueue(sse({ candidates: [{ content: { role: "model", parts: [{ functionCall: {
    name, willContinue: !last, partialArgs: [{ jsonPath: "$." + key, stringValue: value, willContinue: false }],
  } }] }, ...(last ? { finishReason: "STOP" } : {}) }] }));
  send("game_content", "first paragraph", false);
  const res = await f.post({ ...payload, stream: true, tools: [{ type: "function", function: { name, parameters } }], tool_choice: "required" });
  assert.equal(res.status, 200);
  const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
  let wire = "";
  while (!wire.includes("first paragraph")) {
    const { value, done } = await reader.read();
    assert.equal(done, false);
    wire += value;
  }
  send("think_nya", "late plan", true);
  source.close();
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    wire += value;
  }
  const events = records(wire);
  assert.equal(events.map(e => e.choices?.[0]?.delta?.content ?? "").join(""),
    "<game>\nfirst paragraph\n</game>\n<think_nya>\nlate plan\n</think_nya><!--</think>-->");
  assert.equal(events.find(e => e.choices?.[0]?.finish_reason)?.choices[0].finish_reason, "stop");
  assert.equal((wire.match(/\[DONE\]/g) ?? []).length, 1);
});

test("Meow compatibility restores aliased planning before the next HTTP fragment", { timeout: 8000 }, async t => {
  const name = "soliumbra_reply";
  const { prompt, ...sync } = numbered;
  const parameters = { type: "object", properties: { think_nya: { type: "string" }, game_content: { type: "string" } }, required: ["think_nya", "game_content"] };
  const body = { ...payload, tools: [{ type: "function", function: { name, parameters } }], tool_choice: "required",
    toolConfig: { functionCallingConfig: { mode: "ANY", allowedFunctionNames: [name] } },
    messages: [...payload.messages, { role: "assistant", content: prompt },
      { role: "assistant", tool_calls: [{ id: "call_sync_final", type: "function", function: { name: "context", arguments: "{}" } }] },
      { role: "tool", name: "context", tool_call_id: "call_sync_final", content: JSON.stringify(sync) }] };
  for (const native of [true, false]) {
    let source;
    const f = await fixture(t, request => {
      const schema = native ? request.json.tools[0].functionDeclarations[0].parameters : request.json.tools[0].function.parameters;
      assert.deepEqual(schema.propertyOrdering, ["a_think_nya", "b_game_content"]);
      const args = { a_think_nya: "planning", b_game_content: "story" };
      if (!request.url.includes("streamGenerateContent") && !request.json.stream) {
        return Response.json(native ? { candidates: [{ content: { parts: [{ functionCall: { name, args } }] }, finishReason: "STOP" }] }
          : { choices: [{ message: { role: "assistant", tool_calls: [{ type: "function", function: { name, arguments: JSON.stringify(args) } }] }, finish_reason: "tool_calls" }] });
      }
      if (native) assert.equal(request.json.toolConfig.functionCallingConfig.streamFunctionCallArguments, true);
      return new Response(new ReadableStream({ start(controller) {
        source = controller;
        controller.enqueue(native ? call({ name, willContinue: true, partialArgs: [{ jsonPath: "$.a_think_nya", stringValue: "planning", willContinue: false }] })
          : sse({ choices: [{ index: 0, delta: { tool_calls: [{ index: 0, function: { name, arguments: '{"a_think_nya":"planning",' } }] } }] }));
      } }));
    }, { nativeOnly: native, authMode: native ? "access-token" : "custom", meowCompat: true });
    const unary = await (await f.post(body)).json();
    const expected = "<think_nya>\nplanning\n</think_nya><!--</think>-->\n<game>\nstory\n</game>";
    assert.equal(unary.choices?.[0].message.content, expected, JSON.stringify(unary));
    const response = await f.post({ ...body, stream: true });
    assert.equal(response.status, 200);
    const reader = response.body.pipeThrough(new TextDecoderStream()).getReader();
    let wire = "";
    while (!wire.includes("planning")) {
      const { value, done } = await reader.read();
      assert.equal(done, false);
      wire += value;
    }
    if (native) {
      source.enqueue(call({ name, partialArgs: [{ jsonPath: "$.b_game_content", stringValue: "story", willContinue: false }] }));
      source.enqueue(finish("STOP"));
    } else {
      source.enqueue(sse({ choices: [{ index: 0, delta: { tool_calls: [{ index: 0, function: { arguments: '"b_game_content":"story"}' } }] }, finish_reason: "tool_calls" }] }));
      source.enqueue(new TextEncoder().encode("data: [DONE]\n\n"));
    }
    source.close();
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      wire += value;
    }
    assert.equal(visible(wire), expected, wire);
    assert.equal(f.events.at(-1).antiTruncation.restored, true);
  }
});

test("Meow uses the built-in transport on a plain turn and respects an explicit tool policy", async t => {
  const f = await fixture(t, ({ json }) => json.tools?.length ? Response.json(completion(json.tools[0].function.name))
    : Response.json({ choices: [{ message: { role: "assistant", content: "plain" }, finish_reason: "stop" }] }),
    { meowCompat: true, transportToolName: "saved_preset_tool" });
  const result = await (await f.post({ ...payload, tools: [], tool_choice: "auto" })).json();
  assert.equal(f.requests[0].json.tool_choice.function.name, "router_emit");
  assert.equal(result.choices[0].message.content, "OK");
  assert.equal(result.router_anti_truncation.restored, true);
  const bypass = await f.post({ ...payload, tool_choice: "none" });
  assert.equal(bypass.headers.get("x-anti-truncation-transport"), "target-tool-choice");
  assert.equal((await bypass.json()).choices[0].message.content, "plain");
});

test("gateway rejects a missing recent-floor list before forwarding and strips supplied floors upstream", async t => {
  const f = await fixture(t, () => Response.json(completion("router_emit")), { unicodeInput: "recent" });
  const send = ai_floors => f.post({ ...payload, messages: [{ role: "system", content: "丙/乙/丙/甲" }],
    router_unicode_input: { user_floor: "甲", ai_floors } });
  const missing = await send(undefined);
  assert.equal(missing.status, 400);
  assert.equal((await missing.json()).error.code, "unicode_ai_floors_required");
  assert.equal(f.requests.length, 0);
  const ok = await send(["乙", "丙"]);
  assert.equal(ok.status, 200);
  await ok.json();
  assert.equal(f.requests[0].json.router_unicode_input, undefined);
  assert.equal(f.requests[0].json.messages[0].content, "丙/⟦U:4E59⟧/⟦U:4E19⟧/⟦U:7532⟧");
});

test("gateway renders the preset's split native or compatible arguments and stops before the following field", async t => {
  const name = "soliumbra_reply";
  const fields = {type:"object", properties:{think_nya:{type:"string"},story_body:{type:"string"},summary:{type:"string"}},
    required:["think_nya","story_body","summary"]};
  const tools = [{type:"function",function:{name,parameters:fields}}, {type:"function",function:{name:"context"}}];
  const values = {think_nya:"plan",story_body:"story<End>ok</End>discard",summary:"omit"};
  const expected = "<think_nya>\nplan\n</think_nya><!--</think>-->\nstory<End>ok</End>";
  for (const nativeOnly of [false,true]) {
    const f = await fixture(t, request => {
      if (nativeOnly) {
        assert.deepEqual(request.json.toolConfig.functionCallingConfig.allowedFunctionNames,[name]);
        const native = {candidates:[{content:{role:"model",parts:[{functionCall:{name,args:values}}]},finishReason:"STOP"}]};
        return request.url.includes("streamGenerateContent") ? new Response(sse(native)) : Response.json(native);
      }
      assert.equal(request.json.tool_choice.function.name,name);
      const owned = {type:"function",id:"fixture",function:{name,arguments:JSON.stringify(values)}};
      if (!request.json.stream) return Response.json({choices:[{message:{role:"assistant",tool_calls:[owned]},finish_reason:"tool_calls"}]});
      const wire = ['{"think_nya":"plan","story_body":"story<End>ok</E','nd>discard","summary":"omit"}'].map((argumentsText,i) =>
        "data: "+JSON.stringify({choices:[{index:0,delta:{tool_calls:[{index:0,function:{...(i?{}:{name}),arguments:argumentsText}}]}}]})+"\n\n").join("");
      return new Response(wire);
    }, {nativeOnly, authMode:nativeOnly?"access-token":"custom", transportToolName:name,tucaoStop:true,stopTag:"End",stopCount:1});
    for(const stream of [false,true]){
      const res=await f.post({...payload,tools,stream,tool_choice:"required",toolConfig:{functionCallingConfig:{mode:"ANY",allowedFunctionNames:[name]}}});
      const answer=stream?await res.text():await res.json();
      assert.equal(res.status,200,JSON.stringify(answer));
      assert.equal(stream?visible(answer):answer.choices[0].message.content,expected);
      assert.equal(f.events.at(-1).antiTruncation.restored,true);
    }
  }
});

test("weak keys still authenticate and explicit keyless mode accepts omitted or arbitrary client keys", async t => {
  const weak = await fixture(t, () => assert.fail("No inference"), { gatewayKeyMode: "weak", gatewayKey: "123456" });
  assert.equal((await weak.get("/v1/models", "123456")).status, 200);
  for (const key of ["", "wrong"]) assert.equal((await weak.get("/v1/models", key)).status, 401);
  const keyless = await fixture(t, () => Response.json(completion("reply")), { gatewayKeyMode: "none", gatewayKey: "" });
  for (const key of ["", "arbitrary-client-value"]) {
    assert.equal((await keyless.get("/v1/models", key)).status, 200);
    assert.equal((await keyless.get("/admin/events", key)).status, 200);
  }
  const response = await fetch(keyless.base + "/v1/chat/completions", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(payload) });
  assert.equal(response.status, 200);
  assert.equal(keyless.requests.length, 1);
  assert.equal(keyless.requests[0].headers.authorization, "Bearer " + token);
  const strict = await fixture(t, () => assert.fail("No inference"), { gatewayKey: "" });
  assert.equal((await strict.get("/v1/models", "")).status, 401);
});

test("failed nonstream and buffered replies preserve terminal diagnostics without retry or private content", async t => {
  for (const [choice, reason, finishReason, outcome] of [
    [{ finish_reason: "stop" }, "missing_message", "stop", "error"],
    [{ message: null, finish_reason: "content_filter" }, "missing_message", "content_filter", "error"],
    [{ message: [], finish_reason: "length" }, "invalid_message", "length", "error"],
    [{ delta: { content: "private delta marker" }, finish_reason: "stop" }, "unexpected_stream_chunk", "stop", "error"],
    [{ message: { content: "", reasoning_content: "private thought marker" }, finish_reason: "stop" }, "empty_completion", "stop", "empty"],
  ]) for (const mode of ["normal", "buffered"]) {
    const f = await fixture(t, () => Response.json({ choices: [choice] }), {
      models: [{ id: MODEL_ID, upstreamModel: UPSTREAM_MODEL, mode, enabled: true }],
      geminiPromptRetry: { enabled: true, text: "private retry prefix marker" },
    });
    const response = await f.post({ ...payload, stream: mode === "buffered" });
    assert.equal(response.status, 502);
    const error = (await response.json()).error;
    assert.equal(error.code, reason);
    assert.equal(error.responseIntegrity.finishReason, finishReason);
    assert.equal(error.responseIntegrity.outcome, outcome);
    assert.equal(f.requests.length, 1);
    assert.equal(f.events[0].responseIntegrity.finishReason, finishReason);
    assert.equal(f.events[0].responseIntegrity.outcome, outcome);
    assert.notEqual(f.events[0].antiTruncation.restored, true);
    assert.equal(f.events[0].geminiCompatibility.promptRetried, false);
    assert.equal(JSON.stringify(f.requests).includes("retry prefix"), false);
    assert.equal(JSON.stringify(f.events).includes("private"), false);
  }
});

async function waitFor(predicate) {
  for (let i = 0; i < 100; i++) { if (predicate()) return; await delay(10); }
  assert.fail("Timed out waiting for local fixture");
}

test("loopback HTTP API requires auth and validates requests before any upstream call", async t => {
  const f = await fixture(t, () => assert.fail("Unexpected upstream request"));
  assert.equal((await f.get("/healthz", null)).status, 200);
  for (const path of ["/v1/models", "/admin/events"]) {
    assert.equal((await f.get(path, null)).status, 401);
    assert.equal((await f.get(path, "wrong-key")).status, 401);
  }
  assert.deepEqual((await (await f.get("/v1/models")).json()).data.map(x => x.id),
    [MODEL_ID, "gemini-4-carbon", "gemini-4-carbon-antitruncation-nonstream", "gemini-4-carbon-antitruncation-stream",
      "gemini-4-neon", "gemini-4-neon-antitruncation-nonstream", "gemini-4-neon-antitruncation-stream"]);
  assert.equal((await f.get("/unknown")).status, 404);
  for (const body of ["bad-json", {}, { ...payload, model: "unavailable" }, { ...payload, messages: [] }, { ...payload, stream: "true" }]) {
    assert.equal((await f.post(body)).status, 400);
  }
  assert.equal(f.requests.length, 0);
});

test("Carbon and Neon use the global Vertex URL for all three profiles on a regional account", async t => {
  const regional = buildConfig({ ...DEFAULT_SETTINGS, gatewayKey: key, authMode: "access-token",
    projectId: "example-project", accessToken: token, location: "us-central1" });
  const f = await fixture(t, request => {
    if (request.url.includes(":streamGenerateContent")) {
      const name = request.json.tools[0].functionDeclarations[0].name;
      return new Response(new Blob([call({ name, args: { content: "OK" } }), finish("STOP")]), { headers: { "content-type": "text/event-stream" } });
    }
    const tool = request.json.tools?.[0].function;
    return Response.json(tool ? completion(tool.name) : { choices: [{ message: { role: "assistant", content: "OK" }, finish_reason: "stop" }] });
  }, regional);
  for (const model of ["gemini-4-carbon", "gemini-4-carbon-antitruncation-nonstream", "gemini-4-carbon-antitruncation-stream",
      "gemini-4-neon", "gemini-4-neon-antitruncation-nonstream", "gemini-4-neon-antitruncation-stream", MODEL_ID]) {
    const streamed = model.endsWith("-stream");
    const neon = model.startsWith("gemini-4-neon");
    const response = await f.post({ ...payload, model, stream: streamed, ...(neon ? { reasoning_effort: "xhigh" } : {}) });
    assert.equal(response.status, 200);
    if (streamed) assert.equal(visible(await response.text()), "OK");
    else assert.equal((await response.json()).choices[0].message.content, "OK");
    const { url, json } = f.requests.at(-1);
    const regionalModel = model === MODEL_ID;
    if (neon) assert.equal(streamed ? json.generationConfig.thinkingConfig.thinkingLevel : json.extra_body.google.thinking_config.thinking_level, "XHIGH");
    const upstream = model.split("-antitruncation")[0];
    const expected = regionalModel ? regional.baseUrl : "https://aiplatform.googleapis.com/v1/projects/example-project/locations/global/endpoints/openapi";
    if (streamed) assert.equal(url, "https://aiplatform.googleapis.com/v1/projects/example-project/locations/global/publishers/google/models/" + upstream + ":streamGenerateContent?alt=sse");
    else {
      assert.equal(url, expected + "/chat/completions");
      assert.equal(json.model, regionalModel ? UPSTREAM_MODEL : "google/" + upstream);
    }
  }
});

test("regional 429 fallback filters model locations, uses REP hosts and resets to primary on the next request", async t => {
  const cfg = buildConfig({ gatewayKey: key, authMode: "access-token", accessToken: token, projectId: "example-project",
    location: "us", regionFallbackEnabled: true, fallbackLocations: ["asia-southeast1", "eu", "global"],
    rateLimitRetryMax: 1, rateLimitRetryIntervalSeconds: 0 });
  let busy = true;
  const f = await fixture(t, () => {
    if (busy) { busy = false; return new Response(null, { status: 429 }); }
    return Response.json({ choices: [{ message: { role: "assistant", content: "OK" }, finish_reason: "stop" }] });
  }, cfg);
  for (const location of ["eu", "us"]) {
    const response = await f.post({ ...payload, model: "gemini-4-neon" });
    assert.equal(response.status, 200); assert.equal(response.headers.get("x-vertex-location"), location);
    assert.equal((await response.json()).choices[0].message.content, "OK");
  }
  assert.deepEqual(f.requests.map(r => r.url), ["us","eu","us"].map(r =>
    `https://aiplatform.${r}.rep.googleapis.com/v1/projects/example-project/locations/${r}/endpoints/openapi/chat/completions`));
  assert.equal(f.requests[0].body, f.requests[1].body);
  assert.deepEqual(f.events[0].regionAttempts, [{ location: "us", status: 429 }, { location: "eu", status: 200 }]);
  assert.equal(f.events[0].rateLimitRetries, 1);
  for (const status of [400, 403, 404, 503]) {
    const failure = await fixture(t, () => new Response(null, { status }), cfg);
    assert.equal((await failure.post({ ...payload, model: "gemini-4-neon" })).status, status);
    assert.equal(failure.requests.length, 1);
  }
  const invalid = await fixture(t, () => assert.fail("unsupported primary must not send to global"), { ...cfg, location: "asia-southeast1" });
  const rejected = await invalid.post({ ...payload, model: "gemini-4-neon" });
  assert.equal(rejected.status, 400); assert.equal((await rejected.json()).error.code, "unsupported_primary_location");
});

test("long-decode tokens stay in the region that accepted the first segment, including on a later 429", async t => {
  const model = "gemini-4-argon";
  const cfg = buildConfig({ gatewayKey: key, authMode: "access-token", accessToken: token, projectId: "example-project",
    models: [{ id: model, upstreamModel: model, mode: "normal" }], geminiLongDecode: true, location: "eu",
    regionFallbackEnabled: true, fallbackLocations: ["us","global"], rateLimitRetryMax: 2, rateLimitRetryIntervalSeconds: 0 });
  let calls = 0;
  const f = await fixture(t, () => {
    calls++;
    return calls === 2 ? Response.json({ candidates: [{ content: { parts: [{ text: "A" }] }, finishReason: "CONTINUATION", continuationToken: "token-1" }] })
      : new Response("busy", { status: 429 });
  }, cfg);
  const response = await f.post({ ...payload, model, max_tokens: 100000, stream: false });
  assert.equal(response.status, 429);
  assert.deepEqual(f.requests.map(r => new URL(r.url).hostname), ["eu","us","us","us"].map(r => `aiplatform.${r}.rep.googleapis.com`));
  assert.deepEqual(f.requests.map(r => r.json.continuationToken), [undefined, undefined, "token-1","token-1"]);
  assert.ok(f.requests.every(r => r.url.includes("/v1beta1/")));
});

test("native HTTP text arrives before upstream completion, with matching metadata-only acceptance logs", { timeout: 5000 }, async t => {
  let controller;
  const f = await fixture(t, request => {
    assert.match(request.url, /\/gemini-3\.7-flash:streamGenerateContent\?alt=sse$/);
    assert.equal(request.headers.authorization, "Bearer " + token);
    assert.equal(request.redirect, "error");
    assert.equal(request.json.toolConfig.functionCallingConfig.streamFunctionCallArguments, true);
    assert.equal(request.json.generationConfig.maxOutputTokens, 512);
    assert.equal(request.json.safetySettings, undefined);
    const name = request.json.tools[0].functionDeclarations[0].name;
    return new Response(new ReadableStream({ start(output) {
      controller = output;
      output.enqueue(call({ name, willContinue: true }));
      output.enqueue(part("The river "));
    } }));
  });
  const response = await f.post({ ...payload, stream: true, thinking: { type: "disabled" } });
  assert.equal(response.headers.get("x-anti-truncation-transport"), "tool-transport-native-streaming");
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let wire = "";
  while (!wire.includes("The river ")) wire += decoder.decode((await reader.read()).value, { stream: true });
  assert.equal(f.events.length, 0, "Upstream must still be open when the client receives text");
  assert.equal(wire.includes("[DONE]"), false);
  controller.enqueue(part("flows.", false));
  controller.enqueue(call({}));
  controller.enqueue(finish("STOP"));
  controller.close();
  for (;;) { const { done, value } = await reader.read(); if (done) break; wire += decoder.decode(value, { stream: true }); }
  assert.equal(visible(wire), "The river flows.");
  assert.equal(wire.includes("[DONE]"), true);
  assert.equal(records(wire).some(x => x.choices?.[0]?.delta?.tool_calls), false);
  // Without stream_options.include_usage there is no empty-choices chunk; the tier still reaches the log.
  assert.equal(records(wire).some(x => Array.isArray(x.choices) && !x.choices.length), false);
  assert.equal(records(wire).find(x => x.choices?.[0]?.finish_reason).router_anti_truncation.restored, true);
  const events = (await (await f.get("/admin/events")).json()).events;
  assert.equal(events[0].requestId, response.headers.get("x-request-id"));
  assert.deepEqual(events[0].antiTruncation, { transport: "tool-transport-native-streaming", restored: true, finishReason: "stop", streamDone: true });
  assert.deepEqual(f.events, events);
  assert.equal(events[0].trafficType, "ON_DEMAND");
  const logs = JSON.stringify(events);
  for (const privateValue of [key, token, payload.messages[0].content, "The river", "router_emit"]) assert.equal(logs.includes(privateValue), false);
  assert.equal(f.requests.length, 1);
});

test("normal restoration preserves usage and length endings; bypass and fallback preserve request fields", async t => {
  const f = await fixture(t, request => {
    assert.match(request.url, /\/endpoints\/openapi\/chat\/completions$/);
    assert.equal(request.json.model, UPSTREAM_MODEL);
    const name = request.json.tools?.[0]?.function.name;
    if (request.json.stream) return new Response('data: {"choices":[{"index":0,"delta":{"content":"plain"},"finish_reason":null}]}\n\ndata: {"choices":[{"index":0,"delta":{},"finish_reason":"stop"}]}\n\ndata: [DONE]\n\n');
    return Response.json(name ? completion(name, "length") : { choices: [{ message: { role: "assistant", content: "{}" }, finish_reason: "stop" }] });
  });
  const response = await f.post(payload);
  const body = await response.json();
  assert.equal(body.choices[0].message.content, "OK");
  assert.equal(body.choices[0].finish_reason, "length");
  assert.equal(body.router_anti_truncation.restored, true);
  assert.equal(body.usage.total_tokens, 20);
  assert.equal(f.events[0].antiTruncation.finishReason, "length");
  const skipped = { ...payload, response_format: { type: "json_object" }, unusual: { value: 1 } };
  await (await f.post(skipped)).json();
  assert.deepEqual(f.requests[1].json, { ...skipped, model: UPSTREAM_MODEL, stream: false });
  assert.equal(f.events[1].antiTruncation.restored, false);
  assert.equal(f.events[1].antiTruncation.transport, "structured-output");
  const fallback = await f.post({ ...payload, stream: true, custom_extension: { retain: true } });
  assert.equal(fallback.headers.get("x-anti-truncation-transport"), "tool-transport-buffered-fields");
  assert.equal(visible(await fallback.text()), "plain");
  assert.deepEqual(f.requests[2].json.custom_extension, { retain: true });
  assert.equal(f.events[2].antiTruncation.restored, false);
});

test("disabling 429 retries preserves the upstream error and input/JSON bounds", async t => {
  const denied = await fixture(t, () => new Response('private provider error', { status: 429, headers: { "retry-after": "7" } }), { rateLimitRetryMax: 0 });
  const response = await denied.post(payload);
  assert.equal(response.status, 429);
  assert.equal(response.headers.get("retry-after"), "7");
  assert.equal((await response.json()).error.code, "upstream_http_error");
  assert.equal(JSON.stringify(denied.events).includes("private provider"), false);
  assert.equal(denied.requests.length, 1);
  const large = await fixture(t, () => assert.fail("Oversized body must not be forwarded"), { bodyLimitBytes: 32 });
  assert.equal((await large.post(payload)).status, 413);
  for (const invalid of ['{"error":{"message":"private provider error"}}', '{}', 'not-json', 'x'.repeat(2048)]) {
    const f = await fixture(t, () => new Response(invalid), { bodyLimitBytes: 1024 });
    assert.equal((await f.post(payload)).status, 502);
    assert.equal(f.requests.length, 1);
  }
});

test("client disconnect cancels the upstream request without recording restored success", { timeout: 5000 }, async t => {
  let upstreamCancelled = false;
  const f = await fixture(t, request => new Response(new ReadableStream({
    start(controller) {
      const name = request.json.tools[0].functionDeclarations[0].name;
      controller.enqueue(call({ name, willContinue: true }));
      controller.enqueue(part("The river "));
      request.signal.addEventListener("abort", () => controller.error(new Error("cancelled")), { once: true });
    },
    cancel() { upstreamCancelled = true; },
  })));
  const response = await f.post({ ...payload, stream: true });
  const reader = response.body.getReader();
  await reader.read();
  await reader.cancel();
  await waitFor(() => f.events.length === 1);
  assert.equal(f.requests[0].signal.aborted, true);
  assert.equal(upstreamCancelled || f.requests[0].signal.aborted, true);
  assert.equal(f.events[0].status, 499);
  assert.equal(f.events[0].antiTruncation.restored, null);
  assert.equal(f.events[0].antiTruncation.streamDone, false);
  assert.equal(f.requests.length, 1);
});

test("failure after downstream bytes interrupts the stream and cannot become a successful stop", { timeout: 5000 }, async t => {
  let controller;
  const f = await fixture(t, request => new Response(new ReadableStream({ start(output) {
    controller = output;
    output.enqueue(call({ name: request.json.tools[0].functionDeclarations[0].name, willContinue: true }));
    output.enqueue(part("A partial river line"));
  } })));
  const response = await f.post({ ...payload, stream: true });
  const reader = response.body.getReader();
  const first = new TextDecoder().decode((await reader.read()).value);
  assert.equal(first.includes("[DONE]"), false);
  controller.close();
  await assert.rejects(async () => { while (!(await reader.read()).done) {} });
  await waitFor(() => f.events.length === 1);
  assert.equal(f.requests.length, 1);
  assert.equal(f.events[0].status, 502);
  assert.equal(f.events[0].antiTruncation.restored, null);
  assert.equal(f.events[0].antiTruncation.streamDone, false);
});

test("fields Google documents as unsupported are removed before the first submission", async t => {
  const tuned = { ...payload, temperature: 0.9, top_p: 0.95, top_k: 40, presence_penalty: 0.3, frequency_penalty: 0.2, n: 1, seed: 7 };
  const dropped = ["temperature", "top_p", "top_k", "presence_penalty", "frequency_penalty", "n"];
  for (const nativeOnly of [false, true]) {
    const f = await fixture(t, request => request.json.contents
      ? Response.json({ candidates: [{ index: 0, content: { role: "model", parts: [{ text: "OK" }] }, finishReason: "STOP" }] })
      : Response.json({ choices: [{ index: 0, message: { role: "assistant", content: "OK" }, finish_reason: "stop" }] }),
    { nativeOnly, models: [{ id: MODEL_ID, upstreamModel: UPSTREAM_MODEL, mode: "normal" }] });
    const response = await f.post(tuned);
    assert.equal(response.status, 200); await response.text();
    assert.equal(f.requests.length, 1, "no rejected round trip is needed");
    assert.equal(response.headers.get("x-gemini-dropped-params"), dropped.join(","));
    assert.deepEqual(f.events.at(-1).droppedParams, dropped);
    if (nativeOnly) assert.deepEqual(f.requests[0].json.generationConfig, { maxOutputTokens: 512, seed: 7 });
    else assert.deepEqual(Object.keys(f.requests[0].json).sort(), ["max_tokens", "messages", "model", "seed", "stream"]);
    assert.equal(f.requests[0].dispatcher, await upstreamDispatcher(600000), "the configured timeout reaches fetch");
  }
});

test("a mid-stream upstream socket reset logs only safe read diagnostics", { timeout: 5000 }, async t => {
  let socket;
  const upstream = http.createServer((request, response) => {
    socket = request.socket;
    response.writeHead(200, { "content-type": "text/event-stream" });
    response.write(sse({ choices: [{ index: 0, delta: { content: "fixture partial output" } }] }));
  });
  upstream.listen(0, "127.0.0.1");
  await once(upstream, "listening");
  t.after(() => { upstream.closeAllConnections(); upstream.close(); });
  const f = await fixture(t, ({ signal }) => fetch(`http://127.0.0.1:${upstream.address().port}`, { signal }),
    { models: [{ id: MODEL_ID, upstreamModel: UPSTREAM_MODEL, mode: "normal" }] });
  const response = await f.post({ ...payload, stream: true });
  const reader = response.body.getReader();
  const first = await reader.read();
  assert.ok(first.value.length > 0);
  socket.destroy();
  await assert.rejects(async () => { while (!(await reader.read()).done) {} });
  const [event] = f.events;
  assert.equal(event.status, 502);
  assert.equal(event.code, "upstream_protocol_error");
  const { bytesSent, causeCode } = event.upstreamRead;
  assert.ok(bytesSent >= first.value.length);
  assert.ok(["UND_ERR_SOCKET", "ECONNRESET"].includes(causeCode));
  assert.deepEqual(event.upstreamRead, { stage: "stream-response", bytesSent, causeCode });
  for (const privateValue of [key, token, payload.messages[0].content, "fixture partial output"]) {
    assert.ok(!JSON.stringify(event).includes(privateValue));
  }
});

test("upstream calls use the configured timeout instead of fetch's fixed 300 s header limit", async t => {
  const slow = http.createServer((request, response) => setTimeout(() => response.end("late"), 1500));
  slow.listen(0, "127.0.0.1"); await once(slow, "listening");
  t.after(() => new Promise(resolve => { slow.close(resolve); slow.closeAllConnections(); }));
  const url = "http://127.0.0.1:" + slow.address().port + "/";
  // undici checks header timers on a ~0.5 s tick, hence the wide margins.
  const short = await upstreamDispatcher(100);
  assert.ok(short, "the built-in fetch Agent must be reachable on this Node version");
  await assert.rejects(fetch(url, { dispatcher: short }), error => error.cause?.code === "UND_ERR_HEADERS_TIMEOUT");
});

test("Unicode global toggle composes with every transport and strips local metadata", async t => {
  for (const mode of ["normal", "buffered", "streaming"]) for (const stream of [false, true]) {
    const f = await fixture(t, request => {
      assert.equal(request.json.router_unicode_input, undefined);
      assert.ok(JSON.stringify(request.json).includes("⟦U:79D8 5BC6 41 42 43⟧"));
      if (request.json.contents) {
        const name = request.json.tools[0].functionDeclarations[0].name;
        return new Response(new ReadableStream({ start(c) {
          c.enqueue(call({ name, args: { content: "OK" } })); c.enqueue(finish("STOP")); c.close();
        } }));
      }
      const name = request.json.tools?.[0]?.function.name;
      if (name) return Response.json(completion(name));
      if (request.json.stream) return new Response('data: {"choices":[{"index":0,"delta":{"content":"OK"},"finish_reason":"stop"}]}\n\ndata: [DONE]\n\n');
      return Response.json({ choices: [{ message: { role: "assistant", content: "OK" }, finish_reason: "stop" }] });
    }, { unicodeInput: true, models: [{ id: MODEL_ID, upstreamModel: UPSTREAM_MODEL, mode, enabled: true }] });
    const response = await f.post({ ...payload, stream, messages: [{ role: "user", content: "秘密ABC" }], router_unicode_input: { user_floor: "秘密ABC" } });
    assert.equal(response.status, 200);
    assert.equal(response.headers.get("x-unicode-input"), "encoded");
    const output = await response.text();
    assert.ok(output.includes("OK"));
    if (stream) assert.ok(output.includes("[DONE]"));
    assert.equal(f.requests.length, 1);
    const logs = JSON.stringify(f.events);
    assert.ok(!logs.includes("秘密") && !logs.includes("⟦U:"));
    assert.equal(f.events[0].unicodeInput.reason, "encoded");
  }
});

test("Unicode is independent of client tools and schema bypass, and missing/expanded requests stop locally", async t => {
  const f = await fixture(t, () => Response.json({ choices: [{ message: { role: "assistant", content: "OK" }, finish_reason: "stop" }] }), { unicodeInput: true, bodyLimitBytes: 1600 });
  for (const extra of [{ tools: [{ type: "function", function: { name: "lookup", parameters: { type: "object", properties: { lookup: { type: "string" } } } } }] },
    { response_format: { type: "json_schema", json_schema: { name: "lookup", schema: { type: "object", properties: { lookup: { type: "string" } } } } } }]) {
    const r = await f.post({ ...payload, ...extra, messages: [{ role: "user", content: "lookup" }], router_unicode_input: { user_floor: "lookup" } });
    assert.equal(r.status, 200); await r.text();
    assert.equal(r.headers.get("x-unicode-input"), "encoded");
    // Client tools stay first; the transport tool follows them.
    for (const [name, value] of Object.entries(extra)) {
      const sent = f.requests.at(-1).json[name];
      assert.deepEqual(name === "tools" ? sent.slice(0, 1) : sent, value);
    }
  }
  const calls = f.requests.length;
  assert.equal((await f.post(payload)).status, 400);
  const big = await f.post({ ...payload, messages: [{ role: "user", content: "A".repeat(500) }], router_unicode_input: { user_floor: "A".repeat(500) } });
  assert.equal(big.status, 413); assert.equal((await big.json()).error.code, "unicode_input_too_large");
  assert.equal(f.requests.length, calls);
  const off = await fixture(t, () => Response.json({ choices: [{ message: { role: "assistant", content: "OK" }, finish_reason: "stop" }] }), { unicodeInput: false, antiTruncation: false });
  const r = await off.post({ ...payload, router_unicode_input: { user_floor: "ignored" } });
  assert.equal(r.status, 200); await r.text();
  assert.equal(r.headers.get("x-unicode-input"), "disabled");
  assert.equal(off.requests[0].json.router_unicode_input, undefined);
  assert.deepEqual(off.requests[0].json.messages, payload.messages);
});

test("client tool calls pass through beside the restored text on compatible and native routes", async t => {
  const tools = [{ type: "function", function: { name: "get_weather", parameters: { type: "object", properties: { city: { type: "string" } } } } }, presetTextTool];
  const weather = { name: "get_weather", arguments: '{"city":"Paris"}' };
  const line = value => "data: " + JSON.stringify(value) + "\n\n";
  for (const nativeOnly of [false, true]) {
    const f = await fixture(t, request => {
      if (nativeOnly) {
        const names = request.json.tools[0].functionDeclarations.map(declaration => declaration.name);
        assert.deepEqual(names, ["get_weather", "game_content"]);
        assert.equal(request.json.tools[0].functionDeclarations[1].description, presetTextTool.function.description);
        assert.deepEqual(request.json.toolConfig, { functionCallingConfig: { mode: "ANY",
          ...(request.url.includes("streamGenerateContent") ? { streamFunctionCallArguments: true } : {}) } });
        const native = { candidates: [{ content: { role: "model", parts: [{ functionCall: { name: names[1], args: { content: "checking" } } },
          { functionCall: { name: "get_weather", args: { city: "Paris" } }, thoughtSignature: "sig" }] }, finishReason: "STOP" }] };
        return request.url.includes("streamGenerateContent") ? new Response(line(native)) : Response.json(native);
      }
      assert.deepEqual(request.json.tools, tools);
      assert.equal(request.json.tool_choice, "required");
      assert.equal(request.json.parallel_tool_calls, request.json.stream ? false : undefined);
      const calls = [{ id: "transport-id", type: "function", function: { name: request.json.tools[1].function.name, arguments: '{"content":"checking"}' } },
        { id: "weather-id", type: "function", function: weather }];
      if (!request.json.stream) return Response.json({ choices: [{ index: 0, message: { role: "assistant", content: null, tool_calls: calls }, finish_reason: "tool_calls" }] });
      return new Response(line({ choices: [{ index: 0, delta: { role: "assistant", tool_calls: calls.map((call, index) => ({ index, ...call })) }, finish_reason: null }] }) +
        line({ choices: [{ index: 0, delta: {}, finish_reason: "tool_calls" }] }) + "data: [DONE]\n\n");
    }, { nativeOnly, transportToolName: "game_content" });
    const id = nativeOnly ? "vtx.sig" : "weather-id";
    const response = await f.post({ ...payload, tools });
    assert.equal(response.headers.get("x-anti-truncation-transport"), "tool-transport");
    const data = await response.json();
    assert.equal(data.choices[0].message.content, "checking");
    assert.deepEqual(data.choices[0].message.tool_calls, [{ id, type: "function", function: weather }]);
    assert.equal(data.choices[0].finish_reason, "tool_calls");
    assert.deepEqual(f.events.at(-1).antiTruncation, { transport: "tool-transport", restored: true, finishReason: "tool_calls", streamDone: null });
    // An explicit parallel-call setting still needs the compatible route.
    const transport = nativeOnly ? "tool-transport-native-streaming" : "tool-transport-buffered-fields";
    const streamed = await f.post({ ...payload, tools, stream: true, ...(nativeOnly ? {} : { parallel_tool_calls: false }) });
    assert.equal(streamed.headers.get("x-anti-truncation-transport"), transport);
    const wire = await streamed.text();
    const deltas = records(wire).map(record => record.choices?.[0]).filter(Boolean);
    assert.equal(visible(wire), "checking");
    assert.deepEqual(deltas.flatMap(choice => choice.delta?.tool_calls ?? []), [{ index: 0, id, type: "function", function: weather }]);
    assert.equal(deltas.at(-1).finish_reason, "tool_calls");
    assert.equal(wire.includes("game_content"), false);
    assert.equal(f.requests.at(-1).json.toolConfig?.functionCallingConfig?.streamFunctionCallArguments, nativeOnly ? true : undefined);
    assert.deepEqual(f.events.at(-1).antiTruncation, { transport, restored: true, finishReason: "tool_calls", streamDone: true });
  }
});

test("the gateway forwards a request without the selected text tool and reports the reason", async t => {
  const f = await fixture(t, ({ json }) => {
    assert.deepEqual(json.messages, payload.messages);
    assert.equal(json.tools, undefined);
    return Response.json({ choices: [{ message: { role: "assistant", content: "plain" }, finish_reason: "stop" }] });
  }, { transportToolName: "game_content" });
  const response = await f.post(payload);
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("x-anti-truncation-transport"), "target-tool-missing");
  assert.equal((await response.json()).choices[0].message.content, "plain");
  assert.equal(f.events.at(-1).antiTruncation.transport, "target-tool-missing");
});

test("a streamed client tool named like the start of the transport tool still passes through", async t => {
  const router = { name: "router", arguments: "{}" };
  const line = value => "data: " + JSON.stringify(value) + "\n\n";
  const f = await fixture(t, request => {
    const calls = [{ id: "transport-id", type: "function", function: { name: request.json.tools[1].function.name, arguments: '{"content":"checking"}' } },
      { id: "router-id", type: "function", function: router }];
    return new Response(line({ choices: [{ index: 0, delta: { role: "assistant", tool_calls: calls.map((call, index) => ({ index, ...call })) }, finish_reason: null }] }) +
      line({ choices: [{ index: 0, delta: {}, finish_reason: "tool_calls" }] }) + "data: [DONE]\n\n");
  });
  const wire = await (await f.post({ ...payload, tools: [{ type: "function", function: { name: "router" } }], stream: true, parallel_tool_calls: false })).text();
  const deltas = records(wire).map(record => record.choices?.[0]).filter(Boolean);
  assert.equal(visible(wire), "checking");
  assert.deepEqual(deltas.flatMap(choice => choice.delta?.tool_calls ?? []), [{ index: 0, id: "router-id", type: "function", function: router }]);
  assert.equal(deltas.at(-1).finish_reason, "tool_calls");
});

test("the log records token usage and a list-price estimate, asking a compatible stream for usage it then hides", async t => {
  const usage = { prompt_tokens: 1000, completion_tokens: 200, total_tokens: 1500, prompt_tokens_details: { cached_tokens: 400 } };
  const line = value => "data: " + JSON.stringify(value) + "\n\n";
  const f = await fixture(t, request => {
    if (!request.json.stream) return Response.json({ choices: [{ index: 0, message: { role: "assistant", content: "plain" }, finish_reason: "stop" }], usage });
    return new Response(line({ choices: [{ index: 0, delta: { content: "plain" }, finish_reason: null }] }) + line({ choices: [{ index: 0, delta: {}, finish_reason: "stop" }] }) +
      line({ choices: [], usage: { ...usage, extra_properties: { google: { traffic_type: "ON_DEMAND_PRIORITY" } } } }) + "data: [DONE]\n\n");
  }, { models: [{ id: "plain", upstreamModel: UPSTREAM_MODEL, mode: "normal" }] });
  await (await f.post({ ...payload, model: "plain" })).json();
  const expected = { promptTokens: 1000, cachedTokens: 400, outputTokens: 500 };
  assert.deepEqual(f.events[0].usage, expected);
  // Before 2027: 600 × $0.75 + 400 × $0.075 + 500 × $3.75 per 1M tokens; 2027 doubles it.
  assert.ok([0.002355, 0.00471].includes(f.events[0].estimatedCostUsd));
  const wire = await (await f.post({ ...payload, model: "plain", stream: true })).text();
  assert.deepEqual(f.requests[1].json.stream_options, { include_usage: true });
  assert.equal(records(wire).some(record => record.usage), false, "the client did not ask for usage");
  assert.equal(visible(wire), "plain");
  assert.deepEqual(f.events[1].usage, expected);
  assert.equal(f.events[1].trafficType, "ON_DEMAND_PRIORITY");
  assert.ok(Math.abs(f.events[1].estimatedCostUsd - f.events[0].estimatedCostUsd * 1.8) < 1e-8);
  const asked = await (await f.post({ ...payload, model: "plain", stream: true, stream_options: { include_usage: true } })).text();
  assert.equal(records(asked).filter(record => record.usage).length, 1);
});

test("a custom upstream gets compatible requests with its own key and model names sent exactly as saved", async t => {
  // Relays name models their own way: a publisher prefix, capitals or a bracketed tag all go out unchanged.
  const config = buildConfig({ ...DEFAULT_SETTINGS, gatewayKey: key, authMode: "custom", customBaseUrl: "https://relay.example.invalid/v1", customApiKey: "synthetic-relay-key",
    models: [{ id: "relay-normal", upstreamModel: " google/gemini-3.7-flash ", mode: "normal" }, { id: "relay-stream", upstreamModel: "[满血]Gemini-4-Argon", mode: "streaming" }] });
  const line = value => "data: " + JSON.stringify(value) + "\n\n";
  const f = await fixture(t, request => {
    assert.equal(request.url, "https://relay.example.invalid/v1/chat/completions");
    assert.deepEqual(Object.keys(request.headers).sort(), ["accept", "authorization", "content-type"]);
    assert.equal(request.headers.authorization, "Bearer synthetic-relay-key");
    assert.equal(request.json.model, request.json.stream ? "[满血]Gemini-4-Argon" : "google/gemini-3.7-flash");
    assert.equal(request.json.contents, undefined);
    if (!request.json.stream) return Response.json({ choices: [{ index: 0, message: { role: "assistant", content: "plain" }, finish_reason: "stop" }] });
    // The text arrives as tool-call argument pieces, the way a compatible stream sends them.
    const name = request.json.tools.at(-1).function.name, args = JSON.stringify({ content: "streamed text" });
    const pieces = [args.slice(0, 5), args.slice(5, 14), args.slice(14)].map((part, index) => line({ choices: [{ index: 0, delta: { tool_calls: [{ index: 0,
      ...(index ? {} : { id: "call_relay", type: "function" }), function: { ...(index ? {} : { name }), arguments: part } }] }, finish_reason: null }] }));
    return new Response(pieces.join("") + line({ choices: [{ index: 0, delta: {}, finish_reason: "tool_calls" }] }) + "data: [DONE]\n\n",
      { headers: { "content-type": "text/event-stream" } });
  }, config);
  const normal = await f.post({ ...payload, model: "relay-normal" });
  assert.equal((await normal.json()).choices[0].message.content, "plain");
  const streamed = await f.post({ ...payload, model: "relay-stream", stream: true, reasoning_effort: "high" });
  assert.equal(streamed.headers.get("x-anti-truncation-transport"), "tool-transport-buffered-fields");
  assert.equal(visible(await streamed.text()), "streamed text");
  assert.equal(f.requests[1].json.stream, true);
  // Google's prices do not apply to a custom upstream, and it is not asked for unrequested fields.
  assert.equal(f.requests[1].json.stream_options, undefined);
  // The name still refers to Gemini 4 Argon, so its thinking level is translated.
  assert.equal(f.requests[1].json.extra_body.google.thinking_config.thinking_level, "HIGH");
  assert.equal(f.events[1].antiTruncation.restored, true);
});

test("image input reaches compatible and native routes; failures do not call upstream", async t => {
 for (const nativeOnly of [false,true]) {
  const f=await fixture(t, req => {
   if(nativeOnly){assert.ok(req.json.contents[0].parts[0].inlineData);return Response.json({candidates:[{content:{parts:[{text:'OK'}]},finishReason:'STOP'}]});}
   assert.match(req.json.messages[0].content[0].image_url.url,/^data:image\/(?:png|webp);base64,/);
   return Response.json({choices:[{message:{role:'assistant',content:'OK'},finish_reason:'stop'}]});
  },{imageInput:'current-turn',antiTruncation:false,nativeOnly});
  const response=await f.post(payload);assert.equal(response.status,200);assert.equal(response.headers.get('x-image-input'),'encoded');await response.json();
  assert.equal(f.events[0].imageInput.pages,1);assert.ok(!JSON.stringify(f.events).includes('base64'));
  const rejected=await f.post({...payload,messages:[{role:'user',content:'😀\0'}]});assert.equal(rejected.status,400);assert.equal(f.requests.length,1);
 }
});
test("non-streaming image input keeps JSON tool transport for a streaming alias",async t=>{
 const f=await fixture(t,req=>Response.json(completion(req.json.tools[0].function.name)),{imageInput:'current-turn'});
 const response=await f.post({...payload,stream:false});assert.equal(response.status,200);
 assert.equal(response.headers.get('x-anti-truncation-transport'),'tool-transport');
 assert.equal(response.headers.get('x-image-input'),'encoded');
 const body=await response.json();assert.equal(body.choices[0].message.content,'OK');
 assert.equal(body.choices[0].finish_reason,'stop');assert.equal(body.router_anti_truncation.restored,true);
 assert.equal(f.events[0].responseIntegrity.outcome,'complete');assert.equal(f.events[0].imageInput.pages,1);
 assert.ok(f.requests[0].json.messages[0].content[0].image_url);
});

test("streaming image input restores native SSE and keeps diagnostics private",async t=>{
 const f=await fixture(t,req=>{
  const name=req.json.tools[0].functionDeclarations[0].name;
  assert.equal(req.json.toolConfig.functionCallingConfig.streamFunctionCallArguments,true);
  return new Response('data: '+JSON.stringify({candidates:[{content:{parts:[{functionCall:{name,args:{content:'OK'}}}]},finishReason:'STOP'}]})+'\n\n',{headers:{'content-type':'text/event-stream'}});
 },{imageInput:'current-turn'});
 const response=await f.post({...payload,stream:true});assert.equal(response.status,200);
 assert.equal(response.headers.get('x-anti-truncation-transport'),'tool-transport-native-streaming');
 const wire=await response.text();assert.equal(visible(wire),'OK');assert.ok(wire.includes('[DONE]'));
 assert.equal(f.events[0].antiTruncation.restored,true);assert.equal(f.events[0].imageInput.pages,1);
});
test("image configuration rejects conflicting or unknown encoding selections",async()=>{
 const env={GATEWAY_API_KEY:key,VERTEX_PROJECT_ID:'example-project',VERTEX_ACCESS_TOKEN:token};
 await assert.rejects(loadConfig({...env,IMAGE_INPUT:'bad'}),/image input/);
 await assert.rejects(loadConfig({...env,IMAGE_INPUT:'all',UNICODE_INPUT:'true'}),/mutually exclusive/);
});

test("gateway auto selects a format using its packaged tokenizer and honors a fixed recent-floor format", async t => {
  for (const [mode, floor, expected] of [["optimized-all", "湖".repeat(600), "table"], ["gbk-recent", "你好", "gbk"]]) {
    const config = await loadConfig({ GATEWAY_API_KEY: key, VERTEX_PROJECT_ID: "example-project", VERTEX_ACCESS_TOKEN: token, UNICODE_INPUT: mode });
    const f = await fixture(t, () => Response.json({ choices: [{ message: { role: "assistant", content: "OK" }, finish_reason: "stop" }] }),
      { ...config, antiTruncation: false });
    const r = await f.post({ ...payload, messages: [{ role: "assistant", content: "昨天" }, { role: "user", content: floor }],
      router_unicode_input: { user_floor: floor, ai_floors: ["昨天"] } });
    assert.equal(r.status, 200);
    assert.equal(r.headers.get("x-input-encoding-format"), expected);
    await r.text();
    const body = f.requests[0].json;
    assert.equal(body.router_unicode_input, undefined);
    assert.ok(body.messages[1].content.includes(expected === "gbk" ? "{C4E3BAC3}" : "{a a a"));
    assert.equal(f.events[0].unicodeInput.mode, expected);
  }
});

test("gateway streams and clips a custom single text field preset tool with toolConfig", async t => {
  const storyTool = { type: "function", function: { name: "submit_story_output",
    parameters: { type: "object", properties: { response: { type: "string" } }, required: ["response"] } } };
  const refTool = { type: "function", function: { name: "fetch_manuscript_reference",
    parameters: { type: "object", properties: { format: { type: "string" }, scope: { type: "string" } } } } };
  const f = await fixture(t, req => {
    assert.deepEqual(req.json.toolConfig.functionCallingConfig,
      { mode: "ANY", allowedFunctionNames: ["submit_story_output"], streamFunctionCallArguments: true });
    const stream = new ReadableStream({
      start(controller) {
        controller.enqueue(new TextEncoder().encode("data: " + JSON.stringify({
          candidates: [{ content: { role: "model", parts: [{ functionCall: { name: "submit_story_output",
            partialArgs: [{ jsonPath: "$.response", stringValue: "第一段<tucao>停</tucao>尾注", willContinue: true }], willContinue: true } }] } }],
        }) + "\n\n"));
        controller.enqueue(new TextEncoder().encode("data: " + JSON.stringify({
          candidates: [{ finishReason: "STOP" }],
        }) + "\n\n"));
        controller.close();
      },
    });
    return new Response(stream, { headers: { "content-type": "text/event-stream" } });
  }, { transportToolName: "submit_story_output", tucaoStop: true, stopTag: "tucao", stopCount: 1 });
  const r = await f.post({
    ...payload,
    stream: true,
    tools: [storyTool, refTool],
    toolConfig: { functionCallingConfig: { mode: "ANY", allowedFunctionNames: ["submit_story_output"] } },
  });
  assert.equal(r.status, 200);
  assert.equal(r.headers.get("x-anti-truncation-transport"), "tool-transport-native-streaming");
  const wire = await r.text();
  assert.equal(visible(wire), "第一段<tucao>停</tucao>");
  assert.equal(f.events[0].antiTruncation.restored, true);
});
