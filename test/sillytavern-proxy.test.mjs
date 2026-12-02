import test from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import https from "node:https";
import net from "node:net";
import { brotliCompressSync, deflateSync, gzipSync } from "node:zlib";
import { once } from "node:events";
import { PassThrough, Readable } from "node:stream";
import { generateKeyPairSync } from "node:crypto";
import { readFile } from "node:fs/promises";
import { createGenerateHandler, webFetch } from "../integrations/sillytavern/server.mjs";
import { init } from "../integrations/sillytavern/server-entry.mjs";
import { formatDiagnostic } from "../integrations/sillytavern/diagnostics-ui.js";
import { vertexAccessToken } from "../src/vertex-auth.mjs";
import { sseData } from "../src/wire.mjs";

const localFetch = globalThis.fetch;
const decoder = new TextDecoder();
const deferred = () => { let resolve; const promise = new Promise(yes => { resolve = yes; }); return { promise, resolve }; };
const serviceAccount = () => JSON.stringify({ type: "service_account", project_id: "example-project", client_email: "fixture@example.invalid",
  token_uri: "https://oauth2.googleapis.com/token", private_key: generateKeyPairSync("rsa", { modulusLength: 2048 }).privateKey.export({ type: "pkcs8", format: "pem" }) });
const adapters = secret => ({ getPromptNames: () => ({}), calculateGoogleBudgetTokens: () => undefined, safetySettings: [],
  convertGooglePrompt: messages => ({ contents: messages.map(message => ({ role: "user", parts: [{ text: message.content }] })) }),
  SECRET_KEYS: { VERTEXAI_SERVICE_ACCOUNT: "fixture" }, readSecret: () => secret });
const body = { chat_completion_source: "vertexai", model: "gemini-3-flash-preview", stream: true, vertex_anti_truncation: "streaming",
  vertexai_auth_mode: "full", vertexai_region: "global", messages: [{ role: "user", content: "你好" }] };
const nativeCall = functionCall => sseData({ candidates: [{ content: { parts: [{ functionCall }] } }] });
const piece = (stringValue, willContinue) => nativeCall({ partialArgs: [{ jsonPath: "$.content", stringValue, willContinue }], willContinue });
// The reply text in the complete events received so far.
const contents = text => text.slice(0, Math.max(0, text.lastIndexOf("\n\n"))).split("\n")
  .filter(line => line.startsWith("data:") && !line.includes("[DONE]")).flatMap(line => JSON.parse(line.slice(5)).candidates ?? [])
  .flatMap(candidate => candidate.content?.parts ?? []).map(part => part.text ?? "").join("");
// Reads until `until` holds for the text so far, or the reply ends.
async function read(reader, until = () => false, text = "") {
  for (let chunk; !until(text) && !(chunk = await reader.read()).done;) text += decoder.decode(chunk.value, { stream: true });
  return text;
}

test("direct plugin retries only the selected model's regional candidates and preserves the final rejection", async t => {
  const calls = [], secret = serviceAccount();
  const post = await tavern(t, createGenerateHandler(adapters(secret), { fetchImpl: async (url, options) => {
    if (url === "https://oauth2.googleapis.com/token") return Response.json({ access_token: "synthetic", expires_in: 3600 });
    calls.push({ url, body: options.body });
    return Response.json({ error: { code: 429, message: "capacity", status: "RESOURCE_EXHAUSTED" } },
      { status: 429, headers: { "retry-after": "0" } });
  } }));
  const input = { model: "gemini-4-neon", vertexai_region: "eu", vertex_fallback_locations: ["asia-southeast1","us"] };
  const response = await post(input);
  assert.equal(response.status, 429); assert.equal(response.headers.get("retry-after"), "0");
  assert.match((await response.json()).error.message, /capacity/);
  assert.equal(response.headers.get("x-vertex-region-attempts"), "eu=429,us=429");
  assert.deepEqual(calls.map(c => c.url), ["eu","us"].map(r =>
    `https://aiplatform.${r}.rep.googleapis.com/v1/projects/example-project/locations/${r}/publishers/google/models/gemini-4-neon:streamGenerateContent?alt=sse`));
  assert.equal(calls[0].body, calls[1].body);
  for (const fallback of [["global","us","eu"], ["us","us"], ["https://untrusted.invalid"]]) {
    assert.equal((await post({ ...input, vertex_fallback_locations: fallback })).status, 400);
  }
  assert.equal(calls.length, 2);
});

