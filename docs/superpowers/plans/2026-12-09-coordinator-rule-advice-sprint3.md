# Coordinator Rule-Based Advice (Sprint 3) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Owner update (26 December 2026).** Keep **Advise me**, the blue panel, the ⓘ explanation, the nodding robot and mint loading bar. Calculate on demand. Credit successful results with **Powered by Sharhan’s rule engine**. Student AI remains unchanged.

**Implementation update (26 December 2026).** [S4-P004-032](../../changes/S4-P004-032-numbered-offering-advice.md) implements all 16 rules, including the originally deferred R9 and R10, and all four warnings. GET supplies the new advice. POST retains compatibility. The notes and checklist below preserve the original sprint split for reference.

**Goal:** Replace the coordinator's three-category advice on Subjects Offered with the deterministic rule model from the 5 Dec proposal (Sprint 3 part), and let coordinators and admins see which rule decided each subject.

**Architecture:**
- A pure rule engine in `packages/shared/src/forecasting/rule-advice/` evaluates each live-forecast subject through stages A–E. It returns a decision, class sizes, a priority level, warnings and a step trace (ids and outcomes only).
- One shared copy module turns ids and numbers into every sentence the UI shows, so tests and the later comparison study use the same text.
- The existing advice route returns the engine output, and the coordinator AI path (OpenRouter) is removed.
- The UI has three parts:
  - a rewritten advice panel;
  - a "Why?" trace dialog;
  - a read-only Advice Rules page for coordinator and admin.

**Tech Stack:** TypeScript, React 19 + Vite SPA, plain CSS, Vitest (`npm test`), Playwright browser checks (`npm run test:ui:coordinator`, `npm run test:ui:admin`), Cloudflare Workers API.

**Spec:**
- **Rule model:** `docs/proposals/2026-12-05-coordinator-rule-based-advice.docx` (Draft 2), sections 3.1–3.5.
- **Sprint split** (owner, 2026-12-09):
  - Sprint 3: R1–R8, R11, R12–R15, R16 levels 1/2/3/6/7, W1–W4, T1 and T4, rules only.
  - Sprint 4: R9, R10, R16 compulsory/elective split, T2 and T3.
- **Comparison study** (owner, 2026-12-09, Dr Adila): the system stays rules only. The same data is pasted into ChatGPT on the web, and its answers are compared with the rule results. The system only supplies the data, a matching result table and a comparison script (Task 9). The student AI on Semester offerings is unchanged.
- **UI design:** `docs/superpowers/specs/2026-12-09-coordinator-rule-advice-ui-design.md` (Fable). The mockup is `rule-advice-mockup.html` in the session scratchpad. Copy, classes, states and accessibility come from that spec. Tasks cite its sections rather than repeating them.

## Global Constraints

- **Rules only.** The coordinator client calls our authenticated advice endpoint once per click. No external model call or AI-generated wording. The same inputs give the same recommendations.
- **The model never saves.** Only the coordinator's click does, through the page's existing `request(row, status)`. That keeps the withdraw confirmation, toasts, stale handling and audit.
- **Settings:** T1 = `NEAR_GRADUATION_SEMESTERS` (2, `packages/shared/src/forecasting/engine/policy.ts`); T4 = 30%. T2 (50%) and T3 (2) are listed as "Coming later" and are unused.
- **Numbering:** rule ids keep the proposal's numbers (R1…R16, W1…W4). Priority levels keep 1, 2, 3, 6 and 7 so Sprint 4 can add 4 and 5.
- **Names:**
  - Decisions are `'OFFER' | 'OFFER_EXCEPTION' | 'CHECK' | 'DO_NOT_OFFER'`.
  - UI labels are Offer · Offer as exception · Needs a check · Do not offer (spec §3).
  - Saved statuses stay Pending / Approved / Not offered.
- **Copy rule (owner):**
  - Short plain labels, no helper text.
  - No codes or symbols (E, MIN) as labels.
  - Rule ids appear only as small tags in the trace and on the Rules page, never in the panel.
  - Copy is verbatim from spec §4.3, §5.2 and §6.
- **Accessibility and layout:** text ≥ 13px (readability guard); staff breakpoint 760px; 375px without sideways scroll except the filter chips; controls 44px. Accessibility follows spec §9.
- **Dark mode:** the new CSS uses tokens only (spec §8). Turning on a staff dark theme is out of scope.
- **Repo rules:** commits carry no Claude Co-Authored-By line. Tests and screenshots use fictional data only.

## Review Focus

1. **Borders:**
   - E = MIN − 1 gives R11 (Do not offer).
   - E = MIN and E = MIN + 1 give R6 (Offer).
   - E = MIN − 1 with one near-graduation student gives R7.

   Pinned in Task 2.
