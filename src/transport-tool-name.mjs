export const DEFAULT_TRANSPORT_TOOL_NAME = "router_emit";
export const SOLIUMBRA_TOOL = "soliumbra_reply";

// Without the preset's final-request hook, a plain text turn still qualifies
// for the built-in tool. An explicit tool policy belongs to the caller.
export function useBuiltinForMeow({ tools, tool_choice, toolConfig }) {
  return (tools == null || (Array.isArray(tools) && !tools.length)) &&
    (tool_choice == null || tool_choice === "auto") && toolConfig == null;
}

export const soliumbraPriority = ["think_nya", "game_content", "game", "story_body", "extra", "options", "summary", "comment"];

export function soliumbraFieldOrder(properties) {
  return [...soliumbraPriority.filter(key => Object.hasOwn(properties, key)),
    ...Object.keys(properties).filter(key => !soliumbraPriority.includes(key) && key !== "nya_oath")];
}

export function soliumbraSchema(toolName, tools, meowCompat = false) {
  if (toolName !== SOLIUMBRA_TOOL) return;
  const schema = tools?.find(tool => tool.function?.name === toolName)?.function.parameters;
  if (schema?.type === "object" && schema.properties?.think_nya?.type === "string" &&
      Array.isArray(schema.required) && schema.required.includes("think_nya") &&
      (schema.required.some(key => key !== "think_nya" && key !== "nya_oath") ||
        (meowCompat && Object.hasOwn(schema.properties, "extra"))) &&
      schema.required.every(key => Object.hasOwn(schema.properties, key)) &&
      Object.values(schema.properties).every(field => field?.type === "string")) return schema;
}

// Use names accepted by both native Vertex and OpenAI-compatible transports.
export function validateTransportToolName(name) {
  if (typeof name !== "string" || (name !== "" && !/^[A-Za-z_][A-Za-z0-9_-]{0,63}$/.test(name))) {
    throw Object.assign(new Error("预设正文工具名须为 1–64 位英文字母、数字、下划线或连字符，并以字母或下划线开头。"), {
      code: "invalid_transport_tool_name", status: 400,
    });
  }
  return name;
}

export function singleTextField(toolName, tools) {
  if (!toolName) return "content";
  const matches = Array.isArray(tools) ? tools.filter(tool => tool?.function?.name === toolName) : [];
  if (matches.length !== 1 || matches[0].type !== "function") return null;
  const schema = matches[0].function.parameters;
  if (schema?.type !== "object" || !schema.properties || typeof schema.properties !== "object" || Array.isArray(schema.properties)) return null;
  const keys = Object.keys(schema.properties);
  if (keys.length !== 1) return null;
  const field = keys[0];
  if (!/^[A-Za-z_][A-Za-z0-9_-]{0,63}$/.test(field) || schema.properties[field]?.type !== "string") return null;
  if (!Array.isArray(schema.required) || schema.required.length !== 1 || schema.required[0] !== field) return null;
  return field;
}

// A preset tool is consumed as text. Only claim the one declaration the user
// selected, with the argument shape understood by both streaming decoders.
export function transportToolBypassReason({ tools, tool_choice: choice, toolConfig }, targetName = "", meowCompat = false) {
  if (targetName === "") {
    return choice == null || choice === "auto" || choice === "none" ? null : "tool-choice";
  }
  validateTransportToolName(targetName);
  if (choice === "none") return "target-tool-choice";
  if (choice != null && choice !== "auto" && choice !== "required") {
    if (choice?.type !== "function" || typeof choice.function?.name !== "string") return "tool-choice";
    if (choice.function.name !== targetName) return "target-tool-choice";
  }
  const policy = toolConfig?.functionCallingConfig;
  if (policy?.mode === "NONE") return "target-tool-choice";
  if (Array.isArray(policy?.allowedFunctionNames) && !policy.allowedFunctionNames.includes(targetName)) return "target-tool-choice";
  const matches = Array.isArray(tools) ? tools.filter(tool => tool?.function?.name === targetName) : [];
  if (!matches.length) return "target-tool-missing";
  if (matches.length === 1 && matches[0].type === "function" && soliumbraSchema(targetName, matches, meowCompat)) return null;
  if (!singleTextField(targetName, matches)) return "target-tool-schema";
  return null;
}
