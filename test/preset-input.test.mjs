import assert from "node:assert/strict";
import test from "node:test";
import { installChatFloorInput } from "../integrations/sillytavern/chat-floor-input.js";
import { depthPresetRanges, formattedSlot, updateMeowWorld } from "../integrations/sillytavern/preset-input.js";

test("preset ownership follows real slots through identical literals, repetitions and mixed depth", async () => {
  const slot = "甲", template = "甲{0}乙{0}甲", value = "甲甲乙甲甲";
  const host = { presetVersion: 1 }, receipts = [];
  const chat = [{ is_user: true, mes: slot }];
  installChatFloorInput(host, { settings: () => ({ unicodeInput: "unicode-except-preset" }),
    context: () => ({ chat, chatCompletionSettings: { chat_completion_source: "vertexai" } }), report: r => receipts.push(r) });
  const mixed = formattedSlot(value, slot, template, "{0}");
  const expanded = formattedSlot("乙甲", slot, "{{variable}}{0}", "{0}");
  const depth = depthPresetRanges([{ content: "   甲", presetInput: true }, { content: slot }], "   甲\n甲");
  const media = { type: "image_url", image_url: { url: "image" } };
  const body = { chat_completion_source: "vertexai", messages: [
    { role: "user", content: slot }, { role: "user", content: slot },
    { role: "system", content: value }, { role: "system", content: "乙甲" },
    { role: "system", content: "甲\n甲" }, { role: "user", content: [{ type: "text", text: slot }, media] },
    { role: "assistant", content: "甲甲乙甲" },
  ] };
  host.bind(body.messages, [{ preset: true }, { floor: 0 }, { preset: mixed },
    { preset: expanded }, { preset: depth }, {}, { preset: formattedSlot("甲甲乙甲", slot, "甲{{original}}乙{{original}}甲", "{{original}}", true) }]);
  body.messages.push({ role: "system", content: slot });
  await host.apply(body);
  const encoded = "⟦U:7532⟧";
  assert.deepEqual(body.messages.map(m => m.content), [
    slot, encoded, "甲" + encoded + "乙" + encoded + "甲", "乙" + encoded, "甲\n" + encoded,
    [{ type: "text", text: encoded }, media], encoded + "甲⟦U:4E59 7532⟧", encoded,
  ]);
  assert.equal(receipts[0].unknown, 0);
  assert.equal(receipts[0].excluded, 1);
});

test("Meow changes only whole owned entries inside recognized worldbook sections", () => {
  const prefix = "SoliUmbra World Context Registry.\n";
  const marker = "\\n【初始常驻世界书基线】：\\n";
  const end = "\\n【其他段落】：\\n";
  const registry = { content: prefix + "甲" + marker + "甲\\n\\n乙" + end + "甲" };
  const data = { activated_info: ["甲", "甲甲"], unknown_field: ["甲"] };
  assert.equal(updateMeowWorld(registry, data, [["甲", "A"], ["乙", "B"]]), true);
  assert.equal(registry.content, prefix + "甲" + marker + "A\\n\\nB" + end + "甲");
  assert.deepEqual(data, { activated_info: ["A", "甲甲"], unknown_field: ["甲"] });
  registry.content += marker + "甲" + end;
  const ambiguous = registry.content;
  assert.equal(updateMeowWorld(registry, {}, [["甲", "A"]]), false);
  assert.equal(registry.content, ambiguous);
});

function presetHost(format = "unicode") {
  const host = { presetVersion: 1 };
  installChatFloorInput(host, { settings: () => ({ unicodeInput: format + "-except-preset" }),
    context: () => ({ chat: [], getRequestHeaders: () => ({}) }), report() {} });
  return host;
}

