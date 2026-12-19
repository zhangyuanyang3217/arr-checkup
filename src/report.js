import { messages, format } from "./i18n.js";
import { summarize } from "./check.js";

const COLORS = { error: "\x1b[31m", warning: "\x1b[33m", info: "\x1b[36m" };
const ICONS = { error: "✖", warning: "⚠", info: "ℹ" };
const RESET = "\x1b[0m";
const BOLD = "\x1b[1m";
const DIM = "\x1b[2m";

function suggestionLines(finding, t) {
  const s = finding.suggestion;
  if (!s) return [];
  if (s.kind === "remote-path-mapping") {
    const app = finding.params.app ?? finding.service ?? "Sonarr/Radarr";
    return [
      `   ${format(t.suggestionMapping, { app })}`,
      `     Host:        ${s.host}`,
      `     Remote Path: ${s.remotePath}`,
      `     Local Path:  ${s.localPath}`,
    ];
  }
  if (s.kind === "remove-mapping") {
    return [`   ${format(t.suggestionRemove, s)}`];
  }
  if (s.kind === "mount") {
    return [
      `   ${format(t.suggestionMount, s)}`,
      `     - ${s.hostPath}:${s.containerPath}`,
    ];
  }
  return [];
}

function explainLines({ services = [], layout }, t, paint) {
  if (!layout) return [];
  const lines = [];
  lines.push(paint(BOLD, format(t.layoutTitle, layout)));
  for (const c of layout.criteria) {
    lines.push(`  ${c.ok ? "✓" : "✗"} ${c.points}/${c.max}  ${t.criteria[c.id] ?? c.id}`);
  }
  lines.push("");
  lines.push(t.currentLayout);
  for (const svc of services.filter((s) => s.kind !== "other")) {
    lines.push(`  ${svc.name} (${svc.app})`);
    for (const m of svc.mounts) {
      lines.push(`    ${m.host ?? "(anonymous)"} -> ${m.target}`);
    }
    if (svc.mounts.length === 0) lines.push("    (no mounts)");
  }
  lines.push("");
  lines.push(t.idealLayout);
  lines.push(...t.idealLines);
  lines.push("");
  return lines;
}

export function renderText(
  { file, findings, serviceCount, queried = [], services = [], layout = null, explain = false },
  lang,
  { color = true } = {},
) {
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
      lines.push(...suggestionLines(f, t));
      lines.push("");
    }
    if (problems.length === 0) {
      lines.push(t.allGood);
      lines.push("");
    }
  }

  if (explain) lines.push(...explainLines({ services, layout }, t, paint));

  lines.push(
    paint(
      counts.errors ? COLORS.error : BOLD,
      format(t.summary, { ...counts, services: serviceCount }),
    ),
  );
  return lines.join("\n");
}

export function renderJson({ file, findings, serviceCount, queried = [], layout = null }, lang) {
  const t = messages[lang];
  return JSON.stringify(
    {
      file,
      serviceCount,
      queriedApis: queried,
      layout,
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
          ...(f.suggestion ? { suggestion: f.suggestion } : {}),
        };
      }),
    },
    null,
    2,
  );
}
