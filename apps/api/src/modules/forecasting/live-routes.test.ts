import { describe, expect, it, vi } from 'vitest';
import type { EngineCapacityRule, EngineCurriculum } from '../../../../../packages/shared/src/forecasting/engine/types';
import type { LiveForecast, LiveSubjectStudents } from '../../../../../packages/shared/src/forecasting/live';
import type { RuleAdvice } from '../../../../../packages/shared/src/forecasting/rule-advice/catalogue';
import type { OfferingAdvice } from '../../../../../packages/shared/src/forecasting/advice';
import type { AdviceAiInput, AdviceWriterResult } from './ai-advice';
import type { ForecastingDependencies, ForecastingRepository, PortalStudentSelection, ProgrammeCatalogue } from './contracts';
import { handleForecastingRequest } from './routes';
import type { EngineInputRows } from './runs-contracts';
import { sharedEligibility, type GroupPreview } from '../../../../../packages/shared/src/forecasting/smart-groups';
import { fakeDecisionsRepository } from './decisions-testing';
import { fakeRunsRepository } from './runs-testing';
import type { ScopeProvider } from './scope-provider';
import { assignedTo, testScopeProvider } from './scope-provider.test-support';

const BASE = 'https://test.invalid/api/coordinator/';
const QUERY = '?programmeId=5&learningCentreId=1';
const A = 101; const B = 102;

const engineSubject = (id: number, code: string, subjectCategory: string | null = 'Core') => ({
  curriculumSubjectId: 1000 + id, curriculumId: 10, subjectId: id, subjectCode: code, subjectName: 'Subject ' + code, creditHours: 3, classType: 'LECTURE' as const, subjectCategory,
  includeInOfferingForecast: true, exclusionReason: null, prerequisiteLinks: [], conditionalPrerequisites: { status: 'UNAVAILABLE' as const, reason: 'none' },
});
const curriculum: EngineCurriculum = {
  curriculumId: 10, curriculumVersion: '2024-DEMO', totalCreditsRequired: 30, effectiveYear: 2024, status: 'ACTIVE', catalogueFingerprint: 'fp', requirements: [], subjectSemesterRules: [],
  subjects: [engineSubject(A, 'LEC101', 'Core'), engineSubject(B, 'LEC102', 'Elective E1')],
};
const capacityRules: EngineCapacityRule[] = [
  { capacityRuleId: 1, scopeKind: 'GLOBAL', classType: 'LECTURE', minimumEnrollment: 15, breakEvenTarget: 25, normalMaximum: 45, exceptionMaximum: 50, isActive: true },
];
const inputs: EngineInputRows = { target: { semesterId: 2, semesterType: 'NORMAL', maxSubjects: 6, maxCredits: 20 }, snapshot: { students: [], rejectedRowsByStudent: {} }, curricula: [curriculum], capacityRules };
const catalogue: ProgrammeCatalogue = {
  programmeId: 5,
  curricula: [{ curriculumId: 10, curriculumVersion: '2024-DEMO', effectiveYear: 2024, subjects: [
    { curriculumSubjectId: 1101, subjectId: A, subjectCode: 'LEC101', subjectName: 'Subject LEC101', creditHours: 3, classType: 'LECTURE', includeInOfferingForecast: true },
    { curriculumSubjectId: 1102, subjectId: B, subjectCode: 'LEC102', subjectName: 'Subject LEC102', creditHours: 3, classType: 'LECTURE', includeInOfferingForecast: true },
  ] }],
  prerequisites: [], knownSubjectCodes: new Set(['LEC101', 'LEC102']), semesterIds: new Set([1, 2, 3]),
};
/** Student 1 passed A; student 2 has a record (complete history) and has not passed A; student 3 has no records (uncertain). */
const selection = (): PortalStudentSelection => ({
  students: [1, 2, 3].map((studentId) => ({ studentId, studentName: 'Student ' + studentId, curriculumId: 10, eligible: true })),
  records: [
    { studentId: 1, subjectId: A, status: 'COMPLETED', semesterId: 1, recognizedCredits: 3 },
    { studentId: 2, subjectId: B, status: 'FAILED', semesterId: 1, recognizedCredits: 0 },
  ],
  otherProgrammeStudents: 0,
});
const semesters = [1, 2, 3].map((n) => ({ semesterId: n, academicYear: '2026/2027', semesterNumber: n as 1 | 2 | 3 }));

