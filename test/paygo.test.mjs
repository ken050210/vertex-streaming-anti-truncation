import test from "node:test";
import assert from "node:assert/strict";
import { createFetchInterceptor, GENERATE_PATH, hasPayGo, PLUGIN_PATH } from "../integrations/sillytavern/shared.js";
import { prepareImageInput } from "../src/image-input.mjs";
import { sseData } from "../src/wire.mjs";
import { prepareTauriTavernRequest, restoreTauriTavernResponse } from "../src/tauritavern.mjs";
import { presetTextTool } from "./fixtures/preset-text-tool.mjs";

const origin = "http://localhost";
const nativePath = "/api/plugins/vertex-paygo/native-gemini/generate";
const body = { chat_completion_source:"vertexai", model:"gemini-4-argon",
  messages:[{role:"user",content:"当前❤"}], max_tokens:130000 };
const send = (fetch, path, data, signal) => fetch(path,{method:"POST",body:JSON.stringify(data),signal});

for (const [label, globals] of [
  ["payGoFetch", { fetch: function payGoFetch() {} }],
  ["STVertexPayGo.ready", { fetch: function vertexPayGoFetchBridge() {}, vertexPayGoGemini4GenerateInterceptor: () => {},
    STVertexPayGo: { getStatus: () => ({ ready: true }) } }],
]) {
  test(`unmarked Vertex requests follow PayGo after ${label} becomes ready`, async t => {
    const calls = [];
    const intercept = createFetchInterceptor(async (path, init) => {
      calls.push(path);
      if (path === PLUGIN_PATH + "/generate") return Response.json({});
      const name = JSON.parse(init.body).tools.at(-1).function.name;
      return Response.json({ responseContent: { parts: [{ functionCall: { name, args: { content: "ready" } } }] } });
    }, { origin, getMode: () => "buffered" });

    await send(intercept, GENERATE_PATH, body);
    for (const [key, value] of Object.entries(globals)) {
      const original = Object.getOwnPropertyDescriptor(globalThis, key);
      t.after(() => {
        if (original) Object.defineProperty(globalThis, key, original);
        else delete globalThis[key];
      });
      globalThis[key] = value;
    }
    assert.equal(hasPayGo(), true);
    const response = await send(intercept, GENERATE_PATH, body);
    assert.deepEqual(calls, [PLUGIN_PATH + "/generate", GENERATE_PATH]);
    assert.deepEqual((await response.json()).responseContent.parts, [{ text: "ready" }]);
  });
}

for (const [label, status] of [
  ["without STVertexPayGo", undefined],
  ["when STVertexPayGo reports ready: false", { getStatus: () => ({ ready: false }) }],
]) {
  test(`failed PayGo 0.6.2 init ${label} leaves bridge inactive and routes through plugin`, async t => {
    const bridge = Object.getOwnPropertyDescriptor(globalThis, "fetch");
    const interceptor = Object.getOwnPropertyDescriptor(globalThis, "vertexPayGoGemini4GenerateInterceptor");
    const api = Object.getOwnPropertyDescriptor(globalThis, "STVertexPayGo");
    t.after(() => {
      if (bridge) Object.defineProperty(globalThis, "fetch", bridge); else delete globalThis.fetch;
      if (interceptor) Object.defineProperty(globalThis, "vertexPayGoGemini4GenerateInterceptor", interceptor); else delete globalThis.vertexPayGoGemini4GenerateInterceptor;
      if (api) Object.defineProperty(globalThis, "STVertexPayGo", api); else delete globalThis.STVertexPayGo;
    });
    globalThis.fetch = function vertexPayGoFetchBridge() {};
    globalThis.vertexPayGoGemini4GenerateInterceptor = () => {};
    if (status) globalThis.STVertexPayGo = status;
    else delete globalThis.STVertexPayGo;
    assert.equal(hasPayGo(), false);

    const calls = [];
    const intercept = createFetchInterceptor(async path => {
      calls.push(path);
      return Response.json({});
    }, { origin, getMode: () => "buffered" });
    await send(intercept, GENERATE_PATH, body);
    assert.deepEqual(calls, [PLUGIN_PATH + "/generate"]);
  });
}