2. **No usable class size rule with real demand:** R4 (Needs a check) with the right problem text, never a crash or a 0-class Offer. Pinned in Tasks 2 and 4.
3. **No exception size (XMAX null):** R13 is skipped ("No exception class size"), not treated as 0 or as MAX. Pinned in Tasks 2 and 4.
4. **Uneven split:** 53 students in 2 classes gives [27, 26], and the sizes always add up to E. Pinned in Task 2.
5. **W4 after a save:** the chip and apply button update the moment a decision saves, with no refetch. Pending never warns, and Needs a check never warns. Pinned in Tasks 4 and 6.

---

## File Structure

| File | Responsibility |
|---|---|
| `packages/shared/src/forecasting/rule-advice/catalogue.ts` (new) | `ADVICE_RULES`, `ADVICE_SETTINGS`, ids and types |
| `…/rule-advice/evaluate.ts` (new) | `evaluateSubject`: stages A, B, C and W1–W3 for one subject, with trace |
| `…/rule-advice/rank.ts` (new) | `ruleAdvice`: all subjects, R16 level, sort, counts |
| `…/rule-advice/copy.ts` (new) | Every UI sentence: labels, row reason, chips, classes text, trace lines, W4 |
| `…/rule-advice/index.ts` (new) | Re-exports |
| `packages/shared/src/forecasting/advice.ts` + test (delete in Task 6) | Old 3-group ranking |
| `apps/api/src/modules/forecasting/ai-advice.ts` + test (delete) | Coordinator OpenRouter writer |
| `apps/api/src/modules/forecasting/live-routes.ts`, `index.ts`, `contracts.ts` | Route returns the rule advice; `adviceWriter` is dropped |
| `apps/web/src/features/coordinator/client.ts` | `getOfferingAdvice` → `RuleAdvice` |
| `apps/web/src/features/coordinator/AdvicePanel.tsx` (rewrite), `advice-visibility.ts` (delete) | Panel (spec §4) |
| `apps/web/src/features/coordinator/AdviceTraceDialog.tsx` (new) | "Why?" dialog (spec §5) |
| `apps/web/src/features/coordinator/AdviceRulesPage.tsx` (new) | Rules page (spec §6), used by both workspaces |
| `apps/web/src/features/coordinator/coordinator.css` | New classes from spec §4.2, §5.1 and §6 |
| `CoordinatorRoutes.tsx`, `admin/AdminShell.tsx`, `admin/AdminRoutes.tsx`, `admin/staff-navigation.tsx` | Menu links, routes, `rules` icon |
| `tools/coordinator/test-ui.mjs`, `tools/coordinator/fixtures.mjs`, `tools/admin/test-ui.mjs` | Browser checks |
| `…/rule-advice/compare.ts` (new), `apps/web/src/features/coordinator/compare-visibility.ts` (new), `tools/coordinator/compare-advice.mjs` (new) | ChatGPT comparison: copy data, copy result, agreement table |

---

### Task 1: Rule catalogue, settings and types

**Files:** create `packages/shared/src/forecasting/rule-advice/catalogue.ts`, `catalogue.test.ts`, `index.ts`

**Interfaces — Produces:**
- `type RuleId = 'R1' | … | 'R16'`; `type WarningId = 'W1' | 'W2' | 'W3' | 'W4'`; `type RuleStage = 'A' | 'B' | 'C' | 'D' | 'E'`
- `type AdviceDecision = 'OFFER' | 'OFFER_EXCEPTION' | 'CHECK' | 'DO_NOT_OFFER'`
- `const ADVICE_RULES: ReadonlyArray<{ id: RuleId | WarningId; stage: RuleStage; active: boolean }>`, in proposal order
- `interface AdviceSettings { nearGraduationSemesters: number; uncertainWarningPercent: number }`
- `const ADVICE_SETTINGS = { T1: { value: NEAR_GRADUATION_SEMESTERS, active: true }, T2: { value: 50, active: false }, T3: { value: 2, active: false }, T4: { value: 30, active: true } } as const`
- `const SPRINT3_SETTINGS: AdviceSettings = { nearGraduationSemesters: ADVICE_SETTINGS.T1.value, uncertainWarningPercent: ADVICE_SETTINGS.T4.value }`

- [ ] **Step 1: Write failing tests:**
  - `it('lists R1–R16 then W1–W4 in proposal order with stages')`:
    - the ids are in order;
    - R1–R5 are stage A, R6–R11 B, R12–R15 C, R16 D, W* E.
  - `it('only R9 and R10 are inactive')`.
  - `it('T1 is the near-graduation policy, T4 30%, T2 and T3 inactive')`.
- [ ] **Step 2:** Run `npx vitest run --config vitest.auth.config.ts packages/shared/src/forecasting/rule-advice`. Expected: FAIL (module not found).
- [ ] **Step 3:** Implement as in Interfaces.
- [ ] **Step 4:** Run. Expected: PASS.
- [ ] **Step 5:** Commit `feat(forecast): rule catalogue and settings for rule-based advice (S4-P004-<next>)`.

### Task 2: Evaluate one subject with a trace

**Files:** create `…/rule-advice/evaluate.ts`, `evaluate.test.ts`

