import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { mkdir, readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import pg from 'pg';
import { applyMigrations, loadMigrations, verifyConnectedTarget } from '../db/migrations.mjs';
import { prepareIntegration } from './prepare.mjs';

const url = new URL(process.env.CI_POSTGRES_URL ?? 'postgresql://invalid.invalid/postgres');
if (!['postgres:', 'postgresql:'].includes(url.protocol) ||
    url.hostname !== '127.0.0.1' || url.pathname !== '/postgres' || url.search || url.hash) {
  throw new Error('CI_POSTGRES_URL must point to the disposable PostgreSQL service at 127.0.0.1 and database postgres.');
}
const { Client } = pg;
const suffix = randomBytes(6).toString('hex');
const databaseForTests = {
  ACADEMIC_TEST_DATABASE_URL: 'academic',
  ADMIN_TEST_DATABASE_URL: 'admin',
  FORECASTING_TEST_DATABASE_URL: 'forecasting',
  AUTH_TEST_DATABASE_URL: 'fixtures',
  OFFERINGS_TEST_DATABASE_URL: 'fixtures',
  P003_TEST_DATABASE_URL: 'p003',
};
const suites = [
  'admin/academic-repository.database.test.ts',
  'admin/repository.database.test.ts',
  'admin/student-programme.database.test.ts',
  'auth/database.test.ts',
  'forecasting/repository.database.test.ts',
  'offerings/database.test.ts',
  'planning/p003-integration.database.test.ts',
];
const env = { ...process.env };
const created = [];
const options = { connectionTimeoutMillis: 10_000 };
const maintenance = new Client({ ...options, connectionString: url.href });
await maintenance.connect();
try {
  await verifyConnectedTarget(maintenance, { kind: 'local-disposable', database: 'postgres' });
  const migrations = await loadMigrations();
  for (const [variable, family] of Object.entries(databaseForTests)) {
    const database = 'utm_db_foundation_ci_' + family + '_' + suffix + '_test';
    const target = new URL(url);
    target.pathname = '/' + database;
    env[variable] = target.href;
    if (created.includes(database)) continue;
    // Database identifiers consist only of fixed family names and a generated hex suffix.
    await maintenance.query('CREATE DATABASE ' + database);
    created.push(database);
    if (family === 'fixtures') continue;
    const client = new Client({ ...options, connectionString: target.href });
    await client.connect();
    try {
      await verifyConnectedTarget(client, { kind: 'local-disposable', database });
      await applyMigrations(client, migrations);
    } finally { await client.end(); }
  }

  await prepareIntegration();
  await mkdir('.wrangler', { recursive: true });
  const reportPath = resolve('.wrangler/ci-postgres-' + suffix + '.json');
  const result = spawnSync(process.execPath, [
    'node_modules/vitest/vitest.mjs', 'run', '--config', 'vitest.auth.config.ts',
    '--reporter=default', '--reporter=json', '--outputFile.json=' + reportPath,
  ], { env, stdio: 'inherit', windowsHide: true });
  if (result.error) throw result.error;
  assert.equal(result.status, 0, 'AAS test suite failed.');

  const report = JSON.parse(await readFile(reportPath, 'utf8'));
  let passed = 0;
  for (const file of suites) {
    const test = report.testResults.find(item => item.name.replaceAll('\\', '/').endsWith('/apps/api/src/modules/' + file));
    assert.ok(test?.assertionResults.length, 'Database suite missing from report: ' + file);
    for (const run of test.assertionResults) {
      assert.equal(run.status, 'passed', 'Database test was not executed successfully: ' + file + ' / ' + run.title);
      passed++;
    }
  }
  console.log('Verified ' + passed + ' passing tests across the ' + suites.length + ' database suites.');
} finally {
  try {
    for (const database of created.reverse()) await maintenance.query('DROP DATABASE ' + database);
  } finally { await maintenance.end(); }
}
