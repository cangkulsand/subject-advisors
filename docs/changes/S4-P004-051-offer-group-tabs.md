# S4-P004-051 — Group tabs in coordinator Offer advice

- **Status** READY_FOR_REVIEW
- **Date** 2027-01-02
- **Sprint and owner** Sprint 4, P004
- **Related use cases** UC20 and UC23, FR-H15 and FR-H19
- **Branch** main, local changes based on ec0baa0
- **Reviewer** Independent Codex review completed by review051. Codex substituted for the unavailable named planning, implementation and review models. Human approval pending.

## 1. Plan

### Objective and scope

The coordinator currently sees the same priority sections on Offer as on All. Follow the group tabs preview for Subjects Offered → Advise me → Offer so coordinators can review the proposed timetable together and inspect a single group. Keep All as the entry point and preserve ranking inside each group. Leave the other decisions, rule engine, student view and confirmation workflow unchanged.

### Proposed implementation

- Update the coordinator RuleResults view and rule-advice styles. Use the shared table toolbar with the requested group tabs inside Offer. Display compact subject, eligibility, class sizes and draft controls with the existing info dialog and group colours.
- Derive the available numbered groups and counts from the current preview and outstanding Offer subjects. Prioritise pins and handle removals, additions and unplaced rows with Unassigned. Preserve the ordinary list when no editable preview exists.
- Reuse the existing draft and batch review. Filters are local to the screen. No new requests, API changes, migrations, shared dependencies, changes to other owners' files or deployment.

### Acceptance and verification

- [x] All groups shows every pending Offer by group, including beyond ten subjects. Selecting a numbered group shows only its subjects. Counts reflect the current draft.
- [x] Pin, unpin, remove, add, recalculate, review and cancel work across filters. The info dialog still explains the recommendation. No save occurs when filtering or editing a draft.
- [x] Desktop and phone layouts keep controls readable and support keyboard navigation. Other advice tabs and the read-only fallback continue to work.
- Add coverage in tools/coordinator/test-ui.mjs. Run the coordinator browser checks with the readability guard, typecheck, lint, local build and diff checks. Inspect desktop and mobile screenshots and request independent review.

### Risks and rollback

Avoid stale assignments and counts, hidden subjects after moving a row, and lost keyboard focus. Use the configured number of groups. Revert the scoped UI and test changes to restore the prior presentation.

## 2. Implementation

- Added OfferGroups.tsx in apps/web/src/features/coordinator. It partitions every outstanding standard offer by current placement and reuses the same draft lookup as the picker. An Unassigned filter appears for offers without a placement. Filter controls use the shared toolbar and the existing pressed-button pattern.
- Updated RuleResults.tsx and rule-advice.css for compact eligible counts, exact class sizes, near-graduation and warning text, group colours, phone layout and a footer that reviews the whole draft. Other decisions keep their priority order and ten-row expansion. The original info and confirmation dialogs remain available.
- Added two tests and extended the closed-window check in tools/coordinator/test-ui.mjs using the existing fictional fixtures. No new service calls or changes to storage, schema, dependencies or shared contracts.

## 3. Review

- Self-review covered the diff, scope, read-only fallback, empty groups, ordering, draft consistency, keyboard focus, responsive layout, privacy and unchanged contracts. No changes to permissions or data access.
- Initial typecheck caught potentially missing indexed array entries. Explicitly handling missing placements fixed this. `npm.cmd run typecheck`, `npm.cmd run lint`, `npm.cmd run build:local` and scoped `git diff --check` passed. Vite warned about the main bundle exceeding 500 kB.
- `npm.cmd run test:ui:coordinator` passed all 115 browser checks with the readability guard. Inspected desktop and 375px screenshots. Improved the active count contrast and accessible names after inspection. Also checked Unassigned at 320px.
- Independent review and a new failing keyboard test identified the same problem when changing groups inside the info dialog. Closing it now focuses the moved info button or, if the subject left the current filter, the active group button. The two targeted Offer checks and closed-window inspection passed after the fix. The independent reviewer verified the correction.
- **Outcome** PASS — SELF-REVIEW. Independent Codex review passed. Human peer approval pending.

## 4. Changelog

- **2027-01-02 · S4-P004-051 · P004 · UC20 and UC23 · Changed, Tests** — Grouped outstanding Offer recommendations in the coordinator forecast view. Added live subject counts, scoped filtering, compact rows and keyboard focus restoration. Review groups continues to cover the entire draft.
- **Compatibility** UI only. Existing requests, rules, database and saved decisions are unchanged. No migration, configuration or deployment steps were taken.
- **Verification** All 115 checks passed again after the focus fix. See section 3 for build and review evidence. Human review pending.
- **Final status** READY_FOR_REVIEW
