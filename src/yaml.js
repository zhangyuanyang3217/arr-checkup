// Minimal YAML subset parser — enough for docker-compose files
// (nested maps, lists, scalars, quoted strings, inline flow collections,
// comments). Zero dependencies on purpose: `npx arr-checkup` should just run.
// It is NOT a general YAML implementation; anchors/aliases and block scalars
// are handled only shallowly (anchors are ignored, block scalars are skipped).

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
  if (s.startsWith("[") && s.endsWith("]")) {
    const inner = s.slice(1, -1).trim();
    if (!inner) return [];
    return splitFlow(inner).map(parseScalar);
  }
  if (s.startsWith("{") && s.endsWith("}")) {
    const inner = s.slice(1, -1).trim();
    const obj = {};
    if (!inner) return obj;
    for (const part of splitFlow(inner)) {
      const idx = part.indexOf(":");
      if (idx === -1) continue;
      obj[unquoteKey(part.slice(0, idx))] = parseScalar(part.slice(idx + 1));
    }
    return obj;
  }
  // Strip a trailing anchor/alias marker we don't resolve.
  return s.replace(/\s+[&*][\w-]+$/, "");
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

  function parseBlock(minIndent) {
    if (pos >= lines.length || lines[pos].indent < minIndent) return null;
    const indent = lines[pos].indent;
    const isList = lines[pos].content === "-" || lines[pos].content.startsWith("- ");
    if (isList) {
      const arr = [];
      while (
        pos < lines.length &&
        lines[pos].indent === indent &&
        (lines[pos].content === "-" || lines[pos].content.startsWith("- "))
      ) {
        const rest = lines[pos].content === "-" ? "" : lines[pos].content.slice(2).trim();
        const itemLine = lines[pos];
        pos++;
        if (!rest) {
          arr.push(parseBlock(indent + 1));
        } else if (splitKeyValue(rest) && !rest.startsWith('"') && !rest.startsWith("'")) {
          // "- key: value" starts a map whose other keys are indented deeper.
          const obj = {};
          const [k, v] = splitKeyValue(rest);
          if (v === "" || v === "|" || v === ">") {
            obj[k] = pos < lines.length && lines[pos].indent > indent ? parseBlock(indent + 1) : null;
          } else {
            obj[k] = parseScalar(v);
          }
          while (pos < lines.length && lines[pos].indent > indent) {
            const subIndent = lines[pos].indent;
            const sub = parseBlock(subIndent);
            if (sub && typeof sub === "object" && !Array.isArray(sub)) Object.assign(obj, sub);
            else break;
          }
          arr.push(obj);
        } else {
          arr.push(parseScalar(rest));
          // Skip any deeper-indented continuation we don't model.
          while (pos < lines.length && lines[pos].indent > indent) pos++;
        }
        void itemLine;
      }
      return arr;
    }
    const obj = {};
    while (pos < lines.length && lines[pos].indent === indent) {
      const kv = splitKeyValue(lines[pos].content);
      if (!kv) {
        pos++;
        continue;
      }
      const [key, value] = kv;
      pos++;
      if (value === "" || value === "|" || value === ">" || value === "|-" || value === ">-") {
        if (pos < lines.length && lines[pos].indent > indent) {
          obj[key] = parseBlock(lines[pos].indent);
        } else if (
          pos < lines.length &&
          lines[pos].indent === indent &&
          (lines[pos].content === "-" || lines[pos].content.startsWith("- "))
        ) {
          // YAML allows sequences at the same indent as their parent key.
          obj[key] = parseBlock(indent);
        } else {
          obj[key] = null;
        }
      } else {
        obj[key] = parseScalar(value);
        while (pos < lines.length && lines[pos].indent > indent) pos++;
      }
    }
    return obj;
  }

  return parseBlock(lines[0].indent);
}
