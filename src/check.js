// Core analysis: parse a Compose file, identify the *arr stack, and check
// the path/mount/permission layout that decides whether imports work and
// whether they hardlink instead of copy. Pure and read-only; filesystem
// probing is injectable for tests.

import { existsSync, statSync } from "node:fs";
import path from "node:path";
import { parseYaml } from "./yaml.js";

export const ARR_APPS = ["sonarr", "radarr", "lidarr", "readarr", "whisparr"];
export const DOWNLOAD_CLIENTS = [
  "qbittorrent",
  "transmission",
  "sabnzbd",
  "nzbget",
  "deluge",
  "rtorrent",
  "aria2",
];

const CONFIG_TARGETS = new Set(["/config"]);
const DOWNLOAD_HINT = /(download|torrent|complete|incomplete|usenet|nzb)/i;
const MEDIA_HINT = /(media|movies?|tv|shows?|series|music|books?|library|anime)/i;

export function classifyService(name, svc) {
  const haystack = `${name} ${svc?.image ?? ""} ${svc?.container_name ?? ""}`.toLowerCase();
  for (const app of ARR_APPS) if (haystack.includes(app)) return { kind: "arr", app };
  for (const app of DOWNLOAD_CLIENTS) if (haystack.includes(app)) return { kind: "downloader", app };
  return { kind: "other", app: null };
}

export function parseMount(entry) {
  if (typeof entry === "string") {
    // Short syntax host:container[:mode]. A Windows drive prefix (C:\...)
    // contains a colon that is not a separator; protect it first.
    let rest = entry;
    let drive = "";
    const driveMatch = rest.match(/^[a-zA-Z]:[\\/]/);
    if (driveMatch) {
      drive = rest.slice(0, 2);
      rest = rest.slice(2);
    }
    const parts = rest.split(":");
    if (drive) parts[0] = drive + parts[0];
    if (parts.length === 1) return { host: null, target: parts[0], anonymous: true };
    const [host, target, mode] = parts;
    return { host, target, mode: mode ?? null, anonymous: false };
  }
  if (entry && typeof entry === "object") {
    return {
      host: entry.source ?? entry.src ?? null,
      target: entry.target ?? entry.dst ?? entry.destination ?? null,
      mode: entry.read_only ? "ro" : null,
      anonymous: !entry.source && !entry.src,
      type: entry.type ?? null,
    };
  }
  return null;
}

export function parseEnvironment(env) {
  const out = {};
  if (Array.isArray(env)) {
    for (const item of env) {
      if (typeof item !== "string") continue;
      const idx = item.indexOf("=");
      if (idx === -1) out[item] = null;
      else out[item.slice(0, idx)] = item.slice(idx + 1);
    }
  } else if (env && typeof env === "object") {
    for (const [k, v] of Object.entries(env)) out[k] = v === null ? null : String(v);
  }
  return out;
}

export function modelFromCompose(compose) {
  const services = [];
  const raw = compose?.services;
  if (!raw || typeof raw !== "object") return services;
  for (const [name, svc] of Object.entries(raw)) {
    const s = svc && typeof svc === "object" ? svc : {};
    const { kind, app } = classifyService(name, s);
    const mounts = (Array.isArray(s.volumes) ? s.volumes : [])
      .map(parseMount)
      .filter((m) => m && m.target);
    const env = parseEnvironment(s.environment);
    let puid = env.PUID ?? null;
    let pgid = env.PGID ?? null;
    if ((puid === null || pgid === null) && typeof s.user === "string" && s.user.includes(":")) {
      const [u, g] = s.user.split(":");
      puid = puid ?? u;
      pgid = pgid ?? g;
    }
    services.push({ name, kind, app, image: s.image ?? null, mounts, env, puid, pgid });
  }
  return services;
}

export function dataMounts(service) {
  return service.mounts.filter((m) => !CONFIG_TARGETS.has(m.target));
}

function isUnder(child, parent) {
  if (!child || !parent) return false;
  const c = child.replace(/\/+$/, "");
  const p = parent.replace(/\/+$/, "");
  return c === p || c.startsWith(p + "/");
}

export function coveredByMounts(targetPath, mounts) {
  return mounts.some((m) => isUnder(targetPath, m.target));
}

