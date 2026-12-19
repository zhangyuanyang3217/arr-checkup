# Contributing to arr-checkup

Thanks for helping make *arr stacks less painful. arr-checkup is small on
purpose: zero dependencies, read-only, plain-language output in English and
Chinese. Contributions that keep it that way are very welcome.

## Good first contributions

- **False positives / missed cases**: a real-world Compose layout arr-checkup
  misjudges. Open a "False positive / misjudged layout" issue with a minimal
  Compose snippet (redact secrets and personal paths).
- **New checks**: a layout mistake that bit you and isn't covered yet. Open a
  "New check request" issue describing the setup and the failure it caused.
- **More download clients / *arr apps**: deeper API checks (Transmission,
  Deluge, Lidarr, Readarr…) following the SABnzbd/qBittorrent pattern.
- **Translations**: rule text lives in `src/i18n.js`; a new language is one
  more catalog with the same keys.

## Development

```bash
npm test                                   # node:test, no install needed
node bin/arr-checkup.js examples/bad --explain
node bin/arr-checkup.js examples/good --lang zh
```

Node.js 18+. There is no build step and there are no dependencies — please
keep it that way; `npx arr-checkup` must just run.

## Ground rules

- **Read-only, always.** Never modify user files or app configuration. API
  access is GET-only against the user's own apps (the qBittorrent login POST
  is the single exception; it changes no configuration).
- **Secrets never surface.** API keys/passwords must not be printed, logged,
  or included in findings, JSON output, or error messages. Add a test
  asserting the secret does not appear in results.
- **Every finding explains itself** in plain language with a concrete fix,
  in both English and Chinese (`src/i18n.js`). If you add a rule, add both
  catalogs and a test.
- **Tests for new behavior**, including mock-API tests for API checks
  (see `mockServer` in `test/check.test.js`). No test may need a real
  Sonarr/Radarr/download client.
- **Changelog**: add your change under "Unreleased" in `CHANGELOG.md`.
