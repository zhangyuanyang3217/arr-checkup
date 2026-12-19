#!/usr/bin/env node
// arr-checkup — read-only import & hardlink health check for Sonarr/Radarr
// stacks. Never modifies files or app configuration; optional API access is
// GET-only against your own apps.

import { existsSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { analyze, summarize } from "../src/check.js";
import { analyzeApis, configFromEnv, mergeConfig } from "../src/api.js";
import { renderText, renderJson } from "../src/report.js";
import { messages, pickLang, format } from "../src/i18n.js";

import { createRequire } from "node:module";
const VERSION = createRequire(import.meta.url)("../package.json").version;
const COMPOSE_NAMES = ["compose.yaml", "compose.yml", "docker-compose.yaml", "docker-compose.yml"];

function parseArgs(argv) {
  const opts = {
    target: ".",
    json: false,
    lang: null,
    config: null,
    api: true,
    fsCheck: true,
    strict: false,
    explain: false,
    color: true,
  };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    switch (arg) {
      case "--json": opts.json = true; break;
      case "--lang": opts.lang = argv[++i]; break;
      case "--config": opts.config = argv[++i]; break;
      case "--no-api": opts.api = false; break;
      case "--no-fs-check": opts.fsCheck = false; break;
      case "--strict": opts.strict = true; break;
      case "--explain": opts.explain = true; break;
      case "--no-color": opts.color = false; break;
      case "-h": case "--help": opts.help = true; break;
      case "-v": case "--version": opts.version = true; break;
      default:
        if (arg.startsWith("-")) {
          console.error(`Unknown option: ${arg}`);
          process.exit(2);
        }
        opts.target = arg;
    }
  }
  if (opts.lang && opts.lang !== "en" && opts.lang !== "zh") {
    console.error(`--lang must be "en" or "zh", got "${opts.lang}"`);
    process.exit(2);
  }
  return opts;
}

function resolveComposeFile(target) {
  const abs = path.resolve(target);
  if (existsSync(abs) && statSync(abs).isFile()) return abs;
  for (const name of COMPOSE_NAMES) {
    const candidate = path.join(abs, name);
    if (existsSync(candidate)) return candidate;
  }
  return null;
}

function loadFileConfig(opts, composeDir) {
  const candidates = opts.config
    ? [path.resolve(opts.config)]
    : [path.join(composeDir, "arr-checkup.json"), path.resolve("arr-checkup.json")];
  for (const candidate of candidates) {
    if (existsSync(candidate)) {
      try {
        return JSON.parse(readFileSync(candidate, "utf8"));
      } catch (err) {
        console.error(`Could not parse config ${candidate}: ${err.message}`);
        process.exit(2);
      }
    }
  }
  if (opts.config) {
    console.error(`Config file not found: ${opts.config}`);
    process.exit(2);
  }
  return {};
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  const lang = pickLang(opts.lang);
  const t = messages[lang];

  if (opts.help) {
    console.log(t.usage);
    return;
  }
  if (opts.version) {
    console.log(VERSION);
    return;
  }

  const file = resolveComposeFile(opts.target);
  if (!file) {
    console.error(format(t.fileNotFound, { dir: path.resolve(opts.target) }));
    process.exit(2);
  }

  const composeDir = path.dirname(file);
  const result = analyze({
    composeText: readFileSync(file, "utf8"),
    baseDir: composeDir,
    fsCheck: opts.fsCheck,
  });
  let findings = result.findings;
  let queried = [];

  if (opts.api) {
    const config = mergeConfig(loadFileConfig(opts, composeDir), configFromEnv());
    if (Object.keys(config).length > 0) {
      const apiResult = await analyzeApis({
        config,
        arrs: result.arrs,
        downloaders: result.downloaders,
      });
      findings = [...findings, ...apiResult.findings];
      queried = apiResult.queried;
    }
  }

  const report = {
    file,
    findings,
    serviceCount: result.services.length,
    queried,
    services: result.services,
    layout: result.layout,
    explain: opts.explain,
  };
  console.log(opts.json ? renderJson(report, lang) : renderText(report, lang, { color: opts.color && process.stdout.isTTY }));

  const counts = summarize(findings);
  process.exit(counts.errors > 0 || (opts.strict && counts.warnings > 0) ? 1 : 0);
}

main().catch((err) => {
  console.error(`arr-checkup failed: ${err.message}`);
  process.exit(2);
});
