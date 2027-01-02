/**
 * P003 Sprint 4: real-Postgres integration of UC14–UC19 and UC24. Study Plan (planning), pathway and subject
 * creation/removal are driven against one migrated database through the production repositories and the shared
 * engine — no fakes. Set `P003_TEST_DATABASE_URL` to a loopback database named `utm_db_foundation_*_test`
 * (tools/integration/test-postgres-ci.mjs provisions it); without it the suite skips.
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createSprint2Repository, type Database } from '../p001-sprint2/repository';
import { P001Error } from '../profile/validation';
import { createPlanningRepository } from './repository';
import { createScenarioRepository } from './scenario';
import { createPathwayRepository } from '../pathway/repository';
import { buildPathwayGraph } from '../pathway/adapter';
import { comparePlans, planBaseline, planScenario } from '../../../../../packages/shared/src/planning/engine';
import { fromSaved, toRows, type SavedChange } from '../../../../../packages/shared/src/planning/saved';
import { validateChanges } from '../../../../../packages/shared/src/planning/placement';
import { planningBaselineVersion } from '../../../../../packages/shared/src/planning/baseline-version';
import type { GraduationPlan } from '../../../../../packages/shared/src/planning/contracts';

// No fallback to application credentials. This suite accepts only an explicitly named disposable loopback DB.
const url = process.env.P003_TEST_DATABASE_URL;
if (url) {
  const target = new URL(url);
  if (!['postgres:', 'postgresql:'].includes(target.protocol) || !['127.0.0.1', 'localhost', '[::1]'].includes(target.hostname)
    || !/^\/utm_db_foundation_[a-z0-9_]+_test$/.test(target.pathname) || target.search || target.hash) throw new Error('P003 integration tests require an explicit disposable loopback database.');
}
const describeDb = describe.skipIf(!url);

const CLERK = 'clerk_p003_integration';
const ACTOR = 'p003-integration-test';

type SubjectCode = 'P3A101' | 'P3B102' | 'P3C103' | 'P3S104';
type SemesterKey = '2025/2026-1' | '2025/2026-2' | '2025/2026-3' | '2026/2027-1' | '2026/2027-2' | '2026/2027-3' | '2027/2028-1' | '2027/2028-2';

interface Seed {
  curriculumId: number;
  /** curriculum_subject_id per subject code. */
  cs: Record<SubjectCode, number>;
  /** subject_id per subject code. */
  subjects: Record<SubjectCode, number>;
  /** semester_id keyed 'YYYY/YYYY-N'. */
  semesters: Record<SemesterKey, number>;
}

interface PgClient { connect(): Promise<void>; query(text: string, params?: unknown[]): Promise<{ rows: Record<string, unknown>[] }>; end(): Promise<void> }

const db = (client: PgClient): Database => ({
  query: async (text, params) => (await client.query(text, params)).rows,
  transaction: async commands => {
    // The pg adapter has no real multi-statement transaction inside this test's BEGIN block, so a savepoint
    // gives the repository's transaction() the same run-in-order, all-or-nothing semantics.
    await client.query('SAVEPOINT p003_tx');
    const out: Record<string, unknown>[][] = [];
    try {
      for (const command of commands) out.push((await client.query(command.text, command.params)).rows);
      await client.query('RELEASE SAVEPOINT p003_tx');
      return out;
    } catch (error) {
      await client.query('ROLLBACK TO SAVEPOINT p003_tx');
      await client.query('RELEASE SAVEPOINT p003_tx');
      throw error;
    }
  },
});

