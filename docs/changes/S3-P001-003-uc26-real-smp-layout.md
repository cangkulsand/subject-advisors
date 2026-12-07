# S3-P001-003: UC26 reads the real SMP export; past semesters saved undated

- **Status:** MERGED to `main` (2026-12-07); deployed to prod on 2026-12-07 (Worker version 5f90fc76, `env.AI` bound); human peer review pending. The Import button stays hidden until the `UC26_PREVIEW_SIGNING_KEY` and `UC26_GRADE_RULES` Worker secrets are set.
- **Owner request (2026-12-07):** the owner supplied a real SMP "Keputusan Keseluruhan" export to check against; past results should be saved undated, using the latest result per subject.

## What the real export looks like

The parser from S3-P001-001 was written against made-up sample text. The real export (5 pages, 9 semesters) differs:

| | Old parser | Real export |
|---|---|---|
| Semester line | `Sesi 2023/2024 Semester 2` | `2023/2024 - 2` |
| Table header | `Kod Kursus … Kredit Gred` | `Kursus Gred Kredit Mata Nilai` |
| Row | `CODE name 3 A` | `SECD2613 - NAME A 3 12.00` (grade, credits, grade points) |
| After each table | `Jumlah` | `Semester Ini Semua`, then JKD, JKK, JMN, GPA, CPA |
| Every page | nothing | the browser's print header and footer (`12/7/26, 9:06 AM`, `Sistem Maklumat Pelajar`, the URL, `1/5`) |

The PDF's text layer also puts each table cell on its own line (`No. Matrik`, then the matric; `CODE - NAME`, then grade, credits and points), and a long subject name can wrap.

## What changed

- **Parser:** joins cell-per-line text back into rows, reads `YYYY/YYYY - N` terms, the `Kursus Gred Kredit Mata Nilai` table (as text or as a Markdown table whose Kursus cell is `CODE - NAME`), skips the semester totals and the print header and footer. The older sample layouts still parse.
- **Past semesters:** the app's semester list starts at 2026/2027, so every real past result used to be blocked. Now, when any attempt of a subject is in a semester the app doesn't have, only the subject's latest attempt is imported: undated (like manual entry) if its semester is missing, dated if it exists. Older attempts show "Older attempt. The latest result is used." (new row state `SUPERSEDED`). When every attempt's semester exists, each is still saved with its own semester.
- **Existing manual records:** an undated record with the same outcome and credits (and no grade, or the same grade) shows "Already saved"; a different one shows "A different result is saved". Saved records are never changed by the import.

## Tests

- Parser tests for the real layout as plain text, as Markdown tables and as one cell per line (with a page footer inside a table), all with synthetic identity and subjects.
- Service tests for undated past results, superseded attempts, a dated latest attempt and matching or different manual records.
- Checked locally against the owner's real export (not committed): 24 of 24 results read, no issues; a read-only preview against the Neon dev profile shows all 24 as "Already saved", because they were entered by hand before.
- `npm test` 2330 passed (67 database tests skipped); typecheck, lint and integration UI pass.
- Run through Cloudflare Workers AI `toMarkdown` with the owner's real export (temporary local Worker, output not kept): it returns Markdown tables with `### Page N` markers; the parser read 24 of 24 results with no issues and correct page numbers. A synthetic copy of that exact output is a regression test.
