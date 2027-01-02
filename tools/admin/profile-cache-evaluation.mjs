// Opt-in diagnostic for the disposable database harness. Only synthetic data and loopback services.
// See docs/changes/S4-P004-050-live-forecast-and-redis-evaluation.md for prerequisites and interpretation.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { build } from 'esbuild';
import { Pool } from 'pg';
import { chromium } from 'playwright';
import { applyMigrations, loadMigrations } from '../db/migrations.mjs';

const host = '127.0.0.1';
const student = 'synthetic_profile';
const docker = (...args) => execFileSync('docker', args, { encoding: 'utf8', windowsHide: true, timeout: 30000 }).trim();

export async function evaluateProfileCache(admin) {
  assert.equal(admin.host, host);
  assert.equal(admin.database, 'postgres');
  const { createClient } = createRequire(resolve('.wrangler/redis-evaluation/package.json'))('@redis/client');
  await admin.query('CREATE DATABASE utm_profile_cache_test');
  const db = new Pool({ host, port: admin.port, database: 'utm_profile_cache_test', user: 'postgres' });
  const password = randomUUID();
  let container, redis;
  try {
    const client = await db.connect();
    try { await applyMigrations(client, await loadMigrations()); } finally { client.release(); }
    await db.query(`
      SELECT set_config('app.access_actor','profile_cache_fixture',true), set_config('app.access_reason','Synthetic profile cache evaluation',true);
      INSERT INTO learning_centre(learning_centre_id,centre_code,centre_name) VALUES(8801,'C88','Demo Centre');
      INSERT INTO programme(programme_id,programme_code,programme_name) VALUES(8801,'PR88','Demo');
      INSERT INTO curriculum(curriculum_id,curriculum_version,total_credit_required,programme_id,effective_year)
        VALUES(8801,'Demo88',108,8801,2022);
      INSERT INTO academic_semester(semester_id,academic_year,semester_no,semester_type,max_subjects,max_credits)
        VALUES(8801,'2091/2092',1,'NORMAL',3,12);
      INSERT INTO subject(subject_id,subject_code,subject_name,credit_hours,class_type,include_in_offering_forecast,has_scheduled_class)
        SELECT n,'T'||n,'Fictional subject '||n,3,'LECTURE',true,true FROM generate_series(8801,8836) n;
      INSERT INTO curriculum_subject(curriculum_subject_id,is_compulsory,subject_category,curriculum_id,subject_id)
        SELECT n,1,'Core',8801,n FROM generate_series(8801,8836) n;
      INSERT INTO student_profile(clerk_user_id,student_name,curriculum_id,weekly_working_hours,learning_centre_id,current_semester_id,intake_year)
        VALUES('synthetic_profile','Sample',8801,0,8801,8801,2022);`);
    // Create a fresh, password-protected container. Never connect to a configured application cache.
    container = docker('run', '--rm', '--detach', '--publish', host + '::6379', 'redis:7-alpine',
      'redis-server', '--requirepass', password, '--appendonly', 'no', '--save', '');
    assert.match(container, /^[a-f0-9]{64}$/);
    const port = Number(docker('port', container, '6379/tcp').split(':').at(-1));
    redis = createClient({ socket: { host, port, reconnectStrategy: n => n < 8 ? 150 : false }, password });
    redis.on('error', () => {}); // connection failures are surfaced by the awaited command
    await redis.connect();
    await measure(db, redis);
  } finally {
    if (redis?.isOpen) redis.destroy();
    try { if (container && /^[a-f0-9]{64}$/.test(container)) docker('stop', '--time', '2', container); }
    finally { await db.end(); }
  }
}

