import { displayEncodingChoice, ENCODING_FORMATS, encodingHistory, recordEncodingChoice } from "./optimized-input.js";
import { chatFloorFormat, installChatFloorInput } from "./chat-floor-input.js";
import { presetFormat } from "./preset-input.js";
import { PLUGIN_ID, PLUGIN_PATH, PLUGIN_VERSION, MODES, compareVersions, createFetchInterceptor, hasPayGo, latestUserInput } from "./shared.js";
import { normalizeStopUsageWait, DEFAULT_STOP_TAG, DEFAULT_STOP_COUNT, validateTagStopRule } from "../../src/tag-stop-rule.mjs";
import { validateTransportToolName } from "../../src/transport-tool-name.mjs";
import { inputEncodingMode } from "../../src/optimized-input.mjs";
import { installMeowStreamPreview } from "./meow-stream-preview.js";
import { addRegionSuggestions, createRegionEditor } from "../../public/region-editor.js";
import { supportedVertexLocations } from "../../src/vertex-locations.mjs";
import { createDiagnostics } from "./diagnostics-ui.js";
import { observeDelivery } from "./diagnostic-stream.js";
import { backendFinding, probeBackend } from "./backend-status.js";

// TauriTavern has no Node server to host the plugin, so the extension shapes the
// request and restores the reply itself. Rendering text as images needs the server.
const tauri = window.__TAURITAVERN__ ? await import("../../src/tauritavern.mjs") : null;
const direct = tauri && { prepare: tauri.prepareTauriTavernRequest, restore: tauri.restoreTauriTavernResponse, sendRegions: tauri.sendTauriRegions };
const context = SillyTavern.getContext();
const chatFloorBridge = globalThis[Symbol.for("vertex.chatFloorInput.v1")];
let floorReceipt;
function renderEncodingHistory() {
  const list = document.getElementById("vertex_encoding_history");
  if (!list) return;
  const entries = encodingHistory(context.accountStorage);
  list.parentElement.hidden = !entries.length;
  list.replaceChildren(...entries.map(entry => {
    const item = document.createElement("li");
    item.textContent = displayEncodingChoice(entry);
    return item;
  }));
}
function onEncodingChoice(format, scope) {
  const id = recordEncodingChoice(context.accountStorage, format, scope);
  renderEncodingHistory();
  return id;
}
installChatFloorInput(chatFloorBridge, { settings, onEncodingChoice, context: () => SillyTavern.getContext(), report: result => {
  if (floorReceipt) floorReceipt.textContent = result.error ? (errors[result.error] || result.error)
    : result.excludePreset ? `本次转码 ${result.matchedMessages} 条；整条保留的预设 ${result.excluded} 条，混排 ${result.mixed} 条。${result.unknown ? " 另有 " + result.unknown + " 条来源不明，已保留原文。" : ""}`
    : `本次识别 ${result.selected} 条聊天消息，已转码 ${result.matchedMessages} 条；数据库 ${result.databaseParts || 0} 段。${result.format ? " 格式：" + result.format : ""}`;
} });
let diagnostics;
const meowStreams = installMeowStreamPreview(() => SillyTavern.getContext());
const events = context.eventTypes ?? context.event_types;
const labels = { off: "关闭（普通 Vertex）", buffered: "非流式抗截断", streaming: "流式抗截断" };
const reasons = { "existing-tools": "旧版 functions 工具", "tool-choice": "请求指定必须调用工具", "tool-schema": "工具定义无法转为 Vertex 原生格式",
  "target-tool-missing": "本次请求未声明指定的正文工具", "target-tool-schema": "请检查工具声明是否唯一，以及单个必填字符串参数或 soliumbra_reply 栏目是否符合预设格式",
  "target-tool-choice": "本次请求禁用了工具或指定了其他工具",
  "server-tools": "服务端插件较旧，不支持工具调用；更新服务端插件后重启酒馆",
  "structured-output": "结构化输出", "multiple-candidates": "多个候选回复",
  "tool-history": "旧版 function 工具历史", "web-search": "联网搜索", "image-generation": "图片生成", "reverse-proxy": "反向代理",
  model: "此模型不适用", "too-large": "请求超过 8 MiB", "additional-parameters": "Vertex 附加参数不是 JSON 对象，无法合并" };