**Interfaces:**
- **Consumes:**
  - `LiveSubject` (`forecasting/live.ts`)
  - `CapacityResolution` (`engine/capacity.ts`)
  - `OfferingDecisionStatus` (`forecasting/offering-decisions.ts`)
  - Task 1 types
- **Produces:**
  - `interface AdviceFacts { eligible: number; uncertain: number; nearGraduation: number; blocked: number; classRule: { minimum: number; breakEven: number; normalMaximum: number; exceptionMaximum: number | null } | null; classRuleProblem: 'NO_CLASS_TYPE' | 'NO_RULE' | 'CONFLICT' | 'INVALID' | null }`
    - `blocked` is `breakdown.prerequisiteNotMet`, or 0 when breakdown is null.
    - `classRuleProblem` maps the capacity issue: `CLASS_TYPE_MISSING`→`NO_CLASS_TYPE`, `NO_ACTIVE_CAPACITY_RULE`→`NO_RULE`, `AMBIGUOUS_CAPACITY_RULE`→`CONFLICT`, `INVALID_CAPACITY_RULE`→`INVALID`.
  - `interface TraceStep { id: RuleId | WarningId; stage: RuleStage; outcome: 'MATCHED' | 'NOT_MATCHED' | 'SKIPPED' }`
  - `interface EvaluatedSubject { subjectId: number; subjectCode: string; subjectName: string; status: OfferingDecisionStatus; facts: AdviceFacts; decision: AdviceDecision; decidedBy: RuleId; classSizes: number[]; shortBy: number | null; warnings: Exclude<WarningId, 'W4'>[]; trace: TraceStep[] }`
  - `function evaluateSubject(subject: LiveSubject, capacity: CapacityResolution, status: OfferingDecisionStatus, settings?: AdviceSettings): EvaluatedSubject`
  - W4 is not computed here. It depends on the live saved status and is worked out with `savedDiffers` in Task 4.

- [ ] **Step 1: Write failing tests.** Use a `subject({ eligible, uncertain, near, blocked, excluded, semesterTypeExcluded })` helper and a configured rule of MIN 10, BE 15, MAX 40, XMAX 45.
  - **Worked example (proposal §3.5, Sprint 3):**

    | Case | Input | Expected |
    |---|---|---|
    | A | E 52, N 3 | OFFER by R6, `[26, 26]`, warnings `[]` |
    | B | E 6, N 2 | OFFER_EXCEPTION by R7, `[6]`, `['W1']` |
    | C | E 7, U 5 | CHECK by R8, `[]`, `['W2']` |
    | D | E 6, blocked 12 | DO_NOT_OFFER by R11 (R9 is inactive), shortBy 4, `['W3']` |
    | E | E 43 | OFFER by R6, `[43]` (R13) |
    | F | E 3 | DO_NOT_OFFER by R11, shortBy 7 |

  - **Gates:**
    - excluded → R1;
    - semesterTypeExcluded → R2;
    - E 0, U 0 → R3;
    - CONFIGURATION_REQUIRED `AMBIGUOUS_CAPACITY_RULE` with E 12 → CHECK by R4 with classRuleProblem `CONFLICT`;
    - E 0, U 4 → R5.
  - **Gate order:** excluded with no rule gives R1, and E 0, U 0 with no rule gives R3 (not R4).
  - **Borders:** E 9 → R11 with shortBy 1; E 10 → R6; E 11 → R6; E 9 with N 1 → R7.
  - **No exception size:** E 43 with exceptionMaximum null → `[22, 21]`.
  - **Uneven split:** E 53 → `[27, 26]`; E 81 with MAX 40 and XMAX null → `[27, 27, 27]`. The sizes add up to E.
  - **W3:** blocked 10 with MIN 10 → W3; blocked 10 with no rule → no W3.
  - **Trace for F, in order:**
    - R1–R5 NOT_MATCHED;
    - R6, R7 and R8 NOT_MATCHED;
    - R9 and R10 SKIPPED;
    - R11 MATCHED;
    - R15 MATCHED;
    - W1, W2 and W3 NOT_MATCHED.
  - **Trace for A:**
    - R7–R11 SKIPPED;
    - stage C is R12 MATCHED, R13 NOT_MATCHED.
  - **Trace for E:** stage C is R12 MATCHED, R13 MATCHED.
  - **Trace when a gate decides:** for an R1 subject, every B-stage step is SKIPPED.
- [ ] **Step 2:** Run. Expected: FAIL.
- [ ] **Step 3:** Implement:
  - **Stage A** (first match decides):
    - R1 `excluded`
    - R2 `semesterTypeExcluded`
    - R3 E = 0 ∧ U = 0
    - R4 capacity not CONFIGURED
    - R5 E = 0 ∧ U > 0
  - **Stage B** (first match decides):
    - R6 E ≥ MIN
    - R7 N ≥ 1 ∧ E < MIN
    - R8 E + U ≥ MIN
    - R9 and R10 always SKIPPED
    - R11 otherwise, with shortBy = MIN − E
  - **Stage C:**
    - OFFER adds R12 (n = ⌈E / MAX⌉) and R13. R13 is MATCHED when XMAX ≠ null ∧ n > 1 ∧ E ≤ (n − 1) × XMAX, and then n − 1 classes are used.
    - OFFER_EXCEPTION adds R14 (`[E]`).
    - Any other decision adds R15 (`[]`).
    - E is split evenly, with the remainder going to the first classes.
  - **W1:** classSizes non-empty ∧ min(classSizes) < BE.
  - **W2:** E + U > 0 ∧ 100 × U ≥ percent × (E + U).
  - **W3:** rule configured ∧ B ≥ MIN.
  - W steps are added to the trace in every case.
