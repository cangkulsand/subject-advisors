# S3-P001-001 — UC26 SMP PDF result import

P001 (Aisar), Sprint 3, UC26 and FR-A6–FR-A10. Baseline cb43e27.

- **Status:** MERGED to `main` (2026-12-07) from branch `P001-SPrint-3---PDF-Result,-AI,-Student-records-update`, with the review fixes in [S3-P001-002](S3-P001-002-uc26-review-fixes.md); deployed to prod on 2026-12-07 (Worker version 5f90fc76, `env.AI` bound); human peer review pending. The Import button stays hidden until the `UC26_PREVIEW_SIGNING_KEY` and `UC26_GRADE_RULES` Worker secrets are set.

## 1. Plan

Integrate the standalone reader into the existing Clerk-authorized Subject Records flow. Preview a supported digital SMP result PDF, validate the student and academic references, let the student correct grades or exclude rows, and save the confirmed selection. Use existing Neon storage and keep manual entry available.

Change only P001-owned code and the shared wiring required for multipart requests and dated attempt displays. Verify the browser flow, validation, replay safety, rollback and build. Use synthetic data until the team supplies anonymized official SMP exports and approved grade rules.

## 2. Implementation

- Added the Workers AI binding and P001 status, multipart preview, and JSON confirmation routes. Existing Clerk student and profile authorization applies. Conversion is temporary and the preview token is owner-bound, signed, and valid for 15 minutes.
- Reused the fixed-layout reader. Match the matric number, assigned subject, semester and printed credit before proposing a record. Read grade rules per programme. The confirmation route revalidates current data and saves the selected rows together.
- Serialize manual and import writes for the same student when the import is enabled. Distinct dated attempts use existing unique indexes. Exact repeats are skipped and undated or conflicting rows are preserved for reconciliation.
- Added a review dialog, grade correction and exclusion, confirmed status and records refresh. Records and Offerings credit displays count a dated retake once. The existing single-record manual editor keeps multiple attempts read-only and shows their dated history separately.
- Activation requires the Workers AI binding, a private signing key and approved programme mappings. No schema migration is necessary for the provided baseline.

## 3. Review

- TypeScript and ESLint passed. Repository Vitest suite reported 2,315 passed and 67 skipped.
- The UC26 browser test passed in Edge with mocked Clerk and API. It checks multipart upload, readable review layout, cancel without saving, grade correction and selected-row confirmation.
- A separate local PostgreSQL schema smoke used the repository's initial schema and synthetic data. It checked zero preview writes, two dated attempts, repeated confirmation, and rollback of a mixed-validity insert.
- Wrangler build and dry run passed using a test-only Clerk build value. The Worker bundle exposes the AI and Assets bindings.
- Live Cloudflare conversion of official anonymized SMP exports, live AAS and Neon acceptance, and team review remain pending. Programme-specific grades, exemptions and unresolved academic rules require approval. Grades which imply exemption or transfer stay in the manual workflow until their rules are available.

## 4. Changelog

Added P001's UC26 PDF preview and confirmed import, with activation settings, tests and dated attempt rendering. Preserved existing academic records and the manual entry path. No deployment was performed.