const errors = { unicode_floor_required: "找不到真实用户楼层，也没有聊天变量“我的行动”，已停止发送。请先输入消息，或关闭 Unicode 转码。",
  input_tokenizer_unavailable: "无法获取 Gemma 分词计数。请重试，或手动选择转码格式。",
  unicode_input_too_large: "转码后的请求超过大小限制，已停止发送。请缩短输入或关闭 Unicode 转码。",
  plugin_not_ready: "本次请求未通过服务端插件检查。",
  paygo_image_backend_required: "PayGo 图片转码需要配套的新版抗截断服务端插件。请更新后重启酒馆。",
  paygo_long_decode_unsupported: "当前 PayGo 后端不支持 Gemini 4 分段续写。请降低最大回复长度，或关闭 long decode 后使用单次上限。",
  natural_stop_usage_not_supported: "当前服务端插件不支持等待 Google 自然结束。请更新服务端并重启酒馆，或选择其他截停等待方式。",
  tag_stop_not_supported: "服务端插件不支持自定义标签截停。请更新服务端插件并重启酒馆，或关闭此开关。",
  meow_compat_not_supported: "服务端不支持小猫兼容模式。请更新服务端插件并重启酒馆。",
  region_routing_not_supported: "本次区域路由未通过服务端插件检查。",
  transport_tool_name_not_supported: "服务端插件不支持复用预设正文工具。请更新服务端并重启酒馆。",
  invalid_tag_stop: "截停标签名须为 1–64 位字母、数字、下划线、点、冒号或连字符，以字母或下划线开头；次数须为正整数。",
  image_input_requires_supported_request: "图片输入不支持此请求，已停止发送，未改用明文。请去掉不支持的内容或换用支持的模型，或关闭图片输入。",
  image_input_unsupported_characters: "图片转码遇到无法绘制的字符。请替换提示位置的字符，或改用“图片·当前轮”。",
  image_input_too_large: "转成图片后超过大小或页数限制，已停止发送。请缩短对话，或改用“图片·当前轮”。",
  image_renderer_unavailable: "服务端图片渲染组件不可用。请在服务端插件目录运行 npm ci --ignore-scripts 后重启酒馆。",
  image_render_failed: "服务端图片渲染失败，已停止发送，未改用明文。",
  request_too_large: "请求超过 8 MiB，插件已拒绝发送。请减少附件或聊天历史。",
  gemini4_long_decode_required: "服务端插件较旧，输出上限超过 Gemini 4 Argon 单次上限时会拒绝发送。请更新服务端插件后重启酒馆；或在预设里把最大回复长度降到 32,768（非流式）／65,536（流式）以内。" };
