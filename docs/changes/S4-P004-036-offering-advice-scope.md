# S4-P004-036 — Limit advice to the demand forecast
2026-12-29 | P004 | UC20, UC23 | READY_FOR_REVIEW

## 1. Plan
The owner identified administrator-excluded and short-only subjects in Do not offer during a Normal semester. Apply the demand table’s existing availability predicate before ranking. Keep in-scope subjects with low or zero eligible demand, all actionable categories, and existing saved-decision and request history.

GET /api/coordinator/forecast-live/advice will omit subjects flagged excluded or semesterTypeExcluded. Counts, rankings, warnings, the first ten results and copied tables must cover the remaining subjects only. Keep the route parameters, authorization and response shape unchanged. Raw forecast data and legacy POST retain their current contracts. No hardcoded subjects or blanket category filters. Roll back the shared filter and contract description together.

Test mixed and empty scopes, priority and exports with the unit, GET and browser suites. Run typecheck, lint, build, independent review and UI inspection. Codex substitutes for unavailable workflow models.

## 2. Implementation
Shared inDemandForecast between the demand table and rule ranking. The two existing flags remove administrator exclusions and incompatible semester types before any recommendations are counted, ordered or exported. Kept the standalone availability checks, the raw forecast, saved decision and request paths intact. Updated OpenAPI, the empty message and R1 reference. The Postman CLI and connected workspace were unavailable. Reviewed the local callers and tested GET in process.

The regression suite uses UKQT3001 and SECD3761 as fictional exclusions, includes a 31% warning case, and verifies the empty result and ordinary below-minimum demand. All 2,404 unit tests passed with 67 skipped. Typecheck, lint, Cloudflare build and the admin rules check passed.

## 3. Review
PASS — SELF-REVIEW. Independent Codex review found stale wording in How it works and confirmed its correction. Added assertions for the scope and low-demand explanation. A comparison test caught an extra R1 heading in the exported instructions. Reworded the guide to keep eight numbered rules. All 100 coordinator browser checks passed with the scope change. Repeated the ranking check, 10 advice checks, admin reference check, unit suite, typecheck, lint and build after the copy correction. All passed with 67 unit tests skipped and the existing bundle size warning. Reviewed the filtered list with fictional data. The OpenAPI JSON parses and git diff --check passed. Human review remains pending.

## 4. Changelog
2026-12-29 | S4-P004-036 | P004 | UC20, UC23 | Changed, Tests, Docs | READY_FOR_REVIEW

Coordinator recommendations use the demand forecast availability checks before ranking. Do not offer retains available subjects with insufficient demand and no exception. Permissions, saved decisions and response structure remain unchanged. No migration or deployment.
