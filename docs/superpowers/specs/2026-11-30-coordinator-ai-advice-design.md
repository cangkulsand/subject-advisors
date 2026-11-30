# Coordinator AI advice on Class Offering Forecast (design)

- **Date:** 2026-11-30
- **Owner:** P004 (Sprint 4, AI integration). Becomes a new requirement FR-H15 in SRS v2.9.
- **Status:** approved by the owner on 2026-11-30 (OpenRouter; Claude Haiku 5.5 with GPT-6 Luna as fallback).

## 1. Intent

The coordinator decides each semester which subjects to approve or remove on Class Offering Forecast. The page shows counts, but the coordinator still has to work out two things alone:

1. **Near-graduation students first.** Which subjects must run so students close to graduating are not held back a semester.
2. **Then full classes.** Of the rest, which subjects fill a class, and which are too small and could wait a semester.

The feature gives AI advice on exactly that, in that order, as plain sentences per subject. It is P004's AI item for Sprint 4, alongside FR-A6 (P001) and FR-C6 (P002).

## 2. Goals, non-goals, anti-goals

**Goals**
- One button, **Get AI advice**, on Class Offering Forecast for the chosen programme and learning centre.
- Advice in three groups, in this order: **Run for near-graduation students**, **Run: fills a class**, **Could wait**. Each subject gets one or two plain sentences that quote the page's own numbers.
- A short summary on top (two or three sentences).
- Works for a coordinator and for a System Administrator using View as Coordinator.

**Non-goals**
- The advice never changes a decision. The coordinator still uses the existing Pending / Approved / Removed control.
- No stored advice and no history. It is calculated on demand, like the live forecast.
- No advice for Short semesters beyond what the forecast already shows (the forecast targets the next Normal semester).

**Anti-goals (a failure even if it works)**
- The AI deciding the group of a subject. The group comes from our rules (section 4); the AI only writes the words.
- Any number in the advice that differs from the page.
- Student names, matric numbers or e-mails leaving our system.

## 3. Approaches considered

| | Approach | Trade-off |
|---|---|---|
| **A (chosen)** | Rules rank, AI explains | Repeatable, testable and defensible at review; the AI cannot invent numbers. A little more work. |
| B | AI decides from the counts | Faster to build, but answers vary between runs and can contradict the page; hard to test or explain. |
| C | Rules only, no AI | Cheapest, but does not meet the Sprint 4 AI goal. |

The owner chose **A** on 2026-11-30.

## 4. The rules (shared, pure, deterministic)

New file `packages/shared/src/forecasting/advice.ts`, function `offeringAdvice(subjects: LiveSubject[], rules: EngineCapacityRule[], learningCentreId): AdviceRanking`.

**Inputs per subject** (already in `LiveSubject`): `subjectCode`, `subjectName`, `creditHours`, `classType`, `excluded`, `semesterTypeExcluded`, `supportedEligibleCount` (call it *n*), `uncertainStudentCount`, `nearGraduationCount`.

**Capacity rule:** resolved with the existing `resolveCapacityRule` (subject+centre, then centre, then global). Live data today has global rules: minimum 15, break-even 25, normal maximum 45 (LECTURE) / 35 (LAB).

