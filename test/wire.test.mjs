import test from "node:test";
import assert from "node:assert/strict";
import { getEventListeners } from "node:events";
import { createSseParser, readBoundedJson, retryAfterMs } from "../src/wire.mjs";

test("Retry-After accepts seconds and HTTP dates within timer bounds", t => {
  t.mock.method(Date, "now", () => Date.UTC(2026, 0, 1));
  assert.equal(retryAfterMs("12"), 12_000);
  assert.equal(retryAfterMs("Thu, 01 Jan 2026 00:00:05 GMT"), 5000);
  assert.equal(retryAfterMs("Wed, 31 Dec 2025 23:59:59 GMT"), 0);
  assert.equal(retryAfterMs(null), 0);
  assert.equal(retryAfterMs(""), 0);
  assert.equal(retryAfterMs("invalid", 750), 750);
  assert.equal(retryAfterMs("1", 1500), 1500);
  assert.equal(retryAfterMs("2147484"), 2147483647);
});

test("bounded JSON decodes split UTF-8 and accepts the exact byte limit", async () => {
  const value = { text: "正文🙂" };
  const bytes = new TextEncoder().encode(JSON.stringify(value));
  const body = new ReadableStream({
    start(controller) {
      for (const byte of bytes) controller.enqueue(Uint8Array.of(byte));
      controller.close();
    },
  });
  assert.deepEqual(await readBoundedJson(new Response(body), bytes.length), value);
  assert.equal(body.locked, false);
});

test("bounded JSON cancels and releases the reader when the byte limit is exceeded", async () => {
  let canceled = false;
  const body = new ReadableStream({
    start(controller) { controller.enqueue(new TextEncoder().encode('"甲"')); },
    cancel() { canceled = true; throw new Error("cancel failed"); },
  });
  await assert.rejects(readBoundedJson(new Response(body), 4), {
    message: "upstream_body_limit", code: "upstream_body_limit", protocolFailure: true,
  });
  assert.equal(canceled, true);
  assert.equal(body.locked, false);

  const limitError = new Error("custom limit error");
  await assert.rejects(readBoundedJson(new Response("null"), 3, () => limitError), error => error === limitError);
});

test("bounded JSON rejects malformed, BOM-prefixed and missing bodies", async () => {
  for (const input of ["{", "\uFEFF{}", null]) {
    await assert.rejects(readBoundedJson(new Response(input), 16), {
      message: "invalid_upstream_json", code: "invalid_upstream_json", protocolFailure: true,
    });
  }
  const invalidError = new Error("custom invalid error");
  await assert.rejects(readBoundedJson(new Response(null), 16, undefined, () => invalidError), error => error === invalidError);
});

test("bounded JSON releases a stalled read even when cancellation never settles", { timeout: 1000 }, async () => {
  for (const alreadyAborted of [true, false]) {
    let cancels = 0;
    const body = new ReadableStream({ cancel() { cancels++; return new Promise(() => {}); } });
    const controller = new AbortController();
    if (alreadyAborted) controller.abort();
    const read = readBoundedJson(new Response(body), 16, undefined, undefined, controller.signal);
    controller.abort();
    await assert.rejects(read, error => error === controller.signal.reason);
    assert.equal(cancels, 1);
    assert.equal(body.locked, false);
    assert.equal(getEventListeners(controller.signal, "abort").length, 0);
  }
});

test("bounded JSON propagates a mid-read failure and releases the reader", async () => {
  const failure = new Error("connection lost");
  const body = new ReadableStream({
    start(controller) { controller.enqueue(new TextEncoder().encode('{"text":')); },
    pull(controller) { controller.error(failure); },
  });
  await assert.rejects(readBoundedJson(new Response(body), 16), error => error === failure);
  assert.equal(body.locked, false);
});

test("SSE handles every line-ending combination across arbitrary byte boundaries", () => {
  for (const first of ["\r\n", "\r", "\n"]) for (const second of ["\r\n", "\r", "\n"]) {
    // A CR immediately followed by LF is one line ending, not a blank line.
    if (first === "\r" && second === "\n") continue;
    const separator = first + second;
    const wire = new TextEncoder().encode(`data: 正文😀${separator}data: [DONE]${separator}`);
    for (let split = 0; split <= wire.length; split++) {
      const events = [];
      const parser = createSseParser(event => events.push(event.data));
      parser.push(wire.slice(0, split));
      parser.push(wire.slice(split));
      parser.finish();
      assert.deepEqual(events, ["正文😀", "[DONE]"], `${JSON.stringify(separator)}, split ${split}`);
    }
  }
});

test("SSE keeps split CRLF inside a multiline event and enforces event limits", () => {
  const events = [];
  const parser = createSseParser(event => events.push(event));
  const wire = "event: message\r\ndata: first\r\ndata: second\r\n\r\n";
  for (const byte of new TextEncoder().encode(wire)) parser.push(Uint8Array.of(byte));
  parser.finish();
  assert.equal(events.length, 1);
  assert.equal(events[0].event, "message");
  assert.equal(events[0].data, "first\nsecond");
  const limited = createSseParser(() => {}, 16);
  assert.throws(() => limited.push(new TextEncoder().encode("data: " + "x".repeat(17) + "\n\r\n")), /sse_event_limit/);
});

test("SSE distinguishes blank-line-terminated events from unterminated EOF fragments", () => {
  const events = [];
  const parser = createSseParser(({ data, terminated }) => events.push({ data, terminated }));
  parser.push(new TextEncoder().encode("data: ok\r\rdata: [DONE]\n"));
  parser.finish();
  assert.deepEqual(events, [
    { data: "ok", terminated: true },
    { data: "[DONE]", terminated: false },
  ]);
});
