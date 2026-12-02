import { vertexJsonSchema } from "../../src/vertex-schema.mjs";
import { transportToolBypassReason } from "../../src/transport-tool-name.mjs";

export const PLUGIN_ID = "vertex-anti-truncation";
export const tavernDefaultsToGlobal = model => /^gemini-4-(carbon|neon|hydrogen)$/.test(model);
export const PLUGIN_VERSION = globalThis.window?.__TAURITAVERN__ ? "0.22.0" : "0.22.1";
// The oldest server plugin that understands every request this extension may
// send (Continue arrived in 0.3.1). SillyTavern updates a Git-installed server
// plugin on start but not the extension, so a newer server is common.
export const MIN_SERVER_VERSION = "0.3.1";
// Versions change only at releases, so newer abilities are reported by name. A
// server without "client-tools" rejects client tools and tool history; those keep ST's own route.
export const TOOLS_FEATURE = "client-tools";
const TUCAO_FEATURE = "stop-after-second-tucao";
export const EXEMPT_TAG_FEATURE = "tag-stop-exempt-block";
export const TAG_STOP_FEATURE = "stop-after-tag-pairs";
export const NATURAL_STOP_USAGE_FEATURE = "tag-stop-natural-usage";
export const TRANSPORT_NAME_FEATURE = "preset-transport-tool";
export const MEOW_FEATURE = "meow-compat";
export const SOLIUMBRA_FEATURE = "soliumbra-stream";
export const REGION_FEATURE = "vertex-region-routing";
export const PLUGIN_FEATURES = [TOOLS_FEATURE, TUCAO_FEATURE, TAG_STOP_FEATURE, EXEMPT_TAG_FEATURE, NATURAL_STOP_USAGE_FEATURE, "image-input-convert", "tag-stop-usage", TRANSPORT_NAME_FEATURE, SOLIUMBRA_FEATURE, MEOW_FEATURE, REGION_FEATURE, "request-diagnostics"];
export const MODES = ["off", "buffered", "streaming"];
export const GENERATE_PATH = "/api/backends/chat-completions/generate";
export const PLUGIN_PATH = `/api/plugins/${PLUGIN_ID}`;
export const BODY_LIMIT = 8 * 1024 * 1024;

export function compareVersions(a, b) {
  const left = a.split(".").map(Number), right = b.split(".").map(Number);
  for (let index = 0; index < 3; index++) {
    if ((left[index] || 0) !== (right[index] || 0)) return (left[index] || 0) - (right[index] || 0);
  }
  return 0;
}

// ST registers its tools on every request while function calling is on, so a tool
// that native declarations cannot hold would otherwise fail every reply.
function nativeTool(tool) {
  if (tool?.type !== "function" || typeof tool.function?.name !== "string" || !tool.function.name) return false;
  try { vertexJsonSchema(tool.function.parameters ?? { type: "object", properties: {} }); return true; }
  catch { return false; }
}

// Shared by both sides: unsupported requests keep SillyTavern's original route.
export function bypassReason(body, mode, payGo = false, transportToolName = "", meowCompat = false) {
  if (mode === "off" || !MODES.includes(mode)) return "disabled";
  if (body?.chat_completion_source !== "vertexai") return "other-provider";
  if (body.reverse_proxy && !payGo) return "reverse-proxy";
  if (!/^gemini-[\w.-]+$/.test(body.model || "") || /image|embedding/i.test(body.model)) return "model";
  if (body.functions?.length || body.function_call != null) return "existing-tools";
  if (body.tools != null && (!Array.isArray(body.tools) || !body.tools.every(nativeTool))) return "tool-schema";
  if (body.json_schema || body.responseSchema || (body.responseMimeType && body.responseMimeType !== "text/plain") ||
      (body.response_format && body.response_format.type !== "text")) return "structured-output";
  if ((body.n != null && body.n !== 1) || (body.best_of != null && body.best_of !== 1)) return "multiple-candidates";
  if (body.enable_web_search) return "web-search";
  if (body.request_images) return "image-generation";
  if (Array.isArray(body.messages) && body.messages.some(message => message?.role === "function" || message?.function_call)) return "tool-history";
  return transportToolBypassReason(body, transportToolName, meowCompat);
}