const updateServer = "用安装包装的，下载新版安装包再运行一次；用 Git 装的，在服务端插件目录运行 git pull --ff-only 和 npm ci --ignore-scripts。之后重启酒馆并重新检查。";
let status, backendWarning;
let backendCheckSeq = 0;
function settings() {
  const store = SillyTavern.getContext().extensionSettings;
  // Existing profiles without a saved switch used the old enabled default.
  store[PLUGIN_ID] ??= { mode: "off", unicodeInput: false, tucaoStop: false };
  return store[PLUGIN_ID];
}
function mode() { return MODES.includes(settings().mode) ? settings().mode : "off"; }
function saveSettings(changes) {
  Object.assign(settings(), changes);
  context.saveSettingsDebounced();
  showStatus();
}
function showStatus(text = "") {
  if (!status) return;
  if (!text && backendWarning) text = backendWarning;
  status.textContent = text;
  status.hidden = !text;
  diagnostics?.statusChanged(text);
}
function updateStatus(result) {
  if (!result.error && !result.bypass && !result.payGo && !direct) backendWarning = "";
  const regions = result.regions ? "区域 · " + result.regions.split(",").map(pair => pair.replace("=", " HTTP ")).join(" → ") : "";
  if (result.error) {
    if (result.message && result.message !== result.error) return showStatus([result.message, regions].filter(Boolean).join(" "));
    const code = result.status ? `${result.error}，HTTP ${result.status}` : result.error;
    const cause = result.bypass ? `原因：${reasons[result.bypass] ?? result.bypass}。` : "";
    const where = result.character && result.param ? ` ${result.character}，位置 ${result.param}。` : "";
      return showStatus([(errors[result.error] || `请求失败（${code}）。`) + where + cause, regions].filter(Boolean).join(" "));
  }
  const unicode = result.unicode ? { encoded: result.unicode.method === "all-context" ? `已对全部上下文中的 ${result.unicode.matchedMessages} 条消息转码。` : result.unicode.method === "recent-floors" ? `已在所选楼层范围内对 ${result.unicode.matchedMessages} 条请求消息转码。` : "已对当前用户输入的匹配文本转码。", "floor-not-found": "请求中没有找到所选楼层的原文，按原文发送。", "no-encodable-text": "所选范围没有需要转码的字符。" }[result.unicode.reason] || "" : "";
  const format = ENCODING_FORMATS[result.unicode?.format];
  const basis = { gemma: "酒馆 Gemma 分词估算", manual: "手动选择", "body-limit": "仅一种格式适用" }[result.unicode?.selection];
  const optimized = format ? format + "（" + basis + "）。" : "";
  const noText = result.image?.mode === "current-turn"
    ? "图片·当前轮：最后一条 AI 消息之后没有可转换的文本（如点击“继续”或以 AI 消息结尾的预填充），本次按原文发送。"
    : "图片·全部会话：没有可转换的文本，本次按原文发送。";
  const image = result.image ? { encoded: `已将文本转为图片发送${result.image.pages ? `（${result.image.pages} 页）` : ""}。`,
    "no-text": noText }[result.image.reason] || "" : "";
  const delivery = result.image && { "native-streaming": "正文按流式接收。", "paygo-streaming": "正文经 PayGo 流式接收。", buffered: "正文整段返回。" }[result.image.transport];
  const bypass = result.bypass && result.bypass !== "disabled" ? `本次跳过抗截断。${reasons[result.bypass] ?? result.bypass}。` : "";
  const continuation = result.continuation ? "本次“继续”已请求仅生成新增续文，由酒馆追加到原消息。" : "";
  const limit = result.outputLimit, tokens = value => value.toLocaleString("en-US");
  const output = !limit ? "" : limit.longDecode
    ? `本次输出上限 ${tokens(limit.applied)} token（含思考）超过单次上限，写满后自动续写。`
    : `本次输出上限按单次上限 ${tokens(limit.applied)} token（含思考）发送，预设未改动；写满会停止并标记为长度截断。`;
  const builtin = result.builtinForMeow && "本次请求没有预设工具声明，已使用内置正文工具 router_emit 抗截断。";
  showStatus([result.payGo && "本次通过 Vertex PayGo 发送。", builtin, unicode, optimized, image, delivery, bypass, continuation, output, regions].filter(Boolean).join(" "));
}

async function checkBackend(silent = false) {
  const seq = ++backendCheckSeq;
  if (!silent) showStatus("正在检查服务端插件…");
  const info = await probeBackend(() => context.getRequestHeaders(), !silent || mode() !== "off");
  if (seq !== backendCheckSeq) return;
  const version = info.version, backendReady = info.result === "ok";
  backendWarning = backendReady ? "" : backendFinding(info);
  const difference = backendReady ? compareVersions(version, PLUGIN_VERSION) : 0;
  showStatus(silent || !backendReady ? "" : difference < 0 ? `服务端插件已就绪（${version}），可以使用；它比扩展 ${PLUGIN_VERSION} 旧，建议更新：${updateServer}`
    : difference > 0 ? `服务端插件已就绪（${version}），可以使用；扩展 ${PLUGIN_VERSION} 比它旧，建议在扩展管理器里更新本扩展。`
    : `服务端插件已就绪（${version}）。`);
  if (backendReady || !silent || mode() !== "off") await diagnostics.connectionChecked(info, !silent);
}