- [ ] **Step 4:** Run. Expected: PASS.
- [ ] **Step 5:** Commit `feat(forecast): evaluate one subject through the Sprint 3 rules with a trace (S4-P004-<next>)`.

### Task 3: Rank all subjects (R16) and counts

**Files:** create `…/rule-advice/rank.ts`, `rank.test.ts`

**Interfaces:**
- **Consumes:** `evaluateSubject`, `resolveCapacityRule`, `EngineCapacityRule`.
- **Produces:**
  - `type PriorityLevel = 1 | 2 | 3 | 6 | 7`
  - `interface RuleAdviceSubject extends EvaluatedSubject { level: PriorityLevel }`, whose trace ends with `{ id: 'R16', stage: 'D', outcome: 'MATCHED' }` before the W steps
  - `interface RuleAdvice { programmeId: number; learningCentreId: number; targetSemesterId: number; targetType: 'NORMAL' | 'SHORT'; calculatedAt: string; settings: AdviceSettings; counts: Record<AdviceDecision, number>; subjects: RuleAdviceSubject[] }`
  - `function ruleAdvice(subjects: LiveSubject[], rules: readonly EngineCapacityRule[], learningCentreId: number, statuses: ReadonlyMap<number, OfferingDecisionStatus>, settings?: AdviceSettings): Pick<RuleAdvice, 'subjects' | 'counts' | 'settings'>`

- [ ] **Step 1: Write failing tests:**
  - `it('orders by level, then near graduation, eligible, code')`: give Task 2's A–F plus an R1 subject (E 0), shuffled.
    - The order is B (level 1), A (2), E (3), C (6), then D, F and the R1 subject at level 7, in that order (eligible 6, 3, 0).
  - `it('counts each decision')`: `{ OFFER: 2, OFFER_EXCEPTION: 1, CHECK: 1, DO_NOT_OFFER: 3 }`.
  - `it('a missing status is PENDING')`.
  - `it('R16 sits between the class and warning steps')`.
- [ ] **Step 2:** Run. Expected: FAIL.
- [ ] **Step 3:** Implement. The levels are:
  - 1 = OFFER_EXCEPTION by R7
  - 2 = OFFER with N ≥ 1
  - 3 = OFFER
  - 6 = CHECK
  - 7 = DO_NOT_OFFER

  Sort by level, then N descending, E descending, then `subjectCode.localeCompare`.
- [ ] **Step 4:** Run. Expected: PASS.
- [ ] **Step 5:** Commit `feat(forecast): rank rule advice by priority (S4-P004-<next>)`.

### Task 4: Shared copy (every sentence the UI shows)

**Files:** create `…/rule-advice/copy.ts`, `copy.test.ts`

**Interfaces:**
- **Consumes:** Tasks 1–3 types.
- **Produces:**
  - `decisionLabel(d: AdviceDecision): string` and `decisionChip(d): string` (spec §3)
  - `levelHeading(level): string`, `levelText(level): string` (spec §3 order table)
  - `classesText(sizes: number[]): string` (spec §4.3; `''` for none)
  - `rowReason(s: RuleAdviceSubject, targetType: 'NORMAL' | 'SHORT'): string` (spec §4.3, one per `decidedBy`; R4 by `classRuleProblem`, with `INVALID` → "Class size rule has invalid numbers")
  - `advisedStatus(d): 'APPROVED' | 'REMOVED' | null`
  - `savedDiffers(status: OfferingDecisionStatus, d: AdviceDecision): boolean` (W4: false for PENDING and for CHECK)
  - `warningChips(s, status, settings): Array<{ id: WarningId; text: string }>` (spec §4.3; W4 from `savedDiffers`)
  - `traceSections(s, ctx: { targetType; settings; rank: number; total: number; status: OfferingDecisionStatus }): Array<{ stage: RuleStage; heading: string; lines: Array<{ kind: 'MATCHED' | 'NOT_MATCHED' | 'SKIPPED' | 'WARNING'; text: string; ids: string[]; decision?: AdviceDecision }> }>`
    - Uses spec §5.1 and §5.2.
    - Skipped rules in a section collapse into one `Not checked` line carrying all their ids.
    - When a gate decided, the Decision section is one line, `Not needed`.
    - R9 and R10 never appear.
    - W4 is added from `ctx.status`.