test("a buffered 429 can be cancelled before the fallback region streams its reply", async t => {
  const limited = new PassThrough();
  const fetchImpl = webFetch(async (url, { body }) => {
    if (url.endsWith("/token")) return { status: 200, body: new PassThrough().end(JSON.stringify({ access_token: "synthetic", expires_in: 3600 })) };
    if (url.includes("/locations/eu/")) {
      limited.write("capacity");
      return { status: 429, body: limited };
    }
    const name = JSON.parse(body).tools[0].functionDeclarations[0].name;
    const frames = nativeCall({ name, willContinue: true }) + piece("备用区域回复", false) + sseData({ candidates: [{ finishReason: "STOP" }] });
    return { status: 200, headers: { "content-type": "text/event-stream" }, body: new PassThrough().end(frames) };
  });
  const post = await tavern(t, createGenerateHandler(adapters(serviceAccount()), { fetchImpl }));
  const reply = await post({ model: "gemini-4-neon", vertexai_region: "eu", vertex_fallback_locations: ["us"] });
  assert.equal(reply.status, 200);
  assert.equal(reply.headers.get("x-vertex-region-attempts"), "eu=429,us=200");
  assert.equal(contents(await reply.text()), "备用区域回复");
  assert.ok(limited.destroyed);
});

test("a Carbon request without a region starts at Tavern's global default, then retries the selected region", async t => {
  const locations = [];
  const post = await tavern(t, createGenerateHandler(adapters(serviceAccount()), { fetchImpl: async (url, init) => {
    if (url.endsWith("/token")) return Response.json({ access_token: "synthetic", expires_in: 3600 });
    locations.push(new URL(url).pathname.split("/locations/")[1].split("/")[0]);
    if (locations.length === 1) return new Response(null, { status: 429 });
    const name = JSON.parse(init.body).tools[0].functionDeclarations[0].name;
    return Response.json({ candidates: [{ content: { parts: [{ functionCall: { name, args: { content: "ok" } } }] }, finishReason: "STOP" }] });
  } }));
  const input = { model: "gemini-4-carbon", stream: false, vertexai_region: undefined, vertex_fallback_locations: ["eu"] };
  const response = await post(input);
  assert.equal(response.status, 200);
  assert.equal((await response.json()).choices[0].message.content, "ok");
  assert.deepEqual(locations, ["global", "eu"]);
  assert.equal((await post({ ...input, vertexai_region: "us-central1" })).status, 400);
  assert.equal(locations.length, 2);
});

test("a broken response body after a regional 200 preserves delivered text and identifies the read failure", async t => {
  for (const partial of [true, false]) await t.test(partial ? "after visible text" : "before the first byte", async t => {
    const release = deferred(), locations = [];
    const failure = Object.assign(new Error("PRIVATE-FIXTURE"), { code: "ERR_STREAM_PREMATURE_CLOSE" });
    failure.stack = "Error: PRIVATE-FIXTURE\n    at Socket.socketCloseListener (node:_http_client:461:19)\n    at read (file:///private-test-path/source.js:1:2)";
    let frames;
    const fetchImpl = webFetch(async (url, init) => {
      if (url.endsWith("/token")) return { status: 200, body: Readable.from([Buffer.from(JSON.stringify({ access_token:"fixture", expires_in:3600 }))]) };
      const region = new URL(url).pathname.split("/locations/")[1].split("/")[0];
      locations.push(region);
      if (region === "global") return { status: 429, body: null };
      const tool = JSON.parse(init.body).tools[0].functionDeclarations[0].name;
      frames = nativeCall({ name:tool, willContinue:true }) + piece("partial sentence", true);
      return { status: 200, headers: { "content-type":"text/event-stream" }, body: Readable.from((async function* () {
        if (partial) { yield Buffer.from(frames); await release.promise; }
        throw failure;
      })()) };
    });
    const post = await tavern(t, createGenerateHandler(adapters(serviceAccount()), { fetchImpl }));
    const reply = await post({ model:"gemini-4-argon", vertex_fallback_locations:["us","eu"] });
    let error;
    if (partial) {
      assert.equal(reply.status, 200);
      const reader = reply.body.getReader();
      const first = await read(reader, s => contents(s).includes("partial sentence"));
      release.resolve();
      const wire = await read(reader, undefined, first);
      assert.equal(contents(wire), "partial sentence");
      assert.doesNotMatch(wire, /\[DONE\]/);
      error = wire.split("\n").filter(line => line.startsWith("data:")).map(line => JSON.parse(line.slice(5))).find(event => event.error).error;
    } else {
      assert.equal(reply.status, 502);
      error = (await reply.json()).error;
    }
    assert.equal(error.code, "vertex_upstream_body_interrupted");
    assert.match(error.message, /读取 Vertex 响应体时中断/);
    const log = error.diagnostic, upstream = log.upstreamBody;
    assert.deepEqual(log.network, ["ERR_STREAM_PREMATURE_CLOSE"]);
    assert.equal(upstream.bytesRead, partial ? Buffer.byteLength(frames) : 0);
    assert.equal(upstream.source, "node:_http_client:461:19");
    assert.equal(upstream.clientAborted, false);
    assert.equal(upstream.deadlineAborted, false);
    assert.equal(upstream.ended, false);
    assert.equal(upstream.destroyed, true);
    assert.equal(upstream.lastReadAgoMs >= 0, partial);
    assert.deepEqual(locations, ["global","us"]);
    const report = formatDiagnostic({ id:log.id, at:log.at, route:"plugin", state:"error", server:log });
    assert.match(report, /读取 Vertex 响应体时中断/);
    assert.match(report, /异常位置=node:_http_client/);
    assert.doesNotMatch(JSON.stringify(error) + report, /PRIVATE-FIXTURE|private-test-path|partial sentence/);
  });
});

