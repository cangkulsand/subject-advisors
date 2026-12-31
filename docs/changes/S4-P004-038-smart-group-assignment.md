# S4-P004-038 — Smart Group Assignment

2026-12-31 | Sprint 4 | P004 | UC20, UC23 | FR-H19, FR-C9 | READY_FOR_REVIEW

Implemented against main at `34644bb`. Codex substituted for the unavailable planning and implementation models. A separate Codex reviewer checked the implementation and fixes.

## 1. Plan

### Coordinator outcome

Today a coordinator chooses a group for each scheduled subject. Two subjects in the same group run at the same time, so students can select only one of them. The group cards show the subject mix, but the coordinator cannot see how many students could take both subjects.

Place **Smart groups** beside Refresh in the **Demand forecast** heading, directly above the group cards. Keep the blue header dedicated to the programme, centre, semester, reviewed count and **Advise me**. Advice recommends what to offer. Smart groups suggests where to place the subjects the coordinator chooses. Keep the existing manual controls available.

### First release

Start with a read-only preview. Then enable one confirmed save for selected pending subjects and unregistered approvals missing a group. Keep every existing valid group locked in the first release. Introduce optional moves of unregistered subjects during planning only after the concurrency checks pass. This makes the first release useful during an open selection window without changing any existing timetable placements.

Open the dialog only after loading a valid, editable forecast. If all eligible subjects are already grouped, explain that there is nothing to assign. Hide the action when selection has closed. Calculate across the whole selected programme, centre and semester, even when the table is filtered or paginated. Show this scope at the top of the dialog.

### Preview example for an open semester

The coordinator has reviewed **13 of 36** subjects, with **12 approved**, **1 not offered** and **23 pending**. The group split below is illustrative. Choosing three pending subjects produces this preview in the dialog.

| Card | Saved | Proposed | Change |
| --- | ---: | ---: | ---: |
| Group 1 | 4 | 5 | +1 |
| Group 2 | 3 | 4 | +1 |
| Group 3 | 3 | 4 | +1 |
| No class | 2 | 2 | Unchanged |
| Not offered | 1 | 1 | Unchanged |

Show **3 new approvals · 16 of 36 reviewed · 20 pending** above **Approve & apply**. In the group cards, display changes as **4 → 5** and show the proposed Core and Elective counts. Keep unchanged cards compact. Use the actual semester group count. This example does not require the algorithm to distribute subjects evenly when that would increase overlap.

The page behind the dialog stays at **13 of 36** until the save succeeds. Cancel leaves those values intact. A subject moving between groups, or an existing approval receiving its missing group, adds zero to Subjects reviewed. Show any remaining unassigned approvals separately, using the existing missing-group notice.

### Proposed interaction

1. **Choose subjects.** Include approved scheduled subjects as locked context. Preselect approved subjects that need a group and have no registrations. Show eligible pending subjects with checkboxes, initially clear. **Select recommended** selects only standard Offer recommendations using the same rule engine as Advise me, even if the advice panel has never been opened. Exceptions and subjects needing review require individual selection. Leave Do not offer recommendations available for manual decisions in the existing table. Keep an explicit count of new approvals.
2. **Preview groups.** Show the existing coloured group cards with subject codes, Core and elective counts, and warnings. A short summary might read **3 new approvals · 1 missing group fixed**. List only changes below the cards. Each row has the current group, proposed group, an editable group selector and **Why?**. A manual choice pins that subject when recalculating. Recalculate the summary before allowing a save.
3. **Review changes.** Show a clear explanation for each suggestion. For example, “12 students are eligible for both A and B. Group 2 keeps them apart.” Explain that eligibility estimates possible overlap. Actual registration clashes remain a separate measure. If a manual choice increases overlap, show the effect and allow the coordinator to keep it.
4. **Apply once.** Show exactly what will become visible to students. Use **Approve & apply** if any pending subjects are included and **Apply groups** otherwise. Allow **Cancel** until the coordinator submits. Show **Saving…** and prevent duplicate clicks while the request is in flight. Preview, recalculation and cancellation must leave decisions, audit and registrations untouched. After success refresh the demand table, advice decisions, group cards and audit history together.