- [ ] **Step 1: Write failing tests.** Each assertion is the spec's exact text:
  - `classesText([26,26])` = `2 classes of 26`; `([27,26])` = `2 classes of 27 and 26`; `([6])` = `1 class of 6`; `([])` = `''`.
  - `rowReason` for each of R1–R8 and R11 using Task 2 cases. For example B gives `2 near graduation, 6 eligible (minimum 10)` and F gives `7 short of the minimum (3 of 10)`.
  - `warningChips` for B gives `Below break-even (15)`; C gives `42% uncertain`; D gives `12 waiting on a prerequisite`.
  - **W4 (Review Focus 5):**
    - `savedDiffers('REMOVED','OFFER')`, `('REMOVED','OFFER_EXCEPTION')` and `('APPROVED','DO_NOT_OFFER')` are true.
    - `('PENDING', any)`, `(any, 'CHECK')` and `('APPROVED','OFFER')` are false.
  - `traceSections` for spec §5.2's worked example (B, rank 1 of 7, PENDING) gives exactly the lines listed there:
    - gates `No:` ×5;
    - `6 eligible, minimum 10: not enough`;
    - matched `2 students near graduation would be delayed` with decision OFFER_EXCEPTION;
    - `Not checked` with ids `['R8','R11']`;
    - `Exception: 1 class of 6`;
    - `Listed 1 of 7: exception for students near graduation`;
    - warning `6 in a class, break-even 15: may not cover its cost`;
    - W4 `No saved decision yet`.
  - R13 not-matched variants (Review Focus 3):
    - A (52 students, 2 classes, 52 > 45) gives `52 do not fit in 1 class of up to 45`. This uses the singular "class" for 1, a small fix to the spec's `{fewer} classes`.
    - XMAX null gives `No exception class size`.
    - E 30 (one class) gives `Already one class`.
  - R13 matched: E gives `43 fit in 1 class of up to 45: one class fewer`.
  - Singular forms: `1 student near graduation would be delayed`.
  - R4 with `NO_CLASS_TYPE` gives `No class type set`.
- [ ] **Step 2:** Run. Expected: FAIL.
- [ ] **Step 3:** Implement with the templates from spec §3, §4.3 and §5.2. `{targetType}` is lower-case `normal`/`short`. `percent` = round(100 × U ÷ (E + U)).
- [ ] **Step 4:** Run. Expected: PASS.
- [ ] **Step 5:** Commit `feat(forecast): wording for rule advice, rows and trace (S4-P004-<next>)`.

### Task 5: API returns the rule advice; coordinator AI removed

**Files:**
- Modify:
  - `apps/api/src/modules/forecasting/live-routes.ts:19,77-112` (route method POST → GET)
  - `live-routes.test.ts` (advice cases near line 147)
  - `index.ts:11,52`
  - `contracts.ts` (drop `adviceWriter`)
  - `apps/web/src/features/coordinator/client.ts:1,53,266` and its `offeringAdvice` parser, which becomes a `ruleAdvice` parser checking the fields of `RuleAdvice`
- Delete: `apps/api/src/modules/forecasting/ai-advice.ts`, `ai-advice.test.ts`

**Interfaces:**
- **Produces:**
  - `GET …/forecast-live/advice?<scope>` → `{ data: RuleAdvice }`
  - With no students in scope, `subjects: []` and every count is 0.
  - `client.getOfferingAdvice(scope, signal): Promise<RuleAdvice>`

- [ ] **Step 1: Update tests to fail first:**
  - GET returns `data.subjects[i].decision/decidedBy/classSizes/level/trace` and `data.targetType`.
  - POST gets 405.
  - No students gives empty subjects and zero counts.
  - The log line is `{ event: 'offering_advice', actor, programmeId, learningCentreId, subjects }` with no student identity.
  - In `client.test.ts`, the parser rejects a response without `subjects`.
- [ ] **Step 2:** Run `npx vitest run --config vitest.auth.config.ts apps/api/src/modules/forecasting apps/web/src/features/coordinator/client`. Expected: FAIL.
- [ ] **Step 3:** Implement with `ruleAdvice(liveSubjectsOf(request), request.capacityRules, scope.learningCentreId, statuses)`. `targetType` comes from the resolved target semester. Remove the coordinator writer, its `AI_ADVICE_MODELS` use in forecasting, and the `adviceWriter` dependency. Keep `modules/ai/openrouter.ts`, because the student writer imports its helpers.
- [ ] **Step 4:** Run the same command. Expected: PASS. Typecheck still fails in `AdvicePanel.tsx`; Task 6 fixes it, so commit Tasks 5 and 6 together if each commit must typecheck.
- [ ] **Step 5:** Commit `feat(forecast): advice route returns the rule model; coordinator AI removed (S4-P004-<next>)`.

### Task 6: Advice panel (spec §4)

**Files:**
- Rewrite: `apps/web/src/features/coordinator/AdvicePanel.tsx`
- Modify:
  - `ForecastsPage.tsx`: render the panel without `coordinatorAdviceEnabled`; pass `targetType`, `onDecide = request`, `statusOf(subjectId)` from live decisions, `editable`, and `rulesHref`
  - `coordinator.css`: new classes from spec §4.2; remove the lane, fill and AI classes
  - `tools/coordinator/fixtures.mjs`: `adviceOf` returns a `RuleAdvice` built from the worked example
  - `tools/coordinator/test-ui.mjs`
