import { encodeUnicodeText, prepareUnicodeInput } from "../../src/unicode-input.mjs";
import { prepareOptimizedInput } from "./optimized-input.js";
import { BODY_LIMIT } from "./contract.js";
import { allowedText, depthPresetRanges, formattedSlot, presetFormat, presetPrompt, presetRanges, replaceRegistrySection, toolText, updateMeowWorld } from "./preset-input.js";

export const chatFloorFormat = mode => /^(unicode|optimized|alternate|table|gbk)-chat$/.exec(mode)?.[1];

// SillyTavern binds the actual history floor before preset and database processing.
// An object spread carries the symbol. JSON serialization never sends it upstream.
const source = Symbol("original chat floor");
const database = Symbol("database entry spans");
const generation = Symbol("activated database entries");
const native = Symbol("Tavern prompt source");
const textShape = content => typeof content === "string" ? content : JSON.stringify(content);
const visibleText = value => value?.replace(/[\u200b\u2060\ufeff]/g, "");

// A settings hook may clone messages through JSON. Recover only from this
// dispatch, never from a previous generation or a global text cache.
function recoverOrigins(messages, bound, beforeBudget) {
  // JSON clones of an intact sequence retain order, even for identical rows.
  if (bound?.length === messages.length && messages.every((m, i) => m?.[native] ? m[native] === bound[i]
    : m?.role === bound[i].role && textShape(m.content) === bound[i].content)) return bound;
  const remaining = new Set(bound);
  for (const message of messages) remaining.delete(message?.[native]);
  return messages.map(message => {
    if (!message || message[native]) return message?.[native];
    if (message[Symbol.for("acu.budgetRecall")] || (beforeBudget && !beforeBudget.has(message))) return;
    const shape = textShape(message.content);
    const candidates = [...remaining].filter(o => o.role === message.role);
    let same = candidates.filter(o => o.content === shape);
    if (!same.length && shape) {
      const text = visibleText(shape);
      same = candidates.filter(o => visibleText(o.content) === text);
    }
    if (same.some(o => JSON.stringify(o.protected || false) !== JSON.stringify(same[0].protected || false))) return { protected: "unknown" };
    const origin = same[0] ?? candidates.find(o => o.protected && o.content && shape?.includes(o.content));
    remaining.delete(origin);
    return origin;
  });
}

// Locate in the rendered string but always slice the actual outgoing text.
// Izumi inserts zero-width spaces inside both prompts and native slots.
function locateText(value, needle, prefix) {
  if (!needle) return;
  if (prefix === undefined) {
    const start = value.indexOf(needle);
    if (start >= 0) return value.indexOf(needle, start + 1) < 0 ? [start, start + needle.length] : undefined;
  }
  const visible = visibleText(value), target = visibleText(needle);
  if (!target) return;
  let at;
  if (prefix !== undefined) {
    const before = visibleText(prefix);
    if (!visible.startsWith(before + target)) return;
    at = before.length;
  } else {
    at = visible.indexOf(target);
    if (at < 0 || visible.indexOf(target, at + 1) >= 0) return;
  }
  if (visible === value) return [at, at + target.length];
  let left, pos = 0;
  for (let i = 0; i < value.length; i++) {
    if (!visibleText(value[i])) continue;
    if (pos === at) left = i;
    if (++pos === at + target.length) return [left, i + 1];
  }
}

