# S4-P004-018: "How the advice works" (i) on student AI advice

- **Status:** On branch `feat/student-advice-how`, not merged yet.
- **Owner request (2026-12-04):** "put i icon and display how rule is being made..simple front end student should understand".

## What changed
- **The i button:** an "i" button beside "AI advice" on Semester offerings (accessible name "How the advice works"). It opens a small box inside the panel, the same button closes it, and it works before and after advice.
- **What the box says,** in the order the rules in `recommend.ts` and `offerings-advice.ts` apply:
  1. Only subjects your coordinator approved that you can take now.
  2. Every mix that fits your subject and credit limits is tried.
  3. The mix that lets you graduate soonest wins.
  4. If two mixes tie: subjects that lead to longer chains of later subjects, then compulsory ones, then more credits.
  5. AI only writes the short reasons. It does not choose the subjects.

  Then a muted line: "Finish dates assume later semesters offer every subject."
- **Narrow cards:** the decorative sparkle tile is hidden, so the title, i, Refresh and the collapse arrow fit on one row at 320px.

## Tests
- A new offerings check covers:
  - the button's expanded state;
  - the exact steps and the footnote;
  - that it works with a result;
  - that it closes;
  - no overflow at 320px, with the arrow on the title row.
- Results:
  - offerings 71, integration 83;
  - `npm test` 2297;
  - lint, typecheck and `check:cloudflare` pass.

## Review
A fresh reviewer found no critical issues and two important ones, both fixed test-first:
- **Step 4 named the wrong tie-break.** The rules add up how long each subject's chain of later subjects is (`recommend.ts`). They do not count how many subjects each one unlocks, which the "Unlocks N" reasons show. The step now says "subjects that lead to longer chains of later subjects".
- **`aria-controls` named a missing element.** The box is now always in the page and `hidden` while closed. The check asserts that the target exists while the box is closed.

Deferred minors:
- The box stays open when the panel is collapsed.
- It uses a region landmark where a plain `div` would do.
- Step 1 says "now" where it means next semester.
- Steps 2 and 3 could be shorter.
- The focus ring touches Refresh.
- There are no keyboard or collapsed-panel checks.