- Delete: `advice-visibility.ts`, `packages/shared/src/forecasting/advice.ts`, `advice.test.ts`

**Interfaces:**
- **Consumes:** `RuleAdvice`, `classesText`, `rowReason`, `warningChips`, `advisedStatus`, `savedDiffers`, `decisionLabel`, `decisionChip`, `levelHeading`, and the page's existing `request(row, status)`.
- **Produces:**
  - `AdvicePanel({ client, scope, targetType, statusOf, editable, onDecide, onPick, rulesHref })`
  - `onWhy(subjectId)` opens Task 7's dialog.

- [ ] **Step 1: Replace the AI-advice browser checks** (test-ui.mjs lines ~549–600, "AI advice: …") with failing checks:
  - `advice: runs on demand, filter chips with counts, rows in priority order under four headings`:
    - no request on page load or scope change. Click **Advise me** to expand the panel and run the rules once. Ignore double clicks while busy. Cancel stale requests on scope changes.
    - the chips read `All 7`, `Offer 2`, `Exception 1`, `Needs a check 1`, `Do not offer 3`;
    - the first row is SECJ4383 with badge `Offer as exception`, `1 class of 6`, reason `2 near graduation, 6 eligible (minimum 10)` and chip `Below break-even (15)`;
    - no element contains `R7` (no ids in the panel).
  - `advice: Approve saves through the page and turns into the saved status, W4 chip updates without a refetch`:
    - click `Approve SECJ4383` and select a group. Submit APPROVED with that group through the current decision flow. For subjects without a scheduled class, only No group (no class) is available. The row then shows `Approved`;
    - focus moves to `Why Offer as exception for SECJ4383`;
    - `state.adviceHits` is still 1;
    - set a Removed subject that the advice offers: the chip `Saved as Not offered` and `Approve` are shown.
  - `advice: Needs a check has Show in table, which filters the table`.
  - `advice: read-only after selection closes shows saved status and Why?, no apply buttons`.
  - `advice: 30+ subjects shows 10 then Show all {n}; changing the filter resets to 10`.
  - `advice: animated robot and progress bar, then rule credit or Retry`. Check the existing “Checking demand and class sizes…” status, slow feedback, reduced motion, fast successful responses, error recovery and previous advice on refresh. Assert the rule credit occurs once per result and no AI label appears.
  - `advice: 375px has no sideways scroll except the chips; buttons ≥ 44px`, with a screenshot.
  - Update the `S4-P004-012` order check at line ~430: the panel is still above the Subjects card.
- [ ] **Step 2:** Run `npm run test:ui:coordinator`. Expected: FAIL on the new checks.
- [ ] **Step 3:** Implement per spec §4.1–§4.5. Reuse the shared `AdviceLoading` component. Keep the group menu, move and withdrawal confirmations, and no-class restrictions in both panel and trace. The collapse state stays under the `sa.coordinator.adviceOpen` key. A polite status announces the count when the filter changes. While a save runs, buttons are `aria-disabled`. Delete the old advice module and switch.
- [ ] **Step 4:** Run `npm run test:ui:coordinator`, `npm test`, `npm run typecheck`, `npm run lint`. Expected: all PASS.
- [ ] **Step 5:** Commit `feat(forecast): show numbered rule decisions on demand (S4-P004-<next>)`.

### Task 7: "Why?" trace dialog (spec §5)

**Files:** create `apps/web/src/features/coordinator/AdviceTraceDialog.tsx`; modify `AdvicePanel.tsx`, `coordinator.css` (`coordinator-rule-tag`, trace classes), `tools/coordinator/test-ui.mjs`

**Interfaces:**
- **Consumes:** `traceSections`, `decisionLabel`, `classesText`, the row's apply action from Task 6, `ReadOnlyDialog` and `DialogHead` (`apps/web/src/components/dialog/`).
- **Produces:** `AdviceTraceDialog({ subject, rank, total, targetType, settings, status, editable, onDecide, rulesHref, onClose })`.

- [ ] **Step 1: Write failing browser checks:**
  - `trace: Why? opens the worked example with numbers, five sections and rule tags`:
    - The dialog is named `Software Construction`.
    - The tiles read Eligible 6 · Uncertain 0 · Near graduation 2 · Waiting on a prerequisite 0.
    - The class size line reads `Class size: minimum 10 · break-even 15 · normal 40 · exception 45`.
    - It has the section headings and the exact §5.2 lines from Task 4.
    - Tags `R7` and `W1` are visible.
    - The screen-reader prefix `Yes:` is on the matched lines.
    - `All rules` links to `/coordinator/advice-rules#rule-R7`.
    - Escape closes the dialog and returns focus to the Why? button.
  - `trace: Approve in the dialog foot opens the group menu and only saves after group selection`.
  - `trace: full screen at 375px, no sideways scroll`, with a screenshot.
