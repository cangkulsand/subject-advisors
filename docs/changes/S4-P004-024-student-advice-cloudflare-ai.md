# S4-P004-024: Student System advice runs on Cloudflare Workers AI

- **Status:** committed on `main` (2026-12-07); not yet deployed. Human peer review pending.
- **Owner request (2026-12-07):** "implement glm switcher … only do the student part … only use the cloudflare, if it failed use in system not ai".

## What changed

- **Student System advice (Semester offerings)** now calls Cloudflare Workers AI through the Worker's `AI` binding, model `@cf/openai/gpt-oss-120b` with `reasoning_effort: 'low'`. That model is not on Cloudflare's paid-only list, so it runs on the daily free allowance (10,000 neurons; about 25-35 neurons a call, so roughly 300 advice calls a day). OpenRouter is no longer used for students.
- **Fallback:** any failure (no binding, free allowance used up, timeout after 30 s, unreadable reply) shows the existing rules advice, as before.
- **Optional `STUDENT_AI_MODEL`** Worker variable picks another Workers AI model (for example `@cf/zai-org/glm-4.7-flash`); without it the default is gpt-oss-120b. Low reasoning is sent only to gpt-oss models.
- **Prompt:** one added sentence asks for exactly one note per advised subject, keyed by the exact subject code. Without it GLM (first tried) put the subject name in `subjectCode`, so its notes were dropped.
- **Credit line:** "Powered by gpt-oss-120b via Cloudflare AI" (other Workers AI models get a readable name, e.g. "GLM 4.7 Flash") (OpenRouter models still read "… via OpenRouter").
- **Unchanged:** coordinator AI advice stays on OpenRouter.

## Model choice (side-by-side test, 2026-12-07)

Same prompt and schema, two fictional inputs (Normal semester with 3 subjects and a warning; Short semester with 2), two runs each, through a temporary local Worker on the real Workers AI:

| Model | Time per call | Valid JSON with exact codes | Neurons per call |
|---|---|---|---|
| `@cf/openai/gpt-oss-120b`, low reasoning | **2.5-5.6 s** | **4 of 4** | **23-33** |
| `@cf/openai/gpt-oss-120b`, default reasoning | 9-26 s | 4 of 4 | 56-95 |
| `@cf/zai-org/glm-4.7-flash` | 26-51 s (3 of 4 over the 30 s timeout) | 4 of 4 | 67-132 |
| `@cf/google/gemma-4-26b-a4b-it` | 38-80 s | 1 of 4 (ran out of tokens) | 106-113 |

All of them sometimes worded a fact loosely (for example a wrong reason attached to a subject). The number check only catches invented numbers, so the rules advice and the subject list stay the source of truth.

## Tests

- New `apps/api/src/modules/ai/workers-ai.test.ts`: request shape, string, object and OpenAI-style replies, JSON in prose, configured model, and every failure reason.
- Student writer test and credit-name test added.
- Checked against the real model with a temporary local Worker: reply arrives in about 16 s as an OpenAI-style `choices` message; with the added sentence the notes use the exact codes.
- `npm test` 2337 passed (67 database tests skipped); typecheck, lint, integration UI (96) and offerings UI (72) pass.
