# S4-P004-017: Student AI advice redesign

- **Status:** MERGED to `main` and deployed to prod on 2026-12-04.
- **Owner request (2026-12-04):** "student semester offerings screen..ask fable to improve the ui for ai advice..the result look horrible ..fable create mock design..also remove other options below".
- **Owner choices on the fable mock:**
  - drop the summary paragraph;
  - "Use these picks" replaces the picks, with Undo;
  - keep the collapse arrow;
  - show the model: "powered by haiku via openrouter".

## What changed (Semester offerings, AI advice panel)

**One card, from the fable mock.**
- **Left, a tinted tile:**
  - "Best for next semester" above the subject count ("3 subjects");
  - Credits and Finish boxes;
  - the only main button, **Use these picks**.
- **Right, one divided list:** each row has the subject name, credits, and the code · the short reason (AI or rules).
- **Phones:** the tile stacks on top in narrow containers.

**Removed:**
- **Other options.**
- **The AI summary paragraph:** it repeated the tile and the list, plus disclaimers.
- **The per-line AI marks** and the "Differs / Matches your picks" chip.
- **The long yellow warning box:** now a **Don't postpone** badge on the subject's row with one line, "Skip it and you finish {semester}." (the finish semester without that subject)

**Actions:**
- "Get advice" before a result; "Thinking…" while loading.
- After a result, a quiet **Refresh** (icon only on phones) and the collapse arrow.
- **Use these picks** replaces the picks, then shows "Added to your picks", **Undo** (puts the previous picks back) and "Not saved yet." Nothing is saved until the student saves.

**Other states:**
- **Model credit:** "Powered by {model} via OpenRouter", using the model the server reports (for example "Claude Haiku 5.5"). It is shown only when AI text was used, so not when AI was offline or the advice needed no AI. The model list can fall back to another model, so the credit always names the one that answered. No company logos: a text credit avoids trademark-use rules.
- **Offline:** "AI is offline. Showing standard advice."
- **Statuses with nothing to pick** (no approved subjects, nothing takeable, all done) show their one line.
- **"Check with your coordinator"** subjects become chips.

**Shared engine:** `BottleneckWarning.semestersLater`, on the same calendar-semester scale as `differenceFromBest` (null when that plan cannot finish). The response parser treats it as optional.

## Tests
- **Unit:** `recommend.test.ts` checks `semestersLater`; `advice-model.test.ts` checks the model name formatting.
- **Offerings UI:** the advice check is rewritten for the new panel:
  - the tile;
  - no summary, no Other options, no AI marks;
  - the model credit;
  - the warning badge and its short line;
  - Use these picks → Added → Undo restores the earlier picks, with nothing saved;
  - the offline, none and closed states.
- **Phones:** the check runs at 375px light and dark, with the tile above the list.
- **Filter:** `OFFERINGS_CHECK` was added to the offerings runner.

Results:
- offerings 70, integration 83;
- `npm test` 2297, offerings unit;
- lint, typecheck and `check:cloudflare` pass.

## Review

A fresh reviewer found four important issues, all fixed test-first:
- **Stale "applied" state after saving:** "Added · Undo · Not saved yet." stayed after the picks were saved, and Undo then threw away the saved state. The applied state now holds only while the picks equal the advised set and are unsaved (the page passes `unsaved`), so a save, discard or hand edit ends it. Undo can no longer drop saved picks or later edits.
- **Focus:** it fell to the page after Use these picks, Undo and Refresh. It now moves to Undo, back to Use these picks, and back to the Refresh button.
- **320px header:** the header overflowed, and "AI advice" wrapped before a result. The header wraps again, and the title and button stay on one line. A check runs at 320px before a result.

Minor fixes:
- **Model credit:** shown only when an AI-written reason is on screen (the summary is no longer shown).
- **Failed Refresh:** it keeps the earlier Undo.
- **Warning line:** it gives the finish semester, because a semester count included Short semesters and overstated a one-year slip. The shared warning now carries `laterFinish`.

Deferred minors:
- `modelName` tidies only Claude names; others show their raw name, for example "gpt-6-luna".
- The status live region still wraps the whole result, so a Refresh can read it all out.
