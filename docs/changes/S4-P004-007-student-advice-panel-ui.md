# S4-P004-007: Student AI advice panel redesign

- **Status:** MERGED to `main` and deployed to prod on 2026-12-03.
- **Owner request (2026-12-03):** "improve ui for ai suggestion for student..its look horrible". It applies the owner's UI preference: modern elements and short, plain labels.
- **Scope:** layout and copy of `apps/web/src/features/offerings/OfferingsAdvicePanel.tsx` and its `.offerings-advice-*` styles. The advice data, the API, the engine and the AI call are unchanged.

## What changed

- **Main suggestion:** shown in a tinted block with the label "Best for next semester".
  - The summary is in larger text.
  - Chips show "3 subjects", "9 credits" and "Finish …".
  - **Select these** is now the primary button inside this block. Next to it, a chip says "Matches your picks" (green, with a tick) or "Differs from your picks".
- **AI marking:** text written by AI gets a small sparkle icon titled "Written by AI" (screen readers hear "AI"). This replaces the red "AI" badge that appeared on every line.
- **Suggested subjects:** each is a card with a code chip, the name, its credits and the note.
- **Don't postpone:** an amber callout titled "Don't postpone CODE".
- **Other options:** rows of code chips, with "6 credits · 1 semester later" on the right.
- **Check with your coordinator:** replaces "Also possible: check with your coordinator first".
- **Shorter copy:**
  - Intro: "See the fastest way to graduate with this semester's subjects."
  - When AI is unavailable: "AI isn't available right now, so this is the standard advice."
  - After Select these: "Not saved yet. Review and save."
- **Phones:** the summary uses body size and the block has smaller padding.

## Tests

The AI advice browser checks were updated to the new copy and structure: chips, the AI mark title, the callout title, the option row and the match chip. 68 offerings checks pass, as do the 82 integration checks, `npm test`, typecheck and lint.
