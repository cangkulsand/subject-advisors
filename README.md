# UC26 — SMP curriculum PDF import fix

Apply this follow-up patch to the current Subject Advisors codebase at commit 624c955b8ac671d6ace7a3351a528903ccad0ad8. This is a small update to the UC26 implementation already on GitHub main. Use the patch as the integration input. The changed-files directory is a copy of the reviewed source.

1. Update your local main and create a review branch.
2. Run the commands below from the repository, replacing the placeholder with the extracted patch's actual path.
3. Commit and push the branch, then open a pull request.

```sh
git apply --check "/path/to/S3-P001-004-UC26-Curriculum.patch"
git apply --index "/path/to/S3-P001-004-UC26-Curriculum.patch"
git diff --cached --stat
```

## What the fix does

The scraper reads the curriculum page's subject, credit, actual grade and outcome columns. It leaves out ungraded rows and checks the extracted courses and credit values against the student's programme. The review asks the student to select the results and confirm ownership. Confirmed rows are saved without a semester because the source has no dated attempts. Conflicting existing records are preserved. Keputusan Keseluruhan still uses matric-number verification and its printed semesters.

No migration, secret change or new Cloudflare library is required.

## Verification

The updated local application parser read all eight graded results across three representations extracted from the supplied PDF, and excluded 47 ungraded courses. No student PDF or extracted records are included. The full Vitest run passed 2,350 tests, with 67 database-backed tests skipped because no test database connections were set. All three UC26 browser checks passed with mocked Clerk and API. TypeScript, lint and the Wrangler build dry run passed. A clean checkout of the specified baseline accepted the patch and produced an identical Git tree.

Test the upload on a preview Worker with an approved sample to verify live Workers AI conversion before publishing the fix.
