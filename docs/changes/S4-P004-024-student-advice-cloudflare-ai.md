# S4-P004-024: Student System advice runs on Cloudflare Workers AI

- **Status:** MERGED to `main` and deployed to prod on 2026-12-07. Human peer review pending.
- **Owner request (2026-12-07):** "implement glm switcher … only do the student part … only use the cloudflare, if it failed use in system not ai".

## What changed

- **Student System advice (Semester offerings)** now calls Cloudflare Workers AI through the Worker's `AI` binding, model `@cf/openai/gpt-oss-120b` with `reasoning_effort: 'low'`. That model is not on Cloudflare's paid-only list, so it runs on the daily free allowance (10,000 neurons; about 25-35 neurons a call, so roughly 300 advice calls a day). OpenRouter is no longer used for students.
- **Fallback:** any failure (no binding, free allowance used up, timeout after 30 s, unreadable reply) shows the existing rules advice, as before.
- **Optional `STUDENT_AI_MODEL`** Worker variable picks another Workers AI model (for example `@cf/zai-org/glm-4.7-flash`); without it the default is gpt-oss-120b. Low reasoning is sent only to gpt-oss models.
- **Prompt rewritten for gpt-oss:** an `# Instructions` heading with six numbered rules and an `# Output` section, following OpenAI's harmony guide, sent as the system message. The rules stop the slips seen in testing: a warning applies only to the subject it names; no claims about credits or semesters left; "don't postpone" only for a subject with a warning; exact subject codes in the notes (GLM, tried first, used names).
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

## Prompt test (gpt-oss-120b, low reasoning, 2026-12-07)

Three fictional inputs (the two above plus a Normal semester with an elective and a warning on the last subject), three runs each:

| Prompt | Exact codes in order | Factual slips | Time | Neurons per call |
|---|---|---|---|---|
| Old (one paragraph) | 7 of 9 (one wrong code, one wrong order) | 5: "skipping any of them pushes graduation back", "do not postpone either" with no warning, invented extras | 2.8-5.1 s | 24-32 |
| Harmony layout (`Reasoning: low` system + `developer` rules) | 5 of 9 | Ignored the rules: markdown, chat replies, one run hit 4,000 tokens | 1.9-32 s | 20-283 |
| **New (shipped)** | **9 of 9** | **0** | **2.2-4.6 s** | **32-45 (about 250 calls a day)** |

An earlier draft of the new prompt was also 9 of 9 but repeated credit hours and said "the warning applies to…"; the shipped wording fixed that. Workers AI documents neither the `developer` role nor `reasoning_effort` for gpt-oss, but `reasoning_effort: 'low'` measurably cut time and tokens, so it stays.

## Tests

- New `apps/api/src/modules/ai/workers-ai.test.ts`: request shape, string, object and OpenAI-style replies, JSON in prose, configured model, and every failure reason.
- Student writer test and credit-name test added.
- Checked against the real model with a temporary local Worker: reply arrives in about 16 s as an OpenAI-style `choices` message; with the added sentence the notes use the exact codes.
- `npm test` 2337 passed (67 database tests skipped); typecheck, lint, integration UI (96) and offerings UI (72) pass.
