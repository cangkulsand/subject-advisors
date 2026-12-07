# S3-P001-002: UC26 SMP import review fixes (retakes, grade rules, UI/UX)

- **Status:** MERGED to `main` (2026-12-07) together with [S3-P001-001](S3-P001-001-uc26-smp-import.md); deployed to prod on 2026-12-07 (Worker version 5f90fc76, `env.AI` bound); human peer review pending. The Import button stays hidden until the `SMP_IMPORT_KEY` and `SMP_GRADE_RULES` Worker secrets are set.
- **Owner request (2026-12-07):** review Aisar's UC26 branch and make it ready; it should use the Cloudflare AI PDF reader; grades A+ to D+ pass, below fail; UI/UX review by Fable.

## Review findings

- The branch already reads PDFs with Cloudflare Workers AI (`env.AI.toMarkdown`, `ai` binding in `wrangler.jsonc`). The call matches Cloudflare's documented API. Scanned (image-only) PDFs have no text layer and are not read (no OCR); students use manual entry for those.
- UC26 saves a retake as a second, dated record for the same subject. Several readers still assumed one record per subject and treated a retake as ambiguous.
- Parser typo: `line.split(/s+/)` instead of `/\s+/`, so a stray subject row before a table header was not flagged.
- The INT-UC26-CI note mentions a GitHub Actions workflow, but no workflow file was uploaded; only `tools/integration/test-postgres-ci.mjs` arrived.

## What changed

- **Retakes count once (P003 pathway):** the UC17 graph, UC13 graduation check and UC14 scheduler read `semester_id` and use the shared `academicOutcome` / `hasAmbiguousAttempts` helpers. A failed-then-passed subject is Completed, unlocks dependants and counts its credits once. Undated or same-semester duplicates stay unresolved, as before.
- **Retakes count once (P002 offerings):** the offerings history reads `semester_id`; `shownAsTakenOrExempted`, the category summary and the eligibility completed-credits total use the same helpers, so a retaken subject is shown as taken, is not offered for requests or advice again, and its credits count once.
- **Grade rules:** `config/smp-grade-rules.json` for ECJH, SECRH and Mec3: A+ to D+ COMPLETED; D, D-, E, F FAILED; TD, W WITHDRAWN. Set it (minified) as `SMP_GRADE_RULES`.
- **Activation config:** `.dev.vars.example` and `docs/cloudflare-deployment.md` list `SMP_IMPORT_KEY` and `SMP_GRADE_RULES`; `wrangler.auth.jsonc` gets the `AI` binding for local dev.
- **UI/UX (Fable review):** the review table reuses the records table wrapper, checkbox and status pills; close (×) button, sticky actions with the primary first on phones, focus kept inside the dialog after each step, selected count, empty and busy states, "Choose another file", subject names next to codes, client-side 2 MB check. Copy is short and plain ("Import results", "Check your results", "Import 2 results", "Not in your programme"); API error messages reworded the same way. Records page: "Retakes" section (sorted by semester) and toast "2 results imported".

## Tests

- New unit tests for dated retakes in pathway (graph, graduation, scheduler), offerings (display, eligibility credits, category summary) and the parser.
- `npm test` 2323 passed (67 database tests skipped); typecheck and lint pass; integration UI 96 pass, including a new 375 px UC26 review check; `check:cloudflare` dry run passes with the `env.AI` binding.

## Before it goes live

Neon dev data fix (2026-12-07, owner request): 29 `academic_record` rows with grade D or D- saved as COMPLETED were set to FAILED with 0 credits, matching the grade rules (26 mock students, 3 dev test accounts); the old values were backed up before the change.


1. Set `SMP_IMPORT_KEY` (32+ random characters) and `SMP_GRADE_RULES` as Worker secrets. The Import button stays hidden until both are set.
2. Try a real (anonymised) SMP PDF on the preview Worker.

## Secret names (2026-12-07)

The Worker secrets were renamed from `UC26_PREVIEW_SIGNING_KEY` / `UC26_GRADE_RULES` to `SMP_IMPORT_KEY` / `SMP_GRADE_RULES`, and the rules file to `config/smp-grade-rules.json`. The old secrets are deleted from the prod Worker.

## Dialog header (2026-12-07)

The import dialog now uses the shared `DialogHead` (themeguide 5.3): the close X lines up with the title and the title row stays at the top while the dialog scrolls. A small "Powered by Cloudflare AI" note sits under the title.
