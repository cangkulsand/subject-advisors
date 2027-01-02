# S4-P004-047 — Use one Smart Groups entry point and clarify the draft action
2027-01-02 | P004 | UC20, UC23 | APPROVED

## 1. Plan

In coordinator advice, replace the ambiguous “Include” button with “Add to draft” in the results and subject popup. Update the shared DraftGroup control in RuleResults.tsx and its checks in tools/coordinator/test-ui.mjs. Retain the subject code in the accessible name and the existing draft action. Approval, group calculations, other roles, APIs, data and dependencies are outside this change.

The coordinator also requested removal of the standalone Smart groups button from Demand forecast. Keep Refresh and the existing Advise me → Review groups path, including the Back option to choose subjects. Remove the unused loading flag in useGroupSuggestions.ts while keeping cancellation. Update ForecastsPage.tsx and adapt the browser scenarios and their fixtures to enter through advice. Verify keyboard focus, missing groups, cancellation, stale previews, and batch approval from that path. Restore the removed action and associated tests together to roll back.

Verify the visible and accessible names, draft edits without approval, and narrow layouts with the Rule advice and Smart groups browser checks. Run type checking, lint and git diff --check. Revert the label and test edits together if the longer label fails to fit. Codex substitutes for the unavailable workflow models.

The user requested deployment after the changes. Check both main branches, run local and Cloudflare checks, verify the shared development database, sync the reviewed changes to the production repository and verify the live build. Keep unrelated files out of the release.

## 2. Implementation

RuleResults.tsx now shows “Add to draft” in both places. ForecastsPage.tsx keeps Refresh and removes the standalone Smart groups button. useGroupSuggestions.ts keeps request cancellation and drops the loading flag used only by that button. The browser tests in tools/coordinator/test-ui.mjs enter through Advise me, then Review groups. The multi-page example in tools/coordinator/fixtures.mjs uses the same advice rules on first load and recalculation, with three recommended subjects.

## 3. Review

Inspected the scoped diff. Type checking and lint passed. The unit suite passed 2,444 tests with 67 skipped. All 11 Rule advice and six Smart groups browser checks passed, including readability, keyboard cancellation and draft approval. Neon development verified with no pending migrations. All 109 coordinator browser checks passed in the full run. Inspected the desktop and mobile screenshots. Independent Codex review found no release blockers. The Cloudflare dry run passed with the existing bundle size warning.

## 4. Changelog

2027-01-02 | Changed | APPROVED | Coordinators use Advise me → Review groups to open Smart groups. Add to draft leaves approval for the confirmation step. No API, assignment rule or schema changes. The user requested deployment.
