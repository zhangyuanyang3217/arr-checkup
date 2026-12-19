// Minimal YAML subset parser — enough for docker-compose files
// (nested maps, lists, scalars, quoted strings, inline flow collections,
// comments, anchors/aliases and merge keys). Zero dependencies on purpose:
// `npx arr-checkup` should just run. It is NOT a general YAML implementation;
// block scalars are skipped and unknown aliases resolve to null.

function stripComment(line) {
  let inSingle = false;
  let inDouble = false;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (c === "'" && !inDouble) inSingle = !inSingle;
    else if (c === '"' && !inSingle && line[i - 1] !== "\\") inDouble = !inDouble;
    else if (c === "#" && !inSingle && !inDouble && (i === 0 || /\s/.test(line[i - 1]))) {
      return line.slice(0, i).replace(/\s+$/, "");
    }
  }
  return line.replace(/\s+$/, "");
}

function parseScalar(raw) {
  const s = raw.trim();
  if (s === "" || s === "~" || s === "null") return null;
  if (s === "true") return true;
  if (s === "false") return false;
  if (/^-?\d+$/.test(s)) return Number(s);
  if (/^-?\d+\.\d+$/.test(s)) return Number(s);
  if (s.startsWith('"') && s.endsWith('"') && s.length >= 2) {
    try {
      return JSON.parse(s);
    } catch {
      return s.slice(1, -1);
    }
  }
  if (s.startsWith("'") && s.endsWith("'") && s.length >= 2) {
    return s.slice(1, -1).replace(/''/g, "'");
  }
  return s;
}

function splitFlow(inner) {
  const parts = [];
  let depth = 0;
  let inSingle = false;
  let inDouble = false;
  let start = 0;
  for (let i = 0; i < inner.length; i++) {
    const c = inner[i];
    if (c === "'" && !inDouble) inSingle = !inSingle;
    else if (c === '"' && !inSingle) inDouble = !inDouble;
    else if (!inSingle && !inDouble) {
      if (c === "[" || c === "{") depth++;
      else if (c === "]" || c === "}") depth--;
      else if (c === "," && depth === 0) {
        parts.push(inner.slice(start, i).trim());
        start = i + 1;
      }
    }
  }
  parts.push(inner.slice(start).trim());
  return parts.filter(Boolean);
}

function unquoteKey(raw) {
  const s = raw.trim();
  if ((s.startsWith('"') && s.endsWith('"')) || (s.startsWith("'") && s.endsWith("'"))) {
    return String(parseScalar(s));
  }
  return s;
}

// Split "key: value" respecting quotes; returns null if not a mapping line.
function splitKeyValue(content) {
  let inSingle = false;
  let inDouble = false;
  for (let i = 0; i < content.length; i++) {
    const c = content[i];
    if (c === "'" && !inDouble) inSingle = !inSingle;
    else if (c === '"' && !inSingle && content[i - 1] !== "\\") inDouble = !inDouble;
    else if (c === ":" && !inSingle && !inDouble) {
      const next = content[i + 1];
      if (next === undefined || next === " ") {
        return [unquoteKey(content.slice(0, i)), content.slice(i + 1).trim()];
      }
    }
  }
  return null;
}

const ANCHOR_ONLY = /^&([\w-]+)$/;
const ANCHOR_PREFIX = /^&([\w-]+)\s+(.+)$/;
const ALIAS = /^\*([\w-]+)$/;
const BLOCK_SCALAR = /^[|>][+-]?$/;

function clone(value) {
  return value && typeof value === "object" ? structuredClone(value) : value;
}

// Merge `source` (a map, or list of maps for `<<: [*a, *b]`) into `obj`.
// Explicit keys already in `obj` win; for a list, earlier maps win.
function applyMerge(obj, source, explicitKeys) {
  const sources = Array.isArray(source) ? source : [source];
  for (const src of sources) {
    if (!src || typeof src !== "object" || Array.isArray(src)) continue;
    for (const [k, v] of Object.entries(src)) {
      if (!explicitKeys.has(k) && !(k in obj)) obj[k] = clone(v);
    }
  }
}

