# S4-P004-033 — Advice Rules for staff
2026-12-29 | P004 | UC20, UC23 | READY_FOR_REVIEW

## 1. Plan
The owner chose an in-page coordinator modal and the existing admin menu. Keep the shared catalogue, overview, rule groups, thresholds and terms. Open Rules without leaving Subjects Offered. From Why, highlight the matching rule and return to that subject when closed. Preserve existing bookmarks. Keep the admin page read-only. No API, calculation, database or deployment changes.

Verify keyboard focus, Escape, close button, narrow screens, dark mode, unchanged URL and saved state, admin access and coordinator navigation. Run typecheck, lint, browser checks and build. Revert this UI change alone for rollback. Codex substitutes for unavailable workflow models.

## 2. Implementation
The coordinator sidebar now omits Advice Rules. The card opens the Rules section, the info icon opens How it works and the subject trace opens the rule that decided the recommendation. The same native dialog includes collapsible stages, Settings, terms and the existing credit. It retains page state and restores focus on close. Old coordinator links show the dialog over Subjects Offered, and setup and empty scopes retain access to the reference. The admin route and menu stay in place. Both views reuse the same rules, settings and terms.

Focused checks passed for desktop, narrow layouts, dark mode, bookmarks, admin reference and opening the matched rule from a subject. Inspected the desktop and mobile previews and corrected wrapping in the overview.

## 3. Review
PASS — SELF-REVIEW. A separate Codex review found no material issues. Human review is pending. npm run test:ui:coordinator passed all 100 checks including the old bookmark, empty forecast and modal state. The focused admin Advice Rules browser check passed. npm test passed 2,399 tests with 67 skipped. Typecheck, lint, git diff --check and the Cloudflare build passed with the existing Vite chunk size warning. Browser checks used local fixtures.

## 4. Changelog
2026-12-29 | S4-P004-033 | P004 | UC20, UC23 | Changed, Tests, Docs | READY_FOR_REVIEW

Added an in-page Advice Rules dialog for coordinators and removed their sidebar link. Preserved the admin menu and shared reference content. The previous coordinator URL opens the dialog for existing bookmarks. Updated UI coverage and README. No changes to calculations, API, database, credentials or deployment. Local checks passed as recorded above.
