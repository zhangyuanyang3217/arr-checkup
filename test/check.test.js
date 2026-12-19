import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createServer } from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { analyze, parseMount, classifyService } from "../src/check.js";
import { parseYaml } from "../src/yaml.js";
import { analyzeApis, configFromEnv } from "../src/api.js";
import { renderText, renderJson } from "../src/report.js";

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const rules = (r) => r.findings.map((f) => f.rule);

const GOOD = `
services:
  sonarr:
    image: lscr.io/linuxserver/sonarr:4.0.15
    environment: [PUID=1000, PGID=1000]
    volumes:
      - ./config/sonarr:/config
      - ./data:/data
  qbittorrent:
    image: lscr.io/linuxserver/qbittorrent:5.1.2
    environment:
      PUID: "1000"
      PGID: "1000"
    volumes:
      - ./config/qbittorrent:/config
      - ./data:/data
`;

test("yaml parser handles nested maps, lists, flow env, quoted scalars", () => {
  const doc = parseYaml(GOOD);
  assert.equal(doc.services.sonarr.image, "lscr.io/linuxserver/sonarr:4.0.15");
  assert.deepEqual(doc.services.sonarr.environment, ["PUID=1000", "PGID=1000"]);
  assert.equal(doc.services.qbittorrent.environment.PUID, "1000");
  assert.deepEqual(doc.services.sonarr.volumes, ["./config/sonarr:/config", "./data:/data"]);
});

test("yaml parser handles long-syntax volumes and comments", () => {
  const doc = parseYaml(`
services:
  sonarr: # comment
    image: linuxserver/sonarr
    volumes:
      - type: bind
        source: /mnt/data
        target: /data
        read_only: true
`);
  assert.equal(doc.services.sonarr.volumes[0].source, "/mnt/data");
  assert.equal(doc.services.sonarr.volumes[0].read_only, true);
});

test("parseMount handles unix, mode, anonymous and windows paths", () => {
  assert.deepEqual(parseMount("./data:/data"), { host: "./data", target: "/data", mode: null, anonymous: false });
  assert.equal(parseMount("/mnt/x:/data:ro").mode, "ro");
  assert.equal(parseMount("/data").anonymous, true);
  assert.equal(parseMount("C:\\media:/data").host, "C:\\media");
  assert.equal(parseMount("C:\\media:/data").target, "/data");
});

test("classifyService recognizes arr apps and download clients", () => {
  assert.equal(classifyService("tv", { image: "linuxserver/sonarr" }).app, "sonarr");
  assert.equal(classifyService("qbit", { image: "linuxserver/qbittorrent" }).kind, "downloader");
  assert.equal(classifyService("web", { image: "nginx" }).kind, "other");
});

test("good layout: no errors or warnings", () => {
  const r = analyze({ composeText: GOOD, baseDir: root, fsCheck: false });
  assert.equal(r.findings.filter((f) => f.severity !== "info").length, 0);
  assert.ok(rules(r).includes("single-mount-ok"));
});

test("bad example file produces the classic findings", () => {
  const text = readFileSync(path.join(root, "examples/bad/compose.yaml"), "utf8");
  const r = analyze({ composeText: text, baseDir: path.join(root, "examples/bad") });
  for (const rule of [
    "download-path-invisible",
    "path-mismatch",
    "separate-mounts-hardlink",
    "puid-mismatch",
    "config-not-mounted",
  ]) {
    assert.ok(rules(r).includes(rule), `expected ${rule}, got ${rules(r)}`);
  }
});

test("good example file is clean", () => {
  const text = readFileSync(path.join(root, "examples/good/compose.yaml"), "utf8");
  const r = analyze({ composeText: text, baseDir: path.join(root, "examples/good") });
  assert.equal(r.findings.filter((f) => f.severity !== "info").length, 0, JSON.stringify(r.findings));
});

test("no arr services is an error, missing downloader is a tip", () => {
  const none = analyze({ composeText: "services:\n  web:\n    image: nginx\n", fsCheck: false });
  assert.ok(rules(none).includes("no-arr-services"));
  const solo = analyze({
    composeText: "services:\n  sonarr:\n    image: linuxserver/sonarr\n    volumes: ['./data:/data', './c:/config']\n",
    fsCheck: false,
  });
  assert.ok(rules(solo).includes("no-download-client"));
});

test("cross-filesystem downloads vs media warns (injected stat)", () => {
  const text = `
services:
  sonarr:
    image: linuxserver/sonarr
    environment: [PUID=1000, PGID=1000]
    volumes: ['./c:/config', './tv:/tv', './downloads:/downloads']
  qbittorrent:
    image: linuxserver/qbittorrent
    environment: [PUID=1000, PGID=1000]
    volumes: ['./qc:/config', './downloads:/downloads']
`;
  const r = analyze({
    composeText: text,
    baseDir: path.join(root, "examples/bad"),
    statFn: (p) => ({ dev: p.endsWith("downloads") ? 1 : 2 }),
  });
  assert.ok(rules(r).includes("cross-filesystem"), rules(r).join(","));
});