// The mount a downloader most likely saves finished downloads to: prefer a
// target/host hinting at downloads, else its only data mount.
export function downloadMount(service) {
  const mounts = dataMounts(service);
  return (
    mounts.find((m) => DOWNLOAD_HINT.test(m.target) || DOWNLOAD_HINT.test(m.host ?? "")) ??
    (mounts.length === 1 ? mounts[0] : null)
  );
}

function resolveHost(host, baseDir) {
  if (!host) return null;
  if (host.startsWith("~")) return null; // can't resolve reliably; skip fs checks
  if (path.isAbsolute(host)) return host;
  if (host.startsWith(".") || host.includes("/")) return path.resolve(baseDir, host);
  return null; // named volume
}

// Sonarr/Radarr Remote Path Mapping values are conventionally written with
// a trailing slash; suggestions are copy-paste ready, so normalize to that.
export function withSlash(p) {
  return p && p.endsWith("/") ? p : `${p}/`;
}

export function mappingSuggestion(host, remotePath, localPath) {
  return {
    kind: "remote-path-mapping",
    host,
    remotePath: withSlash(remotePath),
    localPath: withSlash(localPath),
  };
}

export function analyze({ composeText, baseDir = ".", fsCheck = true, statFn = null }) {
  const compose = parseYaml(composeText);
  const services = modelFromCompose(compose);
  const findings = [];
  const add = (severity, rule, service, params = {}, suggestion = null) =>
    findings.push({
      severity,
      rule,
      service: service ?? null,
      params,
      ...(suggestion ? { suggestion } : {}),
    });

  const arrs = services.filter((s) => s.kind === "arr");
  const downloaders = services.filter((s) => s.kind === "downloader");
  const stack = [...arrs, ...downloaders];

  if (stack.length === 0) {
    add("error", "no-arr-services", null);
    return { findings, services, arrs, downloaders, layout: layoutScore({ arrs, downloaders }) };
  }
  if (arrs.length > 0 && downloaders.length === 0) {
    add("info", "no-download-client", arrs[0].name, { service: arrs[0].name });
  }

  // --- per-service layout -------------------------------------------------
  for (const svc of stack) {
    if (!svc.mounts.some((m) => CONFIG_TARGETS.has(m.target))) {
      add("warning", "config-not-mounted", svc.name, { service: svc.name });
    }
    if (svc.puid === null || svc.pgid === null) {
      add("info", "puid-missing", svc.name, { service: svc.name });
    }
    if (fsCheck) {
      for (const m of svc.mounts) {
        const host = resolveHost(m.host, baseDir);
        if (host && !existsSync(host)) {
          add("warning", "host-path-missing", svc.name, { service: svc.name, hostPath: m.host });
        }
      }
    }
  }

  // --- PUID/PGID consistency ---------------------------------------------
  const withIds = stack.filter((s) => s.puid !== null && s.pgid !== null);
  const idSet = new Set(withIds.map((s) => `${s.puid}:${s.pgid}`));
  if (idSet.size > 1) {
    add("warning", "puid-mismatch", null, {
      detail: withIds.map((s) => `${s.name}=${s.puid}:${s.pgid}`).join(", "),
    });
  }

  // --- hardlink layout inside each *arr -----------------------------------
  for (const svc of arrs) {
    const mounts = dataMounts(svc);
    if (mounts.length >= 2) {
      add("warning", "separate-mounts-hardlink", svc.name, {
        service: svc.name,
        mounts: mounts.map((m) => `${m.host ?? "?"}:${m.target}`).join(", "),
      });
    } else if (mounts.length === 1) {
      add("info", "single-mount-ok", svc.name, {
        service: svc.name,
        mount: `${mounts[0].host ?? "?"}:${mounts[0].target}`,
      });
    }
  }

  // --- download path visibility / mismatch --------------------------------
  for (const dl of downloaders) {
    const dm = downloadMount(dl);
    if (!dm) continue;
    for (const svc of arrs) {
      const mounts = dataMounts(svc);
      const sameHost = mounts.find((m) => m.host && dm.host && m.host === dm.host);
      if (sameHost && sameHost.target !== dm.target) {
        add(
          "warning",
          "path-mismatch",
          svc.name,
          {
            service: svc.name,
            hostPath: dm.host,
            downloadPath: dm.target,
            arrPath: sameHost.target,
          },
          mappingSuggestion(dl.name, dm.target, sameHost.target),
        );
      } else if (!coveredByMounts(dm.target, mounts)) {
        add(
          "error",
          "download-path-invisible",
          svc.name,
          {
            service: svc.name,
            downloadPath: dm.target,
          },
          dm.host
            ? { kind: "mount", service: svc.name, hostPath: dm.host, containerPath: dm.target }
            : null,
        );
      }
    }

    // --- same-filesystem (hardlink feasibility) on the host ---------------
    if (fsCheck) {
      const stat = statFn ?? ((p) => statSync(p));
      const dlHost = resolveHost(dm.host, baseDir);
      for (const svc of arrs) {
        const media = dataMounts(svc).find(
          (m) => m.host !== dm.host && (MEDIA_HINT.test(m.target) || MEDIA_HINT.test(m.host ?? "")),
        );
        const mediaHost = media ? resolveHost(media.host, baseDir) : null;
        if (dlHost && mediaHost && existsSync(dlHost) && existsSync(mediaHost)) {
          try {
            if (stat(dlHost).dev !== stat(mediaHost).dev) {
              add("warning", "cross-filesystem", svc.name, {
                downloadHost: dm.host,
                mediaHost: media.host,
              });
            }
          } catch {
            // Path vanished between checks; the missing-path rule covers it.
          }
        }
      }
    }
  }

  return { findings, services, arrs, downloaders, layout: layoutScore({ arrs, downloaders }) };
}