/** Programme/curriculum A->B->C chain, a SHORT-only subject, semesters 2025/2026 S1 (current) through 2027/2028 S2. */
async function seed(database: Database): Promise<Seed> {
  const one = async (text: string, params: unknown[] = []) => Number((await database.query(text, params))[0]!.id);
  const programmeId = await one(`INSERT INTO public.programme (programme_code, programme_name) VALUES ('P003T', 'P003 Integration Programme') RETURNING programme_id AS id`);
  const curriculumId = await one(`INSERT INTO public.curriculum (curriculum_version, total_credit_required, programme_id, status, effective_year)
    VALUES ('v1', 11, $1, 'ACTIVE', 2025) RETURNING curriculum_id AS id`, [programmeId]);
  await database.query(`INSERT INTO public.curriculum_requirement (curriculum_id, requirement_type, required_credits, required_subjects)
    VALUES ($1, 'CORE', NULL, 4)`, [curriculumId]);
  // The 0008 admin triggers require an audit context for centre/semester writes (same pattern as
  // admin/student-programme.database.test.ts); is_current is set through the guarded function.
  await database.query(`SELECT set_config('app.access_actor','p003-seed',true), set_config('app.access_reason','P003 integration seed',true)`, []);
  const centreId = await one(`INSERT INTO public.learning_centre (centre_code, centre_name) VALUES ('P3C', 'P003 Centre') RETURNING learning_centre_id AS id`);
  const semesters: Record<string, number> = {};
  for (const [academicYear, semesterNo] of [['2025/2026', 1], ['2025/2026', 2], ['2025/2026', 3],
    ['2026/2027', 1], ['2026/2027', 2], ['2026/2027', 3], ['2027/2028', 1], ['2027/2028', 2]] as const) {
    semesters[`${academicYear}-${semesterNo}` as SemesterKey] = await one(
      `INSERT INTO public.academic_semester (academic_year, semester_no, semester_type, max_subjects, max_credits, is_current)
       VALUES ($1, $2, $3, 4, 18, false) RETURNING semester_id AS id`,
      [academicYear, semesterNo, semesterNo === 3 ? 'SHORT' : 'NORMAL']);
  }
  await database.query('SELECT public.db_set_current_semester($1)', [semesters['2025/2026-1']]);
  const subjects: Record<string, number> = {};
  const cs: Record<string, number> = {};
  for (const [code, credits, types] of [['P3A101', 3, ['NORMAL']], ['P3B102', 3, ['NORMAL']], ['P3C103', 3, ['NORMAL']], ['P3S104', 2, ['SHORT']]] as const) {
    subjects[code] = await one(`INSERT INTO public.subject (subject_code, subject_name, credit_hours, subject_category) VALUES ($1, $2, $3, 'CORE') RETURNING subject_id AS id`,
      [code, `P003 Subject ${code}`, credits]);
    cs[code] = await one(`INSERT INTO public.curriculum_subject (curriculum_id, subject_id, subject_category, is_compulsory) VALUES ($1, $2, 'CORE', 1) RETURNING curriculum_subject_id AS id`,
      [curriculumId, subjects[code]]);
    for (const type of types) {
      await database.query(`INSERT INTO public.subject_semester_rule (curriculum_subject_id, semester_type) VALUES ($1, $2)`, [cs[code], type]);
    }
  }
  await database.query(`INSERT INTO public.subject_prerequisite (curriculum_subject_id, required_curriculum_subject_id, requirement_type)
    VALUES ($1, $2, 'MANDATORY'), ($3, $1, 'MANDATORY')`, [cs.P3B102, cs.P3A101, cs.P3C103]);
  const studentId = await one(`INSERT INTO public.student_profile (clerk_user_id, student_name, curriculum_id, learning_centre_id)
    VALUES ($1, 'P003 Integration Student', $2, $3) RETURNING student_id AS id`, [CLERK, curriculumId, centreId]);
  await database.query(`INSERT INTO public.academic_record (student_id, subject_id, semester_id, status, grade, recognized_credits)
    VALUES ($1, $2, $3, 'COMPLETED', 'A', 3)`, [studentId, subjects.P3A101, semesters['2025/2026-1']]);
  return { curriculumId, cs, subjects, semesters };
}

const semesterOf = (plan: GraduationPlan, curriculumSubjectId: number) =>
  plan.semesters.find(semester => semester.subjects.some(subject => subject.curriculumSubjectId === curriculumSubjectId));

