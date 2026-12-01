# Student Offerings AI Advice Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A "Get AI advice" panel on the student's Semester offerings page. Idham's `recommend()` engine picks the best set of next semester's approved, Eligible subjects (finish soonest); an OpenRouter model explains it; **Select these** puts the set in the pick list without saving.

**Architecture:** A pure shared function (`offeringsAdviceRules`) turns the student's planning input plus the offerings page's approved subjects into a `Recommendations` result limited to Eligible subjects, the page's target semester and corequisite-safe sets. A new `POST /api/semester-offerings/advice` route loads the offerings context and the planning input, runs the rules, asks an injected `OfferingsAdviceWriter` for the wording and merges it under the same number check as the coordinator advice. The OpenRouter HTTP call is extracted from the coordinator writer into one generic helper both writers use. The page renders the result in an `OfferingsAdvicePanel` above the catalogue.

**Tech Stack:** TypeScript, Cloudflare Worker, Neon (read only), OpenRouter chat completions with `response_format` json_schema, React, vitest, Playwright (`tools/offerings/test-ui.mjs`).

**Spec:** `docs/superpowers/specs/2026-11-30-student-offerings-ai-advice-design.md` (approved by the owner 2026-12-01, all four builder-check calls as written).

## Global Constraints

- The set, the order and every number come only from `recommend()`. The AI writes words only.
- Nothing about the student's identity reaches OpenRouter: no name, matric number, e-mail, Clerk id, student id or curriculum-subject id. The AI input is `OfferingsAdviceAiInput` (Task 2) and nothing else.
- Models: `AI_ADVICE_MODELS` env, default `anthropic/claude-haiku-5.5,openai/gpt-6-luna`; `max_tokens` 8000; timeout 30 000 ms. Secret `OPENROUTER_API_KEY` (already on the prod Worker; never committed).
- Tests never call OpenRouter (fake `fetch` or fake writer).
- No migration, no new npm dependency, no database write, no new secret.
- The coordinator advice must behave exactly as before; its existing tests (`apps/api/src/modules/forecasting/ai-advice.test.ts`, `live-routes.test.ts`) pass unchanged.
- UI copy, exactly:
  - Heading "AI advice"; button "Get AI advice", while running "Getting advice…".
  - Intro (before a press): "See which approved subjects get you to graduation soonest."
  - Best heading: "Best for next semester"; line `"{n} subject{s} · {credits} credits · finish {completion.label}"` (drop the finish part when completion is null).
  - Warning prefix "Don't postpone:"; alternatives heading "Other options".
  - Also possible: "Also possible: check with your coordinator first".
  - Button "Select these"; after it: "Not saved yet. Review and save to keep these picks."
  - Match line: "Your picks match the advice" / "Your picks differ from the advice".
  - Unavailable: "AI advice is unavailable right now; this is the rules-based advice."
  - Status summaries: NO_ELIGIBLE "No approved subjects to advise on yet."; NO_CANDIDATES "None of the approved subjects can be taken next semester (prerequisites or semester type)."; DONE "All required subjects are complete."
  - Label on AI-written text: "AI".
- UI follows `docs/themeguide.md` typography tokens; `assertReadable` runs in the offerings UI check.
- Commits carry **no** AI co-author trailer. Stage explicit paths only; never `docs/System Documents/`.

**Two deliberate deviations from the spec wording (call out in the change record):**
1. Spec §4 says `recommend()` is unchanged and a wrapper drops corequisite-breaking options. `recommend()` only returns the best plus 3 alternatives, so dropping afterwards could leave nothing while valid sets exist. Instead `recommend(input, options?)` gains an optional `accept(set)` filter applied before ranking; with no options its output is identical (existing tests prove it).
2. Spec §5 says View as Student may use the advice. The auth middleware refuses every non-GET in View as Student, so `authorize()` gains an option `changesNothing: true` that lets this one POST through. "Select these" stays enabled in View as Student: it only changes the draft, and Save is already refused by the server there.

## Review Focus