test("reconstructed requests recover preset boundaries and encode changed, new and tool text", async () => {
  const host = presetHost();
  const original = [{ role: "system", content: "预设" }, { role: "user", content: "<3\n我走了\n<剧情>正文</剧情>" },
    { role: "assistant", content: "旧文" }, { role: "system", content: "头甲尾" }];
  host.bind(original, [{ preset: true }, {}, {}, { preset: [[0, 1], [2, 3]] }]);
  const messages = structuredClone(original).reverse();
  messages[1].content = "改写";
  messages.push({ role: "system", content: "召回" }, { role: "tool", tool_call_id: "call",
    content: '{"key":["含文","https://test/image",123456789123456789],"data":true}' });
  const body = { chat_completion_source: "vertexai", messages };
  await host.apply(body, undefined, undefined, original);
  assert.deepEqual(body.messages.map(m => m.content), ["头⟦U:7532⟧尾", "⟦U:6539 5199⟧",
    "<3\n⟦U:6211 8D70 4E86⟧\n<剧情>⟦U:6B63 6587⟧</剧情>", "预设", "⟦U:53EC 56DE⟧",
    '{"key":["⟦U:542B 6587⟧","https://test/image",123456789123456789],"data":true}']);
  assert.equal(original[2].content, "旧文");
});

test("intact JSON clones retain order and an ambiguous template doesn't block known inputs", async () => {
  const host = presetHost();
  const messages = [{ role: "user", content: "甲甲" }, { role: "user", content: "甲甲" }];
  host.bind(messages, [{ preset: true }, {}]);
  const clone = { chat_completion_source: "vertexai", messages: structuredClone(messages) };
  await host.apply(clone, undefined, undefined, messages);
  assert.deepEqual(clone.messages.map(m => m.content), ["甲甲", "⟦U:7532 7532⟧"]);
  host.bind(messages, [{ preset: formattedSlot("甲甲", "甲", "{{variable}}{0}", "{0}") }, {}]);
  const body = { chat_completion_source: "vertexai", messages };
  await host.apply(body);
  assert.deepEqual(body.messages.map(m => m.content), ["甲甲", "⟦U:7532 7532⟧"]);
});

test("Izumi edits preset text and moves an action into a rewritten assistant prompt", async () => {
  const host = { presetVersion: 1 }, reports = [];
  installChatFloorInput(host, { settings: () => ({ unicodeInput: "unicode-except-preset" }),
    context: () => ({ chat: [{ is_user: true, mes: "飞鸟" }] }), report: r => reports.push(r) });
  const messages = ["规则", "旧提示", "路由占位", "飞鸟：飞鸟"].map((content, i) =>
    ({ role: i === 1 ? "assistant" : "system", content }));
  const mark = host.presetPrompt("飞鸟：飞鸟", "飞鸟：{{lastUserMessage}}", () => "飞鸟");
  host.bind(messages, [{ preset: true }, { preset: true }, { preset: true }, { preset: mark }]);
  messages[0].content = "规\u200b则";
  messages[1].content = "<advice>飞鸟</advice>\n新提示";
  messages[2].content = "随机生成的提示";
  messages[3].content = "飞\u200b鸟：飞鸟";
  const body = { chat_completion_source: "vertexai", messages };
  await host.apply(body);
  assert.deepEqual(body.messages.map(m => m.content), ["规\u200b则", "<advice>⟦U:98DE 9E1F⟧</advice>\n新提示",
    "随机生成的提示", "飞\u200b鸟：⟦U:98DE 9E1F⟧"]);
  assert.equal(reports[0].unknown, 0);
});

