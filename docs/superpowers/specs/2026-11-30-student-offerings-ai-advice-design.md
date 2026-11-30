# Student AI advice on Semester offerings (design)

- **Date:** 2026-11-30
- **Requirement:** FR-C6 (P002 Idham, Sprint 4): "The system shall give students AI advice on the Semester offerings page about which of the next semester's approved subjects to take, based on their records and eligibility. Students still make their own picks."
- **Built by:** P004 for Idham's handover, as **S4-P004-002**.
- **Status:** design, awaiting the owner's approval (builder check done).

## 1. Intent

While subject selection is open, a student on **Semester offerings** sees the approved subjects and their eligibility, but not which combination gets them to graduation soonest. The owner chose **(a) finish soonest**: the advice says which subjects to take next semester to graduate earliest, and which not to postpone because they hold up later subjects. The student still picks and saves.

## 2. Goals, non-goals, anti-goals

**Goals**
- A **Get AI advice** panel on Semester offerings, showing:
  - the best set of subjects for next semester and its expected completion;
  - one plain sentence per subject;
  - "don't postpone" warnings;
  - up to three alternatives, with how much later each finishes.
- A **Select these** button that ticks the advised subjects in the pick list, replacing the current ticks. It does not save; the student presses the existing Save.

**Non-goals**
- No workload or study-hours weighting (option (b) was not chosen).
- No stored advice and no history.
- Not shown on the hidden Recommendations page.

**Anti-goals**
- The AI choosing subjects. The set, the order and the numbers come only from `recommend()`.
- Advising a subject the student cannot pick on this page.
- The student's name, matric number, e-mail or IDs reaching the AI service.
- Saving picks without the student pressing Save.

## 3. Approaches considered

| | Approach | Trade-off |
|---|---|---|
| **A (chosen)** | The server builds the plan data, runs `recommend()` limited to the page's approved subjects, and the AI explains | Numbers can't be faked; same pattern as the coordinator advice (S4-P004-001). More server work. |
| B | The browser runs `recommend()` and sends the result to a thin AI endpoint | Less work, but the server trusts browser data and anyone could push text through our key. |
| C | Bring back the hidden Recommendations page with AI | Least work, but FR-C6 asks for the advice on the offerings page. |

The owner chose **A** on 2026-11-30.

## 4. The rules (unchanged engine, new inputs)

- **Engine:** `recommend(input)` from `packages/shared/src/recommendations/recommend.ts`, unchanged.
- **Input:** the student's `PlanningInput` from the planning repository (`load(clerkUserId)`), with these changes made only for the advice (P004's calls after the builder check):
  - **`approvedFirst`** = the approved subjects the Semester offerings page would let the student pick and save, meaning the page's eligibility (`evaluateOfferingEligibility`) is **Eligible**. Subjects marked "Check with your coordinator" are not advised; the panel lists them separately as "Also possible: check with your coordinator first". Not-eligible subjects never appear. If no subject is Eligible, the panel says "No approved subjects to advise on yet." and makes no AI call.
  - **The semester is the page's target semester.** `start` and the limits are set from the offerings target semester (`nextSemesterAfter`), so the advice never plans for a semester the page isn't offering. For example, when Short semester 3 isn't configured, the page targets next year's Semester 1 and so does the advice.
  - **Corequisites are kept together:** `recommend()` is unchanged, but a wrapper drops any option whose set breaks a corequisite pair the page would refuse (`MISSING_COREQUISITE`). The best remaining option is advised. If none remain, the status is `NO_CANDIDATES`.
  - **`picked`** = `[]`. Current picks must not steer the advice, because the planner pins picks into the next semester (S3-P004-047). The panel instead says whether the current picks match the advice ("Your picks match the advice" / "Your picks differ from the advice").
- **Statuses:**
  - `NO_CANDIDATES`: "None of the approved subjects can be taken next semester (prerequisites or semester type)."
  - `DONE`: "All required subjects are complete."
  - In both cases there is no AI call.

## 5. The AI step

**Endpoint:** `POST /api/semester-offerings/advice`. It needs the STUDENT role and a complete profile, and is scoped to the signed-in student, like `/api/semester-offerings`.
- It is allowed only while selection is open for the target semester; otherwise it returns `409` with the existing closed or not-open message.
- View as Student is read-only, so the advice is allowed, because it changes nothing. The Select these button is disabled under View as Student, as saving already is.