test("TauriTavern keeps its direct transport with PayGo ready", async t => {
  t.mock.method(globalThis, "fetch", function vertexPayGoFetchBridge() {});
  const original = Object.getOwnPropertyDescriptor(globalThis, "STVertexPayGo");
  t.after(() => {
    if (original) Object.defineProperty(globalThis, "STVertexPayGo", original);
    else delete globalThis.STVertexPayGo;
  });
  globalThis.STVertexPayGo = { getStatus: () => ({ ready: true }) };
  const intercept = createFetchInterceptor(async (path, init) => {
    assert.equal(path, GENERATE_PATH);
    const sent = JSON.parse(init.body);
    assert.equal(sent.stream, true);
    assert.ok(JSON.parse(sent.custom_include_body).tools.length);
    return new Response(null, { status: 204 });
  }, { origin, getMode: () => "buffered", payGoInstalled: true,
    direct: { prepare: prepareTauriTavernRequest, restore: restoreTauriTavernResponse } });
  assert.equal((await send(intercept, GENERATE_PATH, body)).status, 204);
});

test("PayGo owns the marked and prepared generation routes, including image-only requests", async () => {
  for (const state of ["marked","prepared"]) for (const mode of ["off","buffered","streaming"]) {
    const path = state === "marked" ? GENERATE_PATH : nativePath;
    const proxy = state === "marked" ? "vertex-paygo-blocked://request" : "http://127.0.0.1:1234/proxy/test-ticket";
    const request = {...body, stream:true, reverse_proxy:proxy, proxy_password:"fixture",
      ...(state === "marked" ? {__vertexPayGoRequestState:{state:{tier:"flex",paygoOnly:true},sink:proxy}} : {})};
    const calls = [], statuses = [], signal = new AbortController().signal;
    const intercepted = createFetchInterceptor(async (where, init) => {
      const data = JSON.parse(init.body);
      calls.push(where);
      assert.equal(init.signal,signal);
      if (where === PLUGIN_PATH+"/image-input") {
        assert.deepEqual(Object.keys(data).sort(),["messages","mode"]);
        assert.equal(init.headers["X-CSRF-Token"],"fixture");
        const {payload,metadata}=await prepareImageInput(data,data.mode);
        return Response.json({messages:payload.messages,metadata});
      }
      assert.equal(where,path);
      assert.equal(data.reverse_proxy,proxy);
      assert.equal(data.proxy_password,"fixture");
      assert.deepEqual(data.__vertexPayGoRequestState,request.__vertexPayGoRequestState);
      assert.equal(data.stream,true);
      assert.equal(data.max_tokens,65536);
      assert.match(data.messages[0].content[0].image_url.url,/^data:image\/webp;base64,/);
      assert.ok(!init.body.includes("当前"));
      const name = data.tools?.at(-1)?.function.name;
      const part = name ? {functionCall:{name,args:{content:"正文<A>完</A>多余"}}} : {text:"正文"};
      return new Response(sseData({candidates:[{content:{role:"model",parts:[part]},finishReason:"STOP"}]}));
    },{origin,getMode:()=>mode,getImageInput:()=>"all",getTagStop:()=>({tag:"A",count:1}),
      getRequestHeaders:()=>({"X-CSRF-Token":"fixture"}),onStatus:s=>statuses.push(s)});
    const response=await send(intercepted,path,request,signal);
    const wire=await response.text();
    assert.match(wire,/正文/);
    assert.doesNotMatch(wire,/多余|router_emit/);
    assert.deepEqual(calls,[PLUGIN_PATH+"/image-input",path]);
    assert.equal(statuses.at(-1).image.pages,1);
    assert.equal(statuses.at(-1).payGo,true);
  }
});

