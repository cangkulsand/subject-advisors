# S4-P002-003 — Student offering groups and animated advice
2026-12-26 | Sprint 4 P002 | UC08–UC10, FR-C9 | Local main | Codex in place of unavailable Gemini models

## 1. Plan
Make waiting obvious and reduce scanning across Saved and Review. Match the Records 9px mint bar, show an original nodding, blinking robot during pending advice, preserve the approved message and slow state, and remove redundant reassurance. Use a blue summary with category counts and closing time. Give groups labelled colours throughout and separate history from eligibility. Keep subject requirements visible and omit empty dashes in the summary. Preserve all actions, Cancel, limits, server contracts and selection rules. No database changes or deployment.
Change the offerings page, advice panel, prerequisite display, styles and local browser fixtures/checks. Verify light/dark, reduced motion, 320px through desktop, long names and saved Taken entries with test:ui:offerings and the readability guard. Run offerings typecheck, focused ESLint, tests and build. Roll back these UI and fixture changes together if needed.

## 2. Implementation
Implemented in OfferingsAdvicePanel.tsx, OfferingsPage.tsx, PrerequisiteDisplay.tsx and offerings.css. Expanded testing/ui-harness.tsx and tools/offerings/test-ui.mjs with representative counts, prerequisites, group colours, animation and reduced-motion assertions. Empty prerequisite dashes were also removed in the picker. Groups above 3 retain a neutral fallback and explicit numbering.

## 3. Review
Independent Codex review found no blockers. Verified 85 browser checks with local test fixtures and readability guard, 269 unit tests passed and 9 skipped. Offerings typecheck, build, targeted ESLint and diff checks passed. Inspected desktop and narrow screenshots and verified motion and reduced motion in the standalone preview under dist-offerings/review/advice-animation.html. Live student data was not used.

## 4. Changelog
2026-12-26 — Recorded the new design and motion requirements.

2026-12-26 — Implemented the animated advice card, compact review, mint meters and group accents locally.
