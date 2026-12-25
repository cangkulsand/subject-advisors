# S4-P002-001 — Student offerings advice and selection layout

- **Status** Implemented and reviewed locally, existing lint findings recorded
- **Date** 2026-12-26
- **Owner** P002 / Student offerings, Sprint 4 follow-up
- **Branch** Local main with existing uncommitted changes. Preserve them.
- **Requirements** UC08–UC10 and FR-C9. Preserve the existing System advice integration and UC11–UC12 recommendation behaviour.
- **Planning model** Codex substituted for the unavailable Gemini planning model.
- **Reviewer** Independent Codex review completed

## 1. Plan

### Objective / problem

Give students immediate feedback when they request advice. Show their subject list once when they review or revisit saved choices. Keep a compact summary within reach while they browse.

The existing advice panel opens with a spinner, “Thinking…” and placeholders. A refresh leaves earlier advice visible. The current page renders a 320px sidebar in every mode, repeating the detailed list in Review and Saved. The sidebar repeats totals and wraps group pills beside codes.

### Scope and requirements

Follow the approved design, [offering groups amendment](../requirements/srs-amendment-2026-12-17-offering-groups.md), S4-P004-027, S4-P004-028 and [theme guide](../themeguide.md). Preserve the burgundy theme, step indicator, category counts, prerequisite details, eligibility, search, withdrawals, selection window and group rules. No changes to coordinator screens, API contracts, storage, migrations, advice calculations, registration or deployment. Loading feedback makes the wait visible. It does not reduce server processing time.

| Stage | Layout | Actions |
| --- | --- | --- |
| Select | Advice above a compact sticky left summary and the existing grouped catalogue. On mobile use a single column with the existing sticky bottom summary and access to the full selection. | Remove, clear, cancel changes and review |
| Review | One full-width card with semester, totals and detailed subjects. No sidebar or mobile selection bar. | Confirmation checkbox, Back to selection, Confirm and save |
| Saved while open | Same card with a green check, Saved and an outlined Edit offerings action in its header. | Edit returns to Select with saved choices |
| Closed | One read-only card with persisted choices or an explicit empty state. Preserve unresolved clash warnings. | No advice, edit, remove or save controls |

### Proposed implementation

Work in apps/web/src/features/offerings/ unless a different path is given.

1. **Make the wait visible in OfferingsAdvicePanel.tsx and offerings.css.** Reuse the existing request, abort controller and duplicate-click guard. On click, open the panel immediately and show “Analyzing…” with a spinner, an indeterminate burgundy bar and “Finding your best subject combination…” Explain that advice considers prerequisites, timetable groups and graduation plans. Reassure students that requesting advice leaves their picks unchanged. Keep browsing available. Use a polite status region outside any busy subtree. No percentages or fabricated stages.
   - At five seconds, if still pending, change the status to “Still working…” Clear the timer on completion, failure, abort, retry and unmount. Do not delay a fast response.
   - Transition smoothly to results or the existing no-result state. On failure offer Retry. During refresh, label the previous result clearly and preserve it and valid Undo on failure. Keep Apply and Undo semantics intact. Respect reduced motion with static feedback.
2. **Separate selection state from display in OfferingsPage.tsx.** Derive rows, totals and warnings from one list of IDs per mode. Select and Review use the full draft regardless of search. Saved uses the most recently confirmed selection, including the immediate save response. Closed must use persisted picks even if the window expires mid-edit. The current mode changes to saved on closure while rows still derive from draft. Check local save state and refresh authoritative data if needed. Never label unsaved edits as saved.
3. **Compact the Select sidebar.** Render the aside only in Select. Show My selections, semester and year, saved or unsaved status, and one pair of labelled subject and credit meters. Use configured limits, falling back to counts without a meter when unavailable. Put the code and accessible remove button on one line and plain group text plus credits underneath. Reserve prominent warnings for clashes or missing assignments. Retain hidden-pick notices and existing review guards. Verify the summary scroll target after applying advice from another mode.
4. **Combine Review, Saved and Closed.** Share one detailed list and totals component. Switch the outer grid to one full-width column and reset explicit grid positions. Use Subject, Group and Credits columns. Keep names, category, history, prerequisites and eligibility under the code. On narrow screens stack metadata without duplicating rows. Retain the planning-only reminder. Move confirmation, navigation, errors and retry inside the Review footer. Preserve focus on stage changes and the draft on a failed save.
5. **Finish responsive styling and tests.** Use typography.css tokens, visible keyboard focus and text alongside colour. Keep the sticky bar clear of the last row. Extend tools/offerings/test-ui.mjs and the offerings testing harness and advice fixtures. Keep the tools/ui/readability.mjs guard. Reuse existing grouped selection helpers and client interfaces.

### Reduce reading on the student page

Approved wording for implementation. Keep the approved interactions. Use the shorter text below in place of the longer examples above. Remove repetition before shortening labels or hiding details. Keep the existing type sizes.

