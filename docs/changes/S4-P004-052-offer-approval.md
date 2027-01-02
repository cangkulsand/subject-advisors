# S4-P004-052 — Approve subjects from the selected Offer group

2027-01-02 · Sprint 4 · P004 · UC20 and UC23 · FR-H15 and FR-H19 · main at ce3a32a · READY_FOR_REVIEW

## 1. Plan

The existing Review groups action opens the entire draft even when a coordinator has filtered Offer to a single group. The coordinator requested Approve for the selected tab only and removal of the Classes column.

- In the coordinator advice results, use Approve in place of Review groups. Within Offer, show a short confirmation for the current group or for all assigned Offer subjects in All groups. Exclude other decisions and unassigned subjects, support cancellation, and keep the existing draft controls and read-only restrictions. Keep the detailed whole-draft workflow available from the main All decision filter. Remove class sizes from the Offer rows on desktop and phone, preserving the detail in the subject dialog.
- Update RuleResults, OfferGroups, the coordinator advice styles, draft handling and forecast page as needed. Reuse the existing preview and apply contracts. A subset needs its own server revision with the displayed placements pinned. Reject mismatches, avoid duplicate saves, refresh counters and audit, and preserve other draft choices. Keep the existing recalculation requirement after edits.
- Avoid hidden approvals, in-flight double submits and stale revisions. No schema, API contract, algorithm, student page, shared library or deployment changes. Revert this UI and test change together to roll back.
- Verify single-group and all-group scope, mobile layout, missing groups, stale responses, cancellation, remaining drafts and other filters with tools/coordinator/test-ui.mjs and its readability guard. Run typecheck, lint, local build and diff checks. Request independent review. Codex substitutes for the unavailable named models.

## 2. Implementation

- OfferGroups.tsx passes the assigned subjects in the visible section(s) to the footer in RuleResults.tsx. Removed the class-size column and its mobile text in OfferGroups.tsx and rule-advice.css. The subject explanation still includes the breakdown.
- ForecastsPage.tsx uses the standard confirmation dialog for the filtered batch and refreshes the forecast, decisions and audit after success. The main All filter retains the detailed draft editor. Other decision filters limit approval to subjects explicitly added to the draft in that category.
- useGroupSuggestions.ts checks a new scoped preview for partial batches, pins the displayed groups for that request and applies only matching changes. The remaining choices and manual pins are preserved. The previous whole-batch revision cannot be reused after a save.
- Updated tools/coordinator/test-ui.mjs. No API, database or scoring changes.

## 3. Review

- Self-review covered the scoped diff, permissions, stale revisions, cancellation, activation by keyboard, no-write paths, duplicate submission protection and the unchanged server contract. Inspected the desktop, mobile and confirmation screenshots with fictional data.
- Independent Codex reviewer review052 found that an earlier approval or recalculation could update the remaining choices without updating the displayed advice. Compare every approved subject with the decision and code shown to the coordinator. Block approval on a mismatch. Hold the confirmation open through the forecast, decision and audit refreshes so an earlier reload cannot overwrite a later approval.
- All seven targeted Offer checks passed, covering Group 2 alone, cancellation, remaining groups, unassigned offers, manually added checks, stale decisions, category changes and 320px and 375px layouts. A test initially stopped waiting when the button text changed to Working. It now waits for the dialog to close.
- `npm.cmd test -- apps/api/src/modules/forecasting/live-routes.test.ts apps/web/src/features/coordinator/client.test.ts` passed all 65 tests. `npm.cmd run typecheck`, `npm.cmd run lint`, `npm.cmd run build:local` and scoped `git diff --check` passed. The build emitted the existing bundle size advisory.
- `npm.cmd run test:ui:coordinator` passed all 120 checks, including the readability guard, after the corrections. PASS — SELF-REVIEW. Independent Codex review passed. Human peer approval pending.

## 4. Changelog

2027-01-02 · S4-P004-052 · P004 · UC20 and UC23 · Changed, Tests

Replaced Review groups with Approve. An Offer group confirmation lists only that group's assigned subjects. All groups includes all assigned standard offers. Retained the remaining draft, removed Classes from the Offer list, and kept the detailed class sizes in subject information. Existing preview and save routes are unchanged. No migrations, configuration changes or release actions.

Verification passed as detailed in section 3. Final status READY_FOR_REVIEW.

### Release follow-up, 2027-01-02

The user requested deployment after the mock history updates. Release only the five coordinator files, the coordinator UI test and this record. Both repositories start at ce3a32a. Repeat the scoped approval tests and production build checks, migrate and verify the shared development database, then fast-forward the production repository to the same reviewed commit. Check the active Cloudflare version and compare the published assets to the build. The previous Worker version is 4f3b9e67-3bdf-46a2-b75c-f78b149983a2 for rollback. The separate mock data updates are already live and must not be replayed.

Release preflight passed all seven scoped browser checks, 65 route and client tests, and typecheck. The shared development database had no pending migrations. The verification command completed successfully.