// TRaSH-layout score, 0-100. Criteria mirror the checks above so the score
// never disagrees with the findings: aligned download paths (30), one data
// mount per *arr so hardlinks work (30), /config persisted (15), consistent
// PUID/PGID (15), a download client present to cross-check (10).
export function layoutScore({ arrs = [], downloaders = [] } = {}) {
  const stack = [...arrs, ...downloaders];
  const criteria = [];
  const addCriterion = (id, max, fraction) => {
    const points = Math.round(max * Math.max(0, Math.min(1, fraction)));
    criteria.push({ id, points, max, ok: points === max });
  };

  let aligned = 0;
  let pairs = 0;
  for (const dl of downloaders) {
    const dm = downloadMount(dl);
    if (!dm) continue;
    for (const svc of arrs) {
      pairs++;
      const mounts = dataMounts(svc);
      const sameHost = mounts.find((m) => m.host && dm.host && m.host === dm.host);
      if (sameHost ? sameHost.target === dm.target : coveredByMounts(dm.target, mounts)) aligned++;
    }
  }
  addCriterion("aligned-paths", 30, pairs ? aligned / pairs : 0);
  addCriterion(
    "single-mount",
    30,
    arrs.length ? arrs.filter((s) => dataMounts(s).length === 1).length / arrs.length : 0,
  );
  addCriterion(
    "config-mounted",
    15,
    stack.length
      ? stack.filter((s) => s.mounts.some((m) => CONFIG_TARGETS.has(m.target))).length / stack.length
      : 0,
  );
  const withIds = stack.filter((s) => s.puid !== null && s.pgid !== null);
  const consistent =
    stack.length > 0 &&
    withIds.length === stack.length &&
    new Set(withIds.map((s) => `${s.puid}:${s.pgid}`)).size === 1;
  addCriterion("puid-consistent", 15, consistent ? 1 : withIds.length / Math.max(1, stack.length) / 2);
  addCriterion("download-client", 10, downloaders.length ? 1 : 0);

  const score = criteria.reduce((sum, c) => sum + c.points, 0);
  const grade = score >= 90 ? "A" : score >= 75 ? "B" : score >= 55 ? "C" : score >= 35 ? "D" : "F";
  return { score, grade, criteria };
}

export function summarize(findings) {
  return {
    errors: findings.filter((f) => f.severity === "error").length,
    warnings: findings.filter((f) => f.severity === "warning").length,
    infos: findings.filter((f) => f.severity === "info").length,
  };
}