test("a provider error inside SSE keeps its Google status and its raw body out of the diagnostic journal", async t => {
  const fetchImpl = webFetch(async url => url.endsWith("/token")
    ? { status:200, body:Readable.from([Buffer.from(JSON.stringify({ access_token:"fixture", expires_in:3600 }))]) }
    : { status:200, headers:{ "content-type":"text/event-stream" }, body:Readable.from([Buffer.from(sseData({
      error:{code:429, status:"RESOURCE_EXHAUSTED", message:"PRIVATE-PROVIDER-TEXT"},
    }))]) });
  const post = await tavern(t, createGenerateHandler(adapters(serviceAccount()), { fetchImpl }));
  const { error } = await (await post({})).json();
  assert.equal(error.diagnostic.google.status, "RESOURCE_EXHAUSTED");
  assert.equal(error.diagnostic.upstreamBody, undefined);
  assert.doesNotMatch(JSON.stringify(error.diagnostic), /PRIVATE-PROVIDER-TEXT/);
});

async function listen(t, server) {
  server.listen(0, "127.0.0.1"); await once(server, "listening");
  t.after(() => { server.closeAllConnections(); server.close(); });
  return server;
}

function routeGoogleTo(t, upstream) {
  const agent = new class extends https.Agent { createConnection() { return net.connect(upstream.address().port, "127.0.0.1"); } }();
  const original = https.globalAgent;
  https.globalAgent = agent;
  t.after(() => { agent.destroy(); https.globalAgent = original; });
}

test("webFetch decodes unsolicited Brotli and deflate and rejects unknown encodings", { timeout: 5000 }, async t => {
  const message = "压缩响应";
  const replies = { br: brotliCompressSync(message), deflate: deflateSync(message), zstd: Buffer.from(message) };
  const upstream = await listen(t, http.createServer((req, res) => {
    const encoding = req.url.slice(1);
    res.writeHead(200, { "content-encoding": encoding.toUpperCase(), "content-length": replies[encoding].length });
    res.end(replies[encoding]);
  }));
  routeGoogleTo(t, upstream);
  const send = webFetch();
  for (const encoding of ["br", "deflate"]) {
    const response = await send("https://fixture.invalid/" + encoding, { method: "GET" });
    assert.equal(response.headers.has("content-encoding"), false);
    assert.equal(response.headers.has("content-length"), false);
    assert.equal(await response.text(), message);
  }
  await assert.rejects(send("https://fixture.invalid/zstd", { method: "GET" }),
    { code: "unsupported_content_encoding", protocolFailure: true });
});

