# S4-P004-041 — Unverified eligibility
2027-01-02 | P004 | UC20, UC23 | READY_FOR_REVIEW

## 1. Plan

Use “Unverified” when the forecast cannot establish eligibility. Keep confirmed prerequisite failures separate. Update coordinator advice, rule descriptions, help, student breakdowns, comparison text and the admin rules reference. Retain the W2 percentage, its threshold, all outcome codes and calculations. The sample data refresh has its own plan. No deployment or student data changes.

Validate with the reported 13 eligible, 9 unverified and 41 unmet prerequisites, unit tests, responsive browser checks with readability guards, type checking, lint, build and independent review. Reverting these copy and test changes restores the prior display. Codex substitutes for the unavailable workflow models.

## 2. Implementation

Updated the shared rule-advice catalogue, presentation, explanation and comparison output. The coordinator’s rule page, help, result details and student breakdown now use “Unverified”. The admin page uses the same rule reference. Updated shared unit tests and coordinator and admin browser checks. No change to database fields, API contracts, recommendations or outcome classification.

## 3. Review

Independent Codex review passed. The regression case confirms that 13 eligible and 9 unverified yield 41% Unverified and the other 41 students remain a distinct prerequisite warning. All 104 coordinator browser checks and the focused admin rules check passed with readability checks. The full unit run passed 2,439 tests with 67 skipped. Typecheck, lint, whitespace checks and the Cloudflare dry run passed. The existing large bundle warning remains. Human review is pending.

## 4. Changelog

2027-01-02 | S4-P004-041 | READY_FOR_REVIEW | Replaced the staff-facing label “Unqualified” with “Unverified”. Retained W2, W3 and all saved outcomes. No deployment.
