# Changelog

All notable changes to arr-checkup are documented here.
Format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/);
versions follow [SemVer](https://semver.org/).

## [0.2.0] - 2026-12-19

### Added

- **YAML anchors, aliases and merge keys** (`x-common: &common`, `<<: *common`,
  `volumes: *vols`) are now resolved correctly, including merge lists
  (`<<: [*a, *b]`) with explicit keys winning. Compose files that factor
  shared settings into `x-` extensions no longer produce phantom findings.
- **Copy-paste fix suggestions.** Path-mismatch and missing/wrong Remote Path
  Mapping findings now print the exact Host / Remote Path / Local Path values
  to enter, unneeded mappings print the exact entry to delete, and invisible
  download paths print the exact `volumes:` line to add. Suggestions are also
  in `--json` output as a structured `suggestion` field.
- **SABnzbd API checks** (read-only): completed-download folder visibility and
  category existence/folder checks, via `ARR_CHECKUP_SABNZBD_URL` /
  `ARR_CHECKUP_SABNZBD_API_KEY` or the JSON config.
- **`--explain` mode**: TRaSH-layout score (0–100 with per-criterion
  breakdown), your current mount layout, and the ideal layout side by side.
  The score is always included in `--json` output as `layout`.
- Repository housekeeping: CI workflow, issue templates, CONTRIBUTING guide,
  README badges.

### Changed

- `--version` now reads the version from `package.json` (single source of
  truth).

## [0.1.0] - 2026-12-19

### Added

- Initial release: read-only Compose analysis for Sonarr/Radarr stacks —
  download-path visibility, path mismatch, separate-mount hardlink breakage,
  cross-filesystem detection, host-path existence, PUID/PGID consistency,
  `/config` persistence.
- Optional read-only API checks for Sonarr/Radarr (root folders, Remote Path
  Mappings) and qBittorrent (categories).
- Bilingual English/Chinese reports, `--json`, `--strict`, exit codes 0/1/2.
