# S4-P004-002: Student AI advice on Semester offerings

- **Status:** MERGED to `main` on 2026-12-01 (merge 2fccae2) and deployed to prod the same day (Workers Builds success on 5f6549d; bundle contains the panel, the route answers 401 without sign-in); human peer review pending. No migration; the `OPENROUTER_API_KEY` secret is already on the prod Worker (S4-P004-001).
- **Requirement owner:** P002 (Idham), FR-C6, Sprint 4. **Built by:** P004, for handover to Idham.
- **Design:** `docs/superpowers/specs/2026-11-30-student-offerings-ai-advice-design.md`.
- **Plan:** `docs/superpowers/plans/2026-12-01-student-offerings-ai-advice.md`.
- **Requirement:** FR-C6, in `docs/requirements/srs-amendment-2026-11-30-student-offerings-ai-advice.md`.

## Owner decisions (2026-11-30 and 2026-12-01)

- **What it advises:** (a) finish soonest. It says which approved subjects to take next semester to graduate earliest, and which not to postpone.
- **Approach A:** the server runs Idham's `recommend()` engine; the AI only explains the result.
- **Four calls approved on 2026-12-01:**
  - Only subjects the page marks **Eligible** are advised. "Check with your coordinator" subjects are listed separately. Sets that split a corequisite pair are skipped.
  - The advice plans for the semester the offerings page targets.
  - **Select these** fills the pick list and returns to choosing. It never saves.
  - No per-student press limit (about US$0.001 a press on Haiku, from the shared OpenRouter key).

## What it does

- **Rules:** `packages/shared/src/recommendations/offerings-advice.ts`, `offeringsAdviceRules`.
  - Each approved subject is checked with the page's own eligibility rule. Eligible subjects become the engine's candidates; Check subjects go to "Also possible".
  - `recommend()` runs from the page's target semester, with the student's current picks ignored.
  - Statuses: READY, NO_ELIGIBLE ("No approved subjects to advise on yet."), NO_CANDIDATES, DONE. Only READY calls the AI.
- **Wording:** `apps/api/src/modules/offerings/ai-advice.ts`, through the shared `apps/api/src/modules/ai/openrouter.ts` call that the coordinator advice now also uses (no behaviour change there; its tests are unchanged).
  - A note or summary that quotes a number not in the input falls back to the engine's words. Notes for subjects outside the best set are dropped. Notes are cut to 400 characters and the summary to 600.
- **Route:** `POST /api/semester-offerings/advice`. STUDENT with a complete profile, only while selection is OPEN (409 PICKS_CLOSED / PICKS_NOT_OPEN otherwise). Works in View as Student because it changes nothing.
- **Page:** `apps/web/src/features/offerings/OfferingsAdvicePanel.tsx`, above the catalogue while selection is open.
  - Best set with credits and expected finish, one sentence per subject, "Don't postpone" warnings, other options, and "Also possible: check with your coordinator first".
  - **Select these** replaces the draft with the advised set, returns to select mode and says "Not saved yet. Review and save to keep these picks." A line says whether the picks match the advice.
  - The coordinator advice look: spark icon, AI label, collapse toggle (remembered in this browser), spinner and shimmer, off under reduced motion.

## Two deliberate departures from the design wording

1. **Corequisites:** `recommend(input, options)` gained an optional `accept` filter applied before ranking, instead of dropping options afterwards. The engine returns only the best set and three alternatives, so dropping afterwards could leave nothing while valid sets exist. Without options the engine's output is unchanged (its existing tests pass).
2. **View as Student:** the auth middleware refused every non-GET request in student view. `authorize()` gained a `changesNothing` option that only this route sets. "Select these" stays enabled in View as Student because it only changes the draft; Save is still refused by the server.

## Privacy

Only subject facts are sent: codes, names, credits, compulsory flags, the engine's reasons, the semester label and limits, the expected finish, alternatives and warnings. No name, matric number, e-mail, Clerk id, student id or curriculum-subject id (tested). Nothing is stored. One log line per press records the student's Clerk id, the advice status and the AI model or reason.

## When the AI is unavailable

The answer is still `200` with the engine's reasons, a rules summary such as "Take these 3 subjects (9 credits) to finish by 2027/2028 – Semester 2.", and the notice "AI advice is unavailable right now; this is the rules-based advice." Reasons: `NO_KEY`, `NO_CREDIT`, `TIMEOUT`, `REFUSED`, `INVALID`, `ERROR`.

## Also fixed

- The offerings browser harness had not built since S3-P004-036 (24 Nov), because `Auth.tsx` imports `useUser` and the offerings Clerk test mock did not export it. Added it (test-only); all 57 existing checks pass again.

## Review

| Check | Result |
| --- | --- |
| `npm run typecheck`, `npm run lint`, `npm run typecheck:offerings`, `npm run check:cloudflare` | PASS |
| `npm run lint:offerings` | 2 errors, both pre-existing on `main` in `packages/shared/src/offerings/eligibility.test.ts` (untouched) |
| `npm test` | 2231 passed, 67 skipped (32 new) |
| `npm run test:ui:offerings` | 59 PASS (2 new) |
| `npm run test:ui:integration` | 82 PASS |
| `npm run test:ui:coordinator` | 73 PASS (coordinator advice unchanged) |
| Final review (opus) | no Critical. 1 Important fixed: the advice could include a subject the page hides (a 2-credit subject in a Normal semester, or one listed as taken/exempted), so Select these would tick an invisible subject. The page's semester display rule moved to `packages/shared/src/offerings/display.ts` and the advice uses it. Confirmed safe: the View as Student exception and the coordinator refactor. Minors deferred below. |

## Deferred minors (final review)

- `changesNothing` would also let PUT/PATCH/DELETE through in student view if another route ever set it; restrict it to POST.
- The spec said Select these is disabled in View as Student; it stays enabled (only the draft changes). Owner to confirm.
- A 409 from the advice (selection closed meanwhile) shows the message but does not reload the page the way Save does.
- After a failed second press, the earlier advice stays on screen with Select these active.
- Accessibility: the whole result is one live region (the match line re-announces on each tick); the collapse button changes both its label and `aria-expanded`.
- The per-note number check rejects an AI note quoting the later finish from that subject's own warning, so it falls back to rules text.
- Wording: "Take these 1 subject"; the NO_CANDIDATES text does not mention corequisites or a non-calendar target.
- Running `recommend()` on the Worker took up to about 0.4 s in a 15-subject, 7-subject-limit probe; fine on paid Workers.

## Follow-ups

- Human peer review (merged on the owner's go-ahead, 2026-12-01).
- Handover to Idham (P002) as the FR-C6 owner.
- A per-student press limit if spending grows (needs storage).
- Apply FR-C6's status to the SRS as v2.9.
- The pre-existing `lint:offerings` errors in `eligibility.test.ts`.
