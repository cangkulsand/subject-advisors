// Only called by the disposable loopback PostgreSQL harness. All identities and requests are fictional.
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { createServer } from 'node:http';
import { promisify } from 'node:util';
import { build } from 'esbuild';

async function checkCollection(handle) {
  const server = createServer(async (req, res) => {
    try {
      const url = new URL(req.url, 'http://127.0.0.1');
      if (req.method !== 'GET' || !/^\/api\/coordinator\/offering-decisions\/(?:requests|7621\/request-eligibility)$/.test(url.pathname)) {
        res.writeHead(404).end(); return;
      }
      const response = await handle(new Request(url));
      res.writeHead(response.status, Object.fromEntries(response.headers));
      res.end(await response.text());
    } catch { res.writeHead(500).end(); }
  });
  await new Promise((resolve, reject) => server.once('error', reject).listen(0, '127.0.0.1', resolve));
  try {
    const baseUrl = 'http://127.0.0.1:' + server.address().port;
    const { stdout } = await promisify(execFile)('postman', [
      'collection', 'run', 'postman/collections/coordinator-requests', '--env-var', 'baseUrl=' + baseUrl,
      '--no-report-events', '--no-upload-request-bodies', '--no-upload-response-bodies', '--no-upload-headers',
    ], { timeout: 60000, windowsHide: true });
    process.stdout.write(stdout);
  } finally {
    server.closeAllConnections();
    await new Promise(resolve => server.close(resolve));
  }
}

