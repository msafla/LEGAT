# UI screenshot references

All screens use the fictitious demo dataset; no real personal data is present.

- The four PNG files at this level are the selections embedded in `README.md`.
- `reference/` contains the complete stop-point-A review set regenerated on
  2026-12-22 for **LEGAT**: **88 PNG files** covering **19 screens** in French
  and English at 1x and 2x, with ordered tiles for long pages. This includes the
  organisation members, audit journal and instance accounts.
- Its portable `manifest.json` records the capture time
  (`2026-12-22T00:51:43.308Z`), Chromium engine version (`153.0.8010.12`), byte
  sizes, SHA-256 hashes and PNG dimensions. The output path is the
  repository-relative `docs/screenshots/reference`.
- Promotion was deliberate: captured into gitignored `tmp-captures/20261222-legat/`
  (**88/88**), then checked for hashes and dimensions. The French 1x set was reviewed
  on contact sheets; not every tile was inspected at full size. See
  `docs/VERIFICATION.md` §20.
- `tmp-captures/` remains gitignored and holds diagnostics only. Partial Obscura
  and Chromium campaigns are not reference sets and must not be copied here
  indiscriminately.

These files are evidence references, not an automated pixel-comparison baseline
for the current UI. `tests/integration/screenshot-references.test.ts` verifies
manifest completeness, file integrity, dimensions and the README selections.

Regeneration is deliberate: build, capture into a new `tmp-captures/<directory>`,
review the rendering and demo data, then replace the reference set and README
selections together with their manifest. Do not overwrite references from a
test run. The explicit Chromium fallback and the matched Obscura rendering check
are documented in `docs/VERIFICATION.md`.
