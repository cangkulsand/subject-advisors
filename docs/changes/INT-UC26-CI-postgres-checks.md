# INT-UC26-CI — Run the existing database suites on GitHub

- **Status:** MERGED to `main` (2026-12-07) with S3-P001-001. The runner `tools/integration/test-postgres-ci.mjs` and the test-harness fixes arrived; the GitHub Actions workflow file described below was not in the upload, so no CI job runs yet.

## 1. Plan

Add a GitHub Actions check for main and its pull requests. Run the full Vitest suite against disposable PostgreSQL 17 and require each of the six previously opt-in database suites to execute. Reuse the canonical migrations and preserve the existing opt-in Neon path for test environments.

## 2. Implementation

- Added the Verify AAS workflow for pull requests into main, pushes to main and manual runs. It installs locked dependencies, checks TypeScript and lint, runs Vitest with PostgreSQL and builds the Cloudflare Worker in dry-run mode.
- Added a runner that creates fresh job-local databases, runs the repository migrations for the migrated suites and verifies the status of all six database suites in the JSON report. Test database URLs come from the local service, and the runner removes the databases it creates.
- Added native PostgreSQL support to the auth and offerings test harnesses for disposable local databases. Updated obsolete test fixtures and assertions for academic setup, student programme assignment, forecasting and offerings to reflect current database rules.

## 3. Review

- The runner passed on a fresh local PostgreSQL 17 instance. Vitest reported 120 files and 2,382 tests passed with zero skips, including the 67 previously skipped database tests.
- Compared the workflow triggers, service settings and permissions in the parsed YAML. TypeScript, lint and the Wrangler build dry run passed locally.
- The first GitHub-hosted run can be checked in the repository's Actions tab after the branch or main is pushed and the workflow is eligible to run. Live Workers AI conversion with anonymized official SMP exports remains a staging acceptance step.

## 4. Changelog

Added automated database verification for the UC26 handoff and corrected stale test-only data and expectations exposed by the migrated PostgreSQL run.