Use a full-screen dialog on small screens. Reuse the existing typography, group colours, loading bar, focus management and table toolbar if filtering is needed. Show progress immediately, preserve choices on recoverable errors and discard the draft when the scope changes. Never auto-save when a filter changes.

### What may change

| Subject or semester state | Proposed behaviour |
| --- | --- |
| Approved and grouped | Always fixed in the first release. In a later release, allow explicit unlocking before selection opens if there are zero registrations. |
| Approved and missing a valid group | Suggest a valid group if there are zero registrations. Flag any registered case for manual review. |
| Pending | Include only by coordinator selection. Applying a group also approves the subject. |
| Student registrations exist | Always lock the subject. Never move, withdraw or replace a registration in this workflow. |
| Selection open | Allow additions and fixes to unregistered subjects without valid groups. Lock every existing valid assignment. |
| Closed, past or outside the assigned scope | No changes. Enforce this on the server. |
| Industrial Training, its report and Projects I and II | Use the catalogue setting `hasScheduledClass=false`. Keep the existing **Offer / Offered** action outside the solver. |
| Not offered, excluded, unavailable this semester or outside the live forecast | Never add, restore or move automatically. Include any existing valid assignments in group totals and mark missing evidence. |

Use groups 1 through the semester's `maxSubjects`, up to the existing limit of 9. This controls the number of timetable groups. It does not cap how many subjects a coordinator may place in one group. Keep the existing Core and elective mix warnings advisory.

### Assignment rules

Use a deterministic rule-based algorithm. No AI service or new student data collection is needed.

1. Build the same live, centre-scoped input as the demand forecast. Reuse `indexCurriculum`, `buildStudentContext` and `evaluateStudentSubject`. For each student collect distinct subjects with outcome `SUPPORTED` in their own curriculum. Exclude unqualified and unmet-prerequisite outcomes. Count a pair only if the student could take both within the semester subject and credit limits. Keep identities on the server.
2. Give each pair a weight equal to its number of shared eligible students. Sum weights for pairs placed in the same group. Lower scores indicate fewer potential conflicts. A student eligible for three subjects can contribute to three pairs, so never label this sum as a count of students. Keep the score internal and explain a specific pair when the coordinator selects **Why?**. Missing data is unknown. If there is no useful overlap evidence, label the preview **Balanced by subject mix only**.
3. Place locked and pinned subjects first. Process the remaining subjects by descending total pair weight, then eligible demand, then subject code and ID. For each placement compare the added overlap, number of group composition warnings, difference in group sizes, changes to existing assignments and finally group number, in that order. Reuse `summarizeOfferingGroups`.
4. Try deterministic moves and swaps among unlocked subjects. Accept only improvements to the same ordered criteria, with a bounded number of passes. Keep a baseline that preserves current groups and fills the same new subjects in code order using the lightest groups. Compare complete plans with the same subjects and pins. Keep the better result. Avoid promising a globally optimal solution or claiming clashes were prevented.
5. When only one group is available, show the unavoidable overlap. When there are no changes, explain why and disable Apply. If evidence is incomplete, identify affected subjects in **Why?**. Never invent a group, relax locks or drop a selected subject to improve a score.

**Worked example.** A is locked in Group 1 and C in Group 2. Twelve students are eligible for both A and B, and two for both B and C. With two groups available, suggest Group 2 for B. Under **Why?**, show “2 students could take B and C together. In Group 1, B would overlap with A for 12 students.” If B is pinned to Group 1, preserve the pin and show the higher estimate.

### Delivery sequence

