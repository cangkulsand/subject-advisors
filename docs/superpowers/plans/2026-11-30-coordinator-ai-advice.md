# Coordinator AI Advice Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A "Get AI advice" button on Class Offering Forecast. Our rules rank each subject: near-graduation first, then fills a class, then could wait. An OpenRouter model (Claude Haiku 5.5, with GPT-6 Luna as fallback) writes one or two sentences per subject.

**Architecture:** A pure shared function ranks the live forecast subjects against the capacity rules. A new `POST forecast-live/advice` route rebuilds the live forecast server-side, ranks it and reads the stored decisions. It then asks an injected `AdviceWriter` for the wording, and returns the ranking plus notes. Any AI failure falls back to rules-written sentences. The page shows the result in a panel above the decisions table.

**Tech Stack:** TypeScript, Cloudflare Worker (`fetch`), OpenRouter chat completions with `response_format` json_schema, React, vitest, Playwright browser checks (`tools/coordinator/test-ui.mjs`).

**Spec:** `docs/superpowers/specs/2026-11-30-coordinator-ai-advice-design.md`

## Global Constraints

- The group of a subject comes only from `offeringAdvice`. The AI writes words only, and the page always shows the ranking's groups and numbers.
- No student identities are sent to OpenRouter: no names, matric numbers, e-mails or student IDs. The AI input is the `AdviceAiInput` below and nothing else.
- Models: `AI_ADVICE_MODELS` env (comma-separated). The code default is `anthropic/claude-haiku-5.5,openai/gpt-6-luna`. Sent as OpenRouter `models: [...]`. `max_tokens` is 8000 and the timeout is 30 000 ms.
- The secret is `OPENROUTER_API_KEY`. It is never committed: put it in `.dev.vars` locally, and add the name only to `.dev.vars.example`.
- Tests never call OpenRouter. Use a fake `fetch` or a fake `AdviceWriter`.
- No migration, no new npm dependency, and no database write.
- UI copy, exactly:
  - Button: "Get AI advice". While running: "Getting advice…".
  - Note: "AI advice only. You still decide each subject below."
  - Locked: "Decisions are locked".
  - Unavailable: "AI advice is unavailable right now; this is the rules-based advice."
  - Group headings: "Run for near-graduation students", "Run: fills a class", "Could wait".
  - Label on AI-written text: "AI".
- UI follows `docs/themeguide.md` typography tokens; the readability guard runs in the UI check.
- Commits have no AI co-author trailer. Stage explicit paths only, and never `docs/System Documents/`.

## Review Focus

1. **The AI returns notes for codes that aren't in the ranking, duplicate codes, or an empty note.** Expect: unknown codes are dropped, the first note wins, and an empty note is replaced by the rules sentence. (Task 2 test `merges AI notes safely`.)
2. **OpenRouter returns 402 (no credit), 429, 500, a network error or a timeout.** Expect: still `200`, with the rules notes and `ai.status: 'UNAVAILABLE'` plus a reason. (Task 2 test `maps failures to reasons`; Task 3 test `writer failure still returns advice`.)
3. **The scope has no students (`request === null`).** Expect: `200`, an empty ranking, the summary "No students in this scope yet.", and no AI call. (Task 3 test.)
4. **A coordinator asks for advice outside their assignment.** Expect: `SCOPE_NOT_ASSIGNED`, exactly like `forecast-live`. (Task 3 test.)
5. **The user presses the button twice quickly, or changes scope while advice is loading.** Expect: one request at a time, and an answer for the old scope is discarded. (Task 4 UI check.)

---

### Task 1: Shared ranking rules

**Files:**
- Create: `packages/shared/src/forecasting/advice.ts`
- Test: `packages/shared/src/forecasting/advice.test.ts`