- [ ] **Step 2:** Run. Expected: FAIL.
- [ ] **Step 3:** Implement per spec §5.1.
- [ ] **Step 4:** Run `npm run test:ui:coordinator`. Expected: PASS.
- [ ] **Step 5:** Commit `feat(forecast): Why? trace shows each rule checked (S4-P004-<next>)`.

### Task 8: Advice Rules page for coordinator and admin (spec §6)

**Files:**
- Create: `apps/web/src/features/coordinator/AdviceRulesPage.tsx`
- Modify:
  - `CoordinatorRoutes.tsx` (new group after Subjects Offered: `Advice Rules` → `/coordinator/advice-rules`; add it to `pages`)
  - `admin/AdminShell.tsx` (link at the end of Academic setup)
  - `admin/AdminRoutes.tsx` (route and title)
  - `admin/staff-navigation.tsx` (`rules` icon, path in spec §1)
  - `coordinator.css` (`advice-rules-*`)
  - `tools/coordinator/test-ui.mjs`, `tools/admin/test-ui.mjs` (exact menu lists)

**Interfaces:** consumes `ADVICE_RULES`, `ADVICE_SETTINGS`, `decisionLabel`; produces `AdviceRulesPage()` with no props, reading shared constants only.

- [ ] **Step 1: Write failing browser checks:**
  - **Coordinator:** the `Advice Rules` menu item opens the page, with h1 `Advice Rules`.
    - The settings tiles show `2` with `semesters left or fewer` and `30%`.
    - T2 and T3 show `Coming later`.
    - The cards in order are Can it be decided? · Decision · Classes · Order · Warnings · Terms.
    - `#rule-R9` and `#rule-R10` contain `Coming later`.
    - The mode pills are `First match decides`, `Always runs`, `Never change the decision`.
    - No inputs or buttons appear in main.
  - **Coordinator:** the panel's `Rules` link and the trace's `All rules` reach the page; Back returns to the same forecast scope.
  - **Admin:** the `Advice Rules` link is at the end of Academic setup, opens `/admin/advice-rules`, and shows the same page.
  - **375px:** settings show 2 per row and nothing scrolls sideways.
  - Update the exact menu lists in both test files.
- [ ] **Step 2:** Run `npm run test:ui:coordinator` and `npm run test:ui:admin`. Expected: FAIL.
- [ ] **Step 3:** Implement per spec §6. Each rule row has `id="rule-{id}"`.
- [ ] **Step 4:** Run both commands, then `npm run test:ui:integration` (the menu lists there too). Expected: PASS.
- [ ] **Step 5:** Commit `feat(forecast): Advice Rules page for coordinators and admins (S4-P004-<next>)`.

### Task 9: ChatGPT comparison pack

**Files:**
- Create:
  - `packages/shared/src/forecasting/rule-advice/compare.ts`, `compare.test.ts`
  - `apps/web/src/features/coordinator/compare-visibility.ts` (`ADVICE_COMPARE_ENABLED = true`)
  - `tools/coordinator/compare-advice.mjs`
- Modify: `AdvicePanel.tsx`, `rule-advice/index.ts`, `tools/coordinator/test-ui.mjs`

**Interfaces:**
- **Consumes:** `RuleAdvice`, `ADVICE_RULES`, `ADVICE_SETTINGS`, `decisionLabel`, `classesText`, `rowReason`.
- **Produces:**
  - `comparisonPrompt(advice: RuleAdvice, mode: 'DATA_ONLY' | 'WITH_RULES'): string`. Markdown with these parts:
    - the task: "Decide for each subject: Offer, Offer as exception, Needs a check or Do not offer. Give the number and size of classes and one short reason.";
    - the meaning of each column (eligible, uncertain, near graduation within 2 semesters, waiting on a prerequisite, minimum, break-even, normal max, exception max). The meanings are facts, not rules;
    - only in `WITH_RULES` mode: the active rules in plain words, in stage order, with the settings (R9 and R10 left out);
    - a facts table with no answers: `Code | Subject | Eligible | Uncertain | Near graduation | Waiting on a prerequisite | Minimum | Break-even | Normal max | Exception max`. A missing class size rule shows `none`.

    It ends with the output instruction "Answer only with a table: Code | Decision | Classes | Reason", followed by that table's header row.
  - `resultTable(advice: RuleAdvice, targetType): string`. The rule results in the same `Code | Decision | Classes | Reason` table, in priority order.
  - `parseResultTable(text: string): Array<{ code: string; decision: AdviceDecision | null; classes: number[]; reason: string }>`:
    - reads any markdown table with those four columns and ignores text around it;
    - decision labels match case-insensitively; an unknown label gives `null`;
    - classes are read from `classesText` forms (`2 classes of 27 and 26`, `1 class of 6`) or a bare number list.
  - `compareResults(rules, other): { rows: Array<{ code; rule: AdviceDecision; other: AdviceDecision | null; sameDecision: boolean; sameClasses: boolean }>; decisionAgreement: number; classAgreement: number; missing: string[]; extra: string[] }`. The percentages are rounded to whole numbers over the subjects found in both.
