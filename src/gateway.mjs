import { prepareImageInput, imageInputLogFields } from "./image-input.mjs";
import { inputEncodingMode, prepareEncodedInput } from "./optimized-input.mjs";
import { prepareUnicodeInput, unicodeInputLogFields } from "./unicode-input.mjs";
import { guardCompletionStream, inspectCompletion, integrityLogFields } from "./completion-integrity.mjs";
import { assertStructuredOutput, structuredOutputExpectation } from "./vertex-schema.mjs";
import http from "node:http";
import packageInfo from "../package.json" with { type: "json" };
import { randomUUID, timingSafeEqual } from "node:crypto";
import { once } from "node:events";
import { prepareAntiTruncation, restoreAntiTruncationCompletion, wrapAntiTruncationStream, antiTruncationLogFields } from "./anti-truncation.mjs";
import { buildNativeTextBody, buildNativeUrl, finalStopUsage, nativeRequestBody, supportsNativeRequest, translateUsage } from "./vertex-native.mjs";
import { estimateCostUsd, usageTokens } from "./pricing.mjs";
import { wrapNativeTextStream } from "./vertex-text-stream.mjs";
import { nativeSoliumbra } from "./soliumbra.mjs";
import { translateNativeCompletion, wrapNativeStream } from "./vertex-protocol.mjs";
import { geminiModelKey, modelProfiles } from "./model-profiles.mjs";
import { DEFAULT_SETTINGS, vertexBaseUrl } from "./config.mjs";
import { requestLocations } from "./vertex-locations.mjs";
import { createRegionSender } from "./region-retry.mjs";
import { completionStream, aliasStream } from "./completion-stream.mjs";
import { convertGeminiPrefill, fetchWithGeminiRecovery, compatibilityLogFields } from "./gemini-compat.mjs";
import { capGemini4Output, isGemini4Argon, outputLimitHeaders, prepareGeminiThinkingRequest, validateGemini4Connection } from "./gemini4.mjs";
import { fetchLongDecode, longDecodeUrl } from "./vertex-long-decode.mjs";
import { documentedUnsupported, dropParams } from "./unsupported-params.mjs";
import { checkCompatibleRejection, googleErrorDetail, readBoundedJson, readUpstreamError, sseData, trafficType, upstreamErrorLogFields, upstreamMessage } from "./wire.mjs";
import { waitWithSignal } from "./abort.mjs";
import { createAccountPool } from "./account-pool.mjs";
import { createTagStop } from "./tag-stop.mjs";

let gemmaTokenizer;
async function countGemmaTokens(text) {
  gemmaTokenizer ??= import("@lenml/tokenizer-gemma").then(module => module.fromPreTrained());
  const tokenizer = await gemmaTokenizer;
  return tokenizer.encode(text, { add_special_tokens: false }).length;
}

class Problem extends Error {
  constructor(status, code) { super(code); this.status = status; this.code = code; }
}
const readErrorCodes = new Set(["ECONNRESET", "ECONNREFUSED", "ETIMEDOUT", "EPIPE", "ERR_STREAM_PREMATURE_CLOSE",
  "UND_ERR_SOCKET", "UND_ERR_BODY_TIMEOUT", "UND_ERR_HEADERS_TIMEOUT", "UND_ERR_CONNECT_TIMEOUT", "Z_BUF_ERROR", "Z_DATA_ERROR", "TimeoutError"]);