test("PayGo leaves failed preparations, usage, tool signatures and host finish information intact",async()=>{
  const input={...body,stream:false,reverse_proxy:"http://127.0.0.1:1234/proxy/test",proxy_password:"fixture",
    tools:[presetTextTool,{type:"function",function:{name:"lookup"}}]};
  let calls=0, failed=true;
  const intercept=createFetchInterceptor(async(path,init)=>{
    assert.equal(path,nativePath);calls++;
    if(failed) return Response.json({error:{code:"EXPIRED_TICKET"}},{status:410});
    const sent=JSON.parse(init.body);
    assert.deepEqual(sent.tools,input.tools);
    const name=sent.tools[0].function.name;
    const content={role:"model",parts:[{functionCall:{name,args:{content:"正文"}}},
      {functionCall:{name:"lookup",id:"id-1",args:{q:"query"}},thoughtSignature:"signature"}]};
    return Response.json({responseContent:content,choices:[{message:{content:""}}],usageMetadata:{totalTokenCount:19}});
  },{origin,getMode:()=>"buffered",getTransportToolName:()=>"game_content"});
  const bad=await send(intercept,nativePath,input);
  assert.equal(bad.status,410);
  assert.equal((await bad.json()).error.code,"EXPIRED_TICKET");
  failed=false;
  const result=await (await send(intercept,nativePath,input)).json();
  assert.equal(calls,2);
  assert.equal(result.choices[0].message.content,"正文");
  assert.equal(result.choices[0].finish_reason,undefined);
  assert.equal(result.responseContent.parts[1].thoughtSignature,"signature");
  assert.equal(result.usageMetadata.totalTokenCount,19);
});

test("PayGo consumes the preset call once when the host mirrors it in both reply formats", async () => {
  const target = { id: "text", type: "function", function: { name: "game_content", arguments: '{"content":"正文"}' } };
  const lookup = { id: "real", type: "function", function: { name: "lookup", arguments: "{}" } };
  for (const calls of [[target], [target, lookup]]) {
    const intercepted = createFetchInterceptor(async () => Response.json({
      responseContent: { parts: calls.map(call => ({ functionCall: { name: call.function.name, args: JSON.parse(call.function.arguments) } })) },
      choices: [{ message: { content: "", tool_calls: calls }, finish_reason: "tool_calls" }],
    }), { origin, getMode: () => "buffered", getTransportToolName: () => "game_content" });
    const result = await (await send(intercepted, nativePath, { ...body, stream: false, tools: [presetTextTool, { type: "function", function: { name: "lookup" } }] })).json();
    assert.equal(result.choices[0].message.content, "正文");
    assert.deepEqual(result.choices[0].message.tool_calls ?? [], calls.slice(1));
    assert.equal(result.choices[0].finish_reason, calls.length > 1 ? "tool_calls" : "stop");
    assert.deepEqual(result.responseContent.parts.filter(part => part.text), [{ text: "正文" }]);
  }
});

test("PayGo image conversion failure stops before generation",async()=>{
  let calls=0;
  const intercept=createFetchInterceptor(async path=>{
    calls++;
    assert.equal(path,PLUGIN_PATH+"/image-input");
    return Response.json({error:{code:"image_input_unsupported_characters",param:"/messages/0/content",character:"U+0000"}},{status:400});
  },{origin,getMode:()=>"streaming",getImageInput:()=>"all"});
  await assert.rejects(send(intercept,nativePath,body),{code:"image_input_unsupported_characters",character:"U+0000"});
  assert.equal(calls,1);
});

test("PayGo never claims it can follow an Argon continuation token",async()=>{
  const intercept=createFetchInterceptor(async()=>assert.fail("an unsupported long-decode request must stop before generation"),
    {origin,getMode:()=>"streaming",getLongDecode:()=>true});
  await assert.rejects(send(intercept,nativePath,{...body,stream:true}),/paygo_long_decode_unsupported/);
});

