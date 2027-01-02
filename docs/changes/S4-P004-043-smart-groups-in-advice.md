# S4-P004-043 — Group suggestions inside Advise me
2027-01-02 | P004 | UC20, UC23 | READY_FOR_REVIEW

## 1. Plan

Give coordinators one place to review what to offer and where it could fit. Keep group placement advisory until confirmation. Codex prepared this plan in place of the unavailable planning model.

### Coordinator interaction

1. Keep the existing blue programme, centre and semester header, Advise me button, loading animation and rule reference. Run a single scoped calculation across the entire forecast. A search, filter or page change must not alter the proposed groups.
2. Show the coloured group suggestion next to each recommendation inside the existing results. Use a concise row with subject, recommendation and class sizes, reason, group and actions. Stack these fields on phones. Keep the existing 41% Unverified warning distinct from 41 waiting on a prerequisite.
3. Start the draft with standard offers and eligible unregistered approvals needing a group. Offer as exception and Needs a check require an explicit inclusion before calculating their placement. Keep Do not offer and out-of-scope subjects out of automatic assignment. Show saved groups as locked. For no-class subjects retain Offer or Offered with no numbered group.
4. Open the existing Why? dialog to explain both the offer decision and group placement. For example, “12 students could take both subjects. Group 2 keeps them apart.” Show whether evidence came from recommended combinations or broader eligibility. Label estimates clearly. Never display individual student identifiers.
5. Let the coordinator include or remove draft rows, pin a different group, unpin and recalculate. Keep the existing Smart groups entry beside Refresh as a shortcut into the same draft. Use one preview and confirmation flow for both entry points. Preserve the existing manual controls in Demand forecast.
6. Show before and after counters and separate new approvals from missing group fixes. Review groups opens the existing confirmation view. Approve & apply or Apply groups performs a single batch save. Cancel discards the draft. No records change when advice is opened or filtered. On stale data, retain valid choices and require a new preview. A failed refresh must keep Apply disabled.

### Why? — Make the deciding rule easier to spot

In **How the rules applied**, give the deciding row a stronger green left border, a pale green background and a bold rule title. Replace the inline suffix with a dark green **✓ Deciding rule** badge with white text. Keep the rule number visible and the explanation directly below the title. On narrow screens, wrap the badge onto its own line without splitting the label.

Use the existing matched rule from `primaryExplanation` in `RuleResults.tsx`. Show exactly one badge for the offering recommendation, including **Needs a check** and **Do not offer**. The tick identifies the reason for the recommendation. It never indicates coordinator approval. Keep other rows neutral and warnings orange. Hide the decorative tick from assistive technology and keep the label readable without colour.

In the separate **Why this group?** section, use the same visual treatment with **✓ Group reason** when one grouping rule explains the placement. Show the actual evidence, including a pin or fallback when applicable. If several factors contributed, summarise them together without claiming that one rule decided the outcome.

### System advice ⓘ — Smart groups

Use the existing **Advice Rules** modal in `AdviceRulesPage.tsx`. Keep the three views **How it works**, **Rules** and **Settings**. The info icon opens **How it works** even before the coordinator runs Advise me.

After the four offering decisions, add this short explanation and a **View grouping rules** link that opens the Smart groups section in **Rules** within the same modal.

> **Smart groups**
>
> Students can take only one subject per timetable group. We try to separate subjects recommended together, giving priority to students near graduation. You can review and adjust suggestions before saving.

In **Rules**, put one expandable **Smart groups** section between R8 and W1–W4. Keep the eight offering rules and four warnings unchanged. Use these four plain-language rules in order.

1. **Keep existing groups.** Valid assignments and subjects with registrations stay locked. Subjects without a scheduled class need no group. Your pinned choices stay fixed when you recalculate.
2. **Protect graduation plans.** First try to separate subjects recommended together for students near graduation. Then consider subjects recommended together for other students.
3. **Reduce likely clashes.** Prefer separate groups when many students could take both subjects within the semester limits. Eligibility estimates possible demand. Actual registrations may differ.
4. **Balance the groups.** When overlap is equal, favour a mix of Core and Elective subjects, then similar subject counts. If there is no overlap evidence, show **Balanced by subject mix only**.

Keep the general rules in the info modal and the specific evidence in each subject’s **Why?** dialog. For example, “A is in Group 1 and C is in Group 2. Twelve students are eligible for both A and B, while two are eligible for both B and C. Placing B in Group 2 affects fewer students.” Show the actual fallback used when combination data is unavailable. Release the graduation-priority wording with the matching scoring logic. Opening the modal must never run advice, change a draft or save decisions.

### Assignment logic

Use the existing live snapshot, eligibility checks and offering rules. Keep the forecast decision and its minimum-enrolment and break-even rules independent of the suggested group.

