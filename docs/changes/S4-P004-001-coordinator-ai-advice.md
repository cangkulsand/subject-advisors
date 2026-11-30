# S4-P004-001: Coordinator AI advice on Class Offering Forecast

- **Status:** merged to `main` and deployed to prod on 2026-11-30 (26dcebf). The `OPENROUTER_API_KEY` secret is set on the prod Worker; dev has no Worker. No migration.
- **Owner:** P004 (Sprint 4, AI integration).
- **Design:** `docs/superpowers/specs/2026-11-30-coordinator-ai-advice-design.md`.
- **Plan:** `docs/superpowers/plans/2026-11-30-coordinator-ai-advice.md`.
- **Requirement:** FR-H15, in `docs/requirements/srs-amendment-2026-11-30-coordinator-ai-advice.md`.

## Owner decisions (2026-11-30)

- **What it advises:** near-graduation students first, then subjects that fill a class.
- **Approach A:** the rules decide each subject's group and numbers; the AI only writes the sentences.
- **Provider:** OpenRouter, with Claude Haiku 5.5 (`anthropic/claude-haiku-5.5`) and GPT-6 Luna (`openai/gpt-6-luna`) as fallback. That is about US$0.001 per click.
- **Key:** the owner's existing OpenRouter key, shared with another project. It has a US$20 limit, with about US$5.57 left on 2026-11-30.

## What it does

- **Button:** "Get AI advice" on Class Offering Forecast. The server rebuilds the live forecast for the scope and reads the current decisions.
- **Ranking:** `packages/shared/src/forecasting/advice.ts`, `offeringAdvice`.
  - Groups: **Run for near-graduation students**, **Run: fills a class** (eligible at or above the capacity rule's minimum), **Could wait**.
  - Numbers per subject: classes, fill %, and shortfall.
- **Wording:** `apps/api/src/modules/forecasting/ai-advice.ts`. It calls OpenRouter chat completions with a strict JSON schema.
  - AI notes for unknown subjects are dropped. Notes are cut to 400 characters and the summary to 600.
  - A subject without an AI note gets the rules sentence.
- **Route:** `POST /api/coordinator/forecast-live/advice?programmeId=&learningCentreId=`. Same coordinator scope check as the live forecast; works with View as Coordinator.
- **Page:** `apps/web/src/features/coordinator/AdvicePanel.tsx`.
  - AI-written text carries an "AI" label.
  - Clicking a subject searches the Subjects table for it.
  - The button is disabled after selection closes.

## Privacy

Only subject facts, counts, the programme code and the semester label are sent. No student names, matric numbers, e-mails or IDs are sent (tested). Nothing is stored. One log line per press records the actor, scope and AI status.

## When the AI is unavailable

These cases all return the rules-based advice with a notice, never an error page:
- no key (`NO_KEY`);
- no credit left (`NO_CREDIT`, HTTP 402);
- timeout after 30 s (`TIMEOUT`);
- refusal (`REFUSED`);
- invalid or cut-off answer (`INVALID`);
- other errors (`ERROR`).

A scope with no students shows "No students in this scope yet." and makes no AI call.

## Configuration

- `OPENROUTER_API_KEY`: a Worker secret, never committed. Locally it goes in `.dev.vars`; the name is in `.dev.vars.example`.
- `AI_ADVICE_MODELS` (optional): a comma-separated model list. The default is `anthropic/claude-haiku-5.5,openai/gpt-6-luna`.

## Review

| Check | Result |
| --- | --- |
| `npm run typecheck`, `npm run lint` | PASS |
| `npm test` | 2197 passed, 67 skipped (17 new) |
| `npm run test:ui:admin` | 82 PASS |
| `npm run test:ui:coordinator` | 71 PASS (4 new) |
| Final review (opus) | no Critical; 2 Important fixed (a Removed subject picked in the advice is highlighted in Removed subjects; an AI sentence quoting a number the page does not show falls back to the rules text), plus the summary AI label only on AI-written text; minors deferred below |

## Follow-ups

- Done: secret set on the prod Worker by the owner (2026-11-30).
- A separate OpenRouter key with its own limit, so this app's spending is separate from the audio project.
- Apply FR-H15 to the SRS as v2.9.

## Deferred minors (final review)

- An empty AI note listed before a usable one for the same subject still wins, so that subject gets the rules sentence.
- The AI is still called when a scope has students but no ranked subjects.
- Each press reads the target semester and the scope list a second time.
- The log line does not record token usage.
- Accessibility on the panel:
  - a redundant `role` and `aria-label`;
  - loading and results are not announced;
  - picking a subject does not move keyboard focus.
- The "1 eligible students" wording in the Could wait sentence.
- `AI_ADVICE_MODELS` is not listed in the `wrangler.jsonc` vars, so the code default is used.
- After a decision changes, the status sentences stay as they were until the next press.