test("Izumi late transfer and regenerate send the same lastUserMessage instructions", async () => {
  const host = { presetVersion: 1 }, reports = [];
  const chat = [{ is_user: false, mes: "开场" }, { is_user: true, mes: "小船" }];
  installChatFloorInput(host, { settings: () => ({ unicodeInput: "unicode-except-preset" }),
    context: () => ({ chat }), report: r => reports.push(r) });
  for (const retry of [false, true]) {
    const input = chat[1].mes;
    const messages = [{ role: "assistant", content: chat[0].mes }, { role: "user", content: input },
      { role: "system", content: "输入：" + input }, { role: "system", content: "角色：小船" }];
    host.bind(messages, [{ floor: 0 }, { floor: 1 },
      { preset: host.presetPrompt(messages[2].content, "输入：{{lastUserMessage}}", () => input) },
      { preset: host.presetPrompt(messages[3].content, "角色：{{description}}", () => "小船") }]);
    if (!retry) {
      chat[0].mes = "<advice>小船</advice>开场";
      chat[1].extra = { izumi_advice: { version: 1, text: input, assistantId: 0, replacementText: "继续" } };
      chat[1].mes = messages[1].content = "继续";
      messages[2].content = "输入：纸\u200b船";
    }
    messages[0].content = "<advice>纸船</advice>开场";
    const body = { chat_completion_source: "vertexai", messages };
    await host.apply(body);
    assert.deepEqual(body.messages.map(m => m.content), ["<advice>⟦U:7EB8 8239⟧</advice>⟦U:5F00 573A⟧",
      "继续", "输入：继续", "角色：⟦U:5C0F 8239⟧"]);
    assert.equal(reports.at(-1).unknown, 0);
  }
});

test("Izumi reconciles the actual input slot even if the same word appears in preset prose", async () => {
  const host = { presetVersion: 1 };
  const chat = [{ is_user: false, mes: "开场" }, { is_user: true, mes: "输入" }];
  installChatFloorInput(host, { settings: () => ({ unicodeInput: "unicode-except-preset" }),
    context: () => ({ chat }), report() {} });
  const messages = [{ role: "assistant", content: "开场" }, { role: "user", content: "输入" },
    { role: "system", content: "上次的用户输入：输入" }];
  host.bind(messages, [{ floor: 0 }, { floor: 1 },
    { preset: host.presetPrompt(messages[2].content, "上次的用户输入：{{lastUserMessage}}", () => "输入") }]);
  chat[1].extra = { izumi_advice: { version: 1, text: "输入", assistantId: 0, replacementText: "继续" } };
  chat[1].mes = messages[1].content = "继续";
  messages[0].content = "<advice>输入</advice>开场";
  messages[2].content = "上次的用\u200b户输入：输入";
  const body = { chat_completion_source: "vertexai", messages };
  await host.apply(body);
  assert.equal(body.messages[2].content, "上次的用\u200b户输入：继续");
  assert.match(body.messages[0].content, /<advice>⟦U:8F93 5165⟧<\/advice>/);
});

test("a retained earlier advice must not replace only the prefix of the current action", async () => {
  const host = { presetVersion: 1 };
  const chat = [{ is_user: false, mes: "<advice>看</advice>开场" }, { is_user: true, mes: "看湖面" }];
  installChatFloorInput(host, { settings: () => ({ unicodeInput: "unicode-except-preset" }),
    context: () => ({ chat }), report() {} });
  const messages = [{ role: "assistant", content: chat[0].mes }, { role: "user", content: chat[1].mes },
    { role: "system", content: "输入：看湖面。" }];
  host.bind(messages, [{ floor: 0 }, { floor: 1 },
    { preset: host.presetPrompt(messages[2].content, "输入：{{lastUserMessage}}。", () => "看湖面") }]);
  chat[1].extra = { izumi_advice: { version: 1, text: "看湖面", assistantId: 0, replacementText: "继续" } };
  chat[1].mes = messages[1].content = "继续";
  messages[0].content += "<advice>看湖面</advice>";
  const body = { chat_completion_source: "vertexai", messages };
  await host.apply(body);
  assert.equal(body.messages[2].content, "输入：继续。");
});

test("merged prompts relocate repeated player slots after unrelated template edits", async () => {
  const host = presetHost();
  const messages = [{ role: "system", content: "头甲中甲尾" }];
  host.bind(messages, [{ preset: host.presetPrompt(messages[0].content, "头{{lastUserMessage}}中{{LastUserMessage}}尾", () => "甲") }]);
  messages[0].content = "新开头甲中间甲新末尾";
  const body = { chat_completion_source: "vertexai", messages };
  await host.apply(body);
  assert.equal(body.messages[0].content, "新开头⟦U:7532⟧中间⟦U:7532⟧新末尾");
});