**Skipped:** subjects that are `excluded` or `semesterTypeExcluded`, or have *n* = 0 with no near-graduation and no uncertain students. A subject with *n* = 0 but uncertain students goes in **Could wait** with its uncertain count (P004's call after the builder check).

**Current decision:** the endpoint also reads the stored decisions for the scope (`deps.decisions.get(scope)`). Each subject carries its status (Pending / Approved / Removed). The group never changes because of the status. When a subject in group 1 or 2 is Removed, or a subject in group 3 is Approved, the advice says so ("You removed this, but 4 near-graduation students need it"). Decided subjects that are not in the live forecast are not advised on (P004's call).

**Groups, decided in this order:**
1. **Run for near-graduation students:** `nearGraduationCount > 0`. Sorted by `nearGraduationCount` descending, then *n* descending.
2. **Run: fills a class:** otherwise, *n* ≥ the rule's `minimumEnrollment`. Sorted by fill (below) descending.
3. **Could wait:** otherwise (*n* below the minimum). Sorted by *n* descending.

**Per subject the rules also give:**
- `classes = max(1, ceil(n / normalMaximum))`
- `fill = n / (classes × normalMaximum)`, a percentage, rounded
- `reachesBreakEven = n ≥ breakEvenTarget`
- `shortBy = minimumEnrollment − n` for group 3

**No capacity rule** (`CONFIGURATION_REQUIRED`): group 1 still applies. Otherwise the subject goes in **Could wait** with `capacityMissing: true`, and the advice says the class size cannot be judged.

**Uncertain students** are not counted in *n*. They appear in the input as `uncertainStudentCount` so the advice can mention them ("3 more students might also need it").

## 5. The AI step

**Endpoint:** `POST /api/coordinator/forecast-live/advice?programmeId=&learningCentreId=`. It goes in the same router as `forecast-live`, behind the same COORDINATOR authentication and the same `isScopeAssigned` check. It rebuilds the live forecast server-side (`liveEngineRequest` and `runForecastEngine`). It never trusts numbers from the browser. The request has no body.

**What is sent to Claude:** only the `AdviceRanking` JSON, meaning subject code, name, credits, class type, the counts and the computed group, classes, fill and break-even values. It also sends the programme code, the target semester label and the totals. **No student identities.** The scope check and the list are built from aggregates only.

**Provider, model and call (owner decision 2026-11-30: OpenRouter):**
- OpenRouter's chat completions endpoint `https://openrouter.ai/api/v1/chat/completions`, called with `fetch` from the Worker. No new dependency.
- Models (owner decision 2026-11-30): `models: ["anthropic/claude-haiku-5.5", "openai/gpt-6-luna"]`, so OpenRouter falls back to GPT-6 Luna when Haiku fails. The list is a Worker variable `AI_ADVICE_MODELS` (comma-separated, set in `wrangler.jsonc` `vars`), so the model changes without a code change; the code default is the same list. `max_tokens` 8000; a cut-off answer falls back to the rules-written sentences. Timeout 30 s.
- Structured output through `response_format: { type: "json_schema", json_schema: { name: "advice", strict: true, schema } }`, with schema `{ summary: string, notes: [{ subjectCode: string, note: string }] }`. OpenRouter lists structured outputs as supported for these models.
- Headers: `Authorization: Bearer <OPENROUTER_API_KEY>` and `X-Title: Subject Advisors`. No user or student identifiers are sent.

**System prompt (fixed text, in code):**
- You write short advice for a university coordinator deciding which subjects to offer.
- The groups and numbers are already decided: do not change a group, and do not use any number that is not in the input.
- Near-graduation students come first.
- Write one or two plain sentences per subject.
- Mention uncertain students when there are any.
- Write in English.

**Checking the answer before it reaches the page:**
- Notes for subject codes not in the ranking are dropped.
- A subject without a note gets a rules-written fallback sentence, for example "4 near-graduation students need this subject."
- Each note is cut to 400 characters, the summary to 600.
- The response is the ranking (groups, numbers) plus the AI text. The groups shown always come from the ranking.

**Secret:** `OPENROUTER_API_KEY` as a Worker secret (`wrangler secret put`) on dev and prod, and in the local `.dev.vars`, never committed. The owner's existing OpenRouter key is shared with another project and has a US$20 limit (about US$5.57 left on 2026-11-30), so usage counts against that budget.

**When the AI is not available** (no key, timeout, refusal, API error): the endpoint still returns `200` with the ranking, rules-written sentences and `ai: { status: "UNAVAILABLE", reason }`. The page then says "AI advice is unavailable right now; this is the rules-based advice." No error page.

**Cost:** about 3–6k input tokens and under 1.5k output tokens per click, about US$0.001 at Claude Haiku 5.5 and GPT-6 Luna prices on OpenRouter ($0.10 / $0.50 per million tokens). The remaining credit covers thousands of clicks. Nothing runs unless the button is pressed. When the key runs out of credit, OpenRouter returns 402, and the page shows the rules-based advice.

**Logging:** one console line per call with the actor, scope, model, token usage and status. No student data. No database write.

## 6. The page

On Class Offering Forecast, above the decisions table:

```
[ Get AI advice ]   AI advice only. You still decide each subject below.

Summary: 9 near-graduation students need 4 subjects...           (AI)

Run for near-graduation students (4)
  SECJ3323 Software Design and Architecture   4 near graduation · 18 eligible · 1 class (40%)
    "Approve: 4 students close to graduating need it ..."
Run: fills a class (6)
  ...
Could wait (3)
  SECJ2203 ...   9 eligible, 6 short of the minimum of 15
    "Could wait a semester; ..."
```

- The button shows "Getting advice…" while it runs and is disabled. It is disabled with the note "Decisions are locked" when the decisions table is not editable (selection closed). No other rate limit (P004's call; each press costs a few cents).
- The panel stays until the page changes scope or is refreshed. Pressing the button again recalculates.
- Clicking the subject name in the panel puts its code into the decisions table's search box. The table then shows that row whatever page or filter it was on (P004's call; avoids lifting the table's paging state).
- An "AI" label marks the AI-written text. Rules-written sentences have no label.
- Follow the themeguide typography tokens and the readability guard.

## 7. Requirements and documents

- **SRS:** a markdown amendment `docs/requirements/srs-amendment-2026-11-30-coordinator-ai-advice.md` adds FR-H15 (applied to the .docx in the next version): "The system shall give the coordinator AI advice on Class Offering Forecast. Subjects needed by near-graduation students come first, then subjects that fill a class, then subjects that could wait. The advice does not change decisions and sends no student identities to the AI service." It joins the traceability table (P004, Sprint 4).
- **Change record:** `docs/changes/S4-P004-001-coordinator-ai-advice.md`, plus a README row.

## 8. Constraints

- No migration.
- Live tests never call the real API: the Claude client is injected, so tests use a fake.
- Coordinator scope rules apply unchanged, including faculty scope.
- Commits carry no AI co-author trailer. `docs/System Documents/` is never staged.

## 9. Left to the builder

- Exact component split and CSS, within the themeguide.
- How the Claude client is injected into the forecasting dependencies, following the existing `deps` pattern.
- The wording of the rules-written fallback sentences, as long as they quote the ranking's numbers.