- Reuse the deterministic student recommendation logic in `packages/shared/src/recommendations/offerings-advice.ts`. The current student path skips unassigned groups. Build a separate planning input using the proposed offerings before assigning timetable groups. Avoid circular scoring in which the draft groups suppress the very pairs being measured. Preserve the existing student registration rules and check feasibility again after assignment.
- Honour locked groups, registrations, exclusions, pins, credit limits and group limits first. Among feasible plans, prioritise keeping subjects recommended together for students near graduation apart, then all other recommended pairs, then general supported eligibility overlap. Break ties by group composition warnings, size balance and stable group number. Use the existing bounded improvement search and compare against a baseline under the same locks.
- Keep prerequisites and graduation impact in the existing recommendation logic. Do not treat a request as proof of eligibility or count recommended combinations as confirmed choices. If student recommendations cannot be computed, explicitly fall back to eligibility, then subject mix. No external AI call or per-student HTTP requests.
- Use one server-side snapshot for recommendations and placements. Reuse the shared Smart Groups calculation and atomic confirmation route. Tie the revision to the new evidence and selected draft. Update affected types, the API description and fixtures together. Preserve existing clients and decisions during rollout.

### Verification and rollback

Test **Why?** on desktop and at 320 and 375 px. Confirm the R4 graduation exception example has one visible **✓ Deciding rule** badge, W1 stays orange, and the group explanation remains distinct. Check the label on a Do not offer result and when the saved decision differs. Verify readable contrast, no horizontal scrolling, keyboard focus return and unchanged recommendation results.

Extend `tools/coordinator/test-ui.mjs` to open ⓘ by keyboard, follow **View grouping rules**, and reach the same section from **Rules**. Verify R1–R8 and W1–W4 still work, the text fits at 320 and 375 px, Escape restores focus, and opening help triggers no advice or group requests. Check that the wording matches the solver’s priority order and fallback cases. Roll back the new explanation alongside the matching scoring logic.

Test the worked 12-versus-2 overlap example, a near-graduation pair competing with a larger general pool, pinned changes, incomplete evidence, exceptions, one and nine groups, no-class subjects, registrations and closed windows. Verify identical results across filtered and unfiltered views. Check the 13-of-36 example, read-only preview, keyboard and mobile interactions, stale recovery, one audit per change and unchanged student registration checks. Measure the extra computation on a synthetic cohort before enabling it. Run unit, coordinator, student and database checks plus independent review. Roll back the inline entry and scoring change together, preserving all saved decisions and the working standalone dialog.

## 2. Implementation

Codex implemented the approved plan and substituted for the unavailable Stage 2 model. The coordinator advice panel and Smart groups shortcut now share a draft, a review dialog and the existing atomic confirmation endpoint. The draft covers the whole programme and centre, including rows hidden by filters. Manual decisions remain available in Demand forecast. Refreshing or saving an individual decision invalidates old suggestions.

The shared solver now uses the deterministic student recommendation engine on proposed subjects. It respects saved groups, leaves draft groups out of that first calculation and checks each recommended set for clashes after placement. It compares near-graduation pairs, other recommended pairs, supported eligibility, subject mix and group sizes in that order. No student identifiers are returned. No external model runs.

To bound the cost of planning, identical histories share a calculation. Each preview budgets up to 2,000 candidate subsets across distinct histories, using an upper bound before ranking. Graduation cohorts come first, then the most frequent histories. Histories that do not fit use eligibility. The review identifies eligibility-only estimates and partial coverage. Where there is no overlap, it shows the mix-only fallback. The existing 128-subject batch limit still applies.

The optional includeGroups=1 query on GET /api/coordinator/forecast-live/advice returns the scoped preview with the offering results. The semester, student cohort and catalogue are each loaded once. POST preview and apply still validate the live window, scope and draft. The revision includes all three overlap matrices. Updated the shared types, client, OpenAPI description and test fixtures. No migration, live data update, merge or deployment.

## 3. Review

Independent Stage 3 review used a separate Codex agent in place of the unavailable review model. The initial review identified inaccurate lock labels, stale advice after a refresh and misleading eligibility-only wording. All three were corrected and the recheck passed. An additional review confirmed the single semester read and the independent checks on save. Human review remains pending.

- The full unit suite passed 2,444 tests with 67 skipped. Coverage includes the 12 versus 2 example, priorities, credit limits, locks, pinned clashes, stale or replayed revisions, scope checks and closed windows.
- All 107 coordinator browser checks, 85 student offering checks and the focused admin rules check passed. The coordinator checks cover both entry points, cancel, failed refresh, stale recovery, filters, the 13-of-36 example, keyboard navigation, readability and phone layouts. Inspected the desktop and 320 px R4 highlight and the mobile draft.
- Disposable PostgreSQL tests passed, including the registration race, rollback, audit and replay. Type checking, lint, whitespace checks and the Cloudflare dry run passed. The existing large JavaScript bundle warning remains.
- In one local focused test run, the synthetic 500-student, 36-subject preview took 52 ms with broad eligibility fallback and 64 ms with 20 repeated histories and eight subjects remaining. These timings include test fixtures and exclude production network and database latency.
- Postman workspace access was unavailable. Checked repository callers, the shared contract, OpenAPI and in-process HTTP tests locally.

## 4. Changelog

2027-01-02 | READY_FOR_REVIEW | Added inline Smart groups in Advise me, a shared review flow, graduation-aware recommendations, G1–G4 in the rules modal, and distinct deciding-rule and group-reason badges. No deployment.

2027-01-02 | PLANNED | Proposed inline suggestions, shared preview, Smart groups rules in the System advice info modal and a stronger deciding-rule highlight in the **Why?** dialog.