test("late fetch additions reuse one guide and preserve tool JSON, preset, media and arguments", async t => {
  const old = { window: globalThis.window, location: globalThis.location };
  Object.assign(globalThis, { window: { fetch }, location: { origin: "https://example.test" } });
  t.after(() => Object.assign(globalThis, old));
  for (const format of ["unicode", "table", "alternate", "gbk"]) {
    const host = presetHost(format), signal = new AbortController().signal;
    const body = { chat_completion_source: "vertexai", messages: [{ role: "system", content: "预设" },
      { role: "tool", content: '{"msg":"甲"}', tool_call_id: "call" }] };
    host.bind(body.messages, [{ preset: true }, {}]);
    await host.apply(body, signal);
    assert.doesNotMatch(JSON.parse(body.messages[1].content).msg.split("</vat-reading>").at(-1), /甲/);
    const media = { type: "image_url", image_url: { url: "https://example.test/img" } };
    body.messages.push({ role: "user", content: [{ type: "text", text: "乙" }, media] });
    body.messages[0].content += "丙";
    const url = "/api/backends/chat-completions/generate";
    const result = host.finishFetch(url, { signal, body: JSON.stringify(body) });
    const sent = JSON.parse(result.body).messages;
    assert.match(sent[0].content, /^预设/);
    assert.doesNotMatch(sent[0].content, /丙/);
    assert.doesNotMatch(sent[2].content[0].text, /乙/);
    assert.deepEqual(sent[2].content[1], media);
    assert.equal(result.body.split("<vat-reading>").length, format === "unicode" ? 1 : 2);
    assert.equal(host.finishFetch(url, result).body, result.body);
  }
});

test("Meow rebuilds player and world text after the scan without encoding its control messages", async t => {
  const old = globalThis.location;
  globalThis.location = { origin: "https://example.test" };
  t.after(() => { globalThis.location = old; });
  const host = { presetVersion: 1 }, signal = new AbortController().signal;
  installChatFloorInput(host, { settings: () => ({ unicodeInput: "unicode-except-preset" }),
    context: () => ({ chat: [{ is_user: true, mes: "甲" }] }), report() {} });
  const body = { chat_completion_source: "vertexai", messages: [{ role: "user", content: "甲" }] };
  host.bind(body.messages, [{ floor: 0 }]);
  const marker = "<<<|catgodml|setLastMessage:甲>>>";
  body.messages.push({ role: "system", content: marker });
  await host.apply(body, signal);
  assert.equal(body.messages[1].content, marker);
  const url = "/api/backends/chat-completions/generate";
  const ordinary = { signal, body: JSON.stringify(body) };
  assert.equal(host.finishFetch(url, ordinary, false), ordinary);
  assert.equal(JSON.parse(host.finishFetch(url, ordinary, true).body).messages[1].content,
    "<<<|catgodml|setLastMessage:⟦U:7532⟧>>>");
  const data = { user_input: "甲", database_state: ["乙"], activated_info: ["丙"], deep_think_required_steps: ["预设"] };
  const init = { signal, body: JSON.stringify({ tools: [{ function: { name: "soliumbra_reply" } }], messages: [
    { role: "assistant", tool_calls: [{ id: "call_sync_final", function: { name: "context" } }] },
    { role: "tool", name: "context", tool_call_id: "call_sync_final", content: JSON.stringify(data) },
  ] }) };
  const result = host.finishFetch(url, init);
  const sent = JSON.parse(JSON.parse(result.body).messages.at(-1).content);
  assert.ok(sent.user_input.endsWith("⟦U:7532⟧"));
  assert.deepEqual(sent.database_state, ["⟦U:4E59⟧"]);
  assert.deepEqual(sent.activated_info, ["⟦U:4E19⟧"]);
  assert.deepEqual(sent.deep_think_required_steps, ["预设"]);
  assert.equal(host.finishFetch(url, result), result);
});