1. **A subject's corequisite partner is offered but the best combination splits them.** Expect the advised set to keep them together (or leave both out), so the page never shows "Take X in the same semester" after Select these. (Task 1 test `keeps corequisites together`.)
2. **The page's target semester is not the calendar-next one** (Short semester 3 not configured, page targets next year's Semester 1). Expect the advice label and limits to be next year's Semester 1. (Task 1 test `plans for the page target semester`.)
3. **The AI quotes a number that isn't in the input** ("finish in 2027", "4 credits"), or writes notes for codes outside the best set. Expect rules text for that note/summary and unknown codes dropped. (Task 2 test `merge falls back on invented numbers and unknown codes`.)
4. **Selection is closed or not open when the student presses** (stale tab). Expect `409` with the existing PICKS_CLOSED / PICKS_NOT_OPEN message shown in the panel, no AI call. (Task 3 tests.)
5. **The student presses twice quickly, or presses Select these while in Review or Saved mode.** Expect one request in flight; Select these returns to select mode with exactly the advised set ticked, nothing saved. (Task 4 UI check.)

---

### Task 1: Shared rules: corequisite-safe `recommend()` and `offeringsAdviceRules`

**Files:**
- Modify: `packages/shared/src/recommendations/recommend.ts`
- Create: `packages/shared/src/recommendations/offerings-advice.ts`
- Test: `packages/shared/src/recommendations/recommend.test.ts`, `packages/shared/src/recommendations/offerings-advice.test.ts`

**Interfaces:**
- Consumes: `PlanningInput` (`../planning/contracts`), `OfferingSubject` (`../offerings/offerings`), `evaluateOfferingEligibility`, `EligibilityHistory` (`../offerings/eligibility`).
- Produces:
  ```ts
  // recommend.ts
  export interface RecommendOptions { /** Only sets this returns true for are ranked (ids are curriculumSubjectIds). */ accept?: (curriculumSubjectIds: number[]) => boolean }
  export function recommend(input: PlanningInput, options?: RecommendOptions): Recommendations;

  // offerings-advice.ts
  export type OfferingsAdviceStatus = 'READY' | 'NO_ELIGIBLE' | 'NO_CANDIDATES' | 'DONE';
  export interface OfferingsAdviceRulesInput {
    planning: PlanningInput;
    target: { academicYear: string; semesterNo: 1 | 2 | 3 };
    subjects: readonly OfferingSubject[];   // the page's approved subjects, with prerequisites
    catalogue: readonly OfferingSubject[];  // prerequisiteCatalogue ?? subjects
    history: EligibilityHistory;
  }
  export interface AlsoPossibleSubject { curriculumSubjectId: string; subjectCode: string; subjectName: string }
  export interface OfferingsAdviceRules { status: OfferingsAdviceStatus; recommendations: Recommendations; alsoPossible: AlsoPossibleSubject[] }
  export function offeringsAdviceRules(input: OfferingsAdviceRulesInput): OfferingsAdviceRules;
  export const OFFERINGS_ADVICE_STATUS_TEXT: Record<Exclude<OfferingsAdviceStatus, 'READY'>, string>; // the three status summaries from Global Constraints
  export function rulesSummary(option: RecommendationOption): string;
  export function fallbackSubjectNote(subject: RecommendedSubject): string;

  export type OfferingsAdviceUnavailableReason = 'NO_KEY' | 'TIMEOUT' | 'NO_CREDIT' | 'REFUSED' | 'INVALID' | 'ERROR' | 'NOT_NEEDED';
  export interface OfferingsAdvice {
    targetSemesterId: string; calculatedAt: string; status: OfferingsAdviceStatus;
    semester: Recommendations['semester']; best: RecommendationOption | null; alternatives: RecommendationOption[];
    warnings: BottleneckWarning[]; alsoPossible: AlsoPossibleSubject[];
    summary: string; summaryAi: boolean;
    notes: Record<string, { text: string; ai: boolean }>; // keyed by subjectCode, best subjects only
    ai: { status: 'OK'; model: string } | { status: 'UNAVAILABLE'; reason: OfferingsAdviceUnavailableReason };
  }
  ```