function fixture(options: { scopes?: ScopeProvider; selection?: PortalStudentSelection; currentSemesterId?: number | null } = {}) {
  const fake = fakeRunsRepository(inputs);
  const storeImport = vi.fn();
  const createRun = vi.spyOn(fake.repository, 'createRun');
  const base = options.scopes ?? testScopeProvider;
  const scopes: ScopeProvider = { ...base, currentSemesterId: async () => (options.currentSemesterId === undefined ? 1 : options.currentSemesterId) };
  const deps: ForecastingDependencies = {
    auth: {
      verify: vi.fn(async () => ({ clerkUserId: 'user_coord', sessionId: 'session_test', primaryEmail: { address: 'coord@utm.my', verified: true } })),
      access: { find: vi.fn(async (id: string) => ({ clerkUserId: id, appRole: 'COORDINATOR' as const, roles: ['COORDINATOR' as const], accessStatus: 'ACTIVE' as const })), initializeStudent: vi.fn() },
    },
    repository: {
      catalogue: vi.fn(async () => catalogue), liveStudents: vi.fn(async () => options.selection ?? selection()), semesters: vi.fn(async () => semesters), storeImport,
    } as unknown as ForecastingRepository,
    runs: fake.repository,
    decisions: {} as ForecastingDependencies['decisions'],
    scopes,
    now: () => new Date('2026-11-21T10:00:00.000Z'),
  };
  return { deps, storeImport, createRun };
}
const call = (deps: ForecastingDependencies, path: string, init?: RequestInit) => handleForecastingRequest(new Request(BASE + path, init), deps) as Promise<Response>;
const dataOf = async <T>(response: Response) => (await response.json() as { data: T }).data;
const errorOf = async (response: Response) => (await response.json() as { error: { code: string } }).error;