test("webFetch rejects an unexpected HTTP 101 before the upgraded socket closes", { timeout: 5000 }, async t => {
  const upstream = await listen(t, http.createServer((_req, res) => {
    const socket = res.socket;
    t.after(() => socket.destroy());
    socket.write("HTTP/1.1 101 Switching Protocols\r\nConnection: Upgrade\r\nUpgrade: fixture\r\n\r\n");
  }));
  routeGoogleTo(t, upstream);
  const deadline = Promise.withResolvers();
  const timer = setTimeout(() => deadline.reject(new Error("HTTP 101 left the request pending")), 1000);
  t.after(() => clearTimeout(timer));
  await assert.rejects(Promise.race([webFetch()("https://fixture.invalid", { method: "GET" }), deadline.promise]),
    { message: "Unexpected HTTP upgrade from Google" });
});

test("the startup error endpoint reports the SillyTavern manifest version in a checkout", async () => {
  const manifest = JSON.parse(await readFile(new URL("../integrations/sillytavern/manifest.json", import.meta.url), "utf8"));
  let responseStatus, report;
  const response = {
    setHeader() {},
    status(status) { responseStatus = status; return this; },
    json: data => data,
  };
  await init({
    get(path, handler) {
      if (path !== "/status") return;
      report = handler({ user: { directories: {} } }, response);
      if (report.ready) throw new Error("Fixture route registration failure");
    },
    post() {},
  });
  assert.equal(responseStatus, 503);
  assert.equal(report.error.code, "plugin_startup_failed");
  assert.equal(report.version, manifest.version);
});

test("complete gzip replies survive a split HTTP terminator and trailers, and a missing terminator fails", { timeout: 5000 }, async t => {
  const frames = sseData({ candidates: [{ content: { parts: [{ text: "云层观测 ".repeat(8000) }] } }] })
    + sseData({ candidates: [{ finishReason: "STOP" }] });
  const compressed = gzipSync(frames);
  let peerClosed;
  const upstream = await listen(t, http.createServer((req, res) => {
    const socket = res.socket;
    socket.once("close", peerClosed.resolve);
    socket.setNoDelay(true);
    socket.write("HTTP/1.1 200 OK\r\nConnection: close\r\nTransfer-Encoding: chunked\r\nContent-Encoding: gzip\r\n"
      + (req.url === "/trailers" ? "Trailer: X-Check\r\n" : "") + "\r\n");
    socket.write(compressed.length.toString(16) + "\r\n");
    socket.write(compressed);
    socket.write("\r\n");
    if (req.url === "/missing") return socket.end();
    if (req.url === "/trailers") return socket.end("0\r\nX-Check: ok\r\n\r\n");
    socket.write("0\r\n\r");
    setTimeout(() => socket.end("\n"), 20);
  }));
  routeGoogleTo(t, upstream);
  const send = webFetch();
  for (const path of ["split", "trailers", "missing"]) {
    peerClosed = deferred();
    const response = await send("https://fixture.invalid/" + path, { method: "GET" });
    // The downstream reader can still have decoded bytes to consume when the peer disconnects.
    await peerClosed.promise;
    if (path === "missing") {
      await assert.rejects(response.text(), error => error.bodyReadFailure?.httpComplete === false);
    } else {
      assert.equal(await response.text(), frames);
    }
  }
});

async function tavern(t, handler) {
  const server = await listen(t, http.createServer(async (req, res) => {
    const chunks = []; for await (const chunk of req) chunks.push(chunk);
    req.body = JSON.parse(Buffer.concat(chunks).toString()); req.user = { directories: {} };
    res.status = value => { res.statusCode = value; return res; };
    res.json = value => res.end(JSON.stringify(value));
    await handler(req, res);
  }));
  return (extra, signal) => localFetch(`http://127.0.0.1:${server.address().port}`, { method: "POST", body: JSON.stringify({ ...body, ...extra }), signal });
}

test("a complete HTTP response with truncated gzip preserves Z_BUF_ERROR in the plugin diagnostic", { timeout: 5000 }, async t => {
  const upstream = await listen(t, http.createServer((_req, res) => {
    const compressed = gzipSync("truncated reply").subarray(0, -8);
    res.writeHead(200, { "content-encoding": "gzip", "content-length": compressed.length, "content-type": "text/event-stream" });
    res.end(compressed);
  }));
  routeGoogleTo(t, upstream);
  const post = await tavern(t, createGenerateHandler(adapters("fixture")));
  const reply = await post({ vertexai_auth_mode: "express" });
  assert.equal(reply.status, 502);
  const { error } = await reply.json();
  assert.equal(error.code, "vertex_upstream_body_interrupted");
  assert.equal(error.diagnostic.upstreamBody.httpComplete, true);
  assert.deepEqual(error.diagnostic.network, ["Z_BUF_ERROR"]);
});