// A preset may replace its own text entirely. That does not change its
// ownership. For merged prompts, relocate surviving slots before using offsets.
function protection(origin, content, action) {
  const mark = origin?.protected;
  if (!mark || mark === "unknown" || origin.content === textShape(content)) return mark;
  if (typeof content !== "string" || !origin.content) return mark === true ? true : "unknown";
  const start = content.indexOf(origin.content);
  if (start >= 0 && content.indexOf(origin.content, start + 1) < 0) {
    return presetRanges(origin.content, mark).map(([a, b]) => [start + a, start + b]);
  }
  if (mark === true) {
    // The player action can land in a rewritten assistant-role preset.
    if (action && origin.role === "assistant" && !origin.content.includes("<advice>")) {
      const advice = locateText(content, "<advice>" + action + "</advice>");
      if (advice) return [[0, advice[0]], [advice[1], content.length]];
    }
    return true;
  }
  // Squashed prompts may repeat the same slot. If only invisible separators
  // changed, map the existing boundaries instead of searching by slot value.
  if (visibleText(origin.content) === visibleText(content)) {
    let old = 0, next = 0;
    function remap(end) {
      while (old < end) {
        if (!visibleText(origin.content[old++])) continue;
        while (next < content.length && !visibleText(content[next])) next++;
        next++;
      }
      return next;
    }
    return mark.map(([a, b]) => [remap(a), remap(b)]);
  }
  const slots = allowedText(origin.content, mark).map(part => part.text.trim());
  if (!slots.length) return true;
  // A merged prompt can contain the same macro several times and also have
  // unrelated edits. Accept a placement only if both scan directions agree.
  let end = content.length;
  const offsets = new Array(slots.length);
  for (let i = slots.length - 1; i >= 0; i--) {
    const at = content.lastIndexOf(slots[i], end - slots[i].length);
    offsets[i] = at < 0 ? locateText(content, slots[i]) : [at, at + slots[i].length];
    if (!offsets[i] || offsets[i][1] > end) return "unknown";
    end = offsets[i][0];
  }
  const ranges = [];
  let cursor = 0;
  for (const [i, [left, right]] of offsets.entries()) {
    const first = content.indexOf(slots[i], cursor);
    if (first >= 0 && first !== left) return "unknown";
    if (cursor < left) ranges.push([cursor, left]);
    cursor = right;
  }
  if (cursor < content.length) ranges.push([cursor, content.length]);
  return ranges;
}

function replaceParts(value, ranges, encode) {
  for (let i = ranges.length - 1; i >= 0; i--) {
    const r = ranges[i], encoded = encode(r);
    if (encoded === r.text) continue;
    value = value.slice(0, r.start) + (r.length ? JSON.stringify(encoded) : encoded) + value.slice(r.start + (r.length ?? r.text.length));
  }
  return value;
}

// Fetch wrappers can append context after CHAT_COMPLETION_SETTINGS_READY.
// Reuse the selected table rather than generating a second, incompatible guide.
function finishContext(body, item) {
  const { codec, sent } = item;
  const remaining = new Map(sent);
  let changed = false;
  let guide = codec?.guide && !body.messages.some(m => JSON.stringify(m.content)?.includes("<vat-reading>")) ? codec.guide : "";
  function encode(text) {
    if (!codec) throw new Error("转码后新增了正文，但尚未选出转码格式，已停止发送。");
    const result = codec.encode(text);
    if (!result.count) return text;
    changed = true;
    const value = guide + result.text;
    guide = "";
    return value;
  }
  for (const message of body.messages) {
    const { content, role } = message;
    if (!content) continue;
    const key = JSON.stringify([role, content]);
    if (remaining.get(key)) { remaining.set(key, remaining.get(key) - 1); continue; }
    const wrapped = item.protected.find(o => o.role === role && typeof content === "string" && o.content &&
      remaining.get(JSON.stringify([role, o.content])) && content.includes(o.content));
    if (wrapped) {
      const mark = protection(wrapped, content);
      if (mark !== true) message.content = replaceParts(content, allowedText(content, mark), r => encode(r.text));
      continue;
    }
    if (role === "tool" && typeof content === "string") {
      message.content = replaceParts(content, toolText(content), r => encode(r.text));
    } else if (typeof content === "string") message.content = encode(content);
    else if (Array.isArray(content)) message.content = content.map(p => typeof p === "string" ? encode(p)
      : p?.type === "text" ? { ...p, text: encode(p.text) } : p);
  }
  return changed;
}