describe('live forecast (S3-P004-032)', () => {
  it('returns engine subjects for the assigned scope without storing anything', async () => {
    const { deps, storeImport, createRun } = fixture();
    const response = await call(deps, 'forecast-live' + QUERY);
    expect(response.status).toBe(200);
    expect(response.headers.get('Cache-Control')).toContain('no-store');
    const data = await dataOf<LiveForecast>(response);
    expect(data).toMatchObject({ programmeId: 5, learningCentreId: 1, targetSemesterId: 2, calculatedAt: '2026-11-21T10:00:00.000Z', studentsInScope: 3 });
    const a = data.subjects.find((subject) => subject.subjectId === A)!;
    expect(a).toMatchObject({ subjectCode: 'LEC101', subjectCategory: 'Core', supportedEligibleCount: 1, uncertainStudentCount: 1, excluded: false, semesterTypeExcluded: false });
    expect(data.subjects.find((subject) => subject.subjectId === B)!.subjectCategory).toBe('Elective E1');
    expect(a.breakdown).toMatchObject({ inCurriculum: 3, alreadyPassed: 1, supported: 1, uncertain: 1 });
    expect(storeImport).not.toHaveBeenCalled();
    expect(createRun).not.toHaveBeenCalled();
    expect(deps.repository.catalogue).not.toHaveBeenCalled(); // the catalogue comes from catalogueInputs only (review: fewer subrequests)
  });

  it('rejects an unassigned scope', async () => {
    const { deps } = fixture({ scopes: assignedTo([7, 1]) });
    const response = await call(deps, 'forecast-live' + QUERY);
    expect(response.status).toBe(403);
    expect((await errorOf(response)).code).toBe('SCOPE_NOT_ASSIGNED');
  });

  it('with no students returns an empty list', async () => {
    const { deps } = fixture({ selection: { students: [], records: [], otherProgrammeStudents: 0 } });
    const response = await call(deps, 'forecast-live' + QUERY);
    expect(response.status).toBe(200);
    expect(await dataOf<LiveForecast>(response)).toMatchObject({ studentsInScope: 0, subjects: [] });
  });

  it('without a target semester answers TARGET_SEMESTER_UNAVAILABLE', async () => {
    const { deps } = fixture({ currentSemesterId: null });
    const response = await call(deps, 'forecast-live' + QUERY);
    expect((await errorOf(response)).code).toBe('TARGET_SEMESTER_UNAVAILABLE');
  });

  const eligibility = 'offering-decisions/101/request-eligibility' + QUERY + '&targetSemesterId=2';
  it('returns the same requester outcomes as the full roster with no contacts or names', async () => {
    const { deps } = fixture();
    const contacts = vi.fn(async () => ({ contacts: new Map(), emailsAvailable: true }));
    deps.portalContacts = contacts;
    const response = await call(deps, eligibility);
    expect(response.status).toBe(200);
    expect(response.headers.get('Cache-Control')).toContain('no-store');
    const scope = { programmeId: 5, learningCentreId: 1, targetSemesterId: 2 };
    expect(deps.repository.liveStudents).toHaveBeenCalledWith(scope, A);
    expect(contacts).not.toHaveBeenCalled();
    const full = await dataOf<LiveSubjectStudents>(await call(deps, 'forecast-live/subjects/101/students' + QUERY));
    expect(contacts).toHaveBeenCalledOnce();
    expect(await dataOf(response)).toEqual({ scope, subjectId: A, students: full.students.map(
      ({ externalReference, outcome, nearGraduation, remainingCredits }) => ({ externalReference, outcome, nearGraduation, remainingCredits }),
    ) });
  });

  it('denies unassigned, stale, Short and caller-selected student requests before reading records', async () => {
    const { deps } = fixture({ scopes: assignedTo([5, 1]) });
    expect((await call(deps, eligibility.replace('CentreId=1', 'CentreId=2'))).status).toBe(403);
    expect((await call(deps, eligibility.replace('SemesterId=2', 'SemesterId=1'))).status).toBe(409);
    expect((await call(deps, eligibility.replace('SemesterId=2', 'SemesterId=3'))).status).toBe(400);
    expect((await call(deps, eligibility + '&studentId=1')).status).toBe(400);
    expect((await call(deps, eligibility, { method: 'POST' })).status).toBe(405);
    expect(deps.repository.liveStudents).not.toHaveBeenCalled();
  });

  it('no remaining requester skips the catalogue and returns an empty list', async () => {
    const { deps } = fixture({ selection: { students: [], records: [], otherProgrammeStudents: 0 } });
    const catalogue = vi.spyOn(deps.runs, 'catalogueInputs');
    expect(await dataOf(await call(deps, eligibility))).toMatchObject({ students: [] });
    expect(catalogue).not.toHaveBeenCalled();
  });

  it('students match the table count', async () => {
    const { deps } = fixture();
    const forecast = await dataOf<LiveForecast>(await call(deps, 'forecast-live' + QUERY));
    const response = await call(deps, `forecast-live/subjects/${A}/students` + QUERY);
    expect(response.status).toBe(200);
    const students = await dataOf<LiveSubjectStudents>(response);
    expect(students.summary.counted).toBe(forecast.subjects.find((subject) => subject.subjectId === A)!.supportedEligibleCount);
    expect(students).toMatchObject({ subjectId: A, subjectCode: 'LEC101' });
    expect(students.students).toHaveLength(3);
  });

  it('answers RUN_SUBJECT_NOT_FOUND for a subject outside the curriculum', async () => {
    const { deps } = fixture();
    const response = await call(deps, 'forecast-live/subjects/999/students' + QUERY);
    expect(response.status).toBe(404);
    expect((await errorOf(response)).code).toBe('RUN_SUBJECT_NOT_FOUND');
  });

  it('is GET only', async () => {
    const { deps } = fixture();
    const response = await call(deps, 'forecast-live' + QUERY, { method: 'POST' });
    expect(response.status).toBe(405);
    expect(response.headers.get('Allow')).toBe('GET');
  });

  it('rejects unknown query parameters', async () => {
    const { deps } = fixture();
    expect((await call(deps, 'forecast-live' + QUERY + '&snapshot=2')).status).toBe(400);
  });
});