test("PayGo's signed text fallback survives live and buffered SSE delivery",async()=>{
  for (const mode of ["streaming","buffered"]) {
    const signed = {candidates:[{finishReason:"STOP",content:{parts:[{text:"Fallback"},{text:"",thoughtSignature:"paygo-fixture-signature"}]}}]};
    const intercept=createFetchInterceptor(async()=>new Response(sseData(signed)),{origin,getMode:()=>mode});
    const wire=await (await send(intercept,nativePath,{...body,stream:true})).text();
    assert.match(wire,/Fallback/);
    assert.match(wire,/"thoughtSignature":"paygo-fixture-signature"/);
  }
});


test("PayGo usage observers get one native final with clipped text in either fetch order and delivery mode", async () => {
  const usageMetadata = { promptTokenCount: 250, cachedContentTokenCount: 160, candidatesTokenCount: 8, totalTokenCount: 258 };
  for (const path of [GENERATE_PATH, nativePath]) for (const stream of [false, true]) {
    const marked = path === GENERATE_PATH;
    const proxy = marked ? "vertex-paygo-blocked://request" : "http://127.0.0.1:1234/proxy/fixture";
    let calls = 0;
    const intercept = createFetchInterceptor(async (target, init) => {
      calls++;
      assert.equal(target, path);
      const sent = JSON.parse(init.body);
      assert.equal(sent.vertex_wait_for_stop_usage, undefined);
      assert.equal(sent.reverse_proxy, proxy);
      const name = sent.tools.at(-1).function.name;
      const content = { role: "model", parts: [{ functionCall: { name, args: { content: "<A>done</A>hidden" } } }] };
      if (!stream) return Response.json({ responseContent: content, choices: [{ message: {} }], usageMetadata });
      return new Response(sseData({ candidates: [{ content }] }) + sseData({ candidates: [{ finishReason: "STOP" }], usageMetadata }));
    }, { origin, getMode: () => "streaming", getTagStop: () => ({ tag: "A", count: 1 }), getWaitForStopUsage: () => true });
    const response = await send(intercept, path, { ...body, stream, reverse_proxy: proxy, proxy_password: "fixture",
      ...(marked ? { __vertexPayGoRequestState: { state: { tier: "flex", paygoOnly: true }, sink: proxy } } : {}) });
    const wire = await response.text();
    assert.equal(calls, 1);
    assert.match(wire, /<A>done<\/A>/);
    assert.doesNotMatch(wire, /hidden/);
    const frames = stream ? wire.split("\n").filter(l => l.startsWith("data: {")).map(l => JSON.parse(l.slice(6))) : [JSON.parse(wire)];
    assert.deepEqual(frames.filter(e => e.usageMetadata).map(e => e.usageMetadata), [usageMetadata]);
    assert.deepEqual(frames.filter(e => e.vertexUsageReceipt).map(e => e.vertexUsageReceipt.final), [true]);
  }
});

test("PayGo restores custom single text field tools in both streaming and buffered JSON", async () => {
  const storyTool = { type: "function", function: { name: "submit_story_output",
    parameters: { type: "object", properties: { response: { type: "string" } }, required: ["response"] } } };
  for (const stream of [false, true]) {
    const intercept = createFetchInterceptor(async (_target, init) => {
      const sent = JSON.parse(init.body);
      assert.equal(sent.tool_choice.function.name, "submit_story_output");
      if (!stream) {
        return Response.json({ responseContent: { role: "model", parts: [{ functionCall: { name: "submit_story_output", args: { response: "非流正文" } } }] },
          choices: [{ message: { role: "assistant" }, finish_reason: "tool_calls" }] });
      }
      return new Response(sseData({ candidates: [{ content: { role: "model", parts: [{ functionCall: { name: "submit_story_output",
        partialArgs: [{ jsonPath: "$.response", stringValue: "流式正文" }] } }] }, finishReason: "STOP" }] }));
    }, { origin, getMode: () => "streaming", getTransportToolName: () => "submit_story_output" });
    const response = await send(intercept, nativePath, { ...body, stream, tools: [storyTool] });
    if (stream) {
      const wire = await response.text();
      assert.match(wire, /流式正文/);
    } else {
      const data = await response.json();
      assert.equal(data.choices[0].message.content, "非流正文");
      assert.equal(data.vertexAntiTruncation.restored, true);
    }
  }
});
