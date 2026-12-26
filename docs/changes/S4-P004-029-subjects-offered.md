# S4-P004-029 — Subjects Offered
2026-12-26 | Sprint 4 P004 | UC20 and UC23, FR-H19 | Local main | Codex substituted for unavailable Gemini models

## 1. Plan
Rename Offering Forecast to Subjects Offered in staff navigation, title and linking copy. Keep the forecasts URL and identify the demand forecast separately from registrations. Match Student Offerings with a blue scope summary, progress based on decided rows across all filters, a compact table with group accents, and shared animated advice. Group numbers and warning text remain explicit. Preserve scope selection, toolbar, approvals, no-class restrictions, move confirmations, audit, closed states and the Overview. No API, database, or deployment changes.

Change coordinator views and styles, extract shared student visuals and extend browser checks. Verify navigation, real decision counts, colour consistency, pending advice and reduced motion, phone widths, keyboard controls and student regression with typecheck, focused lint, unit tests, both UI suites and integrated build. Roll back by reverting this UI change together with the shared component extraction.

## 2. Implementation
Updated coordinator navigation, the heading and import links. Kept /coordinator/forecasts and the existing shared toolbar. The scope header now shows decision progress across the full subject list while decisions are open. Demand forecast separates the estimates from registration data. Summary tiles, group menus and approved rows use the student colours. Subject details share one metadata line where space permits.

Extracted AdviceLoading and offering-visuals.css for both roles. The coordinator sees “Checking demand and class sizes…” followed by “Still working…” on longer waits. Existing advice stays available on refresh. The loader respects reduced motion. Added a coordinator browser check for progress, filters, group colours, loading and phone layout.

## 3. Review
Independent Stage 3 review found no blocking issues. Recaptured the phone previews from the top to avoid a sticky header across the full-page screenshot. Replaced the test delay with a controlled pause of the advice response and reran the focused check successfully.

Passed typecheck, targeted ESLint, git diff --check, unit tests (2,378 passed, 67 skipped), 95 coordinator and 85 student offerings browser checks with readability guards, and the Cloudflare build. Vite warned about the main bundle size. Inspected desktop, loading, mobile and mobile results previews in .wrangler/coordinator-review/ using fictional data. No live database or deployment actions.

## 4. Changelog
2026-12-26 — Planned the coordinator redesign.
2026-12-26 — Implemented and verified Subjects Offered and shared advice feedback locally.