**`recommend` change:** filter `combinations(...)` through `options.accept` (called with the set's curriculumSubjectIds) before `evaluate`. If nothing is left, return the existing `NO_CANDIDATES` result (today `ranked[0]!` would crash).

**`offeringsAdviceRules` rules:**
- Evaluate every page subject with `evaluateOfferingEligibility({ subject, catalogue, history, pickedCurriculumSubjectIds: <all page subject ids> })`. `ELIGIBLE` → advisable; `CHECK` → `alsoPossible` (sorted by code); `NOT_ELIGIBLE` → dropped.
- Run `recommend({ ...planning, start: target, approvedFirst: advisable.map(Number), picked: [] }, { accept })`, where `accept(ids)` is true when every subject in the set has no `blocking` reason from `evaluateOfferingEligibility` with `pickedCurriculumSubjectIds = ids.map(String)`.
- Status: `DONE` when the engine says DONE; else `NO_ELIGIBLE` when no subject is advisable; else the engine status (`READY` / `NO_CANDIDATES`).
- `rulesSummary(best)`: `"Take these {n} subject{s} ({credits} credits) to finish by {completion.label}."`, or `"Take these {n} subject{s} ({credits} credits) next semester."` when completion is null. `fallbackSubjectNote(s)`: `s.reasons[0] + "."`.

- [ ] **Step 1: Write the failing tests.** Build a small `PlanningInput` fixture in `offerings-advice.test.ts` (current semester 2026/2027 S1, limits for every listed semester at 3 subjects / 9 credits; subjects A, B, C, D of 3 credits, B unlocks a later subject E; C has corequisite D; `history` available with no records). Page subjects mirror A–D as `OfferingSubject`s with `prerequisites: { status: 'available', items: [...] }` (C has `{ requiredCurriculumSubjectId: id(D), requirementType: 'COREQUISITE' }`).
  - `recommend.test.ts`: `test('accept filters sets before ranking')` — with `accept = ids => !ids.includes(idOf('X'))` the best set never contains X; `test('accept rejecting everything gives NO_CANDIDATES')`; existing tests unchanged.
  - `test('advises only Eligible subjects and lists Check ones separately')`: a page subject with a `CGPA` condition (`prerequisites.details` with a cgpa condition, or history unavailable for one subject's hard prerequisite) lands in `alsoPossible`, never in `best`.
  - `test('keeps corequisites together')`: with the 3-subject limit, no option (best or alternatives) contains C without D.
  - `test('plans for the page target semester')`: `target = { academicYear: '2027/2028', semesterNo: 1 }` while the planning `start` is 2026/2027 S3 → `recommendations.semester.label` contains `2027/2028` and the limits are that semester's.
  - `test('ignores current picks')`: `planning.picked = [idOf('D')]` gives the same best set as `picked = []`.
  - `test('status for no eligible, no candidates and done')`: all page subjects NOT_ELIGIBLE → `NO_ELIGIBLE`; eligible subjects all semester-type excluded → `NO_CANDIDATES`; everything passed → `DONE`.
  - `test('rules summary and fallback note quote the engine')`: exact strings, e.g. `'Take these 3 subjects (9 credits) to finish by ' + best.completion.label + '.'` and `'Unlocks 1 later subject.'`.
- [ ] **Step 2: Run and see them fail.** `node node_modules/vitest/vitest.mjs run packages/shared/src/recommendations --config vitest.auth.config.ts` → new tests FAIL (module not found / accept ignored).
- [ ] **Step 3: Implement** the `recommend` option and `offerings-advice.ts`.
- [ ] **Step 4: Run again.** Same command → all PASS.
- [ ] **Step 5: Commit.** `git add packages/shared/src/recommendations/recommend.ts packages/shared/src/recommendations/recommend.test.ts packages/shared/src/recommendations/offerings-advice.ts packages/shared/src/recommendations/offerings-advice.test.ts && git commit -m "feat(recommendations): offerings advice rules, corequisite-safe sets (S4-P004-002)"`

### Task 2: Shared OpenRouter call and the student advice writer

**Files:**
- Create: `apps/api/src/modules/ai/openrouter.ts`, `apps/api/src/modules/ai/openrouter.test.ts`
- Modify: `apps/api/src/modules/forecasting/ai-advice.ts` (use the helper; public exports and behaviour unchanged)
- Create: `apps/api/src/modules/offerings/ai-advice.ts`, `apps/api/src/modules/offerings/ai-advice.test.ts`

**Interfaces:**
- Consumes: Task 1 `RecommendationOption`, `Recommendations`, `rulesSummary`, `fallbackSubjectNote`.
- Produces:
  ```ts
  // ai/openrouter.ts — the HTTP call, timeout, failure mapping and parsing moved out of forecasting/ai-advice.ts
  export type AiUnavailableReason = 'NO_KEY' | 'TIMEOUT' | 'NO_CREDIT' | 'REFUSED' | 'INVALID' | 'ERROR';
  export const DEFAULT_AI_MODELS: string[]; // ['anthropic/claude-haiku-5.5', 'openai/gpt-6-luna']
  export interface OpenRouterOptions { apiKey: string | undefined; models?: string; fetch?: typeof fetch; timeoutMs?: number }
  export interface SummaryNotes { summary: string; notes: Array<{ subjectCode: string; note: string }> }
  export const SUMMARY_NOTES_SCHEMA: object;              // the schema now in forecasting/ai-advice.ts
  export function parseSummaryNotes(content: unknown): SummaryNotes | null;
  export function callOpenRouterJson<T>(options: OpenRouterOptions, request: { system: string; user: unknown; schemaName: string; schema: object; parse: (content: unknown) => T | null }):
    Promise<{ ok: true; model: string; value: T } | { ok: false; reason: AiUnavailableReason }>;
  export const numbersIn: (text: string) => string[];
  export const onlyAllowed: (text: string, allowed: ReadonlySet<string>) => boolean;

  // offerings/ai-advice.ts
  export interface OfferingsAdviceAiInput {
    semester: { label: string; semesterType: 'NORMAL' | 'SHORT'; maxSubjects: number; maxCredits: number };
    best: { subjects: Array<{ subjectCode: string; subjectName: string; creditHours: number; compulsory: boolean; reasons: string[] }>; credits: number; completion: string | null };
    alternatives: Array<{ subjectCodes: string[]; credits: number; differenceFromBest: number | null }>;
    warnings: Array<{ subjectCode: string; message: string }>;
    assumptions: string[];
  }
  export type OfferingsAdviceWriterResult = ({ ok: true; model: string } & SummaryNotes) | { ok: false; reason: AiUnavailableReason };
  export type OfferingsAdviceWriter = (input: OfferingsAdviceAiInput) => Promise<OfferingsAdviceWriterResult>;
  export const OFFERINGS_ADVICE_SYSTEM_PROMPT: string;
  export function offeringsAdviceAiInput(recommendations: Recommendations): OfferingsAdviceAiInput; // READY only
  export function createOpenRouterOfferingsWriter(options: OpenRouterOptions): OfferingsAdviceWriter; // schemaName 'offerings_advice'
  export function mergeOfferingsAdvice(input: OfferingsAdviceAiInput, best: RecommendationOption, result: OfferingsAdviceWriterResult):
    { summary: string; summaryAi: boolean; notes: Record<string, { text: string; ai: boolean }> };
  ```

`forecasting/ai-advice.ts` keeps exporting `DEFAULT_ADVICE_MODELS` (= `DEFAULT_AI_MODELS`), `ADVICE_SYSTEM_PROMPT`, `createOpenRouterAdviceWriter` and `mergeAdvice`, now built on `callOpenRouterJson`, `SUMMARY_NOTES_SCHEMA` (schemaName `'advice'`), `numbersIn` and `onlyAllowed`.

**System prompt** = spec §5 bullets, one sentence each, plus: "Never write internal codes such as READY or NORMAL; say Normal or Short semester." Joined with spaces.

**`mergeOfferingsAdvice`:**
- Notes only for `best.subjects`, by code; first AI note per code wins; trimmed, cut to 400. A note is used (`ai:true`) only if every number in it is in: that subject's code digits, credit hours and reason numbers, `best.credits`, `best.subjects.length`, the semester label, the completion label. Otherwise `{ text: fallbackSubjectNote(s), ai:false }`.
- Summary: trimmed, cut to 600; used (`summaryAi: true`) only if every number in it appears in `JSON.stringify(input)`. Otherwise `rulesSummary(best)`.

- [ ] **Step 1: Write the failing tests.**
  - `openrouter.test.ts`: move the coordinator writer's transport cases here against `callOpenRouterJson` — request URL/method/headers (Bearer, `X-Title: Subject Advisors`), `models` default and custom list (`' x/a , ,y/b '` → `['x/a','y/b']`), `max_tokens` 8000, `response_format.json_schema.name` = the given `schemaName`; no key → `NO_KEY` with no fetch; 402 → `NO_CREDIT`; 500 / rejected fetch → `ERROR`; abort with `timeoutMs: 5` → `TIMEOUT`; `content_filter` → `REFUSED`; `length` / `'not json'` / parse returning null → `INVALID`.
  - `offerings/ai-advice.test.ts`:
    - `test('sends only subject facts, never identities')`: the user message parses to exactly the keys `semester, best, alternatives, warnings, assumptions`; no `curriculumSubjectId` anywhere; does not match `/matric|email|clerk|studentId|curriculumSubjectId/i`; `json_schema.name === 'offerings_advice'`.
    - `test('the prompt forbids changing subjects or numbers')`: prompt contains `Never add, drop or swap a subject` and `never write a number that is not in the input`.
    - `test('merge falls back on invented numbers and unknown codes')`: AI note for a best subject quoting "2031" → rules note, `ai:false`; note for a code not in best → absent; duplicate code → first wins; 500-char note → 400; summary quoting "7 subjects" when 7 is nowhere in the input → `rulesSummary(best)`, `summaryAi:false`; a clean note and summary → kept with `ai:true` / `summaryAi:true`.
    - `test('failure result gives rules text everywhere')`.
  - Existing `forecasting/ai-advice.test.ts` stays unchanged and must still pass.
- [ ] **Step 2: Run and see them fail.** `node node_modules/vitest/vitest.mjs run apps/api/src/modules/ai apps/api/src/modules/offerings/ai-advice.test.ts apps/api/src/modules/forecasting/ai-advice.test.ts --config vitest.auth.config.ts` → the new files FAIL, the forecasting file passes.
- [ ] **Step 3: Implement** `openrouter.ts`, refactor `forecasting/ai-advice.ts` onto it, write `offerings/ai-advice.ts`.
- [ ] **Step 4: Run again.** Same command → all PASS (including the untouched coordinator tests).
- [ ] **Step 5: Commit.** `git add apps/api/src/modules/ai apps/api/src/modules/forecasting/ai-advice.ts apps/api/src/modules/offerings/ai-advice.ts apps/api/src/modules/offerings/ai-advice.test.ts && git commit -m "feat(offerings): student AI advice writer on a shared OpenRouter call (S4-P004-002)"`

### Task 3: `POST /api/semester-offerings/advice` and Worker wiring

**Files:**
- Modify: `apps/api/src/middleware/auth.ts` (option `changesNothing?: boolean`; the View as Student read-only check becomes `!isReadMethod(request.method) && !options.changesNothing`), test in `apps/api/src/modules/auth/view-as.test.ts`.
- Modify: `apps/api/src/modules/offerings/contracts.ts` (`OfferingDependencies` gains `planning?: PlanningRepository; adviceWriter?: OfferingsAdviceWriter; now?: () => Date`).
- Modify: `apps/api/src/modules/offerings/routes.ts` (accept the advice path; new `advice()` function).
- Modify: `apps/api/src/modules/offerings/integration.ts` (path check accepts `/api/semester-offerings/advice`; pass `planning: createPlanningRepository(neonDatabase(env.DATABASE_URL))` and `adviceWriter: createOpenRouterOfferingsWriter({ apiKey: env.OPENROUTER_API_KEY, models: env.AI_ADVICE_MODELS })`). Export `createPlanningRepository` from `apps/api/src/modules/planning/index.ts` if it is not already.
- Modify: `apps/api/src/integration/router.ts` (`offeringRoute` also matches `/api/semester-offerings/advice`), test in `router.test.ts`.
- Test: `apps/api/src/modules/offerings/routes.test.ts`.

**Interfaces:**
- Consumes: Task 1 `offeringsAdviceRules`, `OFFERINGS_ADVICE_STATUS_TEXT`, `OfferingsAdvice`; Task 2 `offeringsAdviceAiInput`, `mergeOfferingsAdvice`, `OfferingsAdviceWriter`; planning `PlanningRepository.load(clerkUserId)`.
- Produces: `POST /api/semester-offerings/advice` → `authJson({ data: OfferingsAdvice })`.

**Route steps:**
1. Method other than POST → 405, `Allow: POST`. Any query string → 400 `INVALID_QUERY`. The body is ignored.
2. `authorize(request, deps.auth, { roles: ['STUDENT'], requireProfile: true, changesNothing: true })`.
3. `context = deps.contextFor(clerkUserId, { includePrerequisites: true })`; null → 403 `PROFILE_SETUP_REQUIRED` (same message as GET).
4. `window.status === 'CLOSED'` → 409 `PICKS_CLOSED`; other than `OPEN` → 409 `PICKS_NOT_OPEN` (existing messages). No AI call.
5. `planning = await deps.planning?.load(clerkUserId)`; no `deps.planning` → 503 `ADVICE_UNAVAILABLE`; null input → 403 `PROFILE_SETUP_REQUIRED`.
6. `target` = the `context.semesters` entry for `window.targetSemesterId`. Run `offeringsAdviceRules({ planning, target, subjects: context.subjects, catalogue: context.prerequisiteCatalogue ?? context.subjects, history: context.history ?? { status: 'unavailable' } })`.
7. Not `READY` → `summary = OFFERINGS_ADVICE_STATUS_TEXT[status]`, `summaryAi: false`, `notes: {}`, `ai: { status: 'UNAVAILABLE', reason: 'NOT_NEEDED' }`; no writer call.
8. `READY` → `input = offeringsAdviceAiInput(recommendations)`; `result = deps.adviceWriter ? await deps.adviceWriter(input) : { ok:false, reason:'NO_KEY' }`; merge; `ai` from the result.
9. `console.info(JSON.stringify({ event: 'offerings_advice', clerkUserId, status, model | reason }))`. No subject list, no records.
10. Unexpected errors → 503 `{ code: 'ADVICE_UNAVAILABLE', message: 'AI advice could not be loaded. Please retry.' }` (not the save message).

- [ ] **Step 1: Write the failing tests** in `routes.test.ts`, reusing its fixture context and adding a fake `planning` (returns a `PlanningInput` built for the fixture subjects) and `adviceWriter: vi.fn(async () => ({ ok:true, model:'m', summary:'S', notes:[] }))`:
  - `test('POST advice returns the best Eligible set with AI and rules notes')`: 200; `data.status === 'READY'`; every best subject is one of the page's subjects with Eligible status; `data.ai` `{status:'OK', model:'m'}`; every best code has a note; the writer was called once with an input that has no `curriculumSubjectId`.
  - `test('advice is refused while selection is closed or not open')`: CLOSED → 409 `PICKS_CLOSED`; NOT_OPEN → 409 `PICKS_NOT_OPEN`; writer not called.
  - `test('no eligible subject gives NO_ELIGIBLE without an AI call')`.
  - `test('writer failure still answers with rules advice')`: writer `{ok:false, reason:'NO_CREDIT'}` → 200, `ai: {status:'UNAVAILABLE', reason:'NO_CREDIT'}`, all notes `ai:false`.
  - `test('GET advice is not allowed')`: 405, `Allow: POST`. `test('advice rejects a query string')`: 400.
  - `test('a missing planning dependency is ADVICE_UNAVAILABLE')`: 503.
  - `view-as.test.ts`: `test('View as Student may POST to a route that changes nothing')` — `authorize` with `changesNothing: true` and a student view-as header on POST resolves to the viewed student; without the option it still throws `VIEW_AS_READ_ONLY`.
  - `router.test.ts`: `/api/semester-offerings/advice` is dispatched to `services.offerings`.
- [ ] **Step 2: Run and see them fail.** `node node_modules/vitest/vitest.mjs run apps/api/src/modules/offerings apps/api/src/modules/auth apps/api/src/integration --config vitest.auth.config.ts` → new tests FAIL.
- [ ] **Step 3: Implement** as listed.
- [ ] **Step 4: Run again.** Same command → all PASS. Then `npm run typecheck` and `npm run lint` → exit 0.
- [ ] **Step 5: Commit.** `git add apps/api/src/middleware/auth.ts apps/api/src/modules/auth/view-as.test.ts apps/api/src/modules/offerings/contracts.ts apps/api/src/modules/offerings/routes.ts apps/api/src/modules/offerings/routes.test.ts apps/api/src/modules/offerings/integration.ts apps/api/src/modules/planning/index.ts apps/api/src/integration/router.ts apps/api/src/integration/router.test.ts && git commit -m "feat(offerings): POST semester-offerings/advice route (S4-P004-002)"`

### Task 4: The advice panel on Semester offerings

**Files:**
- Modify: `packages/shared/src/offerings/offerings.ts` (`OfferingsClient` gains optional `advise?(signal?: AbortSignal): Promise<OfferingsAdvice>`).
- Modify: `apps/web/src/features/offerings/client.ts` (`advise` → `request('/api/semester-offerings/advice', { method: 'POST', signal }, readOfferingsAdvice, sessionStamp)`; no cache).
- Modify: `apps/web/src/features/offerings/response.ts` (`readOfferingsAdvice(value): OfferingsAdvice`, throwing like the existing readers on a wrong shape).
- Create: `apps/web/src/features/offerings/OfferingsAdvicePanel.tsx`.
- Modify: `apps/web/src/features/offerings/OfferingsPage.tsx` (render the panel above the grid when `status === 'OPEN'` and `client.advise` exists; `onSelect`).
- Modify: `apps/web/src/features/offerings/offerings.css` (panel styles; port the coordinator advice look — spark mark, AI label, collapse, spinner, shimmer, `prefers-reduced-motion` — using the student page tokens).
- Modify: `apps/web/src/features/offerings/testing/ui-harness.tsx` (an `advise` on the fake client for scenarios `advice`, `advice-unavailable`, `advice-none`, `advice-slow`; records calls on `window.__offeringAdviceCalls`).
- Test: `apps/web/src/features/offerings/client.test.ts`, `apps/web/src/features/offerings/response.test.ts`, `tools/offerings/test-ui.mjs`.

**Interfaces:**
- Consumes: Task 3 route; Task 1 `OfferingsAdvice` type.
- Produces: `OfferingsAdvicePanel({ client, draft, onSelect }: { client: Required<Pick<OfferingsClient, 'advise'>>; draft: readonly string[]; onSelect: (curriculumSubjectIds: string[]) => void })`.

**Panel behaviour:**
- One request at a time (button disabled, "Getting advice…"); `AbortController` aborted on unmount. Collapse toggle remembered under `localStorage` key `sa.student.offeringsAdviceOpen` (try/catch, default open).
- Error → `role="alert"` with the `OfferingApiError` message, else "AI advice could not be loaded. Please retry."
- Result: summary with "AI" label when `summaryAi`; unavailable notice when `ai.status === 'UNAVAILABLE'` and reason ≠ `NOT_NEEDED`; for non-READY only the summary.
- READY: "Best for next semester" + count line; one row per best subject (code, name, credits, note with "AI" label when `note.ai`); "Don't postpone:" lines from `warnings`; "Other options" lines `"{n} subjects, {differenceFromBest} semester(s) later"` (or `"same finish"` when 0); `alsoPossible` list under its heading.
- **Select these** (READY only): `onSelect(best.subjects.map(s => String(s.curriculumSubjectId)))`, then shows "Not saved yet. Review and save to keep these picks." Match line compares `draft` with the best set as sets.
- **Page `onSelect(ids)`:** `setDraft(ids); setMode('select'); setConfirmed(false); setLimitMessage(''); setSaveError('')`, then scroll the catalogue section into view. Never calls `save`.

- [ ] **Step 1: Write the failing unit tests.** `client.test.ts`: `test('advise posts to semester-offerings/advice')` — fetch called with `'/api/semester-offerings/advice'`, method `POST`, the bearer header; a body missing `status` rejects. `response.test.ts`: `test('readOfferingsAdvice accepts a READY answer and rejects a bad ai field')`.
- [ ] **Step 2: Write the failing browser check** `check('AI advice: best set, AI and rules notes, Select these fills the draft without saving, unavailable and none states (S4-P004-002)')` in `tools/offerings/test-ui.mjs`:
  - `/test?scenario=advice`: "Get AI advice" → "Getting advice…" until resolved; "Best for next semester" visible; AI label count = summary + AI notes; "Don't postpone:" visible; "Also possible: check with your coordinator first" lists the CHECK subject.
  - Two quick clicks → `__offeringAdviceCalls.length === 1`.
  - Tick a different subject, press Review offerings, then **Select these** → back in select mode, exactly the advised checkboxes ticked, "Not saved yet…" visible, "Your picks match the advice" visible, `__offeringSaveCalls.length === 0`.
  - `advice-unavailable` shows the unavailable notice; `advice-none` shows "No approved subjects to advise on yet." and no Select these.
  - `scenario=closed` shows no "Get AI advice" button.
  - Readability guard; screenshots `advice-desktop.png` and 375px `advice-mobile.png` under `dist-offerings/review/`; no horizontal overflow at 375px.
- [ ] **Step 3: Run and see them fail.** `node node_modules/vitest/vitest.mjs run apps/web/src/features/offerings --config vitest.auth.config.ts` (new tests FAIL) and `PLAYWRIGHT_CHANNEL=chrome npm run test:ui:offerings` (new check FAILS waiting for "Get AI advice").
- [ ] **Step 4: Implement** the client, reader, panel, page wiring, CSS and harness scenarios.
- [ ] **Step 5: Run again.** Same two commands → PASS. Then `npm run typecheck`, `npm run lint`, `npm run typecheck:offerings`, `npm run lint:offerings` → exit 0.
- [ ] **Step 6: Commit.** Stage the files listed above. Message: `"feat(offerings): AI advice panel with Select these (S4-P004-002)"`.

### Task 5: Documents, full verification, release

**Files:**
- Create: `docs/requirements/srs-amendment-2026-11-30-student-offerings-ai-advice.md` — FR-C6 text, status "Built in Sprint 4 (S4-P004-002)", traceability row (FR-C6, UC on Semester offerings, owner P002, built by P004), "to be applied as SRS v2.9".
- Create: `docs/changes/S4-P004-002-student-offerings-ai-advice.md` — change-record format of `docs/changes/S4-P004-001-coordinator-ai-advice.md`: status, owner decisions (finish soonest, approach A, the four calls, no press limit, about US$0.001 a press), the two deviations above, privacy, failure behaviour, verification counts, follow-ups (per-student limit if spending grows; handover to Idham).
- Modify: `README.md` — change row after S4-P004-001.

- [ ] **Step 1: Write the three documents.**
- [ ] **Step 2: Full verification.** `npm run typecheck`, `npm run lint`, `npm test`, `PLAYWRIGHT_CHANNEL=chrome npm run test:ui:offerings`, `npm run test:ui:integration`, `npm run test:ui:coordinator` (coordinator advice unchanged) → all exit 0; record the counts in the change record.
- [ ] **Step 3: Commit.** `git add docs/requirements/srs-amendment-2026-11-30-student-offerings-ai-advice.md docs/changes/S4-P004-002-student-offerings-ai-advice.md README.md && git commit -m "docs: student offerings AI advice change record and FR-C6 amendment (S4-P004-002)"`
- [ ] **Step 4 (STOP: needs the owner's go-ahead).** Merge `--no-ff` into `main`, push origin and the prod repo, poll Workers Builds, then confirm on prod that the bundle contains "Get AI advice" and one real press returns `ai.status: 'OK'`. The secret is already set on the prod Worker.
