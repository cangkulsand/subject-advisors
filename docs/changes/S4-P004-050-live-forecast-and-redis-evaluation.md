# S4-P004-050 — Live forecast reads and Redis evaluation
2027-01-02 | P004 | READY_FOR_REVIEW

## 1. Plan

The owner approved reducing coordinator fetches and testing the current profile reference cache before considering a wider rollout. Start at 62ce3d3 with S4-P004-049 in the working tree. Preserve its batching, current enrolment checks, the intentional advice animation, existing drafts and unrelated edits. Use the available Codex model for planning and implementation and an independent Codex review because the named models are unavailable.

- Filter live students and records by assigned programme, learning centre and active student access in SQL. Preserve students without history. Keep existing system and combined snapshot coverage semantics, normal roster contacts, forecast rules and writes unchanged.
- Add GET /api/coordinator/offering-decisions/{subjectId}/request-eligibility with exactly programmeId, learningCentreId and targetSemesterId. Verify coordinator assignment and the next Normal target on every call. Use the same requester visibility as the dashboard. Return the existing no-store data envelope with scope, subjectId and students. Each row has only externalReference, outcome, nearGraduation and remainingCredits. No student list supplied by the caller, no contact lookup, no personal data cache. Return an empty list for no visible requesters. Keep the existing auth, error and method handling. The client checks scope and subject before displaying the result and preserves independent retry. Update local Postman checks, real SQL fixtures and browser checks. Postman CLI is signed out and has no remote workspace binding.
- Compare the real profile options repository and reference cache switched off, cold and warm using temporary local Redis and PostgreSQL, mock identity, isolated fixtures and a browser. Measure database calls, equivalent output and elapsed time. Document transport differences and keep production flags off. Only expand caching if the results and freshness requirements justify it.
- Verify with targeted and full tests, type checking, lint, Postman, browser tests, isolated database fixtures and a Worker dry run. Request independent review. Roll back client and API together. No changes to shared Neon, deployment, user data or secrets.

## 2. Implementation

- The forecasting repository now loads live students and academic records in one scoped SQL statement. The query requires the current programme, learning centre, active access and student role. An outer join retains students who have no records. The live loader rechecks centre membership before calculating results. Stored system and combined snapshots still use the programme-wide reader so their exclusion counts are preserved.
- The new read-only request-eligibility route uses the dashboard's visibility SQL and the existing subject outcome engine. It omits the full roster, student names, matric numbers, email addresses and Clerk contact requests. The ordinary roster still resolves contacts. The client validates programme, centre, semester, subject and outcome fields before display. The request dashboard still uses three coordinator calls on a populated first load.
- Updated the shared forecast type, API routes and repository, coordinator client and Subject Requests page, fixtures, tests and local Postman collection. Added an opt-in reference-cache evaluation to the local PostgreSQL harness. No changes to schema, default feature flags, production configuration, dependencies in package.json, decision writes or the advice animation.

### Local cache test

The test runs the actual profile form, web client, profile repository and reference cache. It uses a fictional identity, an isolated PostgreSQL database and a temporary Redis 7 container on loopback. It substitutes direct TCP for Upstash HTTP and uses a local HTTP test handler. It makes no calls to hosted Upstash, Clerk or Neon. The test checks that every response matches the uncached data and verifies cold misses and warm hits for all three entries.

Each mode ran 30 times after two warm-up rounds. The baseline alternated before and after the cold/warm pair. The cache used a fresh dataset per pair. Each page opened with 36 synthetic subjects. Form time measures navigation start to form insertion in the DOM, excluding visual paint. Query counts cover options only. The separate profile read is unchanged.

| Mode | Options queries | Median options time | Median form time | 95th percentile form time |
| --- | ---: | ---: | ---: | ---: |
| Disabled | 6 | 0.80 ms | 20.00 ms | 22.7 ms |
| Cold | 7 | 4.94 ms | 20.65 ms | 24.7 ms |
| Warm | 3 | 2.87 ms | 20.70 ms | 23.2 ms |

The warm cache halved options queries but did not improve local form times. The uncached path can run its six reads concurrently, while the cached path first resolves the current curriculum and queues Redis commands. These observations cannot establish remote performance. Keep Redis off and defer coordinator catalogue caching. A future trial should use a dedicated test Upstash instance near the database, check end-to-end latency and hit rates, and verify invalidation after admin edits.

### Reproduction

Use a running Docker engine, installed project dependencies, Playwright Chromium and the project's embedded PostgreSQL test tools. Run these commands from the development repository. The optional client installs under the ignored .wrangler folder. The harness creates a separate database in the disposable test cluster and stops its Redis container when finished.

```powershell
npm.cmd --prefix .wrangler/redis-evaluation install --ignore-scripts --no-save --package-lock=false --no-audit --no-fund @redis/client@5
docker pull redis:7-alpine
node tools/admin/test-academic-database.mjs --redis-evaluation
postman collection lint postman/collections/coordinator-requests
node tools/admin/test-academic-database.mjs --postman --offerings
```

## 3. Review

- The independent Codex reviewer passed the change after examining scope, data minimization, membership, contact handling, browser behavior and coverage. The reviewer ran 118 targeted tests. Human peer approval remains pending.
- Type checking, lint, git diff --check and the Cloudflare dry run passed. The existing bundle-size warning remains. The unit run passed 2,467 tests with 70 skipped.
- All 113 coordinator browser checks passed. One unrelated Study Plan slider test timed out during a concurrent integration run. All 116 integration checks passed on the standalone rerun without changes to that test.
- Six Postman requests and 14 assertions passed locally against the real handler and disposable database with test authentication. Collection lint passed. PostgreSQL fixtures checked missing history, role and centre isolation, transfers, hidden subjects, requester filtering and the one-query live selection. The existing 21 admin and 12 offerings database tests passed. The existing pg concurrent-query deprecation warning remains.
- The first benchmark setup failed because the synthetic fixture had no academic setup audit context. The corrected fixture specifies its actor and reason. The measured run passed and the temporary Redis container was stopped. There was no live load test.

Review outcome is PASS — SELF-REVIEW. Human peer approval is pending.

## 4. Changelog

2027-01-02 | READY_FOR_REVIEW | Scoped the live forecast query, removed contact lookups from requester eligibility and measured Redis on the profile form. No migration, production changes or deployment.
