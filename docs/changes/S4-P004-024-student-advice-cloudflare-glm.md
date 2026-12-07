# S4-P004-024: Student System advice runs on Cloudflare GLM

- **Status:** committed on `main` (2026-12-07); not yet deployed. Human peer review pending.
- **Owner request (2026-12-07):** "implement glm switcher … only do the student part … only use the cloudflare, if it failed use in system not ai".

## What changed

- **Student System advice (Semester offerings)** now calls Cloudflare Workers AI through the Worker's `AI` binding, model `@cf/zai-org/glm-4.7-flash`. That model is not on Cloudflare's paid-only list, so it runs on the daily free allowance (10,000 neurons, roughly 190 advice calls a day). OpenRouter is no longer used for students.
- **Fallback:** any failure (no binding, free allowance used up, timeout after 30 s, unreadable reply) shows the existing rules advice, as before.
- **Optional `STUDENT_AI_MODEL`** Worker variable picks another Workers AI model (for example `@cf/openai/gpt-oss-120b`); without it the default is glm-4.7-flash.
- **Prompt:** one added sentence asks for exactly one note per advised subject, keyed by the exact subject code. Without it GLM put the subject name in `subjectCode`, so its notes were dropped.
- **Credit line:** "Powered by GLM 4.7 Flash via Cloudflare AI" (OpenRouter models still read "… via OpenRouter").
- **Unchanged:** coordinator AI advice stays on OpenRouter.

## Tests

- New `apps/api/src/modules/ai/workers-ai.test.ts`: request shape, string, object and OpenAI-style replies, JSON in prose, configured model, and every failure reason.
- Student writer test and credit-name test added.
- Checked against the real model with a temporary local Worker: reply arrives in about 16 s as an OpenAI-style `choices` message; with the added sentence the notes use the exact codes.
- `npm test` 2337 passed (67 database tests skipped); typecheck, lint, integration UI (96) and offerings UI (72) pass.