// Izumi may commit its Advice transfer after bind(). Only the originally bound
// chat row can confirm that its updated text belongs to this outgoing message.
function matchesStoredFloor(source, content, chat) {
  return source && (content === source.saved || (chat[source.number] === source.row && content === source.row.mes));
}

// Group rows in the same order as Tavern's before/after/depth world-info slots.
// Keeping ordinary entries in the group disambiguates even byte-identical neighbors.
function databaseGroups(owns, captureWorld) {
  const groups = new Map(), entries = new Map(), world = new Set();
  return {
    entries, world,
    collect(slot, entry, text) {
      if (captureWorld) {
        const body = text.trim(), name = entry.comment?.trim();
        if (body) world.add(name && !body.startsWith(name) && !body.startsWith("【" + name + "】") ? "【" + name + "】\n" + body : body);
      }
      if (!slot) return;
      if (!groups.has(slot)) groups.set(slot, []);
      const owned = owns?.(entry);
      groups.get(slot).unshift({ text, owned });
      if (owned) entries.set(text.trim(), entry.comment);
    },
    locate(slot, value) {
      const group = groups.get(slot);
      if (!group?.some(e => e.owned) || typeof value !== "string") return [];
      const joined = group.map(e => e.text).join("\n");
      const needle = joined.trim();
      let pos = value.indexOf(needle);
      if (!needle || pos < 0 || value.indexOf(needle, pos + 1) >= 0) return [];
      pos -= joined.length - joined.trimStart().length;
      const ranges = [];
      for (const { text, owned } of group) {
        const start = pos + text.length - text.trimStart().length;
        if (owned && text.trim()) ranges.push({ start, text: text.trim() });
        pos += text.length + 1;
      }
      return ranges;
    },
  };
}

function replaceDatabaseBlocks(value, replacements) {
  let result = "", start = 0;
  while (start < value.length) {
    const found = replacements.find(([raw]) => value.startsWith(raw, start) &&
      (start + raw.length === value.length || value.startsWith("\n\n", start + raw.length)));
    if (found) { result += found[1]; start += found[0].length; }
    const next = value.indexOf("\n\n", start);
    if (next < 0) return result + value.slice(start);
    result += value.slice(start, next + 2);
    start = next + 2;
  }
  return result;
}

// Izumi can commit the transfer after Tavern expanded lastUserMessage. Only
// reconcile a confirmed transfer, never a matching literal or another slot.
function transferredPrompt(origin, content, transfer) {
  const [slot, extra] = allowedText(origin.content, origin.protected);
  if (!slot || extra || typeof content !== "string") return;
  const { text, replacementText } = transfer;
  if (slot.text !== text && slot.text !== replacementText) return;
  if (slot.text === replacementText) return content;
  const range = locateText(content, transfer.action, origin.content.slice(0, slot.start));
  if (range) return content.slice(0, range[0]) + replacementText + content.slice(range[1]);
}