test("the generation deadline ends a stalled unary long-decode response", { timeout: 5000 }, async t => {
  let upstreamUrl;
  let upstreamBody;
  const post = await tavern(t, createGenerateHandler(adapters("fixture"), {
    timeoutMs: 80,
    fetchImpl: async url => {
      upstreamUrl = url;
      return new Response(new ReadableStream({ start(controller) { upstreamBody = controller; } }));
    },
  }));
  t.after(() => upstreamBody?.close());
  const reply = await post({ model: "gemini-4-argon", vertexai_auth_mode: "express", vertexai_express_project_id: "example-project",
    stream: false, vertex_anti_truncation: "buffered", max_tokens: 100000, vertex_long_decode: true }, AbortSignal.timeout(2000));
  assert.match(upstreamUrl, /\/v1beta1\/.*:generateContent$/);
  assert.equal(reply.status, 504);
  assert.equal((await reply.json()).error.code, "vertex_timeout");
});

test("the token exchange and the streamed Vertex reply take SillyTavern's request proxy, and cancelling stops Google's reply", { timeout: 10000 }, async t => {
  t.mock.method(globalThis, "fetch", () => assert.fail("Node's built-in fetch ignores SillyTavern's request proxy"));
  const seen = [], replies = [];
  const google = await listen(t, http.createServer(async (request, response) => {
    const chunks = []; for await (const chunk of request) chunks.push(chunk);
    const sent = Buffer.concat(chunks).toString();
    seen.push({ host: request.headers.host, url: request.url, authorization: request.headers.authorization });
    if (request.headers.host === "oauth2.googleapis.com") {
      seen.at(-1).grant = new URLSearchParams(sent).get("grant_type");
      return response.end(JSON.stringify({ access_token: "synthetic-token", expires_in: 3600 }));
    }
    const reply = { release: deferred(), closed: deferred() };
    replies.push(reply);
    response.on("close", () => reply.closed.resolve(response.writableFinished));
    response.writeHead(200, { "content-type": "text/event-stream" });
    response.write(nativeCall({ name: JSON.parse(sent).tools[0].functionDeclarations[0].name, willContinue: true }) + piece("首段", true));
    await reply.release.promise;
    response.end(piece("尾段", false) + sseData({ candidates: [{ finishReason: "STOP" }], usageMetadata: { totalTokenCount: 15 } }));
  }));
  // SillyTavern's requestProxy replaces https.globalAgent with a proxy agent. This one sends every
  // connection to a local relay in front of the fake Google, in plain text so no certificate is needed.
  const relayed = [];
  const relay = net.createServer(socket => {
    relayed.push(socket);
    const upstream = net.connect(google.address().port, "127.0.0.1");
    socket.pipe(upstream).pipe(socket);
    for (const [from, to] of [[socket, upstream], [upstream, socket]]) from.on("error", () => {}).on("close", () => to.destroy());
  });
  relay.listen(0, "127.0.0.1"); await once(relay, "listening");
  const globalAgent = https.globalAgent;
  https.globalAgent = new class extends https.Agent { createConnection() { return net.connect(relay.address().port, "127.0.0.1"); } }();
  t.after(() => { https.globalAgent = globalAgent; for (const socket of relayed) socket.destroy(); relay.close(); });

  const post = await tavern(t, createGenerateHandler(adapters(serviceAccount())));
  const response = await post({});
  assert.equal(response.status, 200);
  const reader = response.body.getReader();
  let text = await read(reader, text => contents(text).includes("首段"));
  assert.ok(!text.includes("[DONE]"), "the first piece arrives while Google is still sending");
  replies[0].release.resolve();
  text = await read(reader, undefined, text);
  assert.equal(contents(text), "首段尾段");
  assert.ok(text.endsWith("data: [DONE]\n\n"));
  assert.deepEqual(seen, [
    { host: "oauth2.googleapis.com", url: "/token", authorization: undefined, grant: "urn:ietf:params:oauth:grant-type:jwt-bearer" },
    { host: "aiplatform.googleapis.com", url: "/v1/projects/example-project/locations/global/publishers/google/models/gemini-3-flash-preview:streamGenerateContent?alt=sse",
      authorization: "Bearer synthetic-token" },
  ]);

  // Stop, as the user would mid-reply: the cached token is reused and Google's connection closes.
  const cancel = new AbortController();
  await read((await post({}, cancel.signal)).body.getReader(), text => contents(text).includes("首段"));
  cancel.abort();
  assert.equal(await replies[1].closed.promise, false, "Google's reply was still open when its connection closed");
  assert.equal(seen.length, 3);
  assert.equal(relayed.length, 3, "every request went through the replaced global agent");
});