- Data note: the facts are subject-level counts with no student names or ids, so they are safe to paste into ChatGPT.

- **Study design** (owner, 2026-12-09): Dr Adila wants the rule advice to be comparable to and as accurate as ChatGPT's advice.
  - Main round, `DATA_ONLY`: ChatGPT is the independent benchmark and is not given our rules.
  - Second round, `WITH_RULES`: shows whether ChatGPT applies fixed rules reliably.
  - Each prompt is run 3 times in new chats, because ChatGPT can answer differently each time. The rules always give the same answer.
  - Scenarios: the current dev forecast, the proposal worked example, and a border pack (E = MIN − 1, MIN, MIN + 1; XMAX none; no class rule; uneven split). The border pack is fictional data, which the coordinator fixtures already provide.
  - For each subject where they disagree, Dr Adila or a coordinator marks which answer is right. If ChatGPT is right, that becomes a rule change in Sprint 4.
- [ ] **Step 1: Write failing tests** with the worked example (A–F plus one R4):
  - `DATA_ONLY` contains no rule text (no `minimum: not enough`, no `First match`), while `WITH_RULES` contains the R6 and R7 plain sentences. Both contain the column meanings.
  - The `comparisonPrompt` header row matches the table above. Row B is `SECJ4383 | Software Construction | 6 | 0 | 2 | 0 | 10 | 15 | 40 | 45`. The text has no decision labels in the facts table, and contains neither `R9` nor `Offer as exception for`.
  - `resultTable` row B is `SECJ4383 | Offer as exception | 1 class of 6 | 2 near graduation, 6 eligible (minimum 10)`.
  - The round trip `parseResultTable(resultTable(x))` gives back the same codes, decisions and classes.
  - `parseResultTable` reads a ChatGPT-style answer with an intro line, `**bold**` codes, `Do Not Offer` in mixed case, and `2 x 26` → `[26,26]`.
  - `compareResults`: one decision changed out of 7 gives `decisionAgreement` 86. A code missing from the ChatGPT table is listed in `missing` and left out of the percentages.
- [ ] **Step 2:** Run `npm test`. Expected: FAIL.
- [ ] **Step 3:** Implement. Add the panel footer buttons `Copy data` (DATA_ONLY), `Copy data with rules` (WITH_RULES) and `Copy result`, shown only when `ADVICE_COMPARE_ENABLED` is true and advice has loaded. They use `navigator.clipboard.writeText` and show the toast `Copied`. `compare-advice.mjs <rules.md> <chatgpt-1.md> [chatgpt-2.md …] [--out out.md]`:
  - parses all the files;
  - writes the table `Code | Rules | ChatGPT run 1 | run 2 | run 3 | Same decision | Same classes | Who is right`, leaving the last column blank for the reviewer;
  - prints the decision and class agreement for each run, and ChatGPT's own consistency: the percentage of subjects where all runs gave the same decision.

  Add `chatgptConsistency(runs): number` to `compare.ts`, with a test that 2 of 3 runs differing on 1 of 7 subjects gives 86.
- [ ] **Step 4: Browser check** `compare: Copy data and Copy result copy the tables`. It stubs the clipboard and asserts that the copied text starts with the task line and contains the `SECJ4383` facts row. Run `npm run test:ui:coordinator`, `npm test`. Expected: PASS.
- [ ] **Step 5:** Commit `feat(forecast): ChatGPT comparison pack for rule advice (S4-P004-<next>)`.

### Task 10: Docs and finish

**Files:**
- Create:
  - `docs/requirements/srs-amendment-2026-12-09-rule-based-coordinator-advice.md` (replaces FR-H15's AI wording: rules decide and explain; no AI for coordinators)
  - `docs/changes/S4-P004-<next>-coordinator-rule-based-advice.md`
- Modify:
  - `README.md` (feature row; remove "coordinator advice on OpenRouter")
  - `docs/superpowers/specs/2026-12-09-coordinator-rule-advice-ui-design.md` (status: built; the open-question answers)
  - `docs/proposals/…` is unchanged

- [ ] **Step 1:** The change record lists:
  - what changed;
  - the Sprint 3 vs Sprint 4 split;
  - the owner's answers to the open questions;
  - test counts;
  - how to run the ChatGPT comparison (Copy data → paste into ChatGPT → save its answer → `node tools/coordinator/compare-advice.mjs`);
  - that `OPENROUTER_API_KEY` and `AI_ADVICE_MODELS` are no longer read by the coordinator path. The owner decides whether to delete the prod secret.
- [ ] **Step 2:** Run `npm run lint`, `npm run typecheck`, `npm test`, `npm run test:ui:coordinator`, `npm run test:ui:admin`, `npm run test:ui:integration`, `node tools/offerings/test-ui.mjs`. Expected: all PASS.
- [ ] **Step 3:** Commit `docs: S4-P004-<next> rule-based coordinator advice records`.