function readCauseCode(error) {
  const seen = new Set();
  for (let cause = error; cause && !seen.has(cause); cause = cause.cause) {
    if (readErrorCodes.has(cause.code)) return cause.code;
    if (cause.name === "TimeoutError") return cause.name;
    seen.add(cause);
  }
}
function authorized(request, key) {
  const actual = Buffer.from(request.headers.authorization || "");
  const expected = Buffer.from("Bearer " + key);
  return actual.length === expected.length && timingSafeEqual(actual, expected);
}
function send(response, status, body) {
  if (response.destroyed || response.writableEnded) return;
  response.writeHead(status, { "content-type": "application/json; charset=utf-8" });
  response.end(JSON.stringify(body));
}
function readRequest(request, limit, signal) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let total = 0;
    const cleanup = () => {
      request.off("data", data);
      request.off("end", end);
      request.off("error", fail);
      signal.removeEventListener("abort", abort);
    };
    const fail = error => { cleanup(); request.pause(); reject(error); };
    const abort = () => fail(signal.reason);
    // Keep reading past the limit without buffering: replying while the client is still
    // uploading resets the socket and the client never sees the 413. The deadline and
    // disconnect listeners still end an oversized upload that never finishes.
    const data = chunk => {
      total += chunk.length;
      if (total <= limit) chunks.push(chunk);
    };
    const end = () => {
      cleanup();
      if (total > limit) { reject(new Problem(413, "request_too_large")); return; }
      try { resolve(JSON.parse(Buffer.concat(chunks).toString("utf8"))); }
      catch { reject(new Problem(400, "invalid_json")); }
    };
    if (signal.aborted) { abort(); return; }
    request.on("data", data);
    request.once("end", end);
    request.once("error", fail);
    signal.addEventListener("abort", abort, { once: true });
  });
}
async function readCompletion(response, limit, native, model, transport, stop, signal) {
  const { toolName, schema } = transport;
  let fields;
  let parsed = await readBoundedJson(response, limit,
    () => new Problem(502, "upstream_body_limit"),
    () => new Problem(502, "invalid_upstream_json"), signal);
  if ((Array.isArray(parsed) ? parsed[0] : parsed)?.error) throw Object.assign(new Problem(502, "upstream_error_object"), { upstreamBody: parsed });
  if (!native) checkCompatibleRejection(parsed);
  if (native) {
    if (schema) {
      stop?.observe(parsed, true);
      fields = nativeSoliumbra(schema, stop, transport);
      fields(parsed);
    } else stop?.process(parsed);
    parsed = translateNativeCompletion(parsed, model);
  }
  if (!parsed || parsed.error || !Array.isArray(parsed.choices) || !parsed.choices.length) {
    throw new Problem(502, "invalid_upstream_completion");
  }
  // With a local stop, the synthetic arguments may intentionally end before their
  // JSON closes. Restore up to the boundary before checking the resulting reply.
  if (!stop) {
    const inspected = inspectCompletion(parsed);
    if (!inspected.valid) throw Object.assign(new Problem(502, inspected.reason), { integrity: inspected.integrity });
  }
  const bufferedUsage = parsed.usage;
  if (native && schema) parsed.router_anti_truncation = { restored: fields.hasReply() && parsed.choices[0].native_finish_reason === "STOP" };
  else parsed = restoreAntiTruncationCompletion(parsed, toolName, native ? undefined : stop, schema, transport);
  if (stop?.marker()) {
    parsed.router_stop_after = stop.marker();
    const usage = native ? finalStopUsage(stop) : bufferedUsage;
    if (usage) parsed.usage = usage;
    else delete parsed.usage;
  }
  if (stop) {
    const inspected = inspectCompletion(parsed);
    if (!inspected.valid) throw Object.assign(new Problem(502, inspected.reason), { integrity: inspected.integrity });
  }
  return parsed;
}
function validate(payload) {
  if (!payload || Array.isArray(payload) || typeof payload !== "object") throw new Problem(400, "invalid_request");
  if (!Array.isArray(payload.messages) || !payload.messages.length || payload.messages.some(message =>
    !message || typeof message !== "object" || !["system", "developer", "user", "assistant", "tool", "function"].includes(message.role))) {
    throw new Problem(400, "invalid_messages");
  }
  if (payload.stream != null && typeof payload.stream !== "boolean") throw new Problem(400, "invalid_stream");
}

// Node's built-in fetch (bundled undici) gives up after 300 s without response headers
// or between body chunks, whatever timeoutMs says. Once fetch has loaded, undici's shared
// global-dispatcher slot holds its Agent; build the same class with timeouts that follow
// the setting (the AbortSignal still bounds the call). Otherwise keep the default.
const nativeFetch = globalThis.fetch;
const upstreamAgents = new Map();
export function upstreamDispatcher(timeoutMs) {
  if (!upstreamAgents.has(timeoutMs)) {
    upstreamAgents.set(timeoutMs, nativeFetch("data:,").then(response => response.arrayBuffer()).then(() => {
      // With NODE_USE_ENV_PROXY the slot holds an EnvHttpProxyAgent, which reads the proxy
      // environment itself and passes these timeouts to its inner agents.
      const Agent = globalThis[Symbol.for("undici.globalDispatcher.1")]?.constructor;
      return ["Agent", "EnvHttpProxyAgent"].includes(Agent?.name) ? new Agent({ headersTimeout: timeoutMs, bodyTimeout: timeoutMs }) : undefined;
    }));
  }
  return upstreamAgents.get(timeoutMs);
}

