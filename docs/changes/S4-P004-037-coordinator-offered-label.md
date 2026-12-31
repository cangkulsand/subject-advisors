# S4-P004-037 — Coordinator offering labels and timetable groups
2026-12-31 | P004 | UC20, UC23 | READY_FOR_REVIEW

## 1. Plan
Keep the warning percentage and Unqualified. Remove the verification prompt. Give Industrial Training, its report and Projects I and II a direct Offer action and an Offered status via the existing hasScheduledClass=false catalogue setting. A read-only check found only these subjects flagged in both programmes and no scheduled approvals without a numbered group. Keep student wording and stored decisions intact.

Require a numbered group for scheduled subjects in the coordinator UI, POST offering-decisions and GET move-impact. Reject incompatible targets with 400 INVALID_REQUEST before mutation. Keep NONE for subjects without classes, preserve stale checks, withdrawals, audit and access controls. Document the constraint and test labels, direct actions, keyboard selection, history and route validation. Run unit, browser, type, lint, build and independent review checks. Roll back UI and API changes together. Codex substitutes for unavailable workflow models.

## 2. Implementation
Shortened the W2 warning and R5 summary. Coordinators can offer a subject without a class directly and select Offered to return it to pending. The same withdrawal confirmation protects registrations. Advice, read-only status, history, audit and notifications use Offered. Scheduled classes retain numbered choices. The POST and preview routes share a target check. Updated the shared contract, OpenAPI request, local fixtures and regression coverage. Postman CLI and workspace were unavailable. Checked the local callers and exercised the routes in process.

npm.cmd test passed 2,425 tests with 67 skipped. npm.cmd run typecheck, npm.cmd run lint and npm.cmd run check:cloudflare passed. The Cloudflare dry run retained the existing bundle size warning. node tools/coordinator/test-ui.mjs passed all 100 checks. After adding a project withdrawal cancellation case, repeated the four offering groups checks and lint successfully.

## 3. Review
PASS. An independent Codex reviewer found no material issues in the diff or tests. Verified desktop and 375px screenshots, including the project action alongside numbered groups. Cancellation preserves the registration in the browser fixture. OpenAPI JSON parsing and git diff --check passed. Human review pending.

## 4. Changelog
2026-12-31 | S4-P004-037 | P004 | UC20, UC23 | Changed, Tests, Docs | READY_FOR_REVIEW

Coordinator advice shows the percentage and Unqualified. Only subjects marked without a scheduled class may be offered directly. Scheduled classes require a numbered group. No migration, student UI change or deployment.