function mountInputEncoding(panel, saved) {
  const method = panel.querySelector("#vertex_input_encoding");
  const scope = panel.querySelector("#vertex_encoding_scope");
  const summary = panel.querySelector("#vertex_encoding_summary");
  if (!direct) method.add(new Option("文字转图", "image"));
  const unicode = saved.unicodeInput;
  const encoded = inputEncodingMode(unicode);
  const chatFormat = chatFloorFormat(unicode);
  if (chatFloorBridge) scope.add(new Option(chatFloorBridge.databaseVersion === 1 ? "全部聊天楼层（含当前输入及数据库）" : "全部聊天楼层（含当前输入）", "chat"));
  const presetSupported = chatFloorBridge?.presetVersion === 1;
  const excludeFormat = presetSupported && presetFormat(unicode);
  if (presetSupported) scope.add(new Option("全部上下文（排除预设）", "except-preset"));
  if (excludeFormat) method.value = excludeFormat;
  else if (chatFloorBridge && chatFormat) method.value = chatFormat;
  else if (encoded) method.value = encoded[1];
  else if (unicode === true || unicode === "all" || unicode === "recent") method.value = "unicode";
  else if (!direct && ["current-turn", "all"].includes(saved.imageInput)) method.value = "image";
  scope.value = (method.value === "image" ? saved.imageInput === "all" : unicode === "all" || encoded?.[2] === "all") ? "all" : "current";

  if (unicode === "recent" || encoded?.[2] === "recent") scope.value = "recent";
  if (chatFloorBridge && chatFormat) scope.value = "chat";
  if (excludeFormat) scope.value = "except-preset";
  floorReceipt = panel.querySelector("#vertex_chat_floor_receipt");
  if (excludeFormat) floorReceipt.textContent = "下次发送后显示预设排除结果。";

  function render() {
    const image = method.value === "image";
    scope.options[2].hidden = image;
    if (chatFloorBridge) scope.querySelector('[value="chat"]').hidden = image;
    if (presetSupported) scope.querySelector('[value="except-preset"]').hidden = image;
    floorReceipt.hidden = method.value === "off" || image || !["chat", "except-preset"].includes(scope.value);
    scope.options[0].text = image ? "当前轮" : "当前输入";
    scope.options[1].text = image ? "全部会话" : "全部上下文";
    scope.parentElement.hidden = method.value === "off";
    summary.textContent = method.selectedOptions[0].text + (method.value === "off" ? "" : " · " + scope.selectedOptions[0].text);
  }
  function change() {
    if (method.value === "image" && ["recent", "chat", "except-preset"].includes(scope.value)) scope.value = "current";
    const recent = scope.value === "recent";
    const all = scope.value === "all";
    const unicodeInput = ["chat", "except-preset"].includes(scope.value) && method.value !== "off" ? method.value + "-" + scope.value
      : method.value === "unicode" ? (recent ? "recent" : all ? "all" : true)
      : inputEncodingMode(method.value) ? method.value + (recent ? "-recent" : all ? "-all" : "") : false;
    const imageInput = method.value === "image" ? (all ? "all" : "current-turn") : "off";
    saveSettings({ unicodeInput, imageInput });
    floorReceipt.textContent = "下次发送后显示此范围的转码结果。";
    render();
  }
  method.addEventListener("change", change);
  scope.addEventListener("change", change);
  render();
}

function mountTransportOptions(panel, select, saved) {
  const options = panel.querySelector("#vertex_transport_options");
  const summary = panel.querySelector("#vertex_transport_summary");
  const stop = panel.querySelector("#vertex_tag_stop");
  const fields = panel.querySelector("#vertex_tag_fields");
  const tag = panel.querySelector("#vertex_stop_tag");
  const exempt = panel.querySelector("#vertex_stop_exempt_tag");
  const count = panel.querySelector("#vertex_stop_count");
  const wait = panel.querySelector("#vertex_wait_for_stop_usage");
  const tool = panel.querySelector("#vertex_transport_tool_name");
  const meow = panel.querySelector("#vertex_meow_compat");
  meow.checked = saved.meowCompat === true;
  const hostStream = document.getElementById("stream_toggle");
  stop.checked = saved.tucaoStop ?? true;
  tag.value = saved.stopTag ?? DEFAULT_STOP_TAG;
  exempt.value = saved.stopExemptTag ?? "";
  count.value = saved.stopCount ?? DEFAULT_STOP_COUNT;
  wait.value = String(normalizeStopUsageWait(saved.waitForStopUsage));
  tool.value = saved.transportToolName ?? "";

  function render() {
    tool.disabled = meow.checked;
    options.hidden = select.value === "off";
    fields.hidden = !stop.checked;
    // TT always reads SSE. PayGo can also buffer a streamed host reply.
    const streaming = hostStream?.checked ?? context.chatCompletionSettings?.stream_openai;
    wait.parentElement.hidden = !(direct || (streaming && (select.value === "streaming" || payGoInstalled)));
    summary.textContent = stop.checked ? `第 ${count.value} 对 <${tag.value}> 后停止` : "标签截停已关闭";
  }
  select.addEventListener("change", () => { saveSettings({ mode: select.value }); render(); });
  meow.addEventListener("change", () => { saveSettings({ meowCompat: meow.checked }); render(); });
  stop.addEventListener("change", () => { saveSettings({ tucaoStop: stop.checked }); render(); });
  wait.addEventListener("change", () => saveSettings({ waitForStopUsage: wait.value === "natural" ? "natural" : wait.value === "true" }));
  function changeRule() {
    try {
      const rule = validateTagStopRule({ tag: tag.value.trim(), count: count.valueAsNumber, exemptTag: exempt.value.trim() });
      tag.value = rule.tag;
      exempt.value = rule.exemptTag;
      saveSettings({ stopExemptTag: rule.exemptTag, stopTag: rule.tag, stopCount: rule.count });
    } catch (error) {
      tag.value = settings().stopTag ?? DEFAULT_STOP_TAG;
      exempt.value = settings().stopExemptTag ?? "";
      count.value = settings().stopCount ?? DEFAULT_STOP_COUNT;
      showStatus(error.message + " 已恢复上次设置。");
    }
    render();
  }
  tag.addEventListener("change", changeRule);
  exempt.addEventListener("change", changeRule);
  count.addEventListener("change", changeRule);
  tool.addEventListener("change", () => {
    try {
      tool.value = validateTransportToolName(tool.value.trim());
      saveSettings({ transportToolName: tool.value });
    } catch (error) {
      tool.value = settings().transportToolName ?? "";
      showStatus(error.message + " 已恢复上次设置。");
    }
  });
  hostStream?.addEventListener("change", render);
  if (events.OAI_PRESET_CHANGED_AFTER) context.eventSource.on(events.OAI_PRESET_CHANGED_AFTER, render);
  return render;
}