describe('coordinator AI advice (S4-P004-001)', () => {
  const okWriter = () => vi.fn(async (input: AdviceAiInput): Promise<AdviceWriterResult> => ({ ok: true, model: 'm', summary: input ? 'S' : '', notes: [] }));
  const withAdvice = (deps: ForecastingDependencies, writer?: ForecastingDependencies['adviceWriter'], rows: Array<{ subjectId: number; status: string }> = []) => {
    deps.decisions = { get: vi.fn(async () => rows) } as unknown as ForecastingDependencies['decisions'];
    if (writer) deps.adviceWriter = writer;
    return deps;
  };
  const advise = (deps: ForecastingDependencies, init: RequestInit = { method: 'POST' }) => call(deps, 'forecast-live/advice' + QUERY, init);

  it('POST advice ranks the live forecast and returns AI notes with rules fallbacks', async () => {
    const writer = okWriter();
    const response = await advise(withAdvice(fixture().deps, writer));
    expect(response.status).toBe(200);
    const data = await dataOf<OfferingAdvice>(response);
    expect(data).toMatchObject({ programmeId: 5, learningCentreId: 1, targetSemesterId: 2, summary: 'S', ai: { status: 'OK', model: 'm' } });
    expect(data.ranking.subjects.length).toBeGreaterThan(0);
    for (const s of data.ranking.subjects) expect(data.notes[s.subjectCode]).toMatchObject({ ai: false });
    expect(writer).toHaveBeenCalledTimes(1);
    for (const s of writer.mock.calls[0]![0].subjects) expect(s).not.toHaveProperty('subjectId');
  });

  it('advice carries the stored decision status', async () => {
    const data = await dataOf<OfferingAdvice>(await advise(withAdvice(fixture().deps, okWriter(), [{ subjectId: A, status: 'REMOVED' }])));
    expect(data.ranking.subjects.find((s) => s.subjectId === A)!.status).toBe('REMOVED');
  });

  it('writer failure still returns advice', async () => {
    const response = await advise(withAdvice(fixture().deps, vi.fn(async (): Promise<AdviceWriterResult> => ({ ok: false, reason: 'NO_CREDIT' }))));
    expect(response.status).toBe(200);
    const data = await dataOf<OfferingAdvice>(response);
    expect(data.ai).toEqual({ status: 'UNAVAILABLE', reason: 'NO_CREDIT' });
    expect(Object.values(data.notes).every((n) => !n.ai)).toBe(true);
  });

  it('no writer configured means NO_KEY', async () => {
    expect((await dataOf<OfferingAdvice>(await advise(withAdvice(fixture().deps)))).ai).toEqual({ status: 'UNAVAILABLE', reason: 'NO_KEY' });
  });

  it('advice for an unassigned scope is refused', async () => {
    const writer = okWriter();
    const response = await advise(withAdvice(fixture({ scopes: assignedTo([7, 1]) }).deps, writer));
    expect(response.status).toBe(403);
    expect((await errorOf(response)).code).toBe('SCOPE_NOT_ASSIGNED');
    expect(writer).not.toHaveBeenCalled();
  });

  it('isolates advice and the live subject list from versions used only in another centre', async () => {
    const selected = selection();
    selected.students.push({ studentId: 4, studentName: 'Elsewhere', curriculumId: 20, eligible: true });
    const scopes = { ...testScopeProvider, studentLearningCentres: async (ids: number[]) => new Map(ids.map(id => [id,id === 4 ? 2 : 1])) };
    const { deps } = fixture({ selection: selected, scopes });
    const other: EngineCurriculum = { ...curriculum, curriculumId: 20, effectiveYear: 2026,
      subjects: [A,103,104].map(id => ({ ...engineSubject(id,'LEC' + id,'Elective E1'), curriculumId: 20,
        curriculumSubjectId: 2000 + id, prerequisiteLinks: id === A ? [] : [{
          prerequisiteId: id, curriculumSubjectId: 2000 + id, requiredCurriculumSubjectId: 2000 + A, requirementType: 'MANDATORY',
        }] })) };
    deps.runs.catalogueInputs = async () => ({ target: inputs.target, capacityRules, curricula: [curriculum,other] });
    const advice = await dataOf<RuleAdvice>(await advise(deps, { method: 'GET' }));
    expect(advice.subjects).toHaveLength(2);
    expect(advice.subjects.find(s => s.subjectId === A)?.facts).toMatchObject({ core: true, unlocks: 0 });
    const live = await dataOf<LiveForecast>(await call(deps, 'forecast-live' + QUERY));
    expect(live.subjects.map(s => s.subjectId)).toEqual([A,B]);
  });

  it('GET advice follows table exclusions even when an excluded subject has demand', async () => {
    const { deps } = fixture();
    const scoped: EngineCurriculum = {
      ...curriculum, subjects: [
        { ...engineSubject(A,'UKQT3001'), includeInOfferingForecast: false, exclusionReason: 'Excluded by admin' },
        engineSubject(B,'SECD3761'), engineSubject(103,'LEC103'),
      ],
      subjectSemesterRules: [{ ruleId: 1, curriculumSubjectId: 1000 + B, semesterType: 'SHORT' }],
    };
    deps.runs.catalogueInputs = async () => ({ target: inputs.target, capacityRules, curricula: [scoped] });
    const live = await dataOf<LiveForecast>(await call(deps,'forecast-live' + QUERY));
    expect(live.subjects.find(s => s.subjectId === A)).toMatchObject({ excluded: true, uncertainStudentCount: 1 });
    expect(live.subjects.find(s => s.subjectId === B)).toMatchObject({ semesterTypeExcluded: true });
    const advice = await dataOf<RuleAdvice>(await advise(deps, { method: 'GET' }));
    expect(advice.subjects.map(s => s.subjectCode)).toEqual(['LEC103']);
    expect(Object.values(advice.counts).reduce((total,n) => total + n,0)).toBe(1);
    expect(JSON.stringify(advice)).not.toMatch(/UKQT3001|SECD3761/);
    scoped.subjects = scoped.subjects.slice(0,2);
    const empty = await dataOf<RuleAdvice>(await advise(deps, { method: 'GET' }));
    expect(empty).toMatchObject({ subjects: [], counts: { OFFER: 0, OFFER_EXCEPTION: 0, CHECK: 0, DO_NOT_OFFER: 0 } });
  });

  it('GET returns only numbered rules and aggregate facts, even with a legacy writer injected', async () => {
    const writer = okWriter();
    const response = await advise(withAdvice(fixture().deps, writer), { method: 'GET' });
    expect(response.status).toBe(200);
    const data = await dataOf<RuleAdvice>(response);
    expect(writer).not.toHaveBeenCalled();
    expect(data.subjects).toHaveLength(2);
    expect(data.targetType).toBe('NORMAL');
    expect(data.subjects[0]?.trace.map(t => t.id)).toContain('R16');
    expect(data).not.toHaveProperty('ai');
    expect(JSON.stringify(data)).not.toMatch(/studentName|externalReference|Student 1/);
    const denied = await advise(fixture({ scopes: assignedTo([7,1]) }).deps, { method: 'GET' });
    expect(denied.status).toBe(403);
    const empty = await advise(fixture({ selection: { students: [], records: [], otherProgrammeStudents: 0 } }).deps, { method: 'GET' });
    expect(await dataOf<RuleAdvice>(empty)).toMatchObject({ subjects: [], counts: { OFFER: 0, CHECK: 0, OFFER_EXCEPTION: 0, DO_NOT_OFFER: 0 } });
    expect((await advise(fixture().deps, { method: 'DELETE' })).status).toBe(405);
  });

  it('a scope without students gets an empty ranking and no AI call', async () => {
    const writer = okWriter();
    const data = await dataOf<OfferingAdvice>(await advise(withAdvice(fixture({ selection: { students: [], records: [], otherProgrammeStudents: 0 } }).deps, writer)));
    expect(data).toMatchObject({ summary: 'No students in this scope yet.', notes: {}, ai: { status: 'UNAVAILABLE', reason: 'NO_STUDENTS' } });
    expect(data.ranking.subjects).toEqual([]);
    expect(writer).not.toHaveBeenCalled();
  });
});