export function installChatFloorInput(bridge, { settings, context, report, onEncodingChoice }) {
  if (!bridge) return;
  const syncInputs = new WeakMap();
  const snapshots = new WeakMap();
  bridge.excludesPreset = () => bridge.presetVersion === 1 && Boolean(presetFormat(settings().unicodeInput));
  const userPrompts = new WeakSet();
  Object.assign(bridge, { presetRanges, formattedSlot, depthPresetRanges });
  bridge.presetPrompt = (value, template, resolve) => {
    const macros = [];
    const mark = presetPrompt(value, template, macro => {
      macros.push(macro);
      return resolve(macro);
    });
    if (macros.length === 1 && /^\{\{\s*lastUserMessage\s*\}\}$/i.test(macros[0]) && Array.isArray(mark)) userPrompts.add(mark);
    return mark;
  };
  bridge.enabled = () => context().chatCompletionSettings?.chat_completion_source === "vertexai" && (Boolean(chatFloorFormat(settings().unicodeInput)) || bridge.excludesPreset());
  bridge.beginDatabase = async () => {
    const owns = await globalThis.acuHistoryBudget?.databaseInputOwner?.();
    const captureWorld = bridge.excludesPreset();
    return owns || captureWorld ? databaseGroups(owns, captureWorld) : undefined;
  };
  bridge.bind = (messages, records, db) => {
    const chat = context().chat;
    const exclude = bridge.excludesPreset();
    const bound = [];
    if (exclude) snapshots.set(messages, bound);
    messages.forEach((message, index) => {
      const number = records[index]?.floor;
      if (exclude) {
        message[native] = { role: message.role, content: textShape(message.content), protected: records[index]?.preset, world: db?.world, bound };
        bound.push(message[native]);
      }
      if (db?.entries.size) message[generation] = db.entries;
      if (records[index]?.database?.length) message[database] = { content: message.content, ranges: records[index].database };
      const floor = Number.isInteger(number) && chat[number];
      if (!floor || floor.is_system || message.role !== (floor.is_user ? "user" : "assistant") || !message.content) return;
      message[source] = { number, row: floor, role: message.role, content: textShape(message.content), saved: floor.mes };
      if (exclude) message[native].floor = message[source];
    });
  };
  bridge.apply = async (body, signal, beforeBudget, originalMessages) => {
    const exclude = bridge.excludesPreset();
    const format = exclude ? presetFormat(settings().unicodeInput) : chatFloorFormat(settings().unicodeInput);
    if (body.chat_completion_source !== "vertexai" || !format) return;
    const chat = context().chat;
    const messages = [], floors = [], spans = [], outgoing = body.messages.slice();
    const dbParts = new Map();
    const bound = snapshots.get(originalMessages) ?? snapshots.get(body.messages) ?? body.messages.find(m => m?.[native])?.[native].bound;
    const playerRow = chat.findLast(floor => floor.is_user && !floor.is_system);
    const current = playerRow?.mes;
    const syncMarker = current && "<<<|catgodml|setLastMessage:" + current + ">>>";
    const meowSync = signal && syncMarker && body.messages.some(m => m.content === syncMarker);
    const origins = exclude && recoverOrigins(body.messages, bound, beforeBudget);
    const receipt = playerRow?.extra?.izumi_advice;
    let transfer;
    if (exclude && receipt?.version === 1 && Number.isInteger(receipt.assistantId) && receipt.text &&
        receipt.replacementText && current === receipt.replacementText && receipt.text !== current &&
        origins.some((o, i) => o?.floor?.row === playerRow && outgoing[i].content === current)) {
      const index = origins.findIndex(o => o?.floor?.role === "assistant" && o.floor.number === receipt.assistantId);
      const value = outgoing[index]?.content;
      if (typeof value === "string") {
        // Tail insertion can retain earlier advice. A single action may also
        // have been rewritten by Izumi's input filters.
        const actions = Array.from(visibleText(value).matchAll(/<advice>([\s\S]*?)<\/advice>/g), m => m[1]);
        const action = actions.length === 1 ? actions[0] : actions.find(t => t === visibleText(receipt.text));
        if (action) transfer = { ...receipt, action };
      }
    }
    let excluded = 0, mixed = 0, unknown = 0;
    function databasePart(text) {
      if (!dbParts.has(text)) dbParts.set(text, messages.push({ role: "system", content: text }) - 1);
      return dbParts.get(text);
    }
    body.messages.forEach((message, index) => {
      if (exclude) {
        if (!["system", "developer", "assistant", "user", "tool"].includes(message?.role) || !message.content) return;
        if (meowSync && message.content === syncMarker) return;
        const origin = origins[index], floor = origin?.floor;
        if (transfer && userPrompts.has(origin?.protected)) {
          const content = transferredPrompt(origin, message.content, transfer);
          if (content !== undefined) {
            outgoing[index] = { ...message, content };
            excluded++;
            return;
          }
        }
        const protect = protection(origin, message.content, playerRow?.extra?.izumi_advice?.text ?? current);
        if (protect === true) { excluded++; return; }
        if (protect === "unknown") { unknown++; return; }
        // Izumi records which player floor it replaced with its own continuation
        // instruction. The same sentence typed by a player has no such receipt.
        const advice = floor?.role === "user" && chat[floor.number]?.extra?.izumi_advice;
        if (advice?.version === 1 && Number.isInteger(advice.assistantId) && advice.text !== advice.replacementText &&
            message.content === advice.replacementText) { excluded++; return; }
        // Direct requests such as Tavern's connection test bypass prompt assembly.
        if (!bound && !originalMessages && !origin) { unknown++; return; }
        if (message.role === "tool" && typeof message.content === "string") {
          const parts = toolText(message.content);
          if (parts.length) spans.push({ index, ranges: parts.map(r => ({ ...r, part: databasePart(r.text) })) });
        } else if (protect?.length) {
          if (typeof message.content !== "string") { unknown++; return; }
          const parts = allowedText(message.content, protect);
          if (!parts.length) { excluded++; return; }
          mixed++;
          spans.push({ index, ranges: parts.map(r => ({ ...r, part: databasePart(r.text) })) });
        } else {
          const textMessage = message.role === "tool" ? { ...message, role: "system" } : message;
          floors.push({ index, part: messages.push(textMessage) - 1 });
        }
        return;
      }
      if (message?.[Symbol.for("acu.budgetRecall")] && typeof message.content === "string") {
        spans.push({ index, ranges: [{ start: 0, text: message.content, part: databasePart(message.content) }] });
        return;
      }
      const db = message?.[database];
      if (db && message.content === db.content) {
        spans.push({ index, ranges: db.ranges.map(r => ({ ...r, part: databasePart(r.text) })) });
        return;
      }
      const original = message?.[source];
      if (!original || original.role !== message.role) return;
      if (original.content !== textShape(message.content) && !matchesStoredFloor(original, message.content, chat)) return;
      floors.push({ index, part: messages.push(message) - 1 });
    });
    try {
      let player = -1;
      const world = new Map();
      if (signal) syncInputs.delete(signal);
      if (meowSync) {
        player = messages.findLastIndex(m => m.role === "user" && m.content === current);
        if (player < 0) player = messages.push({ role: "user", content: current }) - 1;
        for (const text of body.messages.find(m => m?.[generation])?.[generation]?.keys() || []) databasePart(text);
        if (exclude) for (const text of bound?.[0]?.world || []) world.set(text, databasePart(text));
      }
      const selected = { messages };
      let codec = format === "unicode" ? { encode: encodeUnicodeText, guide: "" } : undefined;
      const { payload, metadata } = format === "unicode" ? prepareUnicodeInput(selected, "all", BODY_LIMIT)
        : await prepareOptimizedInput(selected, "all", BODY_LIMIT, { originalFetch: window.fetch.bind(window), headers: context().getRequestHeaders(), signal, onCodec: value => codec = value }, format);
      const choice = format === "optimized" && metadata.format
        ? onEncodingChoice?.(metadata.format, exclude ? "except-preset" : "chat") : undefined;
      const guide = payload.messages.flatMap(m => Array.isArray(m.content) ? m.content.map(p => p?.text ?? p) : [m.content])
        .find(t => typeof t === "string" && t.startsWith("<vat-reading>"))?.match(/^<vat-reading>[\s\S]*?<\/vat-reading>\n/)?.[0] || "";
      const encodedPart = part => {
        const value = payload.messages[part].content;
        return guide && value.startsWith(guide) && !messages[part].content.startsWith(guide) ? value.slice(guide.length) : value;
      };
      for (const { index, part } of floors) {
        const changed = payload.messages[part];
        outgoing[index] = outgoing[index].role === "tool" ? { ...changed, role: "tool" } : changed;
      }
      for (const { index, ranges } of spans) {
        const value = replaceParts(outgoing[index].content, ranges, r => encodedPart(r.part));
        outgoing[index] = { ...outgoing[index], content: value };
      }
      if (guide && spans.length && !outgoing.some(m => typeof m.content === "string" ? m.content.includes(guide) : Array.isArray(m.content) && m.content.some(p => (p?.text ?? p)?.includes?.(guide)))) {
        const first = spans.find(s => outgoing[s.index].content !== body.messages[s.index].content);
        if (first) {
          const target = first.ranges.find(r => encodedPart(r.part) !== r.text);
          outgoing[first.index].content = replaceParts(body.messages[first.index].content, first.ranges,
            r => (r === target ? guide : "") + encodedPart(r.part));
        }
      }
      if (new TextEncoder().encode(JSON.stringify({ ...body, messages: outgoing })).byteLength > BODY_LIMIT) {
        throw Object.assign(new Error("聊天楼层转码后请求超过 8 MiB"), { code: "unicode_input_too_large" });
      }
      body.messages = outgoing;
      if (exclude && signal) {
        const sent = new Map(), protectedMessages = [];
        outgoing.forEach(({ role, content }, index) => {
          const key = JSON.stringify([role, content]);
          sent.set(key, (sent.get(key) ?? 0) + 1);
          if (origins[index]?.protected) protectedMessages.push({ role, content: textShape(content), protected: true });
        });
        syncInputs.set(signal, { codec, sent, protected: protectedMessages });
      }
      if (player >= 0) {
        const sources = outgoing.find(m => m?.[generation])?.[generation];
        const replacements = [...dbParts].map(([raw, part]) => [raw, encodedPart(part)]).filter(([a, b]) => a !== b).sort(([a], [b]) => b.length - a.length);
        const db = exclude ? replacements.filter(([raw]) => sources?.has(raw)) : replacements;
        const syncGuide = guide || (exclude && format === "unicode" ? "<vat-reading>⟦U:…⟧ 内是空格分隔的 Unicode 十六进制码点，按原文阅读；正常书写回复。</vat-reading>\n" : "");
        syncInputs.set(signal, { ...syncInputs.get(signal), current, encoded: encodedPart(player), guide: syncGuide, world: [...world].map(([raw, p]) => [raw, encodedPart(p)]).filter(([raw, value]) => raw !== value),
          database: db, archive: db.filter(([raw]) => /(?:TavernDB-ACU-(?:OutlineTable|PersonsHeader|ImportantPersonsIndex|CustomExport-(?:重要角色表|重要人物表|大总结))|重要人物条目\d+$)/.test(sources?.get(raw) || "")) });
      }
      if (exclude) report({ format: metadata.format, excludePreset: true, excluded, mixed, unknown,
        matchedMessages: floors.filter(f => payload.messages[f.part] !== messages[f.part]).length + spans.filter(s => s.ranges.some(r => encodedPart(r.part) !== r.text)).length });
      else report({ ...metadata, selected: floors.length, matchedMessages: floors.filter(f => payload.messages[f.part] !== messages[f.part]).length,
        databaseParts: spans.reduce((n, s) => n + s.ranges.filter(r => encodedPart(r.part) !== r.text).length, 0) });
      return choice;
    } catch (error) {
      report({ error: error.code || error.message });
      throw error;
    }
  };
  // Meow reconstructs the final context tool result inside its fetch wrapper.
  // Match the two named context calls and this dispatch's confirmed sources.
  bridge.finishFetch = (input, init, innermost = true) => {
    const item = syncInputs.get(init?.signal);
    if (!item || typeof init.body !== "string") return init;
    const url = new URL(input instanceof Request ? input.url : input, location.origin);
    if (url.origin !== location.origin || !url.pathname.endsWith("/generate")) return init;
    let body;
    try { body = JSON.parse(init.body); } catch { return init; }
    // Some Meow configurations leave the control message in the ordinary
    // request. Wait for its wrapper to consume it before encoding the value.
    if (item.sent && item.current && innermost && item.encoded !== item.current) {
      const marker = "<<<|catgodml|setLastMessage:" + item.current + ">>>";
      const rows = body.messages?.filter(m => m.content === marker);
      if (rows?.length) {
        for (const row of rows) row.content = "<<<|catgodml|setLastMessage:" + item.encoded + ">>>";
        const serialized = JSON.stringify(body);
        if (new TextEncoder().encode(serialized).byteLength > BODY_LIMIT) throw new Error("聊天楼层转码后请求超过 8 MiB");
        return { ...init, body: serialized };
      }
    }
    if (item.sent && !item.current) {
      if (body.chat_completion_source !== "vertexai" || !Array.isArray(body.messages)) return init;
      if (!finishContext(body, item)) return init;
      const serialized = JSON.stringify(body);
      if (new TextEncoder().encode(serialized).byteLength > BODY_LIMIT) throw new Error("聊天楼层转码后请求超过 8 MiB");
      return { ...init, body: serialized };
    }
    const result = body.messages?.at(-1), call = body.messages?.at(-2)?.tool_calls?.[0];
    if (result?.role !== "tool" || result.name !== "context" || result.tool_call_id !== "call_sync_final" ||
        call?.id !== result.tool_call_id || call.function?.name !== "context" ||
        !body.tools?.some(t => t.function?.name === "soliumbra_reply")) return init;
    let data;
    try { data = JSON.parse(result.content); } catch { return init; }
    if (!data || typeof data !== "object") return init;
    let changed = false;
    if (data.user_input === item.current && item.encoded !== item.current) { data.user_input = item.encoded; changed = true; }
    // The final sync may rebuild these fields after the worldbook scan. Their
    // values belong to the character/database, unlike the preset's tool rules.
    if (item.codec) {
      const encode = value => {
        if (typeof value !== "string" || value.startsWith("<vat-reading>")) return value;
        const updated = item.codec.encode(value).text;
        if (updated !== value) changed = true;
        return updated;
      };
      if (typeof data.user_input === "string") data.user_input = encode(data.user_input);
      for (const field of ["database_state", "activated_info", "d0_injections", "live_world_state", "live_d0_directives", "memory_briefing"]) {
        if (Array.isArray(data[field])) data[field] = data[field].map(encode);
      }
    } else if (Array.isArray(data.database_state)) {
      data.database_state = data.database_state.map(value => {
        if (typeof value !== "string") return value;
        const updated = replaceDatabaseBlocks(value, item.database);
        if (updated !== value) changed = true;
        return updated;
      });
    }
    const registry = body.messages.find((m, i, all) => m.role === "tool" && m.name === "context" && m.tool_call_id === "call_init_context_00" &&
      all[i - 1]?.tool_calls?.some(c => c.id === m.tool_call_id && c.function?.name === "context"));
    if (updateMeowWorld(registry, data, item.world)) changed = true;
    // The database archive is the first block; ordinary archives follow it.
    if (replaceRegistrySection(registry, "前情场记状态归档", item.archive, { unique: true })) changed = true;
    if (!changed) return init;
    if (item.guide && !init.body.includes("<vat-reading>")) {
      if (typeof data.user_input === "string") data.user_input = item.guide + data.user_input;
      else if (data.database_state?.length) data.database_state[0] = item.guide + data.database_state[0];
    }
    result.content = JSON.stringify(data);
    const serialized = JSON.stringify(body);
    if (new TextEncoder().encode(serialized).byteLength > BODY_LIMIT) throw new Error("聊天楼层转码后请求超过 8 MiB");
    return { ...init, body: serialized };
  };
}