function mount() {
  if (document.getElementById("vertex_anti_truncation_settings")) return;
  const parent = document.getElementById("vertexai_form");
  if (!parent) { console.warn("[Vertex 抗截断] 找不到 Vertex 连接面板。兼容目标为 SillyTavern 1.19。"); return; }
  const panel = document.createElement("div");
  panel.id = "vertex_anti_truncation_settings";
  panel.innerHTML = `
    <label for="vertex_anti_truncation_mode">抗截断传输</label>
    <select id="vertex_anti_truncation_mode" class="text_pole"></select>
    <div id="vertex_region_options"></div>
    <details>
      <summary>输入转码 <span id="vertex_encoding_summary"></span></summary>
      <div class="vertex-fields">
        <label>转码方式<select id="vertex_input_encoding" class="text_pole">
          <option value="off">关闭</option><option value="unicode">Unicode</option><option value="optimized">自动选择（基于token）</option><option value="alternate">隔字 Unicode</option><option value="table">高频字表</option><option value="gbk">GBK 十六进制</option>
        </select></label>
        <label>转码范围<select id="vertex_encoding_scope" class="text_pole">
          <option value="current">当前输入</option><option value="all">全部上下文</option>
          <option value="recent">最近两个 AI 楼层与当前输入</option>
        </select></label>
        <details hidden><summary>最近自动转码记录</summary><ol id="vertex_encoding_history"></ol></details>
        <small id="vertex_chat_floor_receipt" aria-live="polite" hidden>转码本次发送的用户和 AI 聊天楼层，以及数据库条目和召回纪要。</small>
      </div>
    </details>
    <details id="vertex_transport_options">
      <summary>传输与截停 <span id="vertex_transport_summary"></span></summary>
      <div class="vertex-fields">
        <label class="checkbox_label"><input type="checkbox" id="vertex_tag_stop"> 自定义标签截停</label>
        <div class="vertex-fields" id="vertex_tag_fields">
          <label>截停标签名（不含尖括号）<input class="text_pole" id="vertex_stop_tag" maxlength="64"></label>
          <label>豁免标签块（块内不计数）<input class="text_pole" id="vertex_stop_exempt_tag" maxlength="64" placeholder="例如 konatan_planning~，留空关闭"></label>
          <label>完整出现次数<input class="text_pole" id="vertex_stop_count" type="number" min="1" step="1"></label>
          <small>命中的结束标签会保留，之后的内容会丢弃，包括 MVU 变量更新。</small>
          <label>截停后接收用量<select class="text_pole" id="vertex_wait_for_stop_usage">
            <option value="false">立即断流</option>
            <option value="true">最多等 250 毫秒</option>
            <option value="natural">等 Google 自然结束</option>
          </select><small>命中标签后正文立即停显。等待期间 Google 生成的 token 会计入用量，点酒馆的停止按钮可提前断开。分段续写请求仍立即断流。</small></label>
        </div>
        <label class="checkbox_label"><input type="checkbox" id="vertex_meow_compat"> 小猫兼容模式（Meowssiah）</label>
        <small>自动使用小猫的回复工具。2.1.5 的标准双字段请求优先传规划；自定义栏目保留原名。</small>
        <label>预设正文工具名<input class="text_pole" id="vertex_transport_tool_name" placeholder="例如 game_content" maxlength="64" spellcheck="false" aria-describedby="vertex_tool_name_help"></label>
        <small id="vertex_tool_name_help">通用模式下填写预设的正文工具名，留空使用内置工具。关闭小猫兼容模式后恢复使用此设置。</small>
      </div>
    </details>
    <div class="vertex-connection">
      <small class="vertex-antitruncation-status" role="status" aria-live="polite" hidden></small>
      <div class="vertex-connection-actions"></div>
    </div>`;
  const select = panel.querySelector("#vertex_anti_truncation_mode");
  for (const value of MODES) select.add(new Option(labels[value], value));
  select.value = mode();
  const saved = settings();
  payGoInstalled ||= !direct && hasPayGo();
  const connection = panel.querySelector(".vertex-connection");
  const actions = connection.querySelector(".vertex-connection-actions");
  status = connection.querySelector("[role=status]");
  mountInputEncoding(panel, saved);
  const renderTransportOptions = mountTransportOptions(panel, select, saved);
  const regionPanel = panel.querySelector("#vertex_region_options");
  if (!payGoInstalled) {
    const field = id => document.getElementById(id);
    addRegionSuggestions(field("vertexai_region_suggestions"));
    const editor = createRegionEditor(regionPanel, { limit: 2, buttonClass: "menu_button",
      help: "沿用酒馆的首选区域。插件直连遇到 HTTP 429 时按顺序换区，每个备用区域最多尝试一次。",
      onChange: () => saveSettings(editor.value) });
    editor.setValue(saved);
    const render = () => {
      const model = field("model_vertexai_select")?.value ?? "";
      const region = field("vertexai_region")?.value.trim() || "us-central1";
      const reason = field("vertexai_auth_mode")?.value !== "full" || (field("vertexai_service_tier")?.value || "standard") !== "standard"
        ? "跨区域重试适用于完整服务账号和 Standard。"
        : direct && select.value === "off" ? "请先启用抗截断传输。"
        : select.value === "off" && !["all", "current-turn"].includes(settings().imageInput) ? "启用抗截断传输或图片输入后，由插件直连 Vertex。" : "";
      editor.setContext(region, supportedVertexLocations(model), reason);
    };
    for (const id of ["vertexai_region", "vertexai_auth_mode", "vertexai_service_tier", "model_vertexai_select"]) {
      field(id)?.addEventListener("input", render); field(id)?.addEventListener("change", render);
    }
    panel.addEventListener("change", render);
    if (events.OAI_PRESET_CHANGED_AFTER) context.eventSource.on(events.OAI_PRESET_CHANGED_AFTER, render);
    render();
  }
  if (direct) {
    actions.append(Object.assign(document.createElement("small"), { textContent: "TauriTavern 扩展已加载。" }));
  } else {
    if (saved.longDecode === true) {
      const legacy = document.createElement("div");
      legacy.className = "vertex-fields";
      legacy.innerHTML = `<label class="checkbox_label"><input type="checkbox" id="vertex_long_decode" checked> Argon 超长自动续写（旧设置）</label>
        <small>每段续写会重发上下文并计费。下个插件版本将移除此功能，届时请在独立网关开启。关闭并刷新后，此入口会收起。</small>`;
      const box = legacy.querySelector("input");
      box.addEventListener("change", () => saveSettings({ longDecode: box.checked }));
      connection.before(legacy);
    }
    const check = Object.assign(document.createElement("button"), { type: "button", className: "menu_button",
      textContent: "检查插件连接", title: "只检查酒馆服务端插件，不调用模型" });
    check.addEventListener("click", () => checkBackend());
    actions.append(check);
  }
  diagnostics = createDiagnostics({ context, path: PLUGIN_PATH, version: PLUGIN_VERSION, direct,
    entryPoints: [mount, createFetchInterceptor, observeDelivery, probeBackend] });
  diagnostics.mount(connection, actions);
  parent.append(panel);
  renderEncodingHistory();
  function refreshTransport() {
    regionPanel.hidden = payGoInstalled;
    renderTransportOptions();
    enableMeowTransport(payGoInstalled);
    installTransport(false)(payGoInstalled);
  }
  refreshTransport();
  if (!direct) window.addEventListener("st-vertex-paygo:ready", () => {
    payGoInstalled ||= hasPayGo();
    refreshTransport();
  }, { once: true });
  // A deferred preset regex leaves the legacy HTML comment in the live Markdown.
  // Omit that marker from the preview only; the stored floor keeps its exact text.
  const formatter = context.messageFormatter;
  formatter?.addHook((text, floor) => {
    if (!text.includes("</think_nya><!--</think>-->") || floor.isUser || floor.isSystem || floor.isReasoning) return text;
    const processor = SillyTavern.getContext().streamingProcessor;
    if (settings().meowCompat !== true || mode() !== "streaming" || !processor || processor.isFinished || processor.messageId !== floor.messageId) return text;
    return text.replace("</think_nya><!--</think>-->", "</think_nya>");
  }, { stage: formatter?.stage.AFTER_REGEX });

  if (!direct && !(payGoInstalled && (settings().imageInput || "off") === "off")) void checkBackend(true);
}

