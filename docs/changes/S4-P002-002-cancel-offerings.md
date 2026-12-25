# S4-P002-002 — Cancel an offering edit

2026-12-26 | P002 | Sprint 4 | UC08–UC10 | Codex substituted for unavailable Gemini models

## 1. Plan

An unchanged edit has no exit to Saved. Use Cancel for unchanged and modified edits in OfferingsPage.tsx, including the phone bar. Restore confirmed IDs without a save. Keep first-time selection, clash recovery and closed views safe. Update offerings.css and tools/offerings/test-ui.mjs. Verify both paths at desktop and 320px, no duplicate visible button, no writes and no Cancel for first picks. Run typecheck, browser checks and Cloudflare build. No API or schema changes. Revert this isolated commit for rollback.

## 2. Implementation

Reuse the existing cancel handler, with a single shared button label and responsive placement.

## 3. Review

Independent Codex review found no blockers. Offerings typecheck and targeted ESLint passed. All 85 browser checks passed with fixtures. The expanded Cancel tests also passed from Select and Review at 320px and 1280px with unchanged and changed picks. Neon development verified with no pending migrations.

## 4. Changelog

2026-12-26 — Added Cancel to desktop and mobile for both edit states, with no save request.