1. **Shared engine and fixtures.** Add a pure assignment module and tests under `packages/shared/src/forecasting/`. Reuse `engine/demand.ts`, `offerings/groups.ts` and the existing recommendation classifications. Keep forecast and student recommendation outputs unchanged. Test the worked example before building the dialog.
2. **Read-only preview.** Extract reusable live input construction from `apps/api/src/modules/forecasting/live-routes.ts`. Propose `POST /api/coordinator/offering-decisions/group-preview` with scope, selected pending IDs, selected missing-group fixes and pinned groups. Reject requests to change an existing valid assignment in this release. Return the proposed changes, locked reasons, aggregate evidence, warnings and a revision tied to the inputs. Load the scope once per preview. Do not request individual student lists from the browser. Return no student identifiers and use no-store responses.
3. **Preview UI.** Add a dialog alongside `ForecastsPage.tsx`, coordinator client methods and concise help. Share the `SubjectCounter`, `GroupSummaryBar` and `StateBar` counting rules between saved and proposed rows. Use separate draft state so a preview cannot change the live progress bar. Mark the draft as needing recalculation when selections or pins change. Ignore late responses for older drafts. Keep the preview independently testable before enabling Apply.
4. **Atomic save.** Propose `POST /api/coordinator/offering-decisions/group-apply` with the preview revision, original selections and pins, expected decisions and exact reviewed changes. Extend `decisions-routes.ts`, `decisions-contracts.ts` and `decisions-repository.ts`. Recalculate on the server and reject a changed proposal. In one transaction acquire the existing decision locks in stable subject order, recheck scope, phase, catalogue flags, limits, decisions and registrations, and write one existing audit row per actual change. Coordinate with the existing student save locking strategy before enabling moves. If safe concurrent writes cannot be guaranteed, keep moves disabled. Never loop over individual browser saves.
5. **Recovery and release.** Reject stale previews with a conflict response and **Refresh preview**. Preserve still-valid selections for review and require another explicit Apply. Prevent duplicate submissions and audit entries. If a save times out, reload decisions and audit before offering a retry. Update shared contracts and `docs/api/forecasting-uc20.openapi.json`. Run independent review before each release.

The current forecasting repository sends an array of SQL statements in a transaction. Validate stale state inside the transaction before writing. The student save path in `apps/api/src/modules/offerings/repository.ts` takes a share lock on approved decision rows. Acquire conflicting row locks for affected existing approvals and recheck registrations in a subsequent statement after the locks are granted. Keep advisory locks for pending subjects with no decision row. Test both write orders against an isolated database. Treat a conflict as a reason to refresh the entire preview.

### Acceptance and verification

- [x] The two-group example places B in Group 2. Identical data in a different order yields identical assignments. Pinning B to Group 1 survives recalculation.
- [x] Reproduce the 13-of-36 example with fictional data. The modal projects 16 reviewed and 20 pending. Cancel leaves 13 reviewed. Applying once produces 15 approved, 1 not offered, 20 pending and three new audit entries. Replaying the request cannot duplicate approvals or audit rows.
- [x] Starting from a filtered table or page two gives the same result. Fixing one missing group changes its card and warning without increasing the reviewed total. Existing valid groups cannot be unlocked in the first release, including through a crafted request.
- [x] A standard recommendation becomes an approval only after selection and explicit confirmation. Exclusions, locked groups, existing registrations and no-class subjects remain untouched.
- [x] Cover mixed curricula, one and nine groups, lowered limits, zero demand, missing evidence, credit limits, duplicate records and unavoidable overlap. No automatic result scores worse than its comparable baseline.
- [x] Test coordinator and permitted admin access, cross-centre denial, closed windows, a registration or manual decision arriving during preview, tampered requests, transaction rollback and retries. Audit entries match actual changes exactly.
- [x] Check keyboard navigation, mobile width of 375 px, light and emulated dark browser preferences, loading, Cancel, retry and post-save refresh. Verify existing student selection and advice still enforce one subject per numbered group.
- [x] Run `npm.cmd test`, `npm.cmd run typecheck`, `npm.cmd run lint`, `node tools/coordinator/test-ui.mjs` with the readability guard, `npm.cmd run test:ui:offerings` and `npm.cmd run check:cloudflare`. Exercise concurrency and rollback on an isolated test database. Measure preview time on a representative synthetic cohort and confirm there are no per-subject network calls.

