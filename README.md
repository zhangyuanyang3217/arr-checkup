# 🩺 arr-checkup

[![npm](https://img.shields.io/npm/v/arr-checkup.svg)](https://www.npmjs.com/package/arr-checkup)
[![test](https://github.com/zhangyuanyang3217/arr-checkup/actions/workflows/test.yml/badge.svg)](https://github.com/zhangyuanyang3217/arr-checkup/actions/workflows/test.yml)
[![license](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)

**A friendly health check for your Sonarr/Radarr stack.** It reads your
`docker-compose.yaml` (and optionally queries your own apps' APIs, read-only)
and tells you — in plain language, with a fix for every problem — why finished
downloads won't import, and why imports copy the whole file instead of
hardlinking.

[中文说明](README.zh-CN.md)

The classic *arr failures are almost never the apps' fault. They're path
layout: the download folder mounted at different container paths in
qBittorrent and Sonarr, downloads and library as separate mounts so hardlinks
are impossible, a Remote Path Mapping that shouldn't exist, PUID/PGID
mismatches. arr-checkup checks exactly that layer.

- **Read-only.** Never modifies your files or app configuration. Optional API
  access is GET-only, to your own apps.
- **Zero config.** Point it at your Compose file; no API keys needed for the
  core checks.
- **Bilingual.** English and Chinese reports (`--lang zh`), auto-detected.
- **CI-friendly.** `--json` output and meaningful exit codes.
- **Zero dependencies.** Node.js 18+, nothing to install.
- **Copy-paste fixes.** Mapping problems come with the exact Host / Remote
  Path / Local Path values to enter — no guessing.
- **`--explain` layout score.** See your mount layout next to the ideal
  TRaSH layout, scored 0–100.
- **Anchors understood.** `x-common: &common` + `<<: *common` Compose files
  are parsed correctly.

## Quick start

```bash
# in the folder with your docker-compose.yaml
npx arr-checkup

# or point it somewhere
npx arr-checkup ~/homelab/media
npx arr-checkup docker-compose.yml --lang zh
```

Try the bundled examples:

```bash
npx arr-checkup examples/bad    # the classic broken layout
npx arr-checkup examples/good   # the TRaSH-Guides layout
```

## What it looks like

```
🩺 arr-checkup — Sonarr/Radarr import & hardlink health check
Checking examples/bad/compose.yaml

✖ ERROR  The download client saves to "/downloads" (in its container), but
"sonarr" has no mount covering that path — it literally cannot see the
finished downloads, so imports will fail with "path does not exist".
   Fix: Mount the same host folder into "sonarr" at the identical container
   path "/downloads", or add a Remote Path Mapping…

⚠ WARN  "radarr" mounts downloads and library as separate volumes
(./movies:/movies, ./downloads:/completed). Hardlinks cannot cross mount
points inside a container, so every import becomes a full copy — double disk
space, slow imports, and seeding breaks if you delete the copy.
   Fix: Use ONE mount for everything, TRaSH-Guides style: "./data:/data"…

1 error(s), 5 warning(s), 0 tip(s) across 3 service(s)
```

## What it checks

| Severity | Checks |
| --- | --- |
| ✖ Error | Download path not visible inside Sonarr/Radarr at all, root folder outside any mount (API), Remote Path Mapping pointing at an unmounted local path (API), missing Remote Path Mapping when paths differ (API), no *arr services found |
| ⚠ Warning | Downloads and library as separate mounts (hardlinks impossible), same host folder at different container paths, downloads and media on different filesystems, host mount path doesn't exist, PUID/PGID mismatch across the stack, no `/config` mount, unneeded Remote Path Mapping (API), qBittorrent/SABnzbd category missing or saving outside the shared folder (API), SABnzbd completed folder not visible to Sonarr/Radarr (API) |
| ℹ Tip | Single `/data` mount done right, missing PUID/PGID, no download client in the Compose file |

## Optional API checks

With API access, arr-checkup also verifies root folders, Remote Path
Mappings, and download categories against reality. Configure via environment
variables:

```bash
export ARR_CHECKUP_SONARR_URL=http://localhost:8989
export ARR_CHECKUP_SONARR_API_KEY=...        # Settings → General → API Key
export ARR_CHECKUP_RADARR_URL=http://localhost:7878
export ARR_CHECKUP_RADARR_API_KEY=...
export ARR_CHECKUP_QBITTORRENT_URL=http://localhost:8080
export ARR_CHECKUP_QBITTORRENT_USERNAME=...  # only if WebUI auth is on
export ARR_CHECKUP_QBITTORRENT_PASSWORD=...
export ARR_CHECKUP_SABNZBD_URL=http://localhost:8080
export ARR_CHECKUP_SABNZBD_API_KEY=...        # Config → General → API Key
npx arr-checkup
```

…or an `arr-checkup.json` next to your Compose file (keep it out of git —
it's in the bundled `.gitignore`):

```json
{
  "sonarr": { "url": "http://localhost:8989", "apiKey": "..." },
  "qbittorrent": { "url": "http://localhost:8080" }
}
```

**Privacy:** API keys are sent only to your own apps, are never printed, and
never appear in reports. No telemetry, no network calls anywhere else.
`--no-api` skips API checks entirely.

## Options

```
Usage: arr-checkup [path] [options]

  path              Compose file, or a directory containing one (default: .)

Options:
  --json            Machine-readable JSON output (for CI)
  --lang <en|zh>    Report language (default: system language)
  --config <path>   JSON config with API URLs/keys
  --no-api          Skip API checks even if configured
  --no-fs-check     Skip host path existence / same-filesystem checks
  --explain         Current vs ideal layout + layout score (0-100)
  --strict          Exit non-zero on warnings too, not just errors
  --no-color        Disable colored output
  -h, --help        Show help
  -v, --version     Show version
```

Exit codes: `0` no errors · `1` errors found (or warnings with `--strict`) ·
`2` could not run.

## Relationship to TRaSH Guides

[TRaSH Guides](https://trash-guides.info/) is the gold standard for *how* to
lay out an *arr stack — one `/data` mount, hardlinks, atomic moves.
arr-checkup doesn't replace it; it checks whether *your* stack actually
follows it, and explains in plain language what breaks when it doesn't. If a
finding confuses you, the corresponding TRaSH page is the deep dive.

Part of a small family of read-only homelab checkups, alongside
[compose-checkup](https://github.com/zhangyuanyang3217/compose-checkup) for
general Compose files.

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md) and [CHANGELOG.md](CHANGELOG.md).
Issues and PRs welcome — especially:

- **Real-world layouts** arr-checkup misjudges (include a minimal Compose
  snippet; false positives are bugs).
- **More download clients / *arr apps** (Lidarr, Readarr, Whisparr,
  Transmission, SABnzbd… are recognized; deeper checks welcome).
- **Translations**: rule text lives in `src/i18n.js`.

Development:

```bash
npm test
node bin/arr-checkup.js examples/bad --lang zh
```

## License

[MIT](LICENSE)