describeDb('P003 modules on one migrated database', () => {
  let client: PgClient;
  let database: Database;
  let fixture: Seed;

  beforeEach(async () => {
    const moduleName = 'pg';
    const pg = await import(/* @vite-ignore */ moduleName) as { default?: { Client: new (config: unknown) => PgClient }; Client?: new (config: unknown) => PgClient };
    const Client = pg.Client ?? pg.default!.Client;
    client = new Client({ connectionString: url });
    await client.connect();
    await client.query('BEGIN');
    database = db(client);
    fixture = await seed(database);
  });

  afterEach(async () => {
    await client.query('ROLLBACK');
    await client.end();
  });

  it('UC14+UC17: records drive the same subjects, pass state and prerequisites in plan and pathway', async () => {
    const input = await createPlanningRepository(database).load(CLERK);
    expect(input).not.toBeNull();
    const graph = buildPathwayGraph(await createPathwayRepository(async (text, params) => (await client.query(text, params)).rows).load(CLERK));

    const planned = input!.subjects.map(subject => subject.curriculumSubjectId).sort((a, b) => a - b);
    expect(graph.nodes.map(node => Number(node.id)).sort((a, b) => a - b)).toEqual(planned);
    expect(planned).toHaveLength(4);
    expect(input!.passed).toEqual([fixture.cs.P3A101]);
    expect(graph.nodes.find(node => node.id === String(fixture.cs.P3A101))?.status).toBe('COMPLETED');
    expect(graph.nodes.find(node => node.id === String(fixture.cs.P3C103))?.status).toBe('LOCKED');

    const baseline = planBaseline(input!);
    expect(baseline.status).toBe('PLANNED');
    const bAt = semesterOf(baseline, fixture.cs.P3B102);
    const cAt = semesterOf(baseline, fixture.cs.P3C103);
    expect(bAt?.label).toBe('2025/2026 – Semester 2');
    expect(cAt && bAt && cAt.index > bAt.index).toBe(true);
    // The SHORT-only subject can only land in a semester 3 (SHORT) row.
    expect(semesterOf(baseline, fixture.cs.P3S104)?.semesterType).toBe('SHORT');

    const mandatory = graph.edges.filter(edge => edge.requirementType === 'MANDATORY').map(edge => `${edge.source}->${edge.target}`).sort();
    expect(mandatory).toEqual([`${fixture.cs.P3A101}->${fixture.cs.P3B102}`, `${fixture.cs.P3B102}->${fixture.cs.P3C103}`].sort());
    expect(input!.subjects.find(subject => subject.curriculumSubjectId === fixture.cs.P3B102)?.prerequisites).toEqual([fixture.cs.P3A101]);
    expect(input!.subjects.find(subject => subject.curriculumSubjectId === fixture.cs.P3C103)?.prerequisites).toEqual([fixture.cs.P3B102]);
  });

  it('UC24: a created subject flows into the plan and pathway, and its revision guards stale writes', async () => {
    const sprint2 = createSprint2Repository(database);
    const before = (await createPlanningRepository(database).load(CLERK))!;
    const beforeVersion = await planningBaselineVersion(before);
    const snapshot = await sprint2.curriculum(fixture.curriculumId);
    expect(snapshot).not.toBeNull();

    const created = await sprint2.subject(fixture.curriculumId, null, {
      revision: snapshot!.revision, existingSubjectId: null, code: 'P3D105', name: 'P003 Subject P3D105', credits: 3,
      category: 'CORE', compulsory: true, semesterTypes: ['NORMAL'], confirmSharedChanges: false,
      prerequisites: [{ mappingId: fixture.cs.P3C103, code: 'P3C103' }], reason: 'P003 integration create',
    }, ACTOR);
    const d = created.data.subjects.find(subject => subject.code === 'P3D105');
    expect(d).toBeDefined();

    const input = (await createPlanningRepository(database).load(CLERK))!;
    const dInput = input.subjects.find(subject => subject.curriculumSubjectId === d!.mappingId);
    expect(dInput).toMatchObject({ subjectCode: 'P3D105', semesterTypes: ['NORMAL'], prerequisites: [fixture.cs.P3C103] });
    const plan = planBaseline(input);
    const cAt = semesterOf(plan, fixture.cs.P3C103);
    const dAt = semesterOf(plan, d!.mappingId);
    expect(dAt && cAt && dAt.index > cAt.index).toBe(true);

    const graph = buildPathwayGraph(await createPathwayRepository(async (text, params) => (await client.query(text, params)).rows).load(CLERK));
    expect(graph.nodes.some(node => node.id === String(d!.mappingId))).toBe(true);
    expect(graph.edges.some(edge => edge.source === String(fixture.cs.P3C103) && edge.target === String(d!.mappingId))).toBe(true);
    expect(await planningBaselineVersion(input)).not.toBe(beforeVersion);

    await expect(sprint2.subject(fixture.curriculumId, null, {
      revision: snapshot!.revision, existingSubjectId: null, code: 'P3E106', name: 'P003 Subject P3E106', credits: 3,
      category: 'CORE', compulsory: true, semesterTypes: ['NORMAL'], confirmSharedChanges: false, reason: 'P003 stale write',
    }, ACTOR)).rejects.toMatchObject({ status: 409, code: 'STALE_CURRICULUM' } satisfies Partial<P001Error>);
  });

  it('UC15+UC16: a saved what-if round-trips through the database and replans the chain', async () => {
    const scenarios = createScenarioRepository(database);
    const input = (await createPlanningRepository(database).load(CLERK))!;
    const baseline = planBaseline(input);
    const change: SavedChange = { kind: 'PLACE', curriculumSubjectId: fixture.cs.P3B102, semesterId: fixture.semesters['2027/2028-1'] };
    const check = validateChanges(input, fromSaved(input, [change]));
    expect(check.ok).toBe(true);

    const saved = await scenarios.replace(CLERK, toRows([change]));
    expect(saved.changes).toEqual([change]);
    const read = await scenarios.read(CLERK);
    expect(read?.changes).toEqual([change]);

    const scenarioChanges = fromSaved(input, read!.changes);
    expect(validateChanges(input, scenarioChanges).ok).toBe(true);
    const planned = planScenario(input, scenarioChanges);
    expect(semesterOf(planned, fixture.cs.P3B102)?.label).toBe('2027/2028 – Semester 1');
    const cBaseline = semesterOf(baseline, fixture.cs.P3C103);
    const cMoved = semesterOf(planned, fixture.cs.P3C103);
    expect(cMoved && cBaseline && cMoved.index > cBaseline.index).toBe(true);
    const comparison = comparePlans(baseline, planned);
    expect(comparison.moved.map(moved => moved.curriculumSubjectId).sort((a, b) => a - b))
      .toEqual([fixture.cs.P3B102, fixture.cs.P3C103].sort((a, b) => a - b));

    await scenarios.remove(CLERK);
    expect(await scenarios.read(CLERK)).toBeNull();
  });

  it('UC24: removing a subject clears its saved what-if rows, plan and pathway', async () => {
    const scenarios = createScenarioRepository(database);
    const change: SavedChange = { kind: 'PLACE', curriculumSubjectId: fixture.cs.P3B102, semesterId: fixture.semesters['2027/2028-1'] };
    await scenarios.replace(CLERK, toRows([change]));

    const sprint2 = createSprint2Repository(database);
    const revision = (await sprint2.curriculum(fixture.curriculumId))!.revision;
    const removed = await sprint2.removeSubject(fixture.curriculumId, fixture.cs.P3B102, revision, 'P003 integration remove', ACTOR);
    expect(removed.removed.scenarioRows).toBeGreaterThanOrEqual(1);
    expect(removed.removed.prerequisiteLinks).toBe(2);

    const input = (await createPlanningRepository(database).load(CLERK))!;
    expect(input.subjects.some(subject => subject.curriculumSubjectId === fixture.cs.P3B102)).toBe(false);
    expect((await scenarios.read(CLERK))?.changes ?? []).toEqual([]);
    const graph = buildPathwayGraph(await createPathwayRepository(async (text, params) => (await client.query(text, params)).rows).load(CLERK));
    expect(graph.nodes.some(node => node.id === String(fixture.cs.P3B102))).toBe(false);
    // B->C went away with B; without the chain C is unlocked for the student.
    expect(graph.edges.some(edge => edge.target === String(fixture.cs.P3C103))).toBe(false);
  });
});
