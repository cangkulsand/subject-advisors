// Synthetic data on the disposable loopback PostgreSQL instance owned by test-academic-database.
import assert from 'node:assert/strict';
import { setImmediate as nextTurn } from 'node:timers/promises';
import { build } from 'esbuild';

export async function checkSmartGroups(db, connect) {
  const result = await build({ entryPoints: ['apps/api/src/modules/forecasting/decisions-repository.ts'], bundle: true, write: false, platform: 'node', format: 'esm' });
  const { createOfferingDecisionsRepository } = await import('data:text/javascript;base64,' + Buffer.from(result.outputFiles[0].contents).toString('base64'));
  const writer = await connect(), student = await connect();
  const query = async (sql, values) => (await writer.query(sql, values)).rows;
  const repo = createOfferingDecisionsRepository(query, async statements => {
    await query('BEGIN');
    try {
      const results = [];
      for (const { text, values } of statements) results.push(await query(text, values));
      await query('COMMIT');
      return results;
    } catch (e) {
      await query('ROLLBACK');
      if (e.code !== '22P02') console.error(e.message);
      throw e;
    }
  });
  await db.query(`BEGIN;
    SELECT set_config('app.access_actor','smart_admin',true), set_config('app.access_reason','Synthetic group tests',true);
    INSERT INTO faculty(faculty_id,faculty_code,faculty_name) VALUES(7701,'SGF','Smart test');
    INSERT INTO learning_centre(learning_centre_id,centre_code,centre_name) VALUES(7701,'SGC','Smart test');
    INSERT INTO programme(programme_id,programme_code,programme_name,faculty_id) VALUES(7701,'SGP','Smart test',7701);
    INSERT INTO user_access_assignment(access_assignment_id,clerk_user_id,app_role,access_status) VALUES(7701,'smart_coord','STUDENT','ACTIVE');
    INSERT INTO user_role_assignment(access_assignment_id,app_role,email_policy,grant_source,granted_by_clerk_user_id,grant_reason)
      VALUES(7701,'COORDINATOR','ROLE_DOMAIN','OPERATOR','smart_admin','Synthetic group tests');
    INSERT INTO coordinator_assignment(access_assignment_id,faculty_id,programme_id,learning_centre_id) VALUES(7701,7701,7701,7701);
    INSERT INTO academic_semester(semester_id,academic_year,semester_no,semester_type,max_subjects,max_credits)
      VALUES(7701,'2097/2098',1,'NORMAL',3,12),(7702,'2097/2098',2,'NORMAL',3,12);
    SELECT db_set_current_semester(7701);
    INSERT INTO curriculum(curriculum_id,curriculum_version,total_credit_required,programme_id) VALUES(7701,'SG1',99,7701);
    INSERT INTO subject(subject_id,subject_code,subject_name,credit_hours,class_type,include_in_offering_forecast,has_scheduled_class)
      SELECT n,'SG'||n,'Test course '||n,3,'LECTURE',true,true FROM generate_series(7701,7704) n;
    INSERT INTO curriculum_subject(curriculum_subject_id,is_compulsory,subject_category,curriculum_id,subject_id)
      SELECT n,1,'Core',7701,n FROM generate_series(7701,7704) n;
    INSERT INTO student_profile(student_id,clerk_user_id,student_name,curriculum_id,weekly_working_hours,learning_centre_id)
      VALUES(7701,'smart_student','Synthetic',7701,0,7701);
    INSERT INTO offering_decision(programme_id,learning_centre_id,semester_id,subject_id,status,group_no,decided_by)
      VALUES(7701,7701,7702,7701,'APPROVED',4,'smart_coord');
    COMMIT`);
  const scope = { programmeId: 7701, learningCentreId: 7701, targetSemesterId: 7702 };
  const batch = { scope, actor: 'smart_coord', maxSubjects: 3, maxCredits: 12, phase: 'PLANNING',
    curriculumIds: [7701], lockIds: [7701,7702,7703,7704], expected: await repo.get(scope),
    changes: [{ subjectId: 7701, expectedStatus: 'APPROVED', group: 2 }, { subjectId: 7702, expectedStatus: 'PENDING', group: 1 }] };
  const stale = { code: 'DECISION_STALE' };
  await assert.rejects(repo.applyGroups({ ...batch, actor: 'wrong' }), stale);
  await assert.rejects(repo.applyGroups({ ...batch, maxCredits: 20 }), stale);
  await student.query(`BEGIN;
    SELECT * FROM offering_decision WHERE subject_id=7701 FOR SHARE;
    INSERT INTO semester_offering(student_id,semester_id,curriculum_subject_id) VALUES(7701,7702,7701)`);
  const attempt = assert.rejects(repo.applyGroups(batch), stale);
  const deadline = Date.now() + 5000;
  try {
    while (!(await db.query('SELECT $1::int = ANY(pg_blocking_pids($2)) AS waiting', [student.processID, writer.processID])).rows[0].waiting) {
      assert.ok(Date.now() < deadline, 'did not wait for student save');
      await nextTurn();
    }
  } finally { await student.query('COMMIT'); }
  await attempt;
  assert.deepEqual(await repo.get(scope), batch.expected);
  assert.equal((await repo.listAudit(scope, 10, null)).length, 0);
  assert.equal((await repo.pickCounts(scope))[0].pickCount, 1);
  await student.query('DELETE FROM semester_offering WHERE student_id=7701');
  await repo.applyGroups(batch);
  await assert.rejects(repo.applyGroups(batch), stale);
  const audit = await repo.listAudit(scope, 10, null);
  assert.equal(audit.length, 2);
  assert.equal(audit.find(r => r.subjectId === 7701).beforeGroup, 4);
  assert.deepEqual((await repo.get(scope)).map(r => r.group), [2, 1]);
  console.log('PASS Smart groups registration race, atomic rollback, lowered limit, audit and replay');
  return repo;
}
