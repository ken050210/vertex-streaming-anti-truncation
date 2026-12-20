export const presetFormat = mode => /^(unicode|optimized|alternate|table|gbk)-except-preset$/.exec(mode)?.[1];

// Ranges refer to UTF-16 offsets in the rendered prompt.
export function presetRanges(value, mark) {
  return mark === true ? [[0, value.length]] : mark || [];
}

// Resolve only read-only content macros. Replaying the entire prompt would
// rerun random choices and variable assignments. Identical preset literals
// are distinguished by their position in the unexpanded template.
export function presetPrompt(value, template, resolve) {
  if (!template || !value) return true;
  const slots = [...template.matchAll(/\{\{\s*(?:last(?:User|Char)?Message|description|personality|scenario|persona|mesExamples)\s*\}\}/gi)];
  if (!slots.length) return true;
  let cursor = 0, offset = 0;
  const ranges = [];
  for (const { index, 0: macro } of slots) {
    const text = resolve(macro);
    const literal = template.slice(offset, index);
    offset = index + macro.length;
    if (!text || text === macro) continue;
    const expected = cursor + literal.length;
    let start = value.indexOf(text, cursor);
    if (value.startsWith(literal + text, cursor)) start = expected;
    else if (start < 0 || value.indexOf(text, start + 1) >= 0) continue;
    if (cursor < start) ranges.push([cursor, start]);
    cursor = start + text.length;
  }
  if (!cursor) return true;
  if (cursor < value.length) ranges.push([cursor, value.length]);
  return ranges.length ? ranges : false;
}

export function formattedSlot(value, slot, template, placeholder, protectSlot = false, resolveLiteral) {
  let literals = template.split(placeholder);
  if (literals.length === 1) return !protectSlot;
  if (resolveLiteral) literals = literals.map(resolveLiteral);
  // Tavern expands {{original}} once per card override. Later occurrences are empty.
  if (protectSlot && literals.length > 2) {
    const tail = literals.slice(1).join("");
    literals.splice(1, literals.length - 1, tail);
  }
  // Match the actual substitution, including repeated slots and identical literal
  // text. Additional macro expansion can change boundaries in the rendered prompt.
  if (literals.join(slot) !== value) {
    if (literals.length === 2 && !literals[0] && !literals[1]) return protectSlot;
    if (literals.length === 2 && slot) {
      const start = value.indexOf(slot);
      if (start >= 0 && value.indexOf(slot, start + 1) < 0) {
        const end = start + slot.length;
        return protectSlot ? [[start, end]] : [[0, start], [end, value.length]].filter(([a, b]) => b > a);
      }
    }
    return "unknown";
  }
  const ranges = [];
  let offset = 0;
  for (const [i, literal] of literals.entries()) {
    if (!protectSlot && literal) ranges.push([offset, offset + literal.length]);
    offset += literal.length;
    if (i === literals.length - 1) break;
    if (protectSlot && slot) ranges.push([offset, offset + slot.length]);
    offset += slot.length;
  }
  return ranges.length ? ranges : false;
}

// Keep JSON keys, numeric precision, escaping outside changed strings and media
// references intact. Plain tool output is a single piece of model-facing text.
export function toolText(value) {
  if (/^(?:https?:|data:|gs:)/i.test(value)) return [];
  if (!/^\s*[[{"]/.test(value)) return [{ start: 0, text: value }];
  try { JSON.parse(value); } catch { return [{ start: 0, text: value }]; }
  const parts = [];
  for (const match of value.matchAll(/"(?:[^"\\]|\\.)*"(\s*:)?/g)) {
    if (match[1]) continue;
    const text = JSON.parse(match[0]);
    if (text && !/^(?:https?:|data:|gs:)/i.test(text)) parts.push({ start: match.index, length: match[0].length, text });
  }
  return parts;
}

export function depthPresetRanges(prompts, joined) {
  if (prompts.some(p => p.presetInput === "unknown")) return "unknown";
  const leading = joined.length - joined.trimStart().length;
  const length = joined.trim().length;
  let offset = -leading;
  const ranges = [];
  for (const prompt of prompts) {
    for (const [start, end] of presetRanges(prompt.content, prompt.presetInput)) {
      const a = Math.max(0, offset + start), b = Math.min(length, offset + end);
      if (a < b) ranges.push([a, b]);
    }
    offset += prompt.content.length + 1;
  }
  return ranges;
}

export function allowedText(value, ranges) {
  const parts = [];
  let start = 0;
  for (const [a, b] of ranges) {
    if (a > start && value.slice(start, a).trim()) parts.push({ start, text: value.slice(start, a) });
    start = b;
  }
  if (start < value.length && value.slice(start).trim()) parts.push({ start, text: value.slice(start) });
  return parts;
}

// The Meow registry stores escaped worldbook blocks between its named sections.
// Limit matches to complete entries in those sections. A copy in the preset's
// rules, in the opening story or in another tool must retain its own origin.
const registrySections = ["初始常驻世界书基线", "常驻深层世界书设定 (@D1+)", "深层指令与设定 (@D0)"];
const escapeRegistryEntries = entries => entries.map(pair => pair.map(s => JSON.stringify(s).slice(1, -1)));
export function replaceRegistrySection(registry, name, entries, { unique = false, escaped = false } = {}) {
  const content = registry?.content;
  if (!entries?.length || !content?.startsWith("SoliUmbra World Context Registry.\n")) return false;
  const marker = "\\n【" + name + "】：\\n";
  const at = content.indexOf(marker);
  if (at < 0 || content.indexOf(marker, at + 1) >= 0) return false;
  const items = escaped ? (unique ? [...entries] : entries) : escapeRegistryEntries(entries);
  const start = at + marker.length;
  let pos = start, updated = "", changed = false;
  const matches = ([raw]) => content.startsWith(raw, pos) && content.startsWith("\\n", pos + raw.length);
  // A single escaped newline ends the section. Two allow another verified entry.
  while (items.length) {
    const match = items.find(matches);
    if (!match) break;
    if (unique) items.splice(items.indexOf(match), 1);
    const [raw, encoded] = match;
    updated += encoded; pos += raw.length; changed = true;
    if (!content.startsWith("\\n\\n", pos)) break;
    updated += "\\n\\n"; pos += 4;
  }
  // Worldbook sections historically kept a lone entry whose replacement was empty.
  if (updated || (unique && changed)) registry.content = content.slice(0, start) + updated + content.slice(pos);
  return changed;
}

export function updateMeowWorld(registry, data, entries) {
  if (!entries?.length) return false;
  let changed = false;
  const encoded = new Map(entries);
  for (const key of ["activated_info", "d0_injections", "live_world_state", "live_d0_directives", "memory_briefing"]) {
    if (!Array.isArray(data[key])) continue;
    data[key] = data[key].map(v => {
      if (!encoded.has(v)) return v;
      changed = true;
      return encoded.get(v);
    });
  }
  if (!registry?.content?.startsWith("SoliUmbra World Context Registry.\n")) return changed;
  const escaped = escapeRegistryEntries(entries);
  for (const name of registrySections) {
    if (replaceRegistrySection(registry, name, escaped, { escaped: true })) changed = true;
  }
  return changed;
}