async function measure(db, redis) {
  const serverBundle = await build({ stdin: { contents: `
    export { createReferenceCache, isCurriculumCacheEnabled } from './apps/api/src/cache/redis';
    export { createProfileRepository } from './apps/api/src/modules/profile/repository';
  `, resolveDir: process.cwd(), loader: 'ts' }, platform: 'node', format: 'esm', bundle: true, write: false });
  const { createReferenceCache, isCurriculumCacheEnabled, createProfileRepository } =
    await import('data:text/javascript;base64,' + Buffer.from(serverBundle.outputFiles[0].contents).toString('base64'));
  const web = await build({ stdin: { contents: `
    import { createRoot } from 'react-dom/client';
    import { ProfilePage } from './apps/web/src/features/profile/ProfilePage';
    import { createAcademicClient } from './apps/web/src/features/profile/client';
    const observer = new MutationObserver(() => {
      if (document.querySelector('form.p001-card')) { window.formReady = performance.now(); observer.disconnect(); }
    });
    observer.observe(document.body, {childList: true, subtree: true});
    createRoot(document.getElementById('root')).render(<ProfilePage api={createAcademicClient(async () => 'fixture')}/>);
  `, resolveDir: process.cwd(), loader: 'tsx' }, jsx: 'automatic', bundle: true, write: false, minify: true, outdir: '.wrangler/redis-evaluation' });
  const js = web.outputFiles.find(f => f.path.endsWith('.js')).text;
  const css = web.outputFiles.find(f => f.path.endsWith('.css')).text;
  const query = async (sql, values) => (await db.query(sql, values)).rows;
  const profile = createProfileRepository(query);
  // Use the production validation, expiry, command queue and fallback. Only the Upstash HTTP transport is replaced.
  const commands = {
    get: async key => JSON.parse(await redis.get(key) ?? 'null'),
    set: (key, value, { px }) => redis.set(key, JSON.stringify(value), { PX: px }),
  };
  let current, expected, failure;
  async function options() {
    const env = { REDIS_CACHE_ENABLED: String(current.mode !== 'off'), REDIS_CURRICULUM_CACHE_ENABLED: 'true',
      UPSTASH_REDIS_REST_URL: 'https://unused.invalid', UPSTASH_REDIS_REST_TOKEN: 'test',
      REDIS_CACHE_NAMESPACE: 'local', REDIS_CACHE_DATASET: current.dataset };
    const cache = createReferenceCache(env, { createClient: () => commands, observe: event => current.events.push(event.outcome) });
    const repo = createProfileRepository((sql, values) => { current.reads++; return query(sql, values); }, cache,
      { curriculumCacheEnabled: isCurriculumCacheEnabled(env) });
    const start = performance.now();
    const data = await repo.options(student);
    current.optionsMs = performance.now() - start;
    expected ??= data;
    assert.deepEqual(data, expected);
    return data;
  }
  const server = createServer(async (req, res) => {
    try {
      res.setHeader('Cache-Control', 'no-store');
      if (req.url === '/student/profile') {
        res.setHeader('Content-Type', 'text/html');
        res.end('<!doctype html><style>' + css + '</style><body><main id="root"></main><script src="/app.js"></script></body>');
      } else if (req.url === '/app.js') {
        res.setHeader('Content-Type', 'text/javascript');
        res.end(js);
      } else if (req.url === '/api/profile/options' || req.url === '/api/profile') {
        res.setHeader('Content-Type', 'application/json');
        res.end(JSON.stringify({ data: req.url.endsWith('options') ? await options() : await profile.find(student) }));
      } else res.writeHead(404).end();
    } catch (error) { failure = error; res.writeHead(500).end(); }
  });
  let browser;
  try {
    await new Promise((done, reject) => server.once('error', reject).listen(0, host, done));
    browser = await chromium.launch({ headless: true, channel: process.env.PLAYWRIGHT_CHANNEL || undefined });
    const page = await browser.newPage();
    const base = 'http://' + host + ':' + server.address().port;
    await page.route('**/*', route => route.request().url().startsWith(base + '/') ? route.continue() : route.abort());
    const samples = { off: [], cold: [], warm: [] };
    for (let i = -2; i < 30; i++) {
      const dataset = 'trial' + (i + 2);
      for (const mode of i % 2 ? ['cold', 'warm', 'off'] : ['off', 'cold', 'warm']) {
        current = { mode, dataset, reads: 0, events: [] };
        await page.goto(base + '/student/profile');
        try { await page.waitForFunction(() => window.formReady, null, { timeout: 5000 }); }
        catch (error) { throw failure ?? new Error((await page.locator('body').innerText()).slice(0, 200), { cause: error }); }
        current.formMs = await page.evaluate(() => window.formReady);
        assert.equal(current.reads, { off: 6, cold: 7, warm: 3 }[mode], JSON.stringify(current));
        if (mode !== 'off') assert.deepEqual(current.events, Array(3).fill(mode === 'cold' ? 'miss' : 'hit'));
        if (i >= 0) samples[mode].push(current);
      }
    }
    for (const [mode, rows] of Object.entries(samples)) {
      const timings = key => {
        const sorted = rows.map(r => r[key]).sort((a, b) => a - b);
        return { median: +((sorted[14] + sorted[15]) / 2).toFixed(2), p95: +sorted[28].toFixed(2) };
      };
      console.log(JSON.stringify({ mode, count: rows.length, optionsQueries: rows[0].reads, optionsMs: timings('optionsMs'), formMs: timings('formMs') }));
    }
  } finally {
    await browser?.close();
    server.closeAllConnections();
    await new Promise(done => server.close(done));
  }
}
