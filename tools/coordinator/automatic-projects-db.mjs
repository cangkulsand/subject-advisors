import assert from 'node:assert/strict';
import { projectReport } from './project-report.mjs';

// Runs after checkSmartGroups using its disposable, local faculty, coordinator and student.
export async function checkAutomaticProjects(db, connect, repo) {
  const setup = `SELECT set_config('app.access_actor','smart_admin',true), set_config('app.access_reason','Project tests',true);`;
  const query = async sql => (await db.query(sql)).rows;
  const decisions = () => query(`SELECT subject_id,learning_centre_id,semester_id,status,group_no,decided_by
    FROM offering_decision WHERE programme_id=7701 AND subject_id BETWEEN 7801 AND 7805 ORDER BY 1,2`);
  await db.query(`BEGIN; ${setup}
    INSERT INTO academic_semester(semester_id,academic_year,semester_no,semester_type,max_subjects,max_credits)
      VALUES(7803,'2097/2098',3,'SHORT',2,6),(7804,'2098/2099',1,'NORMAL',3,12);
    SELECT db_set_current_semester(7702);
    INSERT INTO learning_centre(learning_centre_id,centre_code,centre_name) VALUES(7802,'PRJ','Second project centre');
    INSERT INTO coordinator_assignment(access_assignment_id,faculty_id,programme_id,learning_centre_id) VALUES(7701,7701,NULL,7802);
    INSERT INTO curriculum(curriculum_id,curriculum_version,total_credit_required,programme_id) VALUES(7801,'SG2',99,7701);
    INSERT INTO subject(subject_id,subject_code,subject_name,credit_hours,include_in_offering_forecast,has_scheduled_class)
      SELECT n,'PRJ'||n,'Project '||n,3,n<>7803,false FROM generate_series(7801,7805) n;
    INSERT INTO curriculum_subject(curriculum_subject_id,is_compulsory,subject_category,curriculum_id,subject_id)
      SELECT n,1,'Core',7701,n FROM generate_series(7801,7805) n;
    INSERT INTO curriculum_subject(curriculum_subject_id,is_compulsory,subject_category,curriculum_id,subject_id)
      VALUES(7806,1,'Core',7801,7801);
    INSERT INTO subject_semester_rule(curriculum_subject_id,semester_type) VALUES(7802,'SHORT'),(7806,'SHORT');
    INSERT INTO offering_decision(programme_id,learning_centre_id,semester_id,subject_id,status,group_no,decided_by)
      VALUES(7701,7701,7804,7804,'REMOVED',NULL,'smart_coord'),(7701,7701,7804,7805,'APPROVED',0,'smart_coord');`);
  const report = (await projectReport(db)).filter(r => r.programme_id === 7701);
  assert.equal(report.filter(r => r.action === 'ADD').length, 4);
  assert.equal(report.filter(r => r.action === 'KEEP_NOT_OFFERED').length, 1);
  assert.equal(report.filter(r => r.action === 'OFFERED').length, 1);
  await db.query('COMMIT');
  const result = await decisions();
  assert.equal(result.length, 6);
  assert.ok(result.every(r => r.semester_id === 7804 && [7801,7804,7805].includes(r.subject_id)));
  assert.equal(result.filter(r => r.decided_by === 'system:project-offerings' && r.group_no === 0 && r.status === 'APPROVED').length, 4);
  assert.equal(result.find(r => r.subject_id === 7804 && r.learning_centre_id === 7701).status, 'REMOVED');
  const other = await connect();
  await Promise.all([db, other].map(client => client.query('SELECT db_sync_project_offerings()')));
  assert.deepEqual(await decisions(), result);
  assert.equal((await query("SELECT * FROM offering_decision_audit WHERE programme_id=7701 AND recorded_by='system:project-offerings'")).length, 4);
  assert.equal((await query('SELECT * FROM semester_offering WHERE semester_id IN (7803,7804)')).length, 0);
  await db.query('INSERT INTO semester_offering(student_id,semester_id,curriculum_subject_id) VALUES(7701,7804,7801)');
  assert.equal((await projectReport(db)).find(r => r.subject_code === 'PRJ7801' && r.learning_centre_id === 7701).registered, 1);
  await assert.rejects(db.query(`BEGIN; ${setup} UPDATE subject SET include_in_offering_forecast=false WHERE subject_id=7801; COMMIT`), /PROJECT_HAS_REGISTRATIONS/);
  await db.query('ROLLBACK');
  assert.deepEqual(await decisions(), result);
  assert.equal((await query('SELECT * FROM semester_offering WHERE semester_id=7804 AND student_id=7701')).length, 1);
  const scope = { programmeId: 7701, learningCentreId: 7701, targetSemesterId: 7804 };
  await db.query('INSERT INTO semester_offering(student_id,semester_id,curriculum_subject_id) VALUES(7701,7804,7805)');
  assert.equal((await repo.get(scope)).find(d => d.subjectId === 7805).group, 'NONE');
  assert.equal((await repo.pickers(scope, 7805)).length, 1);
  assert.deepEqual(await repo.pickers({ ...scope, learningCentreId: 7802 }, 7805), []);
  assert.deepEqual(await repo.pickCounts(scope), [{ subjectId: 7801, pickCount: 1 }, { subjectId: 7805, pickCount: 1 }]);
  for (const change of [
    'UPDATE subject SET include_in_offering_forecast=false WHERE subject_id=7805',
    'UPDATE subject SET has_scheduled_class=true WHERE subject_id=7805',
    "INSERT INTO subject_semester_rule(curriculum_subject_id,semester_type) VALUES(7805,'SHORT')",
  ]) {
    await assert.rejects(db.query(`BEGIN; ${setup} ${change}; COMMIT`), /PROJECT_HAS_REGISTRATIONS/);
    await db.query('ROLLBACK');
  }
  assert.deepEqual(await decisions(), result);
  assert.equal((await repo.pickers(scope, 7805)).length, 1);
  await db.query(`BEGIN; ${setup}
    UPDATE subject SET has_scheduled_class=true WHERE subject_id=7804;
    COMMIT`);
  assert.equal((await decisions()).filter(r => r.subject_id === 7804).length, 1);
  assert.equal((await decisions()).find(r => r.subject_id === 7804).status, 'REMOVED');
  // Short-only classes stay out of the Normal workspace, even for a direct write or an older decision.
  await db.query(`BEGIN; ${setup}
    UPDATE subject SET has_scheduled_class=true WHERE subject_id=7802;
    INSERT INTO offering_decision(programme_id,learning_centre_id,semester_id,subject_id,status,group_no,decided_by)
      VALUES(7701,7701,7804,7802,'APPROVED',1,'smart_coord');
    COMMIT`);
  assert.equal((await repo.get(scope)).find(d => d.subjectId === 7802).outsideNormalScope, true);
  const move = { scope, actor: 'smart_coord', subjectId: 7802, expectedStatus: 'APPROVED',
    status: 'APPROVED', expectedGroup: 1, group: 2, maxSubjects: 3, importBatchId: null };
  await assert.rejects(repo.decide(move), { code: 'DECISION_STALE' });
  await db.query(`BEGIN; ${setup}
    INSERT INTO subject_semester_rule(curriculum_subject_id,semester_type) VALUES(7802,'NORMAL');
    COMMIT`);
  await repo.decide(move);
  assert.equal((await repo.get(scope)).find(d => d.subjectId === 7802).group, 2);
  await db.query('INSERT INTO semester_offering(student_id,semester_id,curriculum_subject_id) VALUES(7701,7804,7802)');
  await assert.rejects(db.query(`BEGIN; ${setup} UPDATE subject SET has_scheduled_class=false WHERE subject_id=7802; COMMIT`), /PROJECT_HAS_REGISTRATIONS/);
  await db.query('ROLLBACK');
  assert.equal((await repo.pickers(scope, 7802)).length, 1);
  await db.query(`BEGIN; ${setup}
    UPDATE academic_semester SET selection_opens_at=now()-interval '2 days',selection_closes_at=now()-interval '1 day' WHERE semester_id=7804;
    UPDATE subject SET include_in_offering_forecast=true WHERE subject_id=7803;
    COMMIT`);
  assert.equal((await decisions()).some(r => r.subject_id === 7803), false);
  console.log('PASS automatic projects, Normal-only targeting, faculty scopes, report, concurrent replay, saved picks and existing decisions');
}
