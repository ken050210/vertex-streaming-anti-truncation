import { prepareAntiTruncation } from "../../src/anti-truncation.mjs";
import { capGemini4Output } from "../../src/gemini4.mjs";
import { createTagStop } from "../../src/tag-stop.mjs";
import { nativeSoliumbra } from "../../src/soliumbra.mjs";
import { receiptFields } from "../../src/sillytavern.mjs";
import { restoreBrowserStream } from "../../src/tauritavern.mjs";
import { BODY_LIMIT, PLUGIN_PATH } from "./contract.js";
import { googleErrorDetail, upstreamMessage } from "../../src/wire.mjs";
import { CLIENT_HEADER, clientHeader, DIAGNOSTIC_HEADER } from "./diagnostic-fields.js";

// PayGo owns the request URL, single-use ticket, stream flag, service tier and
// usage observer. Shape only the submitted messages/tools and consume its reply.
export async function sendPayGoRequest({ originalFetch, input, init, body, mode, imageMode, tagStop, waitForStopUsage, longDecode,
  unicode, transportToolName, meowCompat, requireBackend, fetchGeneration, getRequestHeaders, onStatus, trace }) {
  const signal = init?.signal ?? input?.signal;
  let image;
  if (imageMode !== "off") {
    await requireBackend("image-input-convert", "paygo_image_backend_required");
    const headers = { ...getRequestHeaders(), ...(trace ? { [DIAGNOSTIC_HEADER]: trace.record.id, [CLIENT_HEADER]: clientHeader(trace.record) } : {}) };
    const converted = await originalFetch(PLUGIN_PATH + "/image-input", {
      method: "POST", headers, signal, cache: "no-store",
      body: JSON.stringify({ messages: body.messages, mode: imageMode })
    });
    if (!converted.ok) {
      const detail = (await converted.json().catch(() => null))?.error;
      if (trace && detail?.diagnostic?.id === trace.record.id) trace.record.server = detail.diagnostic;
      throw Object.assign(new Error(detail?.message || detail?.code || "image_render_failed"), {
        code: detail?.code || "image_render_failed", character: detail?.character, param: detail?.param
      });
    }
    const result = await converted.json();
    body.messages = result.messages;
    delete body.vertex_image_input;
    image = result.metadata;
  }
  const continuation = body.type === "continue";
  const capped = capGemini4Output(body, body.model, {stream: body.stream === true});
  if (longDecode && capped.outputLimit) throw new Error("paygo_long_decode_unsupported");
  const prepared = prepareAntiTruncation(capped.payload, mode !== "off", false, { continuation, transportToolName, meowCompat });
  const payload = JSON.stringify(prepared.payload);
  if (new TextEncoder().encode(payload).byteLength > BODY_LIMIT) throw new Error("request_too_large");
  signal?.throwIfAborted();
  const reply = await fetchGeneration(input, { ...init, body: payload });
  if (trace) Object.assign(trace.record, { hostStatus: reply.status, hostHeadersMs: trace.elapsed() });
  if (!reply.ok) return reply;
  const live = mode === "streaming" && body.stream === true;
  const transport = body.stream && (live || mode === "off") ? "paygo-streaming" : "buffered";
  let delivered = reply;
  if (reply.body) {
    if (body.stream && prepared.toolName) {
      delivered = await restoreBrowserStream(reply, { ...prepared, tools: prepared.payload.tools,
        model: body.model, continuation, stream: true, upstreamStream: live, tagStop, waitForStopUsage, outputLimit: capped.outputLimit }, signal);
    } else if (!body.stream) {
      const data = await reply.json();
      if (data?.error || data?.promptFeedback?.blockReason) {
        const detail = googleErrorDetail(data);
        const message = upstreamMessage(detail, data.message || "Vertex PayGo 返回了错误。");
        return Response.json({ ...data, error: { ...(typeof data.error === "object" ? data.error : {}),
          code: data.error?.code ?? "paygo_upstream_error", message } }, { status: detail?.promptBlocked ? 400 : 502 });
      }
      delivered = Response.json(prepared.toolName ? restorePayGoJson(data, prepared, tagStop) : data);
    }
  }
  onStatus(delivered.ok ? { mode, payGo: true, unicode, continuation, outputLimit:capped.outputLimit,
    ...(mode !== "off" && !prepared.toolName ? { bypass: prepared.reason } : {}),
    ...(image ? { image: { ...image, transport } } : {}) } : { error: delivered.status });
  return delivered;
}

// ST omits Google's finish reason from some non-streaming responses. Preserve
// the host envelope, usage, and signatures on real tools. Never infer a finish.
function restorePayGoJson(data, prepared, tagStop) {
  const { toolName, textField, schema, meowCompat } = prepared;
  if (data.error) return data;
  if (data.candidates?.length > 1) throw new Error("unexpected_candidates");
  const candidate = data.candidates?.[0] ?? {content:data.responseContent};
  if (!Array.isArray(candidate.content?.parts)) throw new Error("invalid_upstream_json");
  const stop = tagStop && createTagStop(toolName, tagStop.tag, tagStop.count, tagStop.exemptTag, undefined, textField);
  let restored = false;
  const frame = { candidates: [candidate], usageMetadata: data.usageMetadata };
  if (schema) {
    restored = candidate.content.parts.some(part => part.functionCall?.name === toolName);
    const otherCall = meowCompat && candidate.content.parts.some(part => part.functionCall?.name);
    if (!restored && !otherCall && !["length", "content_filter"].includes(data.choices?.[0]?.finish_reason)) throw new Error("anti_truncation_missing_reply_tool");
    stop?.observe(frame, true);
    nativeSoliumbra(schema, stop, prepared)(frame);
  }
  if (stop) {
    if (!schema) stop.process(frame, true);
    if (stop.marker()) {
      data.vertexStopAfter = stop.marker();
      const receipt = stop.receipt();
      if (!receipt.final && data.usageMetadata) {
        delete data.usageMetadata;
        delete data.usage;
      }
      const fields = receiptFields(receipt);
      if (receipt.final && data.usage) delete fields.usage; // Keep PayGo's original normalized details.
      Object.assign(data, fields);
    }
  }
  const field = textField || "content";
  const parts = candidate.content.parts.map(part => {
    if (part.functionCall?.name !== toolName) return part;
    if (restored || typeof part.functionCall.args?.[field] !== "string") throw new Error("anti_truncation_invalid_arguments");
    restored = true;
    return {text:part.functionCall.args[field]};
  });
  const content = {...candidate.content, parts};
  candidate.content = data.responseContent = content;
  const choice = data.choices?.[0];
  if (choice?.message) {
    const message = choice.message;
    message.content = parts.filter(p => !p.thought && typeof p.text === "string").map(p => p.text).join("");
    // Some hosts mirror the native call in choices. Preset helpers can consume
    // that copy a second time after the native part has become text.
    if (restored && Array.isArray(message.tool_calls)) {
      const otherCalls = message.tool_calls.filter(call => call.function?.name !== toolName);
      if (otherCalls.length) message.tool_calls = otherCalls;
      else delete message.tool_calls;
    }
    if (restored && choice.finish_reason === "tool_calls" && !message.tool_calls?.length && !parts.some(part => part.functionCall)) {
      choice.finish_reason = "stop";
    }
  }
  data.vertexAntiTruncation = {restored: restored && (!schema || !["length", "content_filter"].includes(choice?.finish_reason))};
  return data;
}