### Dependencies, risks and rollback

The existing group and audit columns should suffice. Confirm transaction support and P002 student-save concurrency during implementation. Revise this plan before any schema change. Eligibility can overstate actual demand, particularly for alternative electives. Keep the estimate visible as an estimate and retain manual control. Lecturer availability, rooms, exact times, automatic withdrawals, and changes to student pages or recommendation rules are outside this release.

To roll back, disable the new actions and routes together. Retain reviewed decisions and audit entries in the existing format. Coordinators can use manual group controls to correct individual assignments.

## 2. Implementation

Implemented locally in the development repository. The shared engine in `packages/shared/src/forecasting/smart-groups.ts` uses supported student outcomes and credit limits, compares a balanced baseline and tries up to three improvement passes with a budget of 6,000 swap trials. Scores are estimates and the search has no optimality guarantee.

The forecasting module shares the live inputs from `live-routes.ts` with `smart-groups.ts`. The decision router, contracts and repository support read-only previews and atomic confirmation. The server calculates a revision, rechecks the exact proposed changes, takes ordered locks, and writes decisions and audit records in one transaction through `group-transaction.ts`. Student identities stay on the server. Registered subjects, valid placements and no-class subjects cannot be moved. There is no AI call or database migration.

The coordinator client, ForecastsPage, SmartGroupsDialog and coordinator stylesheet add the workflow to Demand forecast. The browser retains the draft in memory until cancellation, scope change or success. Preview rows come from a fresh scoped snapshot and use the same group cards as the main table. A draft allows 128 changes to fit within the existing JSON size limit. Select recommended adds ordinary offers while preserving individual selections. Recalculate is explicit after changing pins.

The shared types and `docs/api/forecasting-uc20.openapi.json` document the two POST operations. The Postman CLI and connector were unavailable, so API discovery and verification used local callers, contracts and in-process HTTP tests.

## 3. Review

The implementation diff and new files were reviewed for coordinator access, closed semesters, locks, selection limits, repeat submissions, stale data, empty scopes and error recovery. Independent review identified two issues. A failed refresh could re-enable Apply on an obsolete preview, and excluded subjects could affect overlap weights. Both were corrected, covered by regression tests and passed follow-up review. Human review is pending.

- `npm.cmd test` passed 2,439 tests with 67 skipped. The disposable PostgreSQL suite ran separately through `node tools/admin/test-academic-database.mjs`. It observed the writer waiting on the student transaction and confirmed rollback after registration, retained picks, stale replay rejection, the raw previous group after a limit change, and audit counts.
- A local in-process route test took 48 ms for 500 synthetic students and 36 selected subjects. It used one cohort read and one catalogue read. This measurement excludes production network and database latency.
- The coordinator browser suite passed 104 checks with the readability guard. The group scenarios covered the 13-to-16 example, cancellation, manual pins, stale retry, failed refresh, keyboard return and a 375 px phone. Desktop and mobile screenshots were inspected. The admin shell retains its own palette under an emulated dark browser preference. The student offerings browser suite passed 85 checks.
- Type checking, lint, diff whitespace checks and the Cloudflare build and deployment dry run passed. Vite reported a client chunk over 500 kB. No production deployment was performed.

## 4. Changelog

2026-12-31 | S4-P004-038 | READY_FOR_REVIEW | Added Smart groups to Subjects Offered. The new group-preview and group-apply routes support conflict estimates, pinned changes, missing-group repairs and a single confirmed save. Existing offering_decision and offering_decision_audit tables are reused. Student registration behaviour, advice rules and manual controls remain unchanged.