**Interfaces:**
- Consumes: `LiveSubject` (`./live`), `EngineCapacityRule` and `resolveCapacityRule` (`./engine/capacity`, `./engine/types`), `OfferingDecisionStatus` (`./decisions` or wherever it is exported; reuse it, don't redefine it).
- Produces:
  ```ts
  export type AdviceGroup = 'NEAR_GRADUATION' | 'FILLS_CLASS' | 'COULD_WAIT';
  export interface AdviceSubject {
    subjectId: number; subjectCode: string; subjectName: string; creditHours: number; classType: string | null;
    group: AdviceGroup; status: OfferingDecisionStatus;
    eligible: number; nearGraduation: number; uncertain: number;
    classes: number | null; fillPercent: number | null; reachesBreakEven: boolean | null;
    minimum: number | null; shortBy: number | null; capacityMissing: boolean;
  }
  export interface AdviceRanking { subjects: AdviceSubject[]; counts: Record<AdviceGroup, number> }
  export function offeringAdvice(subjects: LiveSubject[], rules: readonly EngineCapacityRule[], learningCentreId: number,
    statuses: ReadonlyMap<number, OfferingDecisionStatus>): AdviceRanking;
  export function fallbackNote(s: AdviceSubject): string;
  export interface AdviceNote { text: string; ai: boolean }
  export type AdviceUnavailableReason = 'NO_KEY' | 'TIMEOUT' | 'NO_CREDIT' | 'REFUSED' | 'INVALID' | 'ERROR' | 'NO_STUDENTS';
  export interface OfferingAdvice {
    programmeId: number; learningCentreId: number; targetSemesterId: number; calculatedAt: string;
    ranking: AdviceRanking; summary: string; notes: Record<string, AdviceNote>; // keyed by subjectCode
    ai: { status: 'OK'; model: string } | { status: 'UNAVAILABLE'; reason: AdviceUnavailableReason };
  }
  ```

The rules are spec section 4:
- `eligible` = `supportedEligibleCount`, and the status defaults to `'PENDING'`.
- **Skip** a subject when it is `excluded`, or `semesterTypeExcluded`, or has eligible 0, nearGraduation 0 and uncertain 0.
- **Groups:**
  - `NEAR_GRADUATION` when nearGraduation > 0.
  - Otherwise `FILLS_CLASS` when a rule resolves and eligible ≥ `minimumEnrollment`.
  - Otherwise `COULD_WAIT`.
- **Order** by group, in the order listed above. Within a group:
  - `NEAR_GRADUATION`: by nearGraduation descending, then eligible descending.
  - `FILLS_CLASS`: by fillPercent descending.
  - `COULD_WAIT`: by eligible descending.
  - Ties on any of these: by subjectCode.
- **With a resolved rule:** `classes = max(1, ceil(eligible / normalMaximum))`, `fillPercent = round(100 × eligible / (classes × normalMaximum))`, `reachesBreakEven = eligible ≥ breakEvenTarget`, `minimum = minimumEnrollment`, and `shortBy = max(0, minimum − eligible)`, set for COULD_WAIT only (otherwise null).
- **Without a rule:** those fields are null and `capacityMissing` is true.

`fallbackNote` gives exact text. `s` is "s" when the number is not 1, and "class"/"classes" follows the same rule:
- **NEAR_GRADUATION:** `"{nearGraduation} near-graduation student{s} need{s?} this subject; {eligible} eligible in total."` Use "needs" when nearGraduation is 1, otherwise "need".
- **FILLS_CLASS:** `"{eligible} eligible students fill {classes} class{es} at {fillPercent}% of the normal size."`
- **COULD_WAIT** with capacityMissing: `"{eligible} eligible students; no class size rule is set, so the class size cannot be judged."`
- **COULD_WAIT** otherwise: `"{eligible} eligible students, {shortBy} short of the minimum of {minimum}."`
- **Status suffix:**
  - Status REMOVED and group not COULD_WAIT: append `" It is currently Removed."`
  - Status APPROVED and group COULD_WAIT: append `" It is currently Approved."`
- **Uncertain students:** when uncertain > 0, append `" {uncertain} more student{s} might also need it."`

- [ ] **Step 1: Write the failing tests** in `advice.test.ts`. Use one global LECTURE rule `{ classType:'LECTURE', minimumEnrollment:15, breakEvenTarget:25, normalMaximum:45, exceptionMaximum:null, isActive:true, scopeKind:'GLOBAL' }` (plus required ids), and centre 1. Subjects, built with a `live(code, eligible, near, uncertain, extra?)` helper:

  | Subject | eligible / near / uncertain | Other |
  | --- | --- | --- |
  | A | 18 / 4 / 0 | |
  | B | 50 / 0 / 0 | |
  | C | 30 / 0 / 0 | |
  | D | 9 / 0 / 2 | |
  | E | 0 / 0 / 12 | |
  | F | 0 / 0 / 0 | |
  | X | 40 / 3 / 0 | `excluded:true` |
  | G | 20 / 0 / 0 | `classType:null` |

  - `test('groups and orders subjects: near graduation, fills a class, could wait')`:
    - codes in order `['A','C','B','G','D','E']`; F and X are skipped.
    - A is NEAR_GRADUATION with classes 1 and fillPercent 40.
    - C is FILLS_CLASS with fillPercent 67.
    - B has classes 2, fillPercent 56 and reachesBreakEven true.
    - G has `capacityMissing: true` and group COULD_WAIT, so it sorts before D (eligible 20 > 9).
    - D has shortBy 6; E has shortBy 15 and uncertain 12.
    - `counts` is `{NEAR_GRADUATION:1, FILLS_CLASS:2, COULD_WAIT:3}`.
  - `test('carries the stored decision status')`: statuses `new Map([[idOf('B'),'REMOVED'],[idOf('D'),'APPROVED']])` give B status REMOVED and D status APPROVED; the others are PENDING.
  - `test('fallback notes quote the ranking numbers')`, with exact strings:
    - A: `'4 near-graduation students need this subject; 18 eligible in total.'`
    - B as REMOVED: `'50 eligible students fill 2 classes at 56% of the normal size. It is currently Removed.'`
    - D as APPROVED: `'9 eligible students, 6 short of the minimum of 15. It is currently Approved. 2 more students might also need it.'`
    - G: `'20 eligible students; no class size rule is set, so the class size cannot be judged.'`
    - near 1: `'1 near-graduation student needs this subject; 18 eligible in total.'`
- [ ] **Step 2: Run them and see them fail.** Run `node node_modules/vitest/vitest.mjs run packages/shared/src/forecasting/advice.test.ts --config vitest.auth.config.ts`. Expected: FAIL, "Cannot find module './advice'".
- [ ] **Step 3: Implement `advice.ts`** with the interfaces above. Reuse `resolveCapacityRule(subject, learningCentreId, rules)`, which needs `{subjectId, classType}`.
- [ ] **Step 4: Run them again.** Same command. Expected: 3 passed.
- [ ] **Step 5: Commit.** `git add packages/shared/src/forecasting/advice.ts packages/shared/src/forecasting/advice.test.ts && git commit -m "feat(forecast): rules ranking for coordinator advice (S4-P004-001)"`

### Task 2: OpenRouter advice writer

**Files:**
- Create: `apps/api/src/modules/forecasting/ai-advice.ts`
- Test: `apps/api/src/modules/forecasting/ai-advice.test.ts`

**Interfaces:**
- Consumes: `AdviceRanking`, `AdviceSubject`, `AdviceNote`, `AdviceUnavailableReason` and `fallbackNote` from Task 1.
- Produces:
  ```ts
  export interface AdviceAiInput {
    programmeCode: string; semesterLabel: string;
    subjects: Array<Omit<AdviceSubject, 'subjectId'>>;
  }
  export type AdviceWriterResult = { ok: true; model: string; summary: string; notes: Array<{ subjectCode: string; note: string }> }
                                 | { ok: false; reason: AdviceUnavailableReason };
  export type AdviceWriter = (input: AdviceAiInput) => Promise<AdviceWriterResult>;
  export const DEFAULT_ADVICE_MODELS = ['anthropic/claude-haiku-5.5', 'openai/gpt-6-luna'];
  export function createOpenRouterAdviceWriter(opts: { apiKey: string | undefined; models?: string; fetch?: typeof fetch; timeoutMs?: number }): AdviceWriter;
  export function mergeAdvice(ranking: AdviceRanking, result: AdviceWriterResult): { summary: string; notes: Record<string, AdviceNote> };
  export const ADVICE_SYSTEM_PROMPT: string;
  ```

`createOpenRouterAdviceWriter`:
- With no `apiKey`, it returns `{ok:false, reason:'NO_KEY'}` and makes no fetch.
- Otherwise it sends `POST https://openrouter.ai/api/v1/chat/completions` with headers `Authorization: Bearer <key>`, `Content-Type: application/json` and `X-Title: Subject Advisors`.
- The body is `{ models, max_tokens: 8000, messages: [{role:'system', content: ADVICE_SYSTEM_PROMPT}, {role:'user', content: JSON.stringify(input)}], response_format: { type:'json_schema', json_schema: { name:'advice', strict:true, schema } } }`.
- The schema is `{type:'object', additionalProperties:false, required:['summary','notes'], properties:{summary:{type:'string'}, notes:{type:'array', items:{type:'object', additionalProperties:false, required:['subjectCode','note'], properties:{subjectCode:{type:'string'}, note:{type:'string'}}}}}}`.
- `models` is the comma-split `opts.models`, trimmed with empties dropped, falling back to `DEFAULT_ADVICE_MODELS`.
- An `AbortController` aborts at `timeoutMs` (default 30000).

**Failure reasons:**
- Abort: `TIMEOUT`.
- HTTP 402: `NO_CREDIT`.
- Any other non-2xx, or a network error: `ERROR`.
- `choices[0].finish_reason === 'content_filter'`: `REFUSED`.
- `finish_reason === 'length'`, or content that isn't valid JSON or doesn't match the schema shape: `INVALID`.

On success, `model` is the response's `model` field.

**System prompt (`ADVICE_SYSTEM_PROMPT`)** is the spec section 5 text:
- You write short advice for a university coordinator deciding which subjects to offer next semester.
- Each subject's group and every number are already decided by the system. Never change a group, and never write a number that is not in the input.
- Subjects in NEAR_GRADUATION come first.
- Give one or two plain sentences per subject, plus a summary of two or three sentences.
- Mention uncertain students when there are any.
- If status is REMOVED but the group says run, or APPROVED but the group is COULD_WAIT, say so.
- Write in English.

**`mergeAdvice`:**
- For every ranked subject: take the AI note for its code (the first one wins), trimmed and cut to 400 characters, as `{text, ai:true}`. If there is no note, or it's empty after trimming, use `{text: fallbackNote(s), ai:false}`. Notes for unknown codes are ignored.
- The summary: on success, the trimmed AI summary cut to 600 characters. On failure, or when the AI summary is empty, use the rules summary `"{a} subject{s} for near-graduation students, {b} fill{s?} a class, {c} could wait."`, built from `counts`.

- [ ] **Step 1: Write the failing tests:**
  - `test('sends the ranking without student identities to OpenRouter')`:
    - With a fake fetch returning `{model:'anthropic/claude-haiku-5.5', choices:[{finish_reason:'stop', message:{content: JSON.stringify({summary:'S', notes:[{subjectCode:'A', note:'N'}]})}}]}`, the result is `{ok:true, model:'anthropic/claude-haiku-5.5', summary:'S', notes:[...]}`.
    - The request URL, method, headers (Bearer and X-Title) and `body.models` equal `['anthropic/claude-haiku-5.5','openai/gpt-6-luna']`.
    - `body.max_tokens === 8000`.
    - The serialized body does not match `/student|matric|email/i` beyond the schema and prompt words. Assert `JSON.parse(body.messages[1].content)` has exactly the keys `programmeCode, semesterLabel, subjects`, and that each subject lacks `subjectId`.
  - `test('no key means no call')`: the result is `{ok:false, reason:'NO_KEY'}` and fetch is never called.
  - `test('maps failures to reasons')`:
    - 402 gives `NO_CREDIT`; 500 gives `ERROR`; a rejected fetch gives `ERROR`.
    - An abort (fake fetch that waits for the signal, `timeoutMs: 5`) gives `TIMEOUT`.
    - finish_reason `content_filter` gives `REFUSED`; `length` gives `INVALID`; content `'not json'` gives `INVALID`; `{summary:1}` gives `INVALID`.
  - `test('a custom AI_ADVICE_MODELS list is used')`: `models: ' x/a , ,y/b '` sends `['x/a','y/b']`.
  - `test('merges AI notes safely')`: for a ranking of A and D from Task 1:
    - AI notes `[{A,'first'},{A,'second'},{Z,'ghost'},{D,'  '}]` give A `{text:'first', ai:true}`; D is the fallback with `ai:false`; Z is absent.
    - An A note of 500 characters is cut to 400.
    - A failure result gives the rules summary `'1 subject for near-graduation students, 0 fill a class, 1 could wait.'`.
- [ ] **Step 2: Run them and see them fail.** Run `node node_modules/vitest/vitest.mjs run apps/api/src/modules/forecasting/ai-advice.test.ts --config vitest.auth.config.ts`. Expected: FAIL, module not found.
- [ ] **Step 3: Implement `ai-advice.ts`** with the interfaces above.
- [ ] **Step 4: Run them again.** Same command. Expected: 5 passed.
- [ ] **Step 5: Commit.** `git add apps/api/src/modules/forecasting/ai-advice.ts apps/api/src/modules/forecasting/ai-advice.test.ts && git commit -m "feat(forecast): OpenRouter advice writer with safe merge (S4-P004-001)"`

### Task 3: Advice route and Worker wiring

**Files:**
- Modify: `apps/api/src/modules/forecasting/live-routes.ts`. Extract the subject mapping in `forecast()` into `liveSubjectsOf(request): LiveSubject[]`, extend `LIVE_ROUTE`, and add `advice()`.
- Modify: `apps/api/src/modules/forecasting/contracts.ts`. Add `adviceWriter?: AdviceWriter` to `ForecastingDependencies`.
- Modify: `apps/api/src/modules/forecasting/index.ts`. Widen the `env` Pick, then `adviceWriter: createOpenRouterAdviceWriter({ apiKey: env.OPENROUTER_API_KEY, models: env.AI_ADVICE_MODELS })`.
- Modify: `apps/api/src/modules/auth/index.ts`. Add `OPENROUTER_API_KEY?: string; AI_ADVICE_MODELS?: string;` to `AuthBindings`.
- Modify: `.dev.vars.example`. Add `OPENROUTER_API_KEY=` with the comment `# Coordinator AI advice (S4-P004-001); optional`.
- Test: `apps/api/src/modules/forecasting/live-routes.test.ts`

**Interfaces:**
- Consumes: Task 1 `offeringAdvice` and `OfferingAdvice`; Task 2 `AdviceWriter`, `mergeAdvice` and `AdviceAiInput`; the existing `liveEngineRequest`, `deps.decisions.get(scope)` (rows with `subjectId` and `status`), and `resolveTarget`, whose `target` has the semester fields for the label.
- Produces: `POST /api/coordinator/forecast-live/advice?programmeId=&learningCentreId=`, which returns `authJson({ data: OfferingAdvice })`.

**Route details:**
- `LIVE_ROUTE` becomes `/^forecast-live(?:\/subjects\/([1-9]\d*)\/students|\/(advice))?$/`.
- `advice` accepts only `POST` (otherwise `methodNotAllowed(['POST'])`). The other live routes stay GET-only.
- `onlyParameters(url, ['programmeId','learningCentreId'])`.
- **Steps:**
  - `liveEngineRequest`.
  - If `request === null`: return an empty ranking (all counts 0), the summary "No students in this scope yet.", empty notes and `ai: {status:'UNAVAILABLE', reason:'NO_STUDENTS'}`, without calling the writer.
  - Otherwise, build `statuses` from `deps.decisions.get(scope)`, then `ranking = offeringAdvice(liveSubjectsOf(request), request.capacityRules, learningCentreId, statuses)`.
  - Build the `AdviceAiInput`. `programmeCode` comes from the curriculum or scope data already loaded (`request.curricula[0]?.programmeCode` if present, otherwise `String(programmeId)`). `semesterLabel` is `"{academicYear} – Semester {semesterNo}"` from the target.
  - `result = deps.adviceWriter ? await deps.adviceWriter(input) : {ok:false, reason:'NO_KEY'}`.
  - Merge, and return `ai: result.ok ? {status:'OK', model} : {status:'UNAVAILABLE', reason}`.
- **Logging:** one `console.info(JSON.stringify({event:'offering_advice', actor, programmeId, learningCentreId, status, model|reason}))`. No student data.

- [ ] **Step 1: Write the failing tests** in `live-routes.test.ts`, reusing its existing fixture. The tests inject `adviceWriter: vi.fn(async () => ({ok:true, model:'m', summary:'S', notes:[]}))`.
  - `test('POST advice ranks the live forecast and returns AI notes with rules fallbacks')`:
    - Status 200, `data.ai` is `{status:'OK', model:'m'}`, and `data.summary` is `'S'`.
    - Every ranked code has a note.
    - The writer is called once, with an input whose subjects have no `subjectId`.
  - `test('advice carries the stored decision status')`: `decisions.get` returns one REMOVED row, and that subject shows `status: 'REMOVED'`.
  - `test('writer failure still returns advice')`: the writer returns `{ok:false, reason:'NO_CREDIT'}`. Status 200, `ai: {status:'UNAVAILABLE', reason:'NO_CREDIT'}`, and every note has `ai:false`.
  - `test('no writer configured means NO_KEY')`.
  - `test('advice for an unassigned scope is refused')`: `isScopeAssigned` returns false, giving the same status and code as the existing `forecast-live` unassigned test (`SCOPE_NOT_ASSIGNED`).
  - `test('GET advice is not allowed')`: 405, `Allow: POST`.
  - `test('a scope without students gets an empty ranking and no AI call')`.
- [ ] **Step 2: Run them and see them fail.** Run `node node_modules/vitest/vitest.mjs run apps/api/src/modules/forecasting --config vitest.auth.config.ts`. Expected: the new tests FAIL (route not found or 404/405); the existing tests pass.
- [ ] **Step 3: Implement** the route, the dependency, the wiring and `.dev.vars.example` as listed.
- [ ] **Step 4: Run them again.** Same command. Expected: all pass. Then run `npm run typecheck` and `npm run lint`. Expected: exit 0.
- [ ] **Step 5: Commit.** `git add apps/api/src/modules/forecasting/live-routes.ts apps/api/src/modules/forecasting/live-routes.test.ts apps/api/src/modules/forecasting/contracts.ts apps/api/src/modules/forecasting/index.ts apps/api/src/modules/auth/index.ts .dev.vars.example && git commit -m "feat(forecast): POST forecast-live/advice route (S4-P004-001)"`

### Task 4: The advice panel on Class Offering Forecast

**Files:**
- Modify: `apps/web/src/features/coordinator/client.ts`. Add `getOfferingAdvice(scope, signal): Promise<OfferingAdvice>` and a validator `offeringAdvice(value)`, following the existing `liveForecast(...)` validator style (throw via `invalid()` on a wrong shape).
- Create: `apps/web/src/features/coordinator/AdvicePanel.tsx`
- Modify: `apps/web/src/features/coordinator/ForecastsPage.tsx`. Render `<AdvicePanel>` above the Subjects card, and give `SubjectTable` a `search?: { q: string; seq: number }` prop.
- Modify: `apps/web/src/features/coordinator/coordinator.css` for the panel styles, using the typography tokens.
- Test: `apps/web/src/features/coordinator/client.test.ts`, `tools/coordinator/fixtures.mjs` (mock the route) and `tools/coordinator/test-ui.mjs` (the new check).

**Interfaces:**
- Consumes: Task 3 route; Task 1 `OfferingAdvice` type (import type from `packages/shared/src/forecasting/advice`).
- Produces: `AdvicePanel({ client, scope, editable, onPick }: { client: CoordinatorClient; scope: ForecastScope; editable: boolean; onPick: (subjectCode: string) => void })`.

**Panel behaviour:**
- One request at a time: the button is disabled and reads "Getting advice…" while loading. Use an `AbortController` per request, and abort when the scope changes or the component unmounts.
- The result is cleared when `scope` changes.
- When `editable` is false, the button is disabled and the panel shows "Decisions are locked".
- **Layout:**
  - The summary sits in a paragraph, with an "AI" label when `ai.status === 'OK'`.
  - Three sections, with the exact headings and their counts. Empty groups are omitted.
  - Each subject row: a button with the subject code and name (calls `onPick(code)`), a numbers line, and the note text. The note gets an "AI" label when `note.ai`.
  - When `ai.status === 'UNAVAILABLE'` and the reason is not `NO_STUDENTS`, the notice "AI advice is unavailable right now; this is the rules-based advice." appears. With `NO_STUDENTS`, only the summary shows.
  - A request error (network or 4xx/5xx) shows an `role="alert"` using the existing error-message helper on this page.
- **Numbers line:**
  - NEAR_GRADUATION: `"{nearGraduation} near graduation · {eligible} eligible · {classes} class(es) ({fillPercent}%)"`.
  - FILLS_CLASS: the same, without the first part.
  - COULD_WAIT: `"{eligible} eligible"`, plus `", {shortBy} short of the minimum of {minimum}"` when present.
  - Leave out the classes part when it's null.
- **`ForecastsPage`** keeps `const [search, setSearch] = useState<{q:string; seq:number} | null>(null)`, and `onPick = code => setSearch(s => ({ q: code, seq: (s?.seq ?? 0) + 1 }))`. In `SubjectTable`, an effect on `search?.seq` sets `filters` to `{ ...NO_FILTERS, sort: current.sort, q: search.q }` and the page to 1, then scrolls the Subjects heading into view.

- [ ] **Step 1: Write the failing client test** `test('getOfferingAdvice posts to forecast-live/advice')`: the fetcher is called with `'/api/coordinator/forecast-live/advice?programmeId=5&learningCentreId=1'` and method `POST`, and a malformed response (missing `ranking`) rejects.
- [ ] **Step 2: Write the failing browser check** in `tools/coordinator/test-ui.mjs`: `check('AI advice: groups in order, AI and rules notes, unavailable notice, pick fills the table search, locked state (S4-P004-001)')`, with the fixtures route mock returning an `OfferingAdvice` of three subjects, one per group (one note `ai:true`, one `ai:false`).
  - The button "Get AI advice" shows "Getting advice…" until the mocked response resolves.
  - The headings appear in order: "Run for near-graduation students", "Run: fills a class", "Could wait".
  - The "AI" label count equals the summary plus the AI notes.
  - Clicking a subject button sets the subjects search box value to its code, and the table shows that row.
  - A second fixture with `ai: {status:'UNAVAILABLE', reason:'NO_CREDIT'}` shows the unavailable notice.
  - With a closed selection fixture (editable false), the button is disabled and "Decisions are locked" is visible.
  - Two quick clicks send one request (count the route hits).
  - It runs the readability guard and takes desktop and 375px screenshots under `.wrangler/coordinator-review/`.
- [ ] **Step 3: Run them and see them fail.** Run `node node_modules/vitest/vitest.mjs run apps/web/src/features/coordinator --config vitest.auth.config.ts` (expected: the new test FAILs). Then run `COORDINATOR_CHECK="S4-P004-001" npm run test:ui:coordinator` (expected: FAIL waiting for "Get AI advice"). If the runner has no filter variable, run the whole suite and read the new check's line.
- [ ] **Step 4: Implement** the client method, `AdvicePanel`, the `ForecastsPage` changes and the CSS.
- [ ] **Step 5: Run them again.** The same two commands; expected: PASS. Then run `npm run typecheck`, `npm run lint` and the full `npm run test:ui:coordinator`. Expected: all PASS.
- [ ] **Step 6: Commit.** Stage the files listed above. Message: `"feat(coordinator): AI advice panel on Class Offering Forecast (S4-P004-001)"`.

### Task 5: Documents, full verification, release

**Files:**
- Create: `docs/requirements/srs-amendment-2026-11-30-coordinator-ai-advice.md`. FR-H15 text from spec section 7, with the traceability row (FR-H15, UC23, P004 (M6), S, "Built in Sprint 4 (S4-P004-001)"), the Appendix B entry text, and "to be applied as SRS v2.9".
- Create: `docs/changes/S4-P004-001-coordinator-ai-advice.md`. Change-record format as in `docs/changes/S3-P004-051-semester-rules.md`: status, owner decision (OpenRouter; Haiku 5.5 with the GPT-6 Luna fallback; the key shared with another project, with about US$5.57 left on 2026-11-30), rules, privacy, failure behaviour, review table and follow-ups.
- Modify: `README.md`, adding a change row after the S3-P004-051 row.

- [ ] **Step 1: Write the three documents.**
- [ ] **Step 2: Run the full verification.** Run `npm run typecheck`, `npm run lint`, `npm test`, `npm run test:ui:coordinator` and `npm run test:ui:admin`. Expected: all exit 0, with the counts recorded in the change record.
- [ ] **Step 3: Commit.** `git add docs/requirements/srs-amendment-2026-11-30-coordinator-ai-advice.md docs/changes/S4-P004-001-coordinator-ai-advice.md README.md && git commit -m "docs: coordinator AI advice change record and FR-H15 amendment (S4-P004-001)"`
- [ ] **Step 4 (STOP: needs the owner's go-ahead).** Set the `OPENROUTER_API_KEY` secret on the dev and prod Workers. The value is read from `C:\Old Pc Drive\E\JK Majlis UKM\projek audio\.env` and never printed. Then merge `--no-ff` to main and push to origin and to the prod repo. Confirm on prod that the bundle contains "Get AI advice", and that one real advice request returns `ai.status: 'OK'`.
