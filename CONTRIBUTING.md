# Contributing to ASTRÉE MS CONSULTING

Thank you for considering a contribution. ASTRÉE MS is a local-first GDPR records tool
— contributions that strengthen pedagogy, correctness of legal content, security or
accessibility are especially welcome.

## Current state of the project

- The repository is **private until stop point A** (SPEC §30.4); external
  contributions open when the project goes public. Until then, contributions happen
  through the project owner.
- Version `0.1.0`, pre-release; first public release planned as `1.0.0`.
- The local source and E2E gates are **green at doc time** (**252 tests in 29
  files**, **10/10 Playwright tests**). See [docs/VERIFICATION.md](docs/VERIFICATION.md)
  for dated evidence and scope; no GitHub Actions run is claimed yet.

## How to contribute (once public)

1. **Open an issue first** for anything beyond a typo: bug reports and feature
   requests use the issue templates. Security vulnerabilities go through
   [private reporting](SECURITY.md#reporting-a-vulnerability), never a public issue.
2. **Fork, branch, commit** with [Conventional Commits](https://www.conventionalcommits.org/)
   (`feat:`, `fix:`, `docs:`, `test:`, `chore:`…).
3. **Open a pull request** against `main`. Merges require **green CI**.

## Definition of done (SPEC §27)

A change is complete when:

```sh
npm run check       # typecheck + lint + unit/integration/security/mcp/content tests
npm run test:e2e    # Playwright end-to-end
```

both pass, and the PR includes:

- `npm run check:contrast` for brand/token changes, plus `actionlint` for workflow
  changes when available;
- tests covering the change (unit, integration, security, MCP or content as
  appropriate);
- documentation updates (this repo treats docs as part of the feature);
- a `CHANGELOG.md` entry under *Unreleased*.

## Coding rules (SPEC §2, non-negotiable)

- **Strict validation**: every input passes a strict zod schema; unknown fields are
  rejected.
- **Audit everything**: each business mutation writes its audit event in the same
  transaction; actor/source come from the server context, never from the request.
- **API-first and parity**: every feature is an `/api/v1` operation; UI, API and MCP
  stay equivalent. Declare new operations in `src/server/openapi/catalog.ts` with
  honest `ui`/`api`/`mcp` flags; parity exceptions are limited to SPEC §16.2.
- **Never weaken a security guard** to make a test pass.
- **One migration per schema change**; never edit a published migration.
- **Exact dependency versions**; no new dependency without discussion (local-first:
  check it makes no outbound call at runtime).
- **No secrets, no real personal data**: test and demo data are fictional.
- **Languages**: code, identifiers and comments in **English**; every user-visible
  string in **French and English** (`src/web/lib/i18n/fr.ts` and `en.ts`);
  user-facing documentation may quote French legal terms.
- **Biome** for lint and format (`npm run lint`, `npm run format`).

## Legal content contributions

Content in `content/` is legal material: every element needs a **source URL**,
consultation date, version and `verificationStatus`, plus an offline copy when
possible. Citations must be **word for word**. Follow
[docs/CONTENT.md](docs/CONTENT.md) — automatic tests check citations and FR/EN
parity, and human counter-verification happens before each release. Do not present
unverified content as confirmed.

## Licence

By contributing, you agree that your contributions are licensed under the **MIT
Licence** (see [LICENSE](LICENSE)).
