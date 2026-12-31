# S4-INT-002 — Student calculator experience
2026-12-31 | Integration and P001 | UC28 and UC29, FR-A13–21, NFR-U11, NFR-D9–10 | READY_FOR_REVIEW

## 1. Plan
Integrate the reviewed P001 calculator branch d3247c1 into 0a76d3b by Git merge. Preserve the UC26 curriculum confirmation browser fixture and test dropped by the handoff. Leave P001 budget.ts, cgpa.ts and calculation tests byte-identical. Only change the student presentation, interaction state, loading, tests and the required route and navigation integration. Keep the shared clients, GET-only requests, temporary data, illustrative editable grade scale and retake rules. No API, storage, database, fee or policy changes. No push or deployment.

Keep live results visible with a blue summary on each calculator, shorten repeated instructions, add search by subject name or code, preserve hidden B and tab edits, confirm populated resets, improve keyboard focus, align the grade comparison with edits and show errors once. Allow budgeting without academic history and retry only the failed data. Check against the December 27 requirements and the shared typography, dialog and navigation patterns. Allow removal of the new feature by reverting this merge relative to its first parent.

Run calculator and full unit checks, integration UI including UC26, typecheck, lint, Cloudflare dry run, diff and source parity. Inspect populated and empty states, comparisons, error and retry behaviour, keyboard, narrow screens and dark mode with fictional data. Independent Codex review substitutes for unavailable workflow models. Live student acceptance remains separate.

## 2. Implementation
Integrated the owner branch in the development working tree. Kept both math modules and their original tests. Restored the UC26 browser check and fixture. The student route uses the shared shell and profile gate. Created independent read states for curriculum, saved offerings and records so students can budget if other services fail. Added live estimates, budget progress and comparison, preserved Option B, accessible reset confirmation, subject search, keyboard support, optional grade settings and comparison that follows grade edits. The UI suite covers 320, 390, 768 and 1440 pixels, dark mode, search and record retry. No live account, server or database changes.

## 3. Review
PASS — SELF-REVIEW. The independent Codex review confirmed that budget.ts, cgpa.ts and calculators.test.ts match d3247c1. It identified one recovery gap. Added Retry saved offerings so a failed request no longer requires leaving the page. Verified that the manual budget and subjects survive both retries. A keyboard test initially reopened the picker after Enter. Prevented the default action and checked Enter, Escape, removal focus and reset cancellation. Human review remains pending.

npm test passed 2,425 tests with 67 skipped. npm run typecheck, npm run lint and npm run check:cloudflare passed. The build retains its bundle size warning. node tools/integration/test-ui.mjs --installed passed 119 checks, including the restored UC26 coverage. After the retry and narrow-screen refinements, reran the seven calculator checks, unit suite, typecheck, lint and dry run. All passed. Inspected comparisons, grade projections, dark mode and narrow screens with mock Clerk and API data. No institutional policy or live-account validation was performed.

## 4. Changelog
2026-12-31 | S4-INT-002 | Integration and P001 | UC28, UC29 | Added, Changed, Tests, Docs | READY_FOR_REVIEW

Added Calculators in the student shell with a live budget and CGPA summary, searchable subjects, optional settings and protected resets. The temporary comparisons use the original P001 calculations and existing read-only clients. No migration or production change.