test("missing host path warns, --no-fs-check silences it", () => {
  const text = GOOD.replaceAll("./data:/data", "./definitely-not-here:/data");
  const withFs = analyze({ composeText: text, baseDir: root, fsCheck: true });
  assert.ok(rules(withFs).includes("host-path-missing"));
  const without = analyze({ composeText: text, baseDir: root, fsCheck: false });
  assert.ok(!rules(without).includes("host-path-missing"));
});

test("configFromEnv reads urls and keys, trims trailing slash", () => {
  const cfg = configFromEnv({
    ARR_CHECKUP_SONARR_URL: "http://localhost:8989/",
    ARR_CHECKUP_SONARR_API_KEY: "secret-key",
  });
  assert.equal(cfg.sonarr.url, "http://localhost:8989");
  assert.equal(cfg.sonarr.apiKey, "secret-key");
  assert.equal(cfg.radarr, undefined);
});

async function mockServer(routes) {
  const server = createServer((req, res) => {
    const body = routes[req.url];
    res.setHeader("Content-Type", "application/json");
    if (body === undefined) {
      res.statusCode = 404;
      res.end("{}");
    } else if (typeof body === "number") {
      res.statusCode = body;
      res.end("{}");
    } else {
      res.end(JSON.stringify(body));
    }
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  return { server, url: `http://127.0.0.1:${server.address().port}` };
}

test("API checks: root folder outside mounts + missing category (mock API)", async () => {
  const sonarr = await mockServer({
    "/api/v3/rootfolder": [{ path: "/tv" }],
    "/api/v3/remotepathmapping": [],
    "/api/v3/downloadclient": [
      { implementation: "QBittorrent", fields: [{ name: "category", value: "tv-sonarr" }] },
    ],
  });
  const qbit = await mockServer({ "/api/v2/torrents/categories": {} });
  try {
    const base = analyze({ composeText: GOOD, baseDir: root, fsCheck: false });
    const r = await analyzeApis({
      config: {
        sonarr: { url: sonarr.url, apiKey: "test-key-never-printed" },
        qbittorrent: { url: qbit.url },
      },
      arrs: base.arrs,
      downloaders: base.downloaders,
    });
    const got = r.findings.map((f) => f.rule);
    assert.ok(got.includes("root-folder-not-mounted"), got.join(","));
    assert.ok(got.includes("category-missing"), got.join(","));
    assert.deepEqual(r.queried.sort(), ["Sonarr", "qBittorrent"]);
    assert.ok(!JSON.stringify(r).includes("test-key-never-printed"));
  } finally {
    sonarr.server.close();
    qbit.server.close();
  }
});

test("API checks: unneeded remote mapping and unauthorized key (mock API)", async () => {
  const sonarr = await mockServer({
    "/api/v3/rootfolder": [{ path: "/data/tv" }],
    "/api/v3/remotepathmapping": [{ remotePath: "/data/torrents", localPath: "/data/torrents" }],
    "/api/v3/downloadclient": [],
  });
  const radarr = await mockServer({
    "/api/v3/rootfolder": 401,
    "/api/v3/remotepathmapping": 401,
    "/api/v3/downloadclient": 401,
  });
  try {
    const base = analyze({ composeText: GOOD, baseDir: root, fsCheck: false });
    const r = await analyzeApis({
      config: {
        sonarr: { url: sonarr.url, apiKey: "k" },
        radarr: { url: radarr.url, apiKey: "wrong" },
      },
      arrs: base.arrs,
      downloaders: base.downloaders,
    });
    const got = r.findings.map((f) => f.rule);
    assert.ok(got.includes("remote-mapping-unneeded"), got.join(","));
    assert.ok(got.includes("api-unauthorized"), got.join(","));
  } finally {
    sonarr.server.close();
    radarr.server.close();
  }
});

test("API unreachable becomes a warning, not a crash", async () => {
  const base = analyze({ composeText: GOOD, baseDir: root, fsCheck: false });
  const r = await analyzeApis({
    config: { sonarr: { url: "http://127.0.0.1:1", apiKey: "k" } },
    arrs: base.arrs,
    downloaders: base.downloaders,
  });
  assert.ok(r.findings.some((f) => f.rule === "api-unreachable"));
});

test("reports render in English and Chinese, JSON is parseable", () => {
  const text = readFileSync(path.join(root, "examples/bad/compose.yaml"), "utf8");
  const r = analyze({ composeText: text, baseDir: path.join(root, "examples/bad") });
  const report = { file: "compose.yaml", findings: r.findings, serviceCount: r.services.length };
  assert.match(renderText(report, "en", { color: false }), /hardlink/i);
  assert.match(renderText(report, "zh", { color: false }), /硬链接/);
  const json = JSON.parse(renderJson(report, "en"));
  assert.ok(json.summary.errors >= 1);
  assert.ok(json.findings.every((f) => f.message && f.fix));
});
