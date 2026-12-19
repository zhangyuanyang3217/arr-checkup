// Optional read-only API checks. Only GET requests are ever sent, to the
// user's own Sonarr/Radarr/qBittorrent. API keys come from the environment
// or a local JSON config file, are sent only to that app, and are never
// printed, logged, or included in findings.

import { coveredByMounts, dataMounts, downloadMount } from "./check.js";

export function configFromEnv(env = process.env) {
  const cfg = {};
  for (const app of ["sonarr", "radarr"]) {
    const url = env[`ARR_CHECKUP_${app.toUpperCase()}_URL`];
    const apiKey = env[`ARR_CHECKUP_${app.toUpperCase()}_API_KEY`];
    if (url) cfg[app] = { url: url.replace(/\/+$/, ""), apiKey: apiKey ?? null };
  }
  const qUrl = env.ARR_CHECKUP_QBITTORRENT_URL;
  if (qUrl) {
    cfg.qbittorrent = {
      url: qUrl.replace(/\/+$/, ""),
      username: env.ARR_CHECKUP_QBITTORRENT_USERNAME ?? null,
      password: env.ARR_CHECKUP_QBITTORRENT_PASSWORD ?? null,
    };
  }
  return cfg;
}

export function mergeConfig(fileCfg, envCfg) {
  const out = {};
  for (const app of ["sonarr", "radarr", "qbittorrent"]) {
    const merged = { ...(fileCfg?.[app] ?? {}), ...(envCfg?.[app] ?? {}) };
    if (merged.url) {
      merged.url = String(merged.url).replace(/\/+$/, "");
      out[app] = merged;
    }
  }
  return out;
}

async function getJson(fetchFn, url, headers = {}) {
  const res = await fetchFn(url, { method: "GET", headers });
  if (!res.ok) {
    const err = new Error(`HTTP ${res.status}`);
    err.status = res.status;
    throw err;
  }
  return res.json();
}

function apiErrorFinding(add, appLabel, url, err) {
  if (err.status === 401 || err.status === 403) {
    add("warning", "api-unauthorized", null, { app: appLabel, url, status: err.status });
  } else {
    add("warning", "api-unreachable", null, {
      app: appLabel,
      url,
      detail: err.status ? `HTTP ${err.status}` : String(err.cause?.code ?? err.message ?? err),
    });
  }
}

// fields array from Sonarr/Radarr download-client config → {name: value}
function fieldMap(client) {
  const out = {};
  for (const f of client?.fields ?? []) out[f.name] = f.value;
  return out;
}

export async function analyzeApis({ config, arrs, downloaders, fetchFn = fetch }) {
  const findings = [];
  const queried = [];
  const add = (severity, rule, service, params = {}) =>
    findings.push({ severity, rule, service: service ?? null, params });

  // qBittorrent first: *arr category checks need its category list.
  let qbitCategories = null;
  if (config.qbittorrent) {
    const { url, username, password } = config.qbittorrent;
    try {
      const headers = {};
      if (username) {
        // qBittorrent WebUI login is a POST; it changes no configuration.
        const login = await fetchFn(`${url}/api/v2/auth/login`, {
          method: "POST",
          headers: { "Content-Type": "application/x-www-form-urlencoded" },
          body: new URLSearchParams({ username, password: password ?? "" }).toString(),
        });
        const cookie = login.headers?.get?.("set-cookie");
        if (cookie) headers.Cookie = cookie.split(";")[0];
      }
      qbitCategories = await getJson(fetchFn, `${url}/api/v2/torrents/categories`, headers);
      queried.push("qBittorrent");
    } catch (err) {
      apiErrorFinding(add, "qBittorrent", url, err);
    }
  }

  for (const app of ["sonarr", "radarr"]) {
    const cfg = config[app];
    if (!cfg) continue;
    const label = app === "sonarr" ? "Sonarr" : "Radarr";
    const svc = arrs.find((s) => s.app === app) ?? arrs[0] ?? null;
    const mounts = svc ? dataMounts(svc) : [];
    const headers = cfg.apiKey ? { "X-Api-Key": cfg.apiKey } : {};
    let rootFolders;
    let mappings;
    let clients;
    try {
      rootFolders = await getJson(fetchFn, `${cfg.url}/api/v3/rootfolder`, headers);
      mappings = await getJson(fetchFn, `${cfg.url}/api/v3/remotepathmapping`, headers);
      clients = await getJson(fetchFn, `${cfg.url}/api/v3/downloadclient`, headers);
      queried.push(label);
    } catch (err) {
      apiErrorFinding(add, label, cfg.url, err);
      continue;
    }

    if (svc) {
      for (const rf of rootFolders ?? []) {
        if (rf.path && !coveredByMounts(rf.path, mounts)) {
          add("error", "root-folder-not-mounted", svc.name, {
            app: label,
            service: svc.name,
            path: rf.path,
            mounts: mounts.map((m) => m.target).join(", ") || "(none)",
          });
        }
      }
    }

    // Compose-side path relationship for this app vs the download client.
    const dl = downloaders[0];
    const dm = dl ? downloadMount(dl) : null;
    const sameHost = svc && dm ? mounts.find((m) => m.host && dm.host && m.host === dm.host) : null;
    const pathsAligned = Boolean(dm && coveredByMounts(dm.target, mounts) && !sameHost) ||
      Boolean(sameHost && sameHost.target === dm?.target);

    for (const mapping of mappings ?? []) {
      if (svc && mapping.localPath && !coveredByMounts(mapping.localPath, mounts)) {
        add("error", "remote-mapping-local-not-mounted", svc.name, {
          app: label,
          service: svc.name,
          local: mapping.localPath,
        });
      } else if (pathsAligned) {
        add("warning", "remote-mapping-unneeded", svc?.name ?? null, {
          app: label,
          remote: mapping.remotePath,
          local: mapping.localPath,
        });
      }
    }
    if (
      svc &&
      dm &&
      sameHost &&
      sameHost.target !== dm.target &&
      !(mappings ?? []).some((m) => m.remotePath?.startsWith(dm.target))
    ) {
      add("error", "remote-mapping-missing", svc.name, {
        app: label,
        service: svc.name,
        downloadPath: dm.target,
        arrPath: sameHost.target,
      });
    }

    // Download-client category vs qBittorrent categories.
    if (qbitCategories) {
      for (const client of clients ?? []) {
        const fields = fieldMap(client);
        const category = fields.category ?? fields.tvCategory ?? fields.movieCategory;
        if (!category) continue;
        const cat = qbitCategories[category];
        if (!cat) {
          add("warning", "category-missing", svc?.name ?? null, { app: label, category });
        } else if (svc && cat.savePath && dm && !cat.savePath.startsWith(dm.target)) {
          add("warning", "category-path-outside", svc.name, {
            app: label,
            service: svc.name,
            category,
            savePath: cat.savePath,
          });
        }
      }
    }
  }

  return { findings, queried };
}
