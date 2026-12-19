import { messages, format } from "./i18n.js";
import { summarize } from "./check.js";

const COLORS = { error: "\x1b[31m", warning: "\x1b[33m", info: "\x1b[36m" };
const ICONS = { error: "✖", warning: "⚠", info: "ℹ" };
const RESET = "\x1b[0m";
const BOLD = "\x1b[1m";
const DIM = "\x1b[2m";

export function renderText({ file, findings, serviceCount, queried = [] }, lang, { color = true } = {}) {
  const t = messages[lang];
  const paint = (code, s) => (color ? `${code}${s}${RESET}` : s);
  const counts = summarize(findings);
  const lines = [];
  lines.push(paint(BOLD, `🩺 ${t.title}`));
  lines.push(paint(DIM, format(t.checking, { file })));
  if (queried.length) lines.push(paint(DIM, format(t.apiNote, { apps: queried.join(", ") })));
  lines.push("");

  const problems = findings.filter((f) => f.severity !== "info");
  if (problems.length === 0 && findings.length === 0) {
    lines.push(t.allGood);
    lines.push("");
  } else {
    for (const f of findings) {
      const [title, fix] = t.rules[f.rule] || [f.rule, ""];
      const badge = paint(COLORS[f.severity], `${ICONS[f.severity]} ${t.severity[f.severity]}`);
      lines.push(`${badge}  ${format(title, f.params)}`);
      if (fix) lines.push(`   ${paint(DIM, `${t.fixLabel}:`)} ${format(fix, f.params)}`);
      lines.push("");
    }
    if (problems.length === 0) {
      lines.push(t.allGood);
      lines.push("");
    }
  }

  lines.push(
    paint(
      counts.errors ? COLORS.error : BOLD,
      format(t.summary, { ...counts, services: serviceCount }),
    ),
  );
  return lines.join("\n");
}

export function renderJson({ file, findings, serviceCount, queried = [] }, lang) {
  const t = messages[lang];
  return JSON.stringify(
    {
      file,
      serviceCount,
      queriedApis: queried,
      summary: summarize(findings),
      findings: findings.map((f) => {
        const [title, fix] = t.rules[f.rule] || [f.rule, ""];
        return {
          severity: f.severity,
          rule: f.rule,
          service: f.service ?? null,
          message: format(title, f.params),
          fix: format(fix, f.params),
          params: f.params,
        };
      }),
    },
    null,
    2,
  );
}