**Sent to the AI** (`OfferingsAdviceAiInput`):
- the semester label and type, and the subject and credit limits;
- the best option: per subject, the code, name, credits, compulsory flag and the engine's `reasons`; its total credits; and the completion label;
- the alternatives: subject codes, credits and `differenceFromBest`;
- the warnings: subject code and message;
- the assumptions.

Nothing else is sent: no student identity, no records list.

**Provider:** the same OpenRouter connection, key and model list as the coordinator advice (`OPENROUTER_API_KEY`, `AI_ADVICE_MODELS`, default Claude Haiku 5.5 with GPT-6 Luna as fallback). The request uses a strict JSON schema: `{ summary: string, notes: [{ subjectCode, note }] }`.
- Refactor `apps/api/src/modules/forecasting/ai-advice.ts` so a generic `callOpenRouterJson` holds the HTTP call, timeout, failure reasons and parsing. The coordinator writer and the new student writer use it.
- No behaviour change for the coordinator.

**System prompt (fixed):**
- You write short advice for a part-time university student choosing next semester's subjects.
- The subjects and every number are already decided by the system. Never add, drop or swap a subject, and never write a number that is not in the input.
- Explain why the advised set helps them graduate soonest, and name any subject they should not postpone.
- Give one plain sentence per advised subject, plus a summary of two or three sentences addressed to the student ("you").
- Write in English.

**Checking the answer:** the same safeguards as the coordinator.
- Notes for codes outside the best set are dropped.
- A note or summary that quotes a number not in the input falls back to the rules text: the engine's first reason for that subject, and a rules summary such as "Take these 3 subjects (9 credits) to finish by 2028/2029 – Semester 2."
- Cut to 400 / 600 characters.
- The response includes `summaryAi` and a per-note `ai` flag.

**When the AI is not available:** the response is `200` with the engine's reasons and the rules summary, plus the notice "AI advice is unavailable right now; this is the rules-based advice."

**Logging:** one line per press with an `offerings_advice` event, the student's Clerk id, the status and the model or reason. No subject list and no records.

## 6. The page

Above the subject catalogue on Semester offerings, only while selection is open:

```
✦ AI advice                                        [ ✦ Get AI advice ] [⌄]
(AI) Take these three to finish by 2028/2029 – Semester 2. Don't postpone
     Programming Technique II: it unlocks two later subjects.
Best for next semester · 3 subjects · 9 credits · finish 2028/2029 S2
  ✓ SECJ1023 Programming Technique II   3 cr   (AI) Unlocks Data Structures...
  ✓ ...
  ⚠ Don't postpone: SECJ1023 ...
Other options: 3 subjects, 1 semester later · 2 subjects, 1 semester later
[ Select these ]   Your picks differ from the advice
```

- **Look:** it reuses the coordinator advice look, with the spark icon, AI label, collapse toggle (remembered in this browser, with its own key), spinner, shimmer and reduced-motion support. It uses the student shell's tokens.
- **Select these:** the panel shows in every mode while selection is open (select, review and saved). The button returns the page to select mode with the draft replaced by the advised set, and scrolls to "Review offerings". A note says "Not saved yet. Review and save to keep these picks." (P004's calls.)
- **Hidden when selection is not open:** the existing offerings state message stays as it is.
- **Pick list wiring:** the panel calls `onSelect(curriculumSubjectIds)`. The page sets its draft and its mode to select.
- **Rate limit:** none beyond one request at a time per page (P004's call). At Haiku prices a press costs about US$0.001. A per-student limit needs storage and is a follow-up if spending grows.

## 7. Requirements and documents

- **FR-C6:** status becomes "Built in Sprint 4 (S4-P004-002)". Add a markdown amendment `docs/requirements/srs-amendment-2026-11-30-student-offerings-ai-advice.md` (to be applied as SRS v2.9).
- **Change record:** `docs/changes/S4-P004-002-student-offerings-ai-advice.md`, plus a README row.

## 8. Constraints

- No migration and no new dependency.
- Tests never call OpenRouter.
- UI follows the themeguide readability rules.
- Commits carry no AI co-author trailer, and `docs/System Documents/` is never staged.

## 9. Left to the builder

- Where the approved-subject list is read from: reuse the offerings context or repository, whichever already answers "which subjects can this student pick in the target semester".
- The component split on the offerings page.
- The exact wording of the rules summary, as long as it quotes the engine's numbers.