// fetchImpl exists for local protocol fixtures; HTTP clients cannot choose hosts,
// credentials or the upstream model. Only the saved configuration names the upstream.
export function createGatewayServer(configSource, { fetchImpl = fetch, logger = () => {} } = {}) {
  const events = [];
  // Reapplying settings or restarting starts a fresh availability observation.
  // Temporary errors (including 403/404/429) never remove models from the list.
  const rejectedCredentials = new WeakSet();
  const pools = new WeakMap();
  const poolFor = config => {
    if (!config.accountRotation?.enabled) return null;
    if (!pools.has(config)) pools.set(config, createAccountPool(config));
    return pools.get(config);
  };
  const currentConfig = () => typeof configSource === "function" ? configSource() : configSource;
  const profiles = config => config.models || modelProfiles(null, config.antiTruncation !== false, { custom: config.authMode === "custom" });
  const availability = config => profiles(config).map(model => {
    const reason = model.enabled === false ? "disabled" : rejectedCredentials.has(config) ? "authentication_failed" : null;
    return { id: model.id, available: reason === null, reason, hidden: config.hideUnavailableModels !== false && reason !== null };
  });
  let active = 0;
  const activeRequestsMap = new Map();
  const server = http.createServer(async (request, response) => {
    // Snapshot once: saved settings apply to new requests without changing streams in flight.
    const snapshot = currentConfig();
    let config = snapshot;
    let location = config.location;
    const models = profiles(config);
    response.setHeader("cache-control", "no-store");
    response.setHeader("x-content-type-options", "nosniff");
    const requestId = randomUUID();
    response.setHeader("x-request-id", requestId);
    let pathname;
    try { pathname = new URL(request.url, "http://localhost").pathname; }
    catch { return send(response, 400, { error: { code: "invalid_path" } }); }
    if (request.method === "GET" && pathname === "/healthz") return send(response, 200, { status: "ok", version: packageInfo.version });
    if (config.gatewayKeyMode !== "none" && !authorized(request, config.gatewayKey)) return send(response, 401, { error: { code: "unauthorized" } });
    if (request.method === "GET" && pathname === "/v1/models") return send(response, 200, {
      object: "list", data: availability(config).filter(model => !model.hidden).map(model => ({ id: model.id, object: "model", owned_by: "vertex-streaming-anti-truncation" })),
    });
    if (request.method === "GET" && pathname === "/admin/events") return send(response, 200, { events: events.slice().reverse() });
    if (request.method !== "POST" || pathname !== "/v1/chat/completions") return send(response, 404, { error: { code: "not_found" } });

    const started = Date.now();
    const client = new AbortController();
    const deadline = AbortSignal.timeout(config.timeoutMs);
    active++;
    const activeEntry = { id: requestId, startedAt: started, stage: "read-request", model: null, stream: false, client, deadline };
    activeRequestsMap.set(requestId, activeEntry);
    const requestSignal = AbortSignal.any([client.signal, deadline]);
    let signal = requestSignal;
    const onClose = () => { if (!response.writableEnded) client.abort(); };
    response.once("close", onClose);
    request.once("aborted", onClose);
    let unicode = null, image = null, outputLimit = null;
    let upstreamRead, streamBytesSent = 0;
    let stream = false, audit = null, integrity = null, status = 500, code = null, route, droppedParams = [], upstreamError = null, credential = null;
    const compatibility = { prefillConverted: false, promptRetried: false };
    const promptRetryState = { used: false };
    // One 429 budget across accounts, prompt recovery and long-decode segments.
    const retryMax = request.headers["x-gateway-retry-429"] === "off" ? 0 : snapshot.rateLimitRetryMax ?? DEFAULT_SETTINGS.rateLimitRetryMax;
    const retryDelayMs = (snapshot.rateLimitRetryIntervalSeconds ?? DEFAULT_SETTINGS.rateLimitRetryIntervalSeconds) * 1000;
    const retryBudget = { remaining: retryMax }, regionAttempts = [];
    const pool = poolFor(snapshot), tried = new Set(), accountAttempts = [];
    try {
      let payload = await readRequest(request, config.bodyLimitBytes, signal);
      validate(payload);
      route = models.find(model => model.id === payload.model);
      if (!route) throw new Problem(400, "unsupported_model");
      activeEntry.model = route.id;
      stream = activeEntry.stream = payload.stream === true;
      if (route.enabled === false) throw new Problem(503, "model_disabled");
      const originalPayload = payload;
      let entry = pool?.take(tried);
      if (pool && !entry) throw new Problem(503, "accounts_unavailable");
      while (true) {
        const attemptStarted = Date.now();
        const attempt = new AbortController();
        let timedOut = false, submitted = false, continuing = false;
        const timer = pool ? setTimeout(() => { timedOut = true; attempt.abort(); }, snapshot.accountRotation.timeoutMs) : null;
        config = entry ? { ...snapshot, ...entry.connection } : snapshot;
        signal = AbortSignal.any([requestSignal, attempt.signal]);
        payload = structuredClone(originalPayload);
        try {
          validateGemini4Connection(config, route.upstreamModel);
          const custom = config.authMode === "custom";
          const locations = requestLocations(config, route.upstreamModel);
          // A custom upstream gets its own model name verbatim. Gemini-specific handling follows the
          // model that name refers to, and is skipped when none is recognizable.
          const modelKey = custom ? geminiModelKey(route.upstreamModel) : route.upstreamModel;
          // Generic OpenAI relays own their effort mapping. Retain the existing Argon relay contract.
          if (!custom || isGemini4Argon(modelKey)) payload = prepareGeminiThinkingRequest(payload, modelKey);
          try {
            activeEntry.stage = "encode-input";
            const mode = inputEncodingMode(config.unicodeInput);
            const prepared = mode ? await prepareEncodedInput(payload, mode[2] ?? true, config.bodyLimitBytes, mode[1],
              text => waitWithSignal(() => countGemmaTokens(text), signal), signal)
              : prepareUnicodeInput(payload, config.unicodeInput, config.bodyLimitBytes);
            payload = prepared.payload; unicode = prepared.metadata;
          } catch (error) {
            if (["unicode_floor_required", "unicode_ai_floors_required", "unicode_input_too_large", "input_tokenizer_unavailable"].includes(error.code)) throw new Problem(error.status, error.code);
            throw error;
          }
          response.setHeader("x-unicode-input", unicode?.reason || "disabled");
          if (unicode?.format) response.setHeader("x-input-encoding-format", unicode.format);
          const convertPrefill = () => {
            const prefill = convertGeminiPrefill(payload, modelKey, config.geminiPrefillToUser !== false);
            payload = prefill.payload; compatibility.prefillConverted = prefill.converted;
          };
          // All mode also rasterizes a trailing text prefill, so switch its role first.
          // Current-turn keeps its boundary: a trailing prefill leaves the latest user text alone.
          if (config.imageInput === "all") convertPrefill();
          try {
            activeEntry.stage = "render-image";
            if (config.unicodeInput && config.imageInput && config.imageInput !== "off") throw Object.assign(new Error(), {status:400,code:"image_input_conflict"});
            const converted = await prepareImageInput(payload, config.imageInput || "off", config.bodyLimitBytes, {signal});
            payload = converted.payload; image = converted.metadata;
          } catch (error) {
            // Input errors keep their status; anything else is a local canvas or encoder failure.
            if (Number.isInteger(error.status) && typeof error.code === "string") throw new Problem(error.status, error.code);
            throw new Problem(503, "image_render_failed");
          }
          response.setHeader("x-image-input", image?.reason || "disabled");
          if (config.imageInput !== "all") convertPrefill();
          response.setHeader("x-gemini-prefill-converted", String(compatibility.prefillConverted));
          // Google documents these fields as unsupported for this model: drop them before
          // anti-truncation, native translation and the first submission.
          const unsupported = documentedUnsupported(modelKey, payload);
          droppedParams = Object.keys(payload).filter(key => unsupported.has(key));
          payload = dropParams(payload, unsupported);
          if (droppedParams.length) response.setHeader("x-gemini-dropped-params", droppedParams.join(","));
          const transport = prepareAntiTruncation(payload, route.mode !== "normal" && config.antiTruncation !== false, route.mode === "streaming",
            { native: !custom, transportToolName: config.transportToolName, meowCompat: config.meowCompat, gatewayRequest: true });
          const stop = config.tucaoStop && transport.toolName ? createTagStop(transport.toolName, config.stopTag, config.stopCount, config.stopExemptTag, undefined, transport.textField) : null;
          const buffered = route.mode === "buffered" && Boolean(transport.toolName);
          const upstreamStream = stream && !buffered;
          if (buffered) transport.reason = "tool-transport-buffered";
          // Gemini 4 Argon: a ceiling over one request's limit is capped at it, or kept for long
          // decode on the native API. A custom upstream calls Google in ways the gateway cannot
          // see, so it gets the lowest limit, or its ceiling unchanged when long decode is on.
          if (!(custom && config.geminiLongDecode)) {
            const capped = capGemini4Output(transport.payload, modelKey, custom ? { limit: 32768 } : { stream: upstreamStream,
              longDecode: config.geminiLongDecode && (transport.nativeStreaming || config.nativeOnly || supportsNativeRequest(payload)) });
            transport.payload = capped.payload;
            outputLimit = capped.outputLimit;
          }
          const longDecode = outputLimit?.longDecode === true;
          for (const [name, value] of Object.entries(outputLimitHeaders(outputLimit))) response.setHeader(name, value);
          const native = transport.nativeStreaming || config.nativeOnly || longDecode;
          if (config.nativeOnly && !supportsNativeRequest(transport.schema ? transport.payload : payload)) throw new Problem(400, "unsupported_native_fields");
          audit = { transport: transport.reason, restored: transport.toolName ? null : false,
            finishReason: null, streamDone: stream ? false : null };
          response.setHeader("x-anti-truncation-transport", transport.reason);
          const expectation = native ? structuredOutputExpectation(payload) : null;
          const requestBody = value => {
            const body = transport.nativeStreaming ? buildNativeTextBody(value, transport)
              : native ? nativeRequestBody(value, transport) : { ...value, model: route.upstreamModel, stream: upstreamStream };
            if (!upstreamStream) delete body.stream_options;
            // Vertex's compatible stream reports usage only on request; the log's cost estimate needs it.
            else if (!native && !custom) body.stream_options = { ...body.stream_options, include_usage: true };
            return body;
          };
          // Preserve local field/schema rejection before authentication.
          const upstreamPayload = { ...transport.payload, model: route.upstreamModel, stream: upstreamStream };
          const firstBody = requestBody(upstreamPayload);
          // A failed token exchange (or its timeout, or an unusable service account) is a local
          // credential problem; cancellation still reports 499/504 below.
          submitted = true;
          activeEntry.stage = "authenticate";
          credential = await waitWithSignal(() => config.accessToken(), signal)
            .catch(() => { throw new Problem(502, "credential_error"); });
          const dispatcher = await waitWithSignal(() => upstreamDispatcher(config.timeoutMs), signal);
          signal.throwIfAborted();
          const authentication = config.authMode === "express" ? { "x-goog-api-key": credential } : { authorization: "Bearer " + credential };
          // fetch reports network failures (DNS, connection, TLS, proxy) as TypeError("fetch failed")
          // with a cause. A TypeError without one comes from building the request, where the only
          // variable header is the credential (for example a key with non-Latin-1 characters).
          // Errors while reading a body that has started keep their protocol handling.
          const sendRegion = createRegionSender({ locations, budget: retryBudget, intervalMs: retryDelayMs, signal,
            retryLast: true, canRetry: () => !response.headersSent,
            onAttempt: attempt => {
              location = attempt.location;
              if (!location || !config.projectId) return; // Custom and projectless Express have no explicit Vertex location.
              if (entry) attempt.accountId = entry.connection.id;
              regionAttempts.push(attempt);
              if (!response.headersSent) response.setHeader("x-vertex-location", location);
            } });
          const post = async body => {
            continuing = Boolean(body.continuationToken);
            const readingStream = activeEntry.stage === "stream-response";
            activeEntry.stage = "upstream-headers";
            const options = { method: "POST", redirect: "error", signal, dispatcher,
              headers: { ...authentication, ...config.tierHeaders, "content-type": "application/json", accept: upstreamStream ? "text/event-stream" : "application/json" },
              body: JSON.stringify(body) };
            const reply = await sendRegion(region => {
              const baseUrl = region === config.location ? config.baseUrl : vertexBaseUrl(config.authMode, config.projectId, region);
              const url = native ? buildNativeUrl(baseUrl, route.upstreamModel, upstreamStream) : baseUrl + "/chat/completions";
              if (longDecode) outputLimit.requests = (outputLimit.requests ?? 0) + 1;
              return fetchImpl(longDecode ? longDecodeUrl(url) : url, options).catch(error => {
                throw error instanceof TypeError ? new Problem(502, error.cause ? "upstream_unreachable" : "credential_error") : error;
              });
            }, continuing || Boolean(body.cachedContent || body.extra_body?.google?.cached_content));
            activeEntry.stage = readingStream ? "stream-response" : "upstream-body";
            return reply;
          };
          let upstream = await fetchWithGeminiRecovery(value => {
            const body = value === upstreamPayload ? firstBody : requestBody(value);
            return longDecode ? fetchLongDecode(post, body, upstreamStream, signal) : post(body);
          }, upstreamPayload, modelKey, {
            settings: config.geminiPromptRetry, state: promptRetryState, signal, bodyLimit: config.bodyLimitBytes,
            onRetry: () => { compatibility.promptRetried = true; },
          });
          response.setHeader("x-gemini-prompt-retried", String(compatibility.promptRetried));
          if (!upstream.ok) {
            if (upstream.status === 401 && !pool) rejectedCredentials.add(config);
            const retryAfter = upstream.headers.get("retry-after");
            if (retryAfter && (/^\d{1,10}$/.test(retryAfter) || Number.isFinite(Date.parse(retryAfter)))) response.setHeader("retry-after", retryAfter);
            const prompt = Boolean(upstream.routerPromptSubmissionError);
            const detail = await readUpstreamError(upstream, credential, signal);
            throw Object.assign(new Problem(upstream.status, prompt ? "prompt_submission_failed" : "upstream_http_error"), { upstreamError: detail });
          }
          status = upstream.status;
          // A complete upstream reply, restored and attributed to the selected alias.
          const readReply = async reply => {
            const completion = await readCompletion(reply, config.bodyLimitBytes, native, route.id, transport, stop, signal);
            completion.model = route.id;
            audit.trafficType = trafficType(completion.usage);
            audit.usage = completion.usage;
            if (transport.toolName) audit.restored = completion.router_anti_truncation.restored;
            audit.finishReason = completion.choices[0]?.finish_reason ?? null;
            return completion;
          };
          if (stream) {
            // Like OpenAI, the empty-choices usage chunk is sent only when the client asks for it.
            const includeUsage = payload.stream_options?.include_usage === true;
            if (buffered) {
              upstream = completionStream(await readReply(upstream), includeUsage);
            } else {
              const fields = native && transport.schema && nativeSoliumbra(transport.schema, stop, transport);
              if (native && stop) {
                const wait = !longDecode && (config.stopUsageWait === "natural" ? "natural" : config.stopUsageWait === "250ms");
                upstream = stop.stream(upstream, wait, undefined, fields);
              }
              if (transport.nativeStreaming || fields) upstream = wrapNativeTextStream(upstream, fields ? null : transport.toolName, route.upstreamModel, usage => { audit.trafficType = usage?.trafficType; audit.usage = translateUsage(usage); }, includeUsage, transport.payload.tools, undefined, stop ? undefined : fields, undefined, transport.textField);
              else if (native) upstream = wrapNativeStream(upstream, route.id, usage => { audit.trafficType = usage?.traffic_type; audit.usage = usage; }, includeUsage);
              upstream = wrapAntiTruncationStream(upstream, transport.toolName, metadata => Object.assign(audit, metadata), transport.payload.tools, native ? undefined : stop, fields?.hasReply, transport);
              upstream = aliasStream(upstream, route.id, metadata => Object.assign(audit, metadata), includeUsage, stop);
            }
            upstream = guardCompletionStream(upstream, metadata => { integrity = metadata; }, expectation, config.bodyLimitBytes);
            if (!upstream.body) throw new Problem(502, "empty_upstream_stream");
            activeEntry.stage = "stream-response";
            const reader = upstream.body.getReader();
            let received = false, streamCompleted = false;
            try {
              for (;;) {
                const { done, value: bytes } = await waitWithSignal(() => reader.read(), signal);
                if (done) break;
                if (response.destroyed) throw new Problem(499, "client_disconnected");
                if (!received) {
                  response.writeHead(status, { "content-type": "text/event-stream; charset=utf-8", "x-accel-buffering": "no" });
                  received = true;
                }
                streamBytesSent += bytes.length;
                if (!response.write(Buffer.from(bytes))) await once(response, "drain", { signal });
              }
              streamCompleted = true;
            } finally {
              if (!streamCompleted) void reader.cancel().catch(() => {});
              try { reader.releaseLock(); } catch {}
            }
            if (!received) throw new Problem(502, "empty_upstream_stream");
            if (response.destroyed) throw new Problem(499, "client_disconnected");
            response.end();
            if (buffered) audit.streamDone = true;
          } else {
            const completion = await readReply(upstream);
            const inspected = inspectCompletion(completion);
            integrity = inspected.integrity;
            if (!inspected.valid) throw new Problem(502, inspected.reason);
            for (const choice of completion.choices) {
              if (choice.finish_reason === "stop" && !choice.message.refusal && !choice.message.tool_calls?.length) {
                assertStructuredOutput(choice.message.content, expectation);
              }
            }
            send(response, status, completion);
          }
          rejectedCredentials.delete(config);
          if (pool) {
            pool.success(entry);
            accountAttempts.push({ accountId: entry.connection.id, status, latencyMs: Date.now() - attemptStarted });
          }
          break;
        } catch (failure) {
          const error = timedOut && !requestSignal.aborted ? new Problem(504, "account_timeout") : failure;
          const failureStatus = error.status || 502;
          const accountFailure = !requestSignal.aborted && (submitted || timedOut) &&
            error.code !== "prompt_submission_failed" && ([401, 403, 408, 429].includes(failureStatus) || failureStatus >= 500);
          let switchAccount = false;
          if (pool) {
            accountAttempts.push({ accountId: entry.connection.id, status: requestSignal.aborted ? (client.signal.aborted ? 499 : 504) : failureStatus,
              code: error.code || "upstream_protocol_error", latencyMs: Date.now() - attemptStarted });
            if (accountFailure) switchAccount = pool.fail(entry);
          }
          const next = switchAccount && !continuing && !response.headersSent && !response.destroyed ? pool.take(tried) : null;
          if (!next) throw error;
          entry = next;
          // Headers and inspection state describe only the attempt returned to the client.
          for (const name of response.getHeaderNames()) if (name !== "cache-control" && name !== "x-content-type-options" && name !== "x-request-id") response.removeHeader(name);
          audit = integrity = outputLimit = credential = null;
          compatibility.prefillConverted = compatibility.promptRetried = false;
        } finally {
          if (timer) clearTimeout(timer);
          // Cancel any unread response on failure/switch, including a stalled stream.
          attempt.abort();
        }
      }
    } catch (error) {
      // An unfinished upload must not hold a keep-alive connection open after
      // its deadline/body limit; close only after the error response is sent.
      if (!request.complete) response.shouldKeepAlive = false;
      status = client.signal.aborted ? 499 : deadline.aborted ? 504 : (error instanceof Problem || error.status === 400) ? error.status : 502;
      code = client.signal.aborted ? "client_disconnected" : deadline.aborted ? "upstream_timeout" :
        (error instanceof Problem || error.protocolFailure || error.status === 400) ? error.code : "upstream_protocol_error";
      if (error instanceof Problem && error.integrity) integrity = error.integrity;
      if (!client.signal.aborted && !deadline.aborted && !(error instanceof Problem) && !error.protocolFailure &&
          ["upstream-headers", "upstream-body", "stream-response"].includes(activeEntry.stage)) {
        const causeCode = readCauseCode(error);
        upstreamRead = { stage: activeEntry.stage, bytesSent: streamBytesSent, ...(causeCode ? { causeCode } : {}) };
      }
      // Google's error fields: status and reason for logs, plus the redacted message for the client.
      // Stream readers keep the raw error event in memory only; it is reduced here, with this request's credential.
      if (status !== 499 && !deadline.aborted) upstreamError = error.upstreamError ?? (error.upstreamBody ? googleErrorDetail(error.upstreamBody, credential) : null);
      integrity = { ...integrity, outcome: status === 499 ? "cancelled" :
        ["empty", "incomplete"].includes(integrity?.outcome) ? integrity.outcome : "error" };
      const detail = ["invalid_transport_tool_name", "unsupported_primary_location"].includes(code) ? error.message : code;
      const payload = { error: { code, message: upstreamMessage(upstreamError, detail), type: "gateway_error", requestId,
        ...integrityLogFields(integrity), ...(error.status === 400 && error.param ? { param: error.param } : {}),
        ...(upstreamError ? { upstreamError } : {}) } };
      if (!response.headersSent) send(response, status === 499 ? 502 : status, payload);
      else if (stream && upstreamError && !response.destroyed) response.end(sseData(payload));
      else response.destroy();
    } finally {
      active--;
      activeRequestsMap.delete(requestId);
      response.off("close", onClose);
      request.off("aborted", onClose);
      // A reply that reported usage was billed, even if it then failed a local check.
      const tokens = usageTokens(audit?.usage);
      const cost = tokens && config.authMode !== "custom" ? estimateCostUsd(route.upstreamModel, tokens,
        { trafficType: audit.trafficType, serviceTier: config.serviceTier, location }) : null;
      const event = { at: new Date().toISOString(), event: code ? "request_failed" : "request_complete", requestId,
        model: route?.id || null, upstreamModel: route?.upstreamModel || null, mode: route?.mode || null, stream, status, latencyMs: Date.now() - started,
        serviceTier: config.serviceTier || "standard",
        trafficType: ["ON_DEMAND", "ON_DEMAND_FLEX", "ON_DEMAND_PRIORITY", "PROVISIONED_THROUGHPUT"].includes(audit?.trafficType) ? audit.trafficType : null,
        ...imageInputLogFields(image), ...unicodeInputLogFields(unicode), ...antiTruncationLogFields(audit), ...integrityLogFields(integrity), ...compatibilityLogFields(compatibility),
        ...upstreamErrorLogFields(upstreamError), ...(droppedParams.length ? { droppedParams } : {}), ...(outputLimit ? { outputLimit } : {}), ...(code ? { code } : {}),
        ...(tokens ? { usage: tokens, estimatedCostUsd: cost } : {}) };
      if (pool) event.accountAttempts = accountAttempts;
      if (upstreamRead) event.upstreamRead = upstreamRead;
      if (regionAttempts.length) event.regionAttempts = regionAttempts;
      if (regionAttempts.length && config.projectId) event.location = location;
      if (retryBudget.remaining !== retryMax) event.rateLimitRetries = retryMax - retryBudget.remaining;
      events.push(event);
      if (events.length > 200) events.shift();
      logger(event);
    }
  });
  server.requestTimeout = 120000;
  server.headersTimeout = 10000;
  server.gatewayStats = () => ({ active, requests: [...activeRequestsMap.values()].map(r => ({
    id: r.id, stage: r.stage, ageMs: Date.now() - r.startedAt, model: r.model, stream: r.stream,
    clientAborted: r.client.signal.aborted, deadlineAborted: r.deadline.aborted,
  })) });
  server.modelAvailability = () => availability(currentConfig());
  server.accountStatus = () => poolFor(currentConfig())?.status() || [];
  return server;
}