export async function checkRequestDashboard(db, postman = false) {
  assert.equal(db.host, '127.0.0.1');
  assert.equal(db.database, 'utm_db_foundation_admin_academic_test');
  const bundle = await build({ stdin: { contents: `
    export { createForecastingRepository } from './apps/api/src/modules/forecasting/repository';
    export { createForecastRunsRepository } from './apps/api/src/modules/forecasting/runs-repository';
    export { createOfferingDecisionsRepository } from './apps/api/src/modules/forecasting/decisions-repository';
    export { handleForecastingRequest } from './apps/api/src/modules/forecasting/routes';
  `, resolveDir: process.cwd(), loader: 'ts' }, bundle: true, write: false, platform: 'node', format: 'esm' });
  const { createForecastingRepository, createForecastRunsRepository, createOfferingDecisionsRepository, handleForecastingRequest } =
    await import('data:text/javascript;base64,' + Buffer.from(bundle.outputFiles[0].contents).toString('base64'));
  const id = 7621;
  const scope = { programmeId: id, learningCentreId: id, targetSemesterId: id + 1 };
  await db.query('BEGIN');
  try {
    await db.query(`SELECT set_config('app.access_actor','request_fixture',true), set_config('app.access_reason','Dashboard fixture',true);
      INSERT INTO learning_centre(learning_centre_id,centre_code,centre_name) VALUES(7621,'RQ1','First'),(7622,'RQ2','Other');
      INSERT INTO programme(programme_id,programme_code,programme_name) VALUES(7621,'RQ1','Test programme'),(7622,'RQ2','Other programme');
      INSERT INTO curriculum(curriculum_id,curriculum_version,total_credit_required,programme_id) VALUES(7621,'RQ1',90,7621),(7622,'RQ2',90,7622);
      INSERT INTO academic_semester(semester_id,academic_year,semester_no,semester_type,max_subjects,max_credits)
        VALUES(7621,'2093/2094',1,'NORMAL',3,12),(7622,'2093/2094',2,'NORMAL',3,12),(7623,'2093/2094',3,'SHORT',3,6);
      INSERT INTO subject(subject_id,subject_code,subject_name,credit_hours,class_type,include_in_offering_forecast,has_scheduled_class)
        SELECT n,'RQ'||n,'Test subject '||n,3,'LECTURE',n<>7625,n<>7624 FROM generate_series(7621,7626) n;
      INSERT INTO curriculum_subject(curriculum_subject_id,is_compulsory,subject_category,curriculum_id,subject_id)
        SELECT n,1,'Core',7621,n FROM generate_series(7621,7625) n;
      INSERT INTO subject_semester_rule(curriculum_subject_id,semester_type) VALUES(7622,'NORMAL'),(7622,'SHORT'),(7623,'SHORT');
      INSERT INTO student_profile(student_id,clerk_user_id,student_name,curriculum_id,weekly_working_hours,learning_centre_id)
        SELECT n,'rq_fixture_'||n,'Test '||n,CASE WHEN n=7624 THEN 7622 ELSE 7621 END,0,CASE WHEN n=7623 THEN 7622 ELSE 7621 END
        FROM generate_series(7621,7626) n;
      INSERT INTO user_access_assignment(clerk_user_id,app_role,access_status)
        SELECT 'rq_fixture_'||n,'STUDENT','ACTIVE' FROM generate_series(7621,7625) n;
      INSERT INTO academic_record(student_id,subject_id,semester_id,status,recognized_credits)
        VALUES (7621,7621,7621,'COMPLETED',3),(7621,7622,7621,'FAILED',0),(7623,7621,7621,'FAILED',0),
          (7625,7622,7621,'COMPLETED',3),(7626,7621,7621,'COMPLETED',3);
      INSERT INTO offering_request(student_id,programme_id,learning_centre_id,semester_id,subject_id,reason)
        SELECT 7621,7621,7621,7622,n,'INTEREST' FROM generate_series(7621,7626) n;
      INSERT INTO offering_request(student_id,programme_id,learning_centre_id,semester_id,subject_id,reason) VALUES
        (7622,7621,7621,7622,7621,'GRADUATION'),(7623,7621,7622,7622,7621,'REPEATING'),(7621,7621,7621,7621,7621,'INTEREST'),
        (7623,7621,7621,7622,7622,'INTEREST'),(7624,7621,7621,7622,7621,'INTEREST');
      INSERT INTO offering_request_reply(programme_id,learning_centre_id,semester_id,subject_id,remark,replied_by) VALUES
        (7621,7621,7622,7622,'No lecturer','test'),(7621,7622,7622,7621,'Other centre','test');
      INSERT INTO offering_decision(programme_id,learning_centre_id,semester_id,subject_id,status,group_no,decided_by)
        VALUES(7621,7621,7622,7621,'APPROVED',1,'test'),(7621,7622,7622,7622,'REMOVED',NULL,'test');`);
    let reads = 0;
    const decisions = createOfferingDecisionsRepository(async (sql, values) => {
      reads++;
      return (await db.query(sql, values)).rows;
    });
    const result = await decisions.requestDashboard(scope);
    assert.equal(reads, 1);
    assert.deepEqual(result.map(s => [s.subjectId, s.decision, s.requests.length, s.reply?.remark]), [
      [7621, 'APPROVED', 2, undefined], [7622, 'PENDING', 1, 'No lecturer'],
    ]);
    assert.deepEqual(result.flatMap(s => s.requests.map(r => r.studentId)).sort(), [7621, 7621, 7622]);
    const counts = await decisions.requestCounts(scope);
    assert.deepEqual(counts.map(c => [c.subjectId, c.requestCount]), result.map(s => [s.subjectId, s.requests.length]));
    for (const item of result) assert.deepEqual(await decisions.requests(scope, item.subjectId), item.requests);
    for (const hidden of [7623, 7624, 7625, 7626]) assert.deepEqual(await decisions.requests(scope, hidden), []);
    const query = async (sql, values) => (await db.query(sql, values)).rows;
    let liveReads = 0;
    const repository = createForecastingRepository((sql, values) => { liveReads++; return query(sql, values); });
    const live = await repository.liveStudents(scope);
    assert.equal(liveReads, 1);
    assert.deepEqual(live.students.map(s => s.studentId), [7621, 7622, 7625]);
    assert.deepEqual(live.records.map(r => r.studentId), [7621, 7621, 7625]);
    const requesting = await repository.liveStudents(scope, 7621);
    assert.deepEqual(requesting.students.map(s => s.studentId), [7621, 7622]);
    assert.deepEqual(requesting.records.map(r => r.studentId), [7621, 7621]);
    assert.ok(requesting.students.every(s => !s.studentName && !s.matricNo));
    assert.deepEqual((await repository.liveStudents(scope, 7622)).students.map(s => s.studentId), [7621]);
    for (const hidden of [7623, 7624, 7625, 7626]) assert.deepEqual((await repository.liveStudents(scope, hidden)).students, []);
    assert.equal((await repository.systemStudents(id)).otherProgrammeStudents > 0, true, 'snapshot coverage remains programme-wide');
    console.log('PASS live forecast single SQL read, transfer and access isolation, requester-only outcomes and students without records');
    const initialReads = reads;
    console.log('PASS request dashboard single query, subject rules, programme, centre, semester, replies and decisions');
    if (postman) {
      const deps = {
        auth: {
          verify: async () => ({ clerkUserId: 'rq_fixture', sessionId: 'local', primaryEmail: { address: 'fixture@utm.my', verified: true } }),
          access: { find: async () => ({ clerkUserId: 'rq_fixture', appRole: 'COORDINATOR', roles: ['COORDINATOR'], accessStatus: 'ACTIVE' }) },
        },
        scopes: { studentLearningCentres: async ids => new Map((await query(
          'SELECT student_id, learning_centre_id FROM student_profile WHERE student_id = ANY($1::int[])', [ids]
        )).map(row => [row.student_id, row.learning_centre_id])), isScopeAssigned: async (_, programme, centre) => programme === id && centre === id, currentSemesterId: async () => id },
        runs: createForecastRunsRepository(query),
        repository: { ...repository, semesters: async () => (await db.query(`SELECT semester_id AS "semesterId", academic_year AS "academicYear",
          semester_no AS "semesterNumber", semester_type AS "semesterType" FROM academic_semester WHERE academic_year='2093/2094'`)).rows },
        decisions,
      };
      const beforeLive = liveReads;
      await checkCollection(request => handleForecastingRequest(request, deps));
      assert.equal(liveReads, beforeLive + 1, 'only the scoped eligibility request may read student history');
      assert.equal(reads, initialReads + 1, 'only the authorized Normal dashboard may read requesters');
    }
  } finally {
    await db.query('ROLLBACK');
  }
}