| Where | Suggested visible text | What to remove or move |
| --- | --- | --- |
| Advice loading | “Finding your best subject combination…” then “Still working…” after five seconds | Replace the first message in place. Keep “Your picks won’t change.” Put calculation details under the existing How the advice works control. Avoid a second loading sentence on the button. |
| Advice applied | “Added to draft” and Undo | Replace “Added to your picks” plus “Not saved yet.” Keep the unsaved state clear beside the save action. |
| Selection totals | “Subjects 3/3” and “Credits 8/12” | Remove the repeated totals sentence. Give meters accessible names such as “8 of 12 credits”. |
| Numbered groups | “Choose up to one per group.” | Show once above the list. Remove repeated “pick one” hints. Keep the rule in each group’s accessible description. |
| No class | “No timetable clash. Limits still apply.” | Show once per section. |
| Nothing offered | “No subjects offered yet.” | Remove “Nothing confirmed yet.” |
| Search hides picks | “2 picks hidden by search. Both still count.” | Adapt to the count and actual cause. Say “1 pick hidden by search. It still counts.” for one. Never blame search for semester or history exclusions. |
| Review | “I confirm my picks for Semester 2, 2026/2027.” and “Saving does not register you for classes.” | Use the actual term. Keep the distinction beside the checkbox and once in Saved. |
| Saved | “Saved” and “Edit offerings” | Use one status in the header. Omit the duplicate footer status. |

Keep subject names, credit values, deadlines, prerequisite details, eligibility blockers, clash resolution, withdrawal notices and failed-save instructions visible. Consolidate overlapping history warnings into one message with the records link and explain which checks are unavailable. Keep optional background in the existing help panel. Never rely on colour or hover to convey a restriction.

### Acceptance criteria

- [x] Check desktop and mobile for one totals summary per card, one loading message at a time and no repeated group instructions. Verify “Finding your best subject combination…” changes to “Still working…” after five seconds if the request is pending. Test singular and plural hidden picks, unavailable history and the registration reminder. Update affected UI text assertions while retaining accessible names and behaviour checks.

- [x] A delayed request shows feedback before the response, changes message at five seconds and sends one request on repeated clicks. A fast response never shows a late message. Abort, retry and failed refresh leave no stale timers or lost choices.
- [x] A student can browse while waiting. Advice changes the draft only when applied. Undo restores the prior draft when valid.
- [x] For Semester 2 of 2026/2027, SECI2143 (Group 2, 3 credits), SECJ3032 (No class, 2) and SECJ3323 (Group 3, 3) show 3/3 subjects and 8/12 credits. Each appears once in the combined card. No empty sidebar space remains.
- [x] Same-group replacement, No class, unset groups, coordinator moves, hidden picks, eligibility and both limits retain existing behaviour.
- [x] Review requires confirmation. Back preserves edits. Failed save retains the draft. Save, reload and Edit agree. Closing mid-edit shows only persisted selections.
- [x] At 320px, 375px, tablet and desktop widths, all actions remain reachable with no horizontal overflow, clipped metadata or obscured content. Keyboard and reduced-motion checks pass.

### Verification plan

Run from the repository root after implementation.

~~~sh
npm.cmd run typecheck:offerings
npm.cmd run lint:offerings
npm.cmd run test:offerings
npm.cmd run build:offerings
npm.cmd run test:ui:offerings
~~~

Use controlled delayed, successful, empty and failed advice responses. Capture desktop and mobile screenshots of loading, Select, Review, Saved and Closed. Record command results, screenshots, changed files and any unverified cases below before independent review.

### Risk / assumptions / rollback

The existing advice endpoint returns a single response. A timer represents elapsed time only. Preserve prior advice on failed refresh and guard against stale saved data when the selection window closes. Keep the advice and layout edits independently reversible. Revert only this change’s components, CSS and tests, preserving pre-existing local work. No data rollback is needed.

## 2. Implementation

Implemented locally on 2026-12-26. No deployment, migration, API, algorithm or environment changes.

- apps/web/src/features/offerings/OfferingsAdvicePanel.tsx shows immediate and five-second feedback, keeps previous advice during refresh and supports retry. Request completion respects the student’s current focus.
- OfferingsPage.tsx and offerings.css provide shared totals, the compact selection sidebar and a single combined card for Review, Saved and Closed. Closed rows and eligibility use confirmed IDs. Copy and status messages are shorter.
- testing/ui-harness.tsx and tools/offerings/test-ui.mjs cover the Semester 2 example, delayed and failed requests, closing mid-edit, responsive layouts, reduced motion and Undo focus.
- During review we removed the automatic scroll to the sidebar after applying advice. This keeps Undo visible on mobile. The sticky bar still shows the totals.

## 3. Review

Independent Stage 3 review by a separate Codex agent found no blockers. The listed Gemini model was unavailable. The initial browser run caught the page heading taking focus from Undo. The independent reviewer flagged the sidebar scroll. Both were corrected and verified in the final run.

- npm.cmd run typecheck:offerings and npm.cmd run build:offerings passed.
- npm.cmd run test:offerings passed 269 tests with 9 skipped.
- npm.cmd run test:ui:offerings passed 83 browser checks using test fixtures. The suite checks readability, light and dark mobile layouts, reduced motion, keyboard behaviour and selection persistence. The example was checked at 320, 375, 768 and 1280px.
- Inspected the loading, desktop and mobile screenshots under dist-offerings/review. See advice-wait.png, saved1280.png, review375.png and saved320.png.
- ESLint passed for all changed TypeScript and JavaScript files. git diff --check passed for the affected tracked files. npm.cmd run lint:offerings still reports two existing explicit-any errors in packages/shared/src/offerings/eligibility.test.ts at lines 9 and 28. That unrelated test file is unchanged.
- Local verification only. Live advice latency and production data were not tested.

## 4. Changelog

2026-12-26 — Recorded the approved advice feedback and stage-specific layouts. No application changes or runtime tests.

2026-12-26 — Added suggested shorter wording, duplicate removal and readability checks.

2026-12-26 — Implemented and verified advice loading feedback, shorter copy, selection meters, combined cards and closed-view persistence.