describe('Smart groups API', () => {
  const scope = { programmeId: 5, learningCentreId: 1, targetSemesterId: 2 };
  function setup() {
    const { deps } = fixture();
    const store = fakeDecisionsRepository(new Map(curriculum.subjects.map(s => [s.subjectId, { ...s, classType: 'LECTURE' as const }])));
    deps.decisions = store.repository;
    deps.runs.catalogueInputs = async () => ({ target: inputs.target, curricula: [curriculum],
      capacityRules: capacityRules.map(rule => ({ ...rule, minimumEnrollment: 1 })) });
    const post = (body: object, apply = false) => call(deps, 'offering-decisions/group-' + (apply ? 'apply' : 'preview'), {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ scope, pins: [], subjectIds: [A, B], ...body }),
    });
    return { post, store, deps };
  }
  const confirm = (p: GroupPreview) => ({ revision: p.revision,
    changes: p.changes.map(({ subjectId, group, expectedStatus }) => ({ subjectId, group, expectedStatus })) });
  it('returns one scoped read-only advice preview and accepts the identical reviewed batch', async () => {
    const { deps, store, post } = setup();
    const path = 'forecast-live/advice' + QUERY;
    const data = await dataOf<RuleAdvice>(await call(deps, path + '&includeGroups=1'));
    expect(deps.repository.liveStudents).toHaveBeenCalledTimes(1);
    expect(deps.repository.semesters).toHaveBeenCalledTimes(1);
    expect(data.groups?.changes).toHaveLength(2);
    expect(data.groups?.changes[0]?.explanation).toMatch(/recommended together for 1 student near graduation/);
    expect(data.groups?.recommendationClashes).toBe(0);
    expect(data.groups?.hasRecommendationData).toBe(true);
    expect(JSON.stringify(data)).not.toMatch(/studentId|PORTAL-|Student 1/);
    expect(store.audit).toHaveLength(0);
    const legacy = await dataOf<RuleAdvice>(await call(deps, path));
    expect(legacy.groups).toBeUndefined();
    expect(legacy.subjects).toEqual(data.subjects);
    expect((await call(deps, path + '&includeGroups=yes')).status).toBe(400);
    expect((await post(confirm(data.groups!), true)).status).toBe(200);
    expect(store.audit).toHaveLength(2);
    const after = await dataOf<RuleAdvice>(await call(deps, path + '&includeGroups=1'));
    expect(after.groups?.locked).toHaveLength(2);
    expect(after.groups?.changes).toHaveLength(0);
  });
  it('does not suppress pre-group combinations when a pin creates a clash', async () => {
    const { post } = setup();
    const data = await dataOf<GroupPreview>(await post({ pins: [A, B].map(subjectId => ({ subjectId, group: 1 })) }));
    expect(data.recommendationClashes).toBe(1);
    expect(data.changes[0]?.explanation).toMatch(/pinned Group 1.*recommended together.*share this group/);
  });
  it('keeps exceptions opt-in and refuses a read-only semester preview', async () => {
    const { deps, post } = setup();
    deps.runs.catalogueInputs = async () => ({ target: inputs.target, curricula: [curriculum], capacityRules });
    const path = 'forecast-live/advice' + QUERY + '&includeGroups=1';
    const data = await dataOf<RuleAdvice>(await call(deps, path));
    expect(data.groups?.choices.some(c => c.decision === 'OFFER_EXCEPTION')).toBe(true);
    expect(data.groups?.changes).toEqual([]);
    expect((await post({})).status).toBe(200);
    deps.repository.semesters = async () => semesters.map(s => ({ ...s, selectionOpensAt: '2025-01-01', selectionClosesAt: '2025-02-01' }));
    expect((await call(deps, path)).status).toBe(409);
    expect((await call(deps, 'forecast-live/advice' + QUERY)).status).toBe(200);
  });
  it('previews without writes or student information, rejects tampering and commits only once', async () => {
    const { post, store, deps } = setup();
    const response = await post({});
    expect(response.status).toBe(200);
    expect(response.headers.get('cache-control')).toContain('no-store');
    const p = await dataOf<GroupPreview>(response);
    expect(p.changes).toHaveLength(2);
    expect(JSON.stringify(p)).not.toMatch(/PORTAL-|Student 1|studentId/);
    expect(deps.repository.liveStudents).toHaveBeenCalledTimes(1);
    expect(store.audit).toHaveLength(0);
    const tampered = confirm(p);
    tampered.changes[0]!.group = 6;
    expect((await post(tampered, true)).status).toBe(409);
    expect((await post(confirm(p), true)).status).toBe(200);
    expect((await post(confirm(p), true)).status).toBe(409);
    expect(store.audit).toHaveLength(2);
    expect((await post({})).status).toBe(409);
  });
  it('locks registrations and rejects out-of-scope or invalid drafts', async () => {
    const { post, store } = setup();
    const p = await dataOf<GroupPreview>(await post({}));
    store.seedPicks(scope, A, [{ studentId: 7, studentName: 'Private', matricNo: null }]);
    expect((await post(confirm(p), true)).status).toBe(409);
    expect(store.audit).toHaveLength(0);
    expect((await post({ subjectIds: [A, A] })).status).toBe(400);
    expect((await post({ pins: [{ subjectId: 123, group: 1 }] })).status).toBe(400);
    expect((await post({ scope: { ...scope, learningCentreId: 907 } })).status).toBe(403);
    expect((await post({ scope: { ...scope, targetSemesterId: 1 } })).status).toBe(409);
  });
  it('allows an admin acting in the selected scope only and records the actual actor', async () => {
    const { deps, store } = setup();
    deps.auth.verify = async () => ({ clerkUserId: 'user_admin', sessionId: 's', primaryEmail: { address: 'admin@gmail.com', verified: true } });
    deps.auth.access.find = async id => ({ clerkUserId: id, appRole: 'SYSTEM_ADMIN', roles: ['SYSTEM_ADMIN'], accessStatus: 'ACTIVE' });
    const send = (centre: number, extra?: object) => call(deps, 'offering-decisions/group-' + (extra ? 'apply' : 'preview'), {
      method: 'POST', headers: { 'Content-Type': 'application/json', 'X-View-As': 'COORDINATOR;programme=5;centre=' + centre },
      body: JSON.stringify({ scope, subjectIds: [A], pins: [], ...extra }),
    });
    expect((await send(2)).status).toBe(403);
    const result = await send(1);
    expect(result.status).toBe(200);
    expect((await send(1, confirm(await dataOf<GroupPreview>(result)))).status).toBe(200);
    expect(store.audit[0]?.recordedBy).toBe('user_admin');
  });
  it('counts excluded locked groups without using them as eligibility evidence', async () => {
    const { post, store, deps } = setup();
    await store.repository.decide({ scope, subjectId: A, status: 'APPROVED', group: 1, expectedGroup: null,
      expectedStatus: 'PENDING', actor: 'user_coord', maxSubjects: 3, importBatchId: null });
    const before = await dataOf<GroupPreview>(await post({ subjectIds: [B] }));
    expect(before.hasOverlapData).toBe(true);
    deps.runs.catalogueInputs = async () => ({ target: inputs.target, capacityRules: capacityRules.map(r => ({ ...r, minimumEnrollment: 1 })),
      curricula: [{ ...curriculum, subjects: curriculum.subjects.map(s => ({ ...s, includeInOfferingForecast: s.subjectId !== A })) }] });
    const after = await dataOf<GroupPreview>(await post({ subjectIds: [B] }));
    expect(after.locked[0]?.reason).toContain('No forecast evidence');
    expect(after.rows.find(r => r.subjectId === A)?.effectiveGroup).toBe(1);
    expect(after.hasOverlapData).toBe(false);
  });
  it('builds one preview for 36 subjects and 500 students with a single cohort and catalogue read', async () => {
    const { post, deps } = setup();
    const subjects = Array.from({ length: 36 }, (_, i) => engineSubject(101 + i, 'DEMO' + i));
    const students = Array.from({ length: 500 }, (_, i) => ({ studentId: i + 1, studentName: 'Demo ' + i, curriculumId: 10, eligible: true }));
    deps.repository.liveStudents = vi.fn(async () => ({ students, otherProgrammeStudents: 0, records: students.map(s => ({
      studentId: s.studentId, subjectId: 101 + (s.studentId % 36), status: 'COMPLETED' as const, semesterId: 1, recognizedCredits: 3,
    })) }));
    deps.runs.catalogueInputs = vi.fn(async () => ({ target: inputs.target, capacityRules, curricula: [{ ...curriculum, subjects }] }));
    const preview = await dataOf<GroupPreview>(await post({ subjectIds: subjects.map(s => s.subjectId) }));
    expect(preview.changes).toHaveLength(36);
    expect(preview.partialRecommendations).toBe(true);
    expect(preview.hasRecommendationData).toBe(false);
    expect(preview.hasOverlapData).toBe(true);
    expect(deps.repository.liveStudents).toHaveBeenCalledTimes(1);
    expect(deps.runs.catalogueInputs).toHaveBeenCalledTimes(1);
  });
  it('ranks repeated histories for 500 students with eight subjects remaining in a 36-subject curriculum', async () => {
    const { post, deps } = setup();
    const subjects = Array.from({ length: 36 }, (_, i) => ({ ...engineSubject(101 + i, 'DEMO' + i), isCompulsory: true }));
    const students = Array.from({ length: 500 }, (_, i) => ({ studentId: i + 1, studentName: 'Sample ' + i, curriculumId: 10, eligible: true }));
    deps.repository.liveStudents = vi.fn(async () => ({ students, otherProgrammeStudents: 0, records: students.flatMap(s =>
      Array.from({ length: 28 }, (_, i) => ({ studentId: s.studentId, subjectId: 101 + (i + s.studentId % 20) % 36,
        status: 'COMPLETED' as const, semesterId: 1, recognizedCredits: 3 }))) }));
    const target = { ...inputs.target, maxSubjects: 3, maxCredits: 12 };
    deps.runs.catalogueInputs = vi.fn(async () => ({ target, capacityRules,
      curricula: [{ ...curriculum, totalCreditsRequired: 108, subjects }] }));
    const preview = await dataOf<GroupPreview>(await post({ subjectIds: subjects.filter((_, i) => i < 19 || i >= 28).map(s => s.subjectId) }));
    expect(preview.hasRecommendationData).toBe(true);
    expect(preview.partialRecommendations).toBe(false);
    expect(preview.changes.some(c => c.explanation.includes('near graduation'))).toBe(true);
    expect(deps.repository.liveStudents).toHaveBeenCalledTimes(1);
    expect(deps.runs.catalogueInputs).toHaveBeenCalledTimes(1);
  });
  it('counts distinct supported pairs only within the same curriculum and workload', () => {
    const second = { ...curriculum, curriculumId: 20, subjects: [A, 103].map(id =>
      ({ ...engineSubject(id, String(id)), curriculumId: 20 })) };
    const students = [10, 20, 10].map((curriculumId, i) => ({ externalReference: String(i), studentName: null, curriculumId,
      cohortStatus: 'ACTIVE', historyCompleteness: i === 2 ? 'UNKNOWN' as const : 'COMPLETE' as const, records: [] }));
    const input = { ...inputs, scope, curricula: [{ ...curriculum, subjects: [...curriculum.subjects, curriculum.subjects[0]!] }, second],
      snapshot: { students, rejectedRowsByStudent: {} } };
    const ids = new Set([A, B, 103]);
    expect(sharedEligibility(input, ids, 3, 6)).toEqual(new Map([[A, new Map([[B, 1], [103, 1]])]]));
    expect(sharedEligibility(input, ids, 3, 5).size).toBe(0);
    expect(sharedEligibility(input, ids, 1, 12).size).toBe(0);
  });
  it('excludes no-class subjects, respects the close time and does not allow moving valid groups', async () => {
    const { post, deps } = setup();
    deps.runs.catalogueInputs = async () => ({ target: inputs.target, capacityRules, curricula: [{ ...curriculum,
      subjects: curriculum.subjects.map(s => ({ ...s, hasScheduledClass: false })) }] });
    expect((await post({})).status).toBe(409);
    deps.repository.semesters = async () => semesters.map(s => ({ ...s, selectionOpensAt: '2025-01-01', selectionClosesAt: '2025-02-01' }));
    expect((await post({ subjectIds: [] })).status).toBe(409);
  });
});