export function parseYaml(text) {
  const lines = [];
  const rawLines = text.split(/\r?\n/);
  for (let n = 0; n < rawLines.length; n++) {
    const raw = rawLines[n];
    if (/^\s*(---|\.\.\.)\s*$/.test(raw)) continue;
    const noComment = stripComment(raw);
    if (!noComment.trim()) continue;
    const indent = noComment.length - noComment.trimStart().length;
    lines.push({ indent, content: noComment.trim(), line: n + 1 });
  }
  if (lines.length === 0) return null;
  let pos = 0;
  const anchors = new Map();

  // Resolve an inline value: anchor, alias, flow collection, or scalar.
  function resolveValue(raw) {
    const s = raw.trim();
    const anchored = s.match(ANCHOR_PREFIX);
    if (anchored) {
      const value = resolveValue(anchored[2]);
      anchors.set(anchored[1], clone(value));
      return value;
    }
    const alias = s.match(ALIAS);
    if (alias) return anchors.has(alias[1]) ? clone(anchors.get(alias[1])) : null;
    if (s.startsWith("[") && s.endsWith("]")) {
      const inner = s.slice(1, -1).trim();
      return inner ? splitFlow(inner).map(resolveValue) : [];
    }
    if (s.startsWith("{") && s.endsWith("}")) {
      const inner = s.slice(1, -1).trim();
      const obj = {};
      const explicit = new Set();
      if (!inner) return obj;
      for (const part of splitFlow(inner)) {
        const kv = splitKeyValue(part);
        if (!kv) continue;
        const [k, v] = kv;
        if (k === "<<") applyMerge(obj, resolveValue(v), explicit);
        else {
          obj[k] = resolveValue(v);
          explicit.add(k);
        }
      }
      return obj;
    }
    return parseScalar(s);
  }

  const isListLine = (l) => l && (l.content === "-" || l.content.startsWith("- "));

  // Parse the nested block belonging to a key at `indent` (deeper-indented
  // block, or a sequence at the same indent, which YAML allows).
  function parseNested(indent) {
    if (pos < lines.length && lines[pos].indent > indent) return parseBlock(lines[pos].indent);
    if (pos < lines.length && lines[pos].indent === indent && isListLine(lines[pos])) {
      return parseBlock(indent);
    }
    return null;
  }

  // Value part of "key: <value>": empty/anchor-only/block-scalar means the
  // real value is the nested block that follows.
  function parseKeyValue(value, indent, { skipContinuation = true } = {}) {
    if (value === "" || BLOCK_SCALAR.test(value)) return parseNested(indent);
    const anchorOnly = value.match(ANCHOR_ONLY);
    if (anchorOnly) {
      const nested = parseNested(indent);
      anchors.set(anchorOnly[1], clone(nested));
      return nested;
    }
    const anchoredBlock = value.match(/^&([\w-]+)\s+([|>][+-]?)$/);
    if (anchoredBlock) {
      const nested = parseNested(indent);
      anchors.set(anchoredBlock[1], clone(nested));
      return nested;
    }
    const resolved = resolveValue(value);
    if (skipContinuation) {
      while (pos < lines.length && lines[pos].indent > indent) pos++; // continuation we don't model
    }
    return resolved;
  }

  function parseBlock(minIndent) {
    if (pos >= lines.length || lines[pos].indent < minIndent) return null;
    const indent = lines[pos].indent;
    if (isListLine(lines[pos])) {
      const arr = [];
      while (pos < lines.length && lines[pos].indent === indent && isListLine(lines[pos])) {
        const rest = lines[pos].content === "-" ? "" : lines[pos].content.slice(2).trim();
        pos++;
        if (!rest) {
          arr.push(parseBlock(indent + 1));
          continue;
        }
        const anchorOnly = rest.match(ANCHOR_ONLY);
        if (anchorOnly) {
          const nested = parseBlock(indent + 1);
          anchors.set(anchorOnly[1], clone(nested));
          arr.push(nested);
          continue;
        }
        // "- &name key: value" / "- &name scalar": remember the anchor,
        // then parse the remainder as a normal list item.
        let itemAnchor = null;
        let itemRest = rest;
        const anchored = rest.match(ANCHOR_PREFIX);
        if (anchored) {
          itemAnchor = anchored[1];
          itemRest = anchored[2].trim();
        }
        const kv = !itemRest.startsWith('"') && !itemRest.startsWith("'")
          ? splitKeyValue(itemRest)
          : null;
        if (kv) {
          // "- key: value" starts a map whose other keys are indented deeper.
          const obj = {};
          const explicit = new Set();
          const [k, v] = kv;
          const first = parseKeyValue(v, indent, { skipContinuation: false });
          if (k === "<<") applyMerge(obj, first, explicit);
          else {
            obj[k] = first;
            explicit.add(k);
          }
          while (pos < lines.length && lines[pos].indent > indent) {
            const sub = parseBlock(lines[pos].indent);
            if (sub && typeof sub === "object" && !Array.isArray(sub)) {
              for (const [sk, sv] of Object.entries(sub)) {
                if (!explicit.has(sk)) obj[sk] = sv;
                else if (sk in obj && explicit.has(sk)) obj[sk] = sv;
              }
            } else break;
          }
          if (itemAnchor) anchors.set(itemAnchor, clone(obj));
          arr.push(obj);
        } else {
          const value = resolveValue(itemRest);
          if (itemAnchor) anchors.set(itemAnchor, clone(value));
          arr.push(value);
          while (pos < lines.length && lines[pos].indent > indent) pos++;
        }
      }
      return arr;
    }
    const obj = {};
    const explicit = new Set();
    while (pos < lines.length && lines[pos].indent === indent) {
      const kv = splitKeyValue(lines[pos].content);
      if (!kv) {
        pos++;
        continue;
      }
      const [key, value] = kv;
      pos++;
      const resolved = parseKeyValue(value, indent);
      if (key === "<<") {
        applyMerge(obj, resolved, explicit);
      } else {
        obj[key] = resolved;
        explicit.add(key);
      }
    }
    return obj;
  }

  return parseBlock(lines[0].indent);
}