function installTransport(compat) {
  const key = Symbol.for(compat ? "vertex-anti-truncation.meow-fetch" : "vertex-anti-truncation.fetch");
  if (window[key]) return window[key];
  const previous = window.fetch.bind(window);
  let transport;
  window.fetch = (input, init) => {
    init = chatFloorBridge?.finishFetch?.(input, init, compat) ?? init;
    const meowActive = context.extensionSettings?.[PLUGIN_ID]?.meowCompat === true && mode() !== "off";
    if (!transport || meowActive !== compat) return previous(input, init);
    const processor = compat && SillyTavern.getContext().streamingProcessor;
    const result = transport(input, init);
    if (!processor || mode() !== "streaming") return result;
    return result.then(response => {
      const kind = response.headers.get("x-anti-truncation-transport");
      if (response.ok && (kind === "native-streaming" || kind === "paygo-streaming")) meowStreams.add(processor);
      return response;
    });
  };
  return window[key] = payGoInstalled => {
    transport = createFetchInterceptor(previous, { origin: location.origin, getMode: mode,
      payGoInstalled,
      getRequestHeaders: () => SillyTavern.getContext().getRequestHeaders(),
      getImageInput: () => direct ? "off" : settings().imageInput || "off",
      getRegions: model => ({ regionFallbackEnabled: settings().regionFallbackEnabled === true, fallbackLocations: settings().fallbackLocations ?? [],
        preferred: document.getElementById("model_vertexai_select")?.value === model ? document.getElementById("vertexai_region")?.value.trim() : undefined }),
      getUnicodeInput: () => settings().unicodeInput,
      getMeowCompat: () => compat,
      getTransportToolName: () => settings().transportToolName ?? "",
      getLongDecode: () => !direct && settings().longDecode === true,
      getWaitForStopUsage: () => settings().waitForStopUsage,
      getTagStop: () => settings().tucaoStop === false ? null
        : { tag: settings().stopTag ?? DEFAULT_STOP_TAG, count: settings().stopCount ?? DEFAULT_STOP_COUNT,
          ...(settings().stopExemptTag ? { exemptTag: settings().stopExemptTag } : {}) },
      getRecentAiFloors: () => SillyTavern.getContext().chat.filter(floor => floor?.is_user === false && !floor.is_system).slice(-2).map(floor => floor.mes),
      getUserFloor: () => {
        const context = SillyTavern.getContext();
        return latestUserInput(context.chat, context.chatMetadata?.variables);
      },
      onEncodingChoice, onStatus: updateStatus, startReport: diagnostics?.start, direct });
  };
}

// Preset scripts wrap fetch while ST starts. Observe their final tool declaration
// inside those wrappers; keep the general transport at its existing APP_READY position.
let payGoInstalled = !direct && hasPayGo();
const enableMeowTransport = installTransport(true);

context.eventSource.on(events.APP_READY ?? events.APP_INITIALIZED, mount);