test("a token exchange that gets no reply points to the network or proxy, not the saved credentials", async t => {
  t.mock.method(globalThis, "fetch", () => assert.fail("Node's built-in fetch ignores SillyTavern's request proxy"));
  const answers = {
    unreachable: () => { throw new TypeError("fetch failed", { cause: new Error("connect ECONNREFUSED 127.0.0.1:7890") }); },
    rejected: () => new Response("secret-detail", { status: 401 }),
  };
  for (const [kind, answer] of Object.entries(answers)) {
    let inference = 0;
    const post = await tavern(t, createGenerateHandler(adapters(serviceAccount()), { fetchImpl: async url => {
      if (url === "https://oauth2.googleapis.com/token") return answer();
      inference++;
    } }));
    const response = await post({});
    const { error } = await response.json();
    assert.equal(response.status, 502);
    assert.equal(error.code, kind === "unreachable" ? "vertex_authentication_unreachable" : "vertex_authentication_failed");
    assert.match(error.message, kind === "unreachable" ? /^无法连接 Google.*requestProxy/ : /^Vertex 鉴权失败，请检查已保存的凭据。/);
    if (kind === "unreachable") assert.match(error.message, /ECONNREFUSED/);
    else assert.equal(error.diagnostic.oauthStatus, 401);
    assert.doesNotMatch(JSON.stringify(error), /127\.0\.0\.1|:7890|secret-detail/);
    assert.equal(inference, 0);
  }
  // The token exchange's own time limit ends it the same way.
  await assert.rejects(vertexAccessToken(serviceAccount(), 20, (url, { signal }) =>
    new Promise((resolve, reject) => signal.addEventListener("abort", () => reject(signal.reason)))), { unreachable: true });
});

test("configuration, token exchange and Vertex HTTP errors identify the failing stage using the real plugin handler", async t => {
  const cases = [
    ["missing service account", "", {}, null, "configuration", /没有服务账号/],
    ["malformed account", "{", {}, null, "configuration", /服务账号 JSON 解析失败/],
    ["empty Express key", "", {vertexai_auth_mode:"express"}, null, "configuration", /没有 API Key/],
    ["OAuth grant", serviceAccount(), {}, { error:"invalid_grant", error_description:"PRIVATE-AUTH" }, "authentication", /Google 拒绝了服务账号签发的凭据/],
    ["OAuth client", serviceAccount(), {}, { error:"invalid_client", error_description:"PRIVATE-AUTH" }, "authentication", /Google 拒绝了客户端身份/],
    ["Vertex rejected inference", serviceAccount(), {}, { error:{ code:403, status:"PERMISSION_DENIED", message:"PRIVATE-UPSTREAM" } }, "upstream", /Vertex 拒绝了这次访问（PERMISSION_DENIED）/],
  ];
  for (const [name, secret, extra, failure, stage, expected] of cases) await t.test(name, async t => {
    const calls = [];
    const post = await tavern(t, createGenerateHandler(adapters(secret), { fetchImpl: async url => {
      calls.push(url);
      assert.ok(failure, "configuration errors must not send a request");
      if (stage === "upstream" && url.endsWith("/token")) return Response.json({ access_token:"fixture", expires_in:3600 });
      return Response.json(failure, { status: stage === "upstream" ? 403 : 400 });
    } }));
    const reply = await post(extra), { error } = await reply.json(), server = error.diagnostic;
    assert.equal(server.stage, stage);
    const report = formatDiagnostic({ id:server.id, at:server.at, route:"plugin", state:"error", server });
    assert.match(report, expected);
    if (stage !== "upstream") assert.match(error.message, expected);
    if (stage === "authentication") assert.match(report, new RegExp("OAuth 原因=" + failure.error));
    assert.doesNotMatch(report, /PRIVATE-|private_key":/);
    assert.equal(calls.length, stage === "upstream" ? 2 : stage === "authentication" ? 1 : 0);
  });
});
