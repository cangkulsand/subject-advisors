import { describe, expect, it, vi } from 'vitest';
import type { ScopeProvider } from './scope-provider';
import { assignedTo, testScopeProvider } from './scope-provider.test-support';
import type { OfferingDecisionAuditEntry, OfferingDecisionSet, DecideOfferingResult, DecisionPickers, SubjectRequestList } from '../../../../../packages/shared/src/forecasting/offering-decisions';
import type { StudentPicksList } from '../../../../../packages/shared/src/forecasting/student-picks';
import type { ForecastingDependencies, ForecastingRepository, ImportBatchRow, ProgrammeCatalogue } from './contracts';
import { handleForecastingRequest } from './routes';
import { fakeDecisionsRepository } from './decisions-testing';

const COORDINATOR = 'user_coord';
const BASE = 'https://test.invalid/api/coordinator/';
const scope = { programmeId: 5, learningCentreId: 1, targetSemesterId: 2 };
const QUERY = 'programmeId=5&learningCentreId=1&targetSemesterId=2';
const A = 101; const B = 102; const C = 103; const X = 104; const P = 105;

const subject = (subjectId: number, subjectCode: string, includeInOfferingForecast = true, subjectCategory: string | null = 'Core', hasScheduledClass = true) => ({
  curriculumSubjectId: 1000 + subjectId, subjectId, subjectCode, subjectName: 'Subject ' + subjectCode, creditHours: 3, classType: 'LECTURE' as const, subjectCategory, includeInOfferingForecast, hasScheduledClass,
});
const subjects = [subject(A, 'LEC101', true, 'Core'), subject(B, 'LAB102', true, 'Elective E1'), subject(C, 'NOT103', true, 'Core'), subject(X, 'FYP104', false, 'Core')];
const noClassSubject = subject(P, 'SECJ3032', true, 'Core', false);
const makeCatalogue = (list: typeof subjects) => ({ programmeId: 5, curricula: [{ curriculumId: 10, curriculumVersion: '2024-DEMO', effectiveYear: 2024, subjects: list }], prerequisites: [] } as unknown as ProgrammeCatalogue);
const catalogue = makeCatalogue(subjects);
const baseSemesters = [
  { semesterId: 1, academicYear: '2026/2027', semesterNumber: 1 as const, maxSubjects: 3, maxCredits: 10 },
  { semesterId: 2, academicYear: '2026/2027', semesterNumber: 2 as const, maxSubjects: 3, maxCredits: 10 },
  { semesterId: 3, academicYear: '2026/2027', semesterNumber: 3 as const, maxSubjects: 3, maxCredits: 10 },
];
const batch = (importBatchId: number, overrides: Partial<ImportBatchRow> = {}): ImportBatchRow => ({
  importBatchId, ...scope, status: 'ACCEPTED', sourceDate: '2026-10-30', sourceLabel: 'Registry export', providedBy: COORDINATOR, sourceFingerprint: 'f'.repeat(64),
  acceptedAt: '2026-11-01T09:00:00.000Z', acceptedBy: COORDINATOR, summary: {} as never, removedAt: null, ...overrides,
});

function fixture(options: { window?: { selectionOpensAt: string | null; selectionClosesAt: string | null }; scopes?: ScopeProvider; portalContacts?: ForecastingDependencies['portalContacts']; includeNoClass?: boolean } = {}) {
  const batches = [batch(1), batch(2, { status: 'VALIDATED' }), batch(3, { learningCentreId: 2 }), batch(4, { removedAt: '2026-11-20T04:00:00.000Z' })];
  const semesters = baseSemesters.map((semester) => semester.semesterId === 2 && options.window ? { ...semester, ...options.window } : semester);
  const list = options.includeNoClass ? [...subjects, noClassSubject] : subjects;
  const activeCatalogue = options.includeNoClass ? makeCatalogue(list) : catalogue;
  const fake = fakeDecisionsRepository(new Map(list.map((s) => [s.subjectId, { subjectCode: s.subjectCode, subjectName: s.subjectName, creditHours: s.creditHours, classType: s.classType, subjectCategory: s.subjectCategory }])));
  const deps: ForecastingDependencies = {
    auth: {
      verify: vi.fn(async () => ({ clerkUserId: COORDINATOR, sessionId: 'session_test', primaryEmail: { address: 'coord@utm.my', verified: true } })),
      access: { find: vi.fn(async (id: string) => ({ clerkUserId: id, appRole: 'COORDINATOR' as const, roles: ['COORDINATOR' as const], accessStatus: 'ACTIVE' as const })), initializeStudent: vi.fn() },
    },
    repository: {
      semesters: vi.fn(async () => semesters), catalogue: vi.fn(async () => activeCatalogue), getBatch: vi.fn(async (id: number) => batches.find((entry) => entry.importBatchId === id) ?? null),
    } as unknown as ForecastingRepository,
    runs: {} as ForecastingDependencies['runs'],
    decisions: fake.repository,
    scopes: options.scopes ?? testScopeProvider,
    ...(options.portalContacts ? { portalContacts: options.portalContacts } : {}),
    now: () => new Date('2026-11-01T12:00:00.000Z'),
  };
  return { deps, fake };
}
type Deps = ForecastingDependencies;

const call = (deps: Deps, path: string, init?: RequestInit) => handleForecastingRequest(new Request(BASE + path, init), deps) as Promise<Response>;
const get = (deps: Deps, path: string) => call(deps, path);
const post = (deps: Deps, body: unknown, headers: Record<string, string> = {}) =>
  call(deps, 'offering-decisions', { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(body) });
const readData = async <T>(response: Response) => (await response.json() as { data: T }).data;
const errorCode = async (response: Response) => (await response.json() as { error: { code: string } }).error.code;
const decide = (deps: Deps, subjectId: number, status: string, expectedStatus: string, overrides: Record<string, unknown> = {}) =>
  post(deps, {
    scope, subjectId, status, expectedStatus,
    group: status === 'APPROVED' ? 1 : null,
    expectedGroup: expectedStatus === 'APPROVED' ? 1 : null,
    importBatchId: 1,
    ...overrides,
  });
const readSet = async (deps: Deps) => readData<OfferingDecisionSet>(await get(deps, 'offering-decisions?' + QUERY));

describe('offering decisions', () => {
  it('GET returns an empty set in PLANNING with editable true for the next semester', async () => {
    const { deps } = fixture();
    const response = await get(deps, 'offering-decisions?' + QUERY);
    expect(response.status).toBe(200);
    expect(response.headers.get('cache-control')).toBe('no-store');
    expect(await readData<OfferingDecisionSet>(response)).toMatchObject({
      scope, phase: 'PLANNING', editable: true, decisions: [], pickCounts: [], asOf: '2026-11-01T12:00:00.000Z',
      semester: { semesterId: 2, selectionOpensAt: null, selectionClosesAt: null },
    });
  });

  it('POST approve writes a decision and an audit row; same status and group again is a no-op', async () => {
    const { deps, fake } = fixture();
    const approved = await decide(deps, A, 'APPROVED', 'PENDING', { group: 2 });
    expect(approved.status).toBe(200);
    expect(await readData<DecideOfferingResult>(approved)).toEqual({
      subjectId: A, beforeStatus: 'PENDING', afterStatus: 'APPROVED', beforeGroup: null, afterGroup: 2, affectedPicks: 0, clashingStudents: 0, phase: 'PLANNING',
    });
    expect((await readSet(deps)).decisions).toMatchObject([{ subjectId: A, subjectCode: 'LEC101', status: 'APPROVED', group: 2, subjectCategory: 'Core', decidedBy: COORDINATOR }]);
    const audit = await readData<{ items: OfferingDecisionAuditEntry[] }>(await get(deps, 'offering-decisions/audit?' + QUERY));
    expect(audit.items).toMatchObject([{ subjectCode: 'LEC101', beforeStatus: 'PENDING', afterStatus: 'APPROVED', beforeGroup: null, afterGroup: 2, importBatchId: 1, recordedBy: COORDINATOR, affectedPicks: 0 }]);

    const again = await decide(deps, A, 'APPROVED', 'APPROVED', { group: 2, expectedGroup: 2 });
    expect(again.status).toBe(200);
    expect(await readData<DecideOfferingResult>(again)).toMatchObject({ beforeStatus: 'APPROVED', afterStatus: 'APPROVED', beforeGroup: 2, afterGroup: 2, affectedPicks: 0, clashingStudents: 0 });
    expect(fake.audit).toHaveLength(1);
  });

  it('POST with a stale expectedStatus is 409 DECISION_STALE', async () => {
    const { deps, fake } = fixture();
    await decide(deps, A, 'APPROVED', 'PENDING');
    const stale = await decide(deps, A, 'REMOVED', 'PENDING');
    expect(stale.status).toBe(409);
    expect(await errorCode(stale)).toBe('DECISION_STALE');
    expect(fake.audit).toHaveLength(1);
    expect((await readSet(deps)).decisions[0]!.status).toBe('APPROVED');
  });

  it('POST PENDING (add back) deletes the row and audits REMOVED -> PENDING', async () => {
    const { deps, fake } = fixture();
    await decide(deps, B, 'REMOVED', 'PENDING');
    expect((await readSet(deps)).decisions).toMatchObject([{ subjectId: B, status: 'REMOVED' }]);
    expect((await decide(deps, B, 'PENDING', 'REMOVED')).status).toBe(200);
    expect((await readSet(deps)).decisions).toEqual([]);
    expect(fake.audit.map((entry) => [entry.beforeStatus, entry.afterStatus])).toEqual([['PENDING', 'REMOVED'], ['REMOVED', 'PENDING']]);
  });

  it('POST rejects an unknown subject', async () => {
    const { deps, fake } = fixture();
    const unknown = await decide(deps, 999, 'APPROVED', 'PENDING');
    expect(unknown.status).toBe(422);
    expect(await errorCode(unknown)).toBe('DECISION_SUBJECT_NOT_FOUND');
    expect(fake.audit).toEqual([]);
  });

  it('an excluded subject cannot be approved but an earlier approval can be removed', async () => {
    const { deps, fake } = fixture();
    await fake.repository.decide({ scope, subjectId: X, expectedStatus: 'PENDING', status: 'APPROVED', group: 'NONE', expectedGroup: null, maxSubjects: 3, actor: COORDINATOR, importBatchId: null });
    const approve = await decide(deps, X, 'APPROVED', 'PENDING', { group: 'NONE' });
    expect(approve.status).toBe(422);
    expect(await errorCode(approve)).toBe('SUBJECT_EXCLUDED');
    const removed = await decide(deps, X, 'REMOVED', 'APPROVED', { expectedGroup: 'NONE' });
    expect(removed.status).toBe(200);
    expect(await readData<DecideOfferingResult>(removed)).toMatchObject({ beforeStatus: 'APPROVED', afterStatus: 'REMOVED', beforeGroup: 'NONE', afterGroup: null });
    expect((await decide(deps, X, 'PENDING', 'REMOVED')).status).toBe(200);
  });

  it('POST rejects a snapshot that is not an accepted import of the scope', async () => {
    const { deps } = fixture();
    for (const importBatchId of [2, 3, 4, 404]) { // 4 is a removed snapshot (S3-P004-026)
      const response = await decide(deps, A, 'APPROVED', 'PENDING', { importBatchId });
      expect(response.status).toBe(404);
      expect(await errorCode(response)).toBe('IMPORT_NOT_FOUND');
    }
    expect((await decide(deps, A, 'APPROVED', 'PENDING', { importBatchId: null })).status).toBe(200);
  });

  it('POST rejects malformed bodies', async () => {
    const { deps, fake } = fixture();
    const bodies = [
      { scope, subjectId: A, status: 'APPROVED', expectedStatus: 'PENDING' },
      { scope, subjectId: A, status: 'APPROVED', expectedStatus: 'PENDING', importBatchId: 1 }, // missing group
      { scope, subjectId: A, status: 'APPROVED', expectedStatus: 'PENDING', group: null, importBatchId: 1 }, // null group on APPROVED
      { scope, subjectId: A, status: 'APPROVED', expectedStatus: 'PENDING', group: 4, importBatchId: 1 }, // group > maxSubjects (3)
      { scope, subjectId: A, status: 'REMOVED', expectedStatus: 'PENDING', group: 1, importBatchId: 1 }, // group on REMOVED
      { scope, subjectId: A, status: 'DONE', expectedStatus: 'PENDING', importBatchId: 1 },
      { scope, subjectId: 'A', status: 'APPROVED', expectedStatus: 'PENDING', group: 1, importBatchId: 1 },
      { scope, subjectId: A, status: 'APPROVED', expectedStatus: 'PENDING', group: 1, importBatchId: 1, reason: 'x' },
      { scope: { ...scope, extra: 1 }, subjectId: A, status: 'APPROVED', expectedStatus: 'PENDING', group: 1, importBatchId: 1 },
    ];
    for (const body of bodies) expect((await post(deps, body)).status).toBe(400);
    expect((await post(deps, { scope, subjectId: A, status: 'APPROVED', expectedStatus: 'PENDING', group: 1, importBatchId: 1 }, { 'Idempotency-Key': '' })).status).toBe(400);
    expect(fake.audit).toEqual([]);
  });

  it('past semester is read-only', async () => {
    const { deps, fake } = fixture();
    const past = { ...scope, targetSemesterId: 1 };
    const set = await readData<OfferingDecisionSet>(await get(deps, 'offering-decisions?programmeId=5&learningCentreId=1&targetSemesterId=1'));
    expect(set.editable).toBe(false);
    const response = await post(deps, { scope: past, subjectId: A, status: 'APPROVED', expectedStatus: 'PENDING', importBatchId: null });
    expect(response.status).toBe(409);
    expect(await errorCode(response)).toBe('SEMESTER_READ_ONLY');
    expect(fake.audit).toEqual([]);
    // A semester after the next one is not plannable yet either, and an unknown semester is not found.
    const later = await post(deps, { scope: { ...scope, targetSemesterId: 3 }, subjectId: A, status: 'APPROVED', expectedStatus: 'PENDING', importBatchId: null });
    expect(await errorCode(later)).toBe('SEMESTER_READ_ONLY');
    const missing = await get(deps, 'offering-decisions?programmeId=5&learningCentreId=1&targetSemesterId=99');
    expect(missing.status).toBe(404);
  });

  it('closed selection locks decisions', async () => {
    const { deps, fake } = fixture({ window: { selectionOpensAt: '2026-10-01T00:00:00.000Z', selectionClosesAt: '2026-10-31T00:00:00.000Z' } });
    const set = await readSet(deps);
    expect(set).toMatchObject({ phase: 'CLOSED', editable: false });
    const response = await decide(deps, A, 'APPROVED', 'PENDING');
    expect(response.status).toBe(409);
    expect(await errorCode(response)).toBe('SELECTION_CLOSED');
    expect(fake.audit).toEqual([]);
  });

  it('open selection stays editable and reports the phase', async () => {
    const { deps } = fixture({ window: { selectionOpensAt: '2026-10-01T00:00:00.000Z', selectionClosesAt: null } });
    expect(await readSet(deps)).toMatchObject({ phase: 'OPEN', editable: true });
    expect(await readData<DecideOfferingResult>(await decide(deps, A, 'APPROVED', 'PENDING'))).toMatchObject({ phase: 'OPEN' });
  });

  it('audit is paged newest first', async () => {
    const { deps } = fixture();
    await decide(deps, A, 'APPROVED', 'PENDING');
    await decide(deps, B, 'REMOVED', 'PENDING');
    await decide(deps, C, 'APPROVED', 'PENDING');
    const first = await readData<{ items: OfferingDecisionAuditEntry[]; nextCursor?: string }>(await get(deps, 'offering-decisions/audit?' + QUERY + '&limit=2'));
    expect(first.items.map((entry) => entry.subjectId)).toEqual([C, B]);
    expect(first.nextCursor).toBeTruthy();
    const second = await readData<{ items: OfferingDecisionAuditEntry[]; nextCursor?: string }>(await get(deps, 'offering-decisions/audit?' + QUERY + '&limit=2&cursor=' + first.nextCursor));
    expect(second.items.map((entry) => entry.subjectId)).toEqual([A]);
    expect(second.nextCursor).toBeUndefined();
  });

  it('unassigned scope is 403 on every route', async () => {
    const { deps, fake } = fixture({ scopes: assignedTo([5, 2]) });
    for (const path of ['offering-decisions?' + QUERY, 'offering-decisions/audit?' + QUERY]) {
      const response = await get(deps, path);
      expect(response.status).toBe(403);
      expect(await errorCode(response)).toBe('SCOPE_NOT_ASSIGNED');
    }
    const posted = await decide(deps, A, 'APPROVED', 'PENDING');
    expect(posted.status).toBe(403);
    expect(await errorCode(posted)).toBe('SCOPE_NOT_ASSIGNED');
    expect(fake.audit).toEqual([]);
  });

  it('only coordinators may call it and unsupported methods are 405', async () => {
    const { deps } = fixture();
    deps.auth.access.find = vi.fn(async (id: string) => ({ clerkUserId: id, appRole: 'STUDENT' as const, roles: ['STUDENT' as const], accessStatus: 'ACTIVE' as const }));
    expect((await get(deps, 'offering-decisions?' + QUERY)).status).toBe(403);
    const coordinator = fixture().deps;
    expect((await call(coordinator, 'offering-decisions', { method: 'DELETE' })).status).toBe(405);
    expect((await call(coordinator, 'offering-decisions/audit', { method: 'POST' })).status).toBe(405);
  });
});

describe('offering picks', () => {
  const students = [
    { studentId: 7, studentName: 'Siti Aminah', matricNo: 'A22EC0007' },
    { studentId: 3, studentName: 'Ali Hassan', matricNo: null },
    { studentId: 9, studentName: 'Ali Hassan', matricNo: 'A22EC0009' },
  ];
  const openWindow = { selectionOpensAt: '2026-10-01T00:00:00.000Z', selectionClosesAt: null };
  const pickersPath = (subjectId: number, query = QUERY) => `offering-decisions/${subjectId}/pickers?${query}`;

  it('GET set includes pick counts per subject', async () => {
    const { deps, fake } = fixture({ window: openWindow });
    await decide(deps, A, 'APPROVED', 'PENDING');
    fake.seedPicks(scope, A, students.slice(0, 2));
    expect((await readSet(deps)).pickCounts).toEqual([{ subjectId: A, pickCount: 2 }]);
  });

  it('pickers lists names and matric numbers sorted by name then id, no-store', async () => {
    const { deps, fake } = fixture({
      window: openWindow,
      portalContacts: async () => ({ emailsAvailable: true, contacts: new Map([[3, { matricNo: 'A22EC0003', email: 'ali@graduate.utm.my' }]]) }),
    });
    await decide(deps, A, 'APPROVED', 'PENDING');
    fake.seedPicks(scope, A, students);
    const response = await get(deps, pickersPath(A));
    expect(response.status).toBe(200);
    expect(response.headers.get('cache-control')).toBe('no-store');
    const data = await readData<DecisionPickers>(response);
    expect(data).toMatchObject({ scope, subjectId: A, subjectCode: 'LEC101', subjectName: 'Subject LEC101', pickCount: 3, emailsAvailable: true });
    expect(data.pickers).toEqual([
      { studentId: 3, studentName: 'Ali Hassan', matricNo: 'A22EC0003', email: 'ali@graduate.utm.my', clash: false },
      { studentId: 9, studentName: 'Ali Hassan', matricNo: 'A22EC0009', email: null, clash: false },
      { studentId: 7, studentName: 'Siti Aminah', matricNo: 'A22EC0007', email: null, clash: false },
    ]);
  });

  it('pickers keeps working when the email lookup fails', async () => {
    const { deps, fake } = fixture({ window: openWindow, portalContacts: async () => { throw new Error('Identity provider down'); } });
    await decide(deps, A, 'APPROVED', 'PENDING');
    fake.seedPicks(scope, A, students.slice(0, 1));
    const data = await readData<DecisionPickers>(await get(deps, pickersPath(A)));
    expect(data).toMatchObject({ emailsAvailable: false, pickCount: 1, pickers: [{ studentId: 7, matricNo: 'A22EC0007', email: null }] });
  });

  it('pickers of a subject without a decision is 404 OFFERING_DECISION_NOT_FOUND', async () => {
    const { deps } = fixture({ window: openWindow });
    const response = await get(deps, pickersPath(A));
    expect(response.status).toBe(404);
    expect(await errorCode(response)).toBe('OFFERING_DECISION_NOT_FOUND');
  });

  it('pickers is coordinator-scoped, GET only and rejects bad parameters', async () => {
    const { deps } = fixture({ scopes: assignedTo([5, 2]) });
    const forbidden = await get(deps, pickersPath(A));
    expect(forbidden.status).toBe(403);
    expect(await errorCode(forbidden)).toBe('SCOPE_NOT_ASSIGNED');
    const open = fixture().deps;
    expect((await call(open, pickersPath(A), { method: 'POST' })).status).toBe(405);
    expect((await get(open, pickersPath(A, QUERY + '&extra=1'))).status).toBe(400);
    expect((await get(open, pickersPath(A, 'programmeId=5&learningCentreId=1'))).status).toBe(400);
  });

  it('removing an approved subject while open withdraws its picks and reports how many', async () => {
    const { deps, fake } = fixture({ window: openWindow });
    await decide(deps, A, 'APPROVED', 'PENDING');
    fake.seedPicks(scope, A, students);
    fake.seedPicks(scope, B, students.slice(0, 1));
    const removed = await decide(deps, A, 'REMOVED', 'APPROVED');
    expect(removed.status).toBe(200);
    expect(await readData<DecideOfferingResult>(removed)).toMatchObject({ beforeStatus: 'APPROVED', afterStatus: 'REMOVED', affectedPicks: 3, phase: 'OPEN' });
    // Only subject A's picks went; B (another subject) keeps its pick.
    expect((await readSet(deps)).pickCounts).toEqual([{ subjectId: B, pickCount: 1 }]);
    expect(fake.withdrawals.map((w) => [w.studentId, w.subjectId, w.auditId]).sort()).toEqual([[3, A, 2], [7, A, 2], [9, A, 2]]);
    const audit = await readData<{ items: OfferingDecisionAuditEntry[] }>(await get(deps, 'offering-decisions/audit?' + QUERY));
    expect(audit.items[0]).toMatchObject({ subjectId: A, beforeStatus: 'APPROVED', afterStatus: 'REMOVED', affectedPicks: 3 });
  });

  it('moving an approved subject back to pending also withdraws its picks', async () => {
    const { deps, fake } = fixture({ window: openWindow });
    await decide(deps, A, 'APPROVED', 'PENDING');
    fake.seedPicks(scope, A, students.slice(0, 2));
    expect(await readData<DecideOfferingResult>(await decide(deps, A, 'PENDING', 'APPROVED'))).toMatchObject({ affectedPicks: 2 });
    expect(fake.withdrawals).toHaveLength(2);
  });

  it('removing a subject nobody picked reports zero and writes no withdrawal', async () => {
    const { deps, fake } = fixture({ window: openWindow });
    await decide(deps, A, 'APPROVED', 'PENDING');
    expect(await readData<DecideOfferingResult>(await decide(deps, A, 'REMOVED', 'APPROVED'))).toMatchObject({ affectedPicks: 0 });
    expect(fake.withdrawals).toEqual([]);
  });

  it('a stale removal withdraws nothing', async () => {
    const { deps, fake } = fixture({ window: openWindow });
    await decide(deps, A, 'REMOVED', 'PENDING');
    fake.seedPicks(scope, A, students);
    expect((await decide(deps, A, 'REMOVED', 'APPROVED')).status).toBe(409);
    expect(fake.withdrawals).toEqual([]);
    expect((await readSet(deps)).pickCounts).toEqual([{ subjectId: A, pickCount: 3 }]);
  });

  it('after a Normal current semester with a Short one next, only the next Normal semester can be planned (S3-P004-031)', async () => {
    const { deps, fake } = fixture({ scopes: { ...testScopeProvider, currentSemesterId: vi.fn(async () => 2) } });
    deps.repository.semesters = vi.fn(async () => [{ semesterId: 1, academicYear: '2026/2027', semesterNumber: 1 as const, semesterType: 'NORMAL' as const }, { semesterId: 2, academicYear: '2026/2027', semesterNumber: 2 as const, semesterType: 'NORMAL' as const }, { semesterId: 3, academicYear: '2026/2027', semesterNumber: 3 as const, semesterType: 'SHORT' as const }, { semesterId: 4, academicYear: '2027/2028', semesterNumber: 1 as const, semesterType: 'NORMAL' as const }]);
    const shortSet = await readData<OfferingDecisionSet>(await get(deps, 'offering-decisions?programmeId=5&learningCentreId=1&targetSemesterId=3'));
    expect(shortSet.editable).toBe(false);
    const shortWrite = await post(deps, { scope: { ...scope, targetSemesterId: 3 }, subjectId: A, status: 'APPROVED', expectedStatus: 'PENDING', importBatchId: null });
    expect(await errorCode(shortWrite)).toBe('SEMESTER_READ_ONLY');
    expect(fake.audit).toEqual([]);
    const normalSet = await readData<OfferingDecisionSet>(await get(deps, 'offering-decisions?programmeId=5&learningCentreId=1&targetSemesterId=4'));
    expect(normalSet.editable).toBe(true);
  });
});

describe('student picks (S4-P004-015)', () => {
  const path = (query = QUERY) => `offering-decisions/students?${query}`;
  const roster = [
    { studentId: 7, studentName: 'Siti Aminah', matricNo: 'A22EC0007' },
    { studentId: 3, studentName: 'Ali Hassan', matricNo: null },
    { studentId: 9, studentName: 'Bala Kumar', matricNo: 'A22EC0009' },
  ];

  it('lists every student in the scope with their picks, including students with none, no-store', async () => {
    const { deps, fake } = fixture({ portalContacts: async () => ({ emailsAvailable: true, contacts: new Map([[3, { matricNo: 'A22EC0003', email: 'ali@graduate.utm.my' }]]) }) });
    fake.seedRoster(scope, roster, { maxSubjects: 7, maxCredits: 20 });
    fake.seedPicks(scope, A, [roster[0]!, roster[1]!]);
    fake.seedPicks(scope, B, [roster[0]!]);
    const response = await get(deps, path());
    expect(response.status).toBe(200);
    expect(response.headers.get('cache-control')).toBe('no-store');
    const data = await readData<StudentPicksList>(response);
    expect(data).toMatchObject({ scope, limits: { maxSubjects: 7, maxCredits: 20 }, emailsAvailable: true, semester: { semesterId: 2 } });
    expect(data.students.map((student) => [student.studentName, student.matricNo, student.email, student.picks.map((pick) => pick.subjectCode)])).toEqual([
      ['Ali Hassan', 'A22EC0003', 'ali@graduate.utm.my', ['LEC101']],
      ['Bala Kumar', 'A22EC0009', null, []],
      ['Siti Aminah', 'A22EC0007', null, ['LAB102', 'LEC101']],
    ]);
    expect(data.students[0]!.picks[0]).toEqual({ subjectId: A, subjectCode: 'LEC101', subjectName: 'Subject LEC101', creditHours: 3, group: null });
  });

  it('keeps working when the email lookup fails', async () => {
    const { deps, fake } = fixture({ portalContacts: async () => { throw new Error('Identity provider down'); } });
    fake.seedRoster(scope, roster.slice(0, 1), null);
    const data = await readData<StudentPicksList>(await get(deps, path()));
    expect(data).toMatchObject({ emailsAvailable: false, limits: null, students: [{ studentId: 7, email: null, picks: [] }] });
  });

  it('is coordinator-scoped, GET only and rejects bad parameters', async () => {
    const forbidden = await get(fixture({ scopes: assignedTo([5, 2]) }).deps, path());
    expect(forbidden.status).toBe(403);
    expect(await errorCode(forbidden)).toBe('SCOPE_NOT_ASSIGNED');
    const open = fixture().deps;
    expect((await call(open, path(), { method: 'POST' })).status).toBe(405);
    expect((await get(open, path(QUERY + '&extra=1'))).status).toBe(400);
    expect((await get(open, path('programmeId=5&learningCentreId=1'))).status).toBe(400);
  });
});

describe('subject requests (S4-P004-004, FR-H18)', () => {
  const openWindow = { selectionOpensAt: '2026-10-01T00:00:00.000Z', selectionClosesAt: null };
  const closedWindow = { selectionOpensAt: '2026-10-01T00:00:00.000Z', selectionClosesAt: '2026-10-20T00:00:00.000Z' };
  const requestsPath = (subjectId: number, query = QUERY) => `offering-decisions/${subjectId}/requests?${query}`;
  const replyPath = (subjectId: number, query = '') => `offering-decisions/${subjectId}/request-reply${query ? '?' + query : ''}`;
  const putReply = (deps: Deps, subjectId: number, body: unknown) =>
    call(deps, replyPath(subjectId), { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
  const seed = (fake: ReturnType<typeof fixture>['fake']) => {
    fake.seedRequests(scope, A, [
      { requestId: 1, studentId: 7, studentName: 'Siti Aminah', matricNo: 'A22EC0007', reason: 'INTEREST', notes: null, createdAt: '2026-10-02T00:00:00.000Z' },
      { requestId: 2, studentId: 3, studentName: 'Ali Hassan', matricNo: null, reason: 'GRADUATION', notes: 'Final semester', createdAt: '2026-10-05T00:00:00.000Z' },
      { requestId: 3, studentId: 9, studentName: 'Chong Wei', matricNo: 'A22EC0009', reason: 'REPEATING', notes: null, createdAt: '2026-10-03T00:00:00.000Z' },
    ]);
    fake.seedRequests(scope, C, [{ requestId: 4, studentId: 7, studentName: 'Siti Aminah', matricNo: 'A22EC0007', reason: 'TIMETABLE', notes: null, createdAt: '2026-10-02T00:00:00.000Z' }]);
    fake.seedRequests({ ...scope, learningCentreId: 9 }, A, [{ requestId: 5, studentId: 8, studentName: 'Other Centre', matricNo: null, reason: 'INTEREST', notes: null, createdAt: '2026-10-02T00:00:00.000Z' }]);
  };

  it('GET set includes request counts for the scope only, with subject details', async () => {
    const { deps, fake } = fixture({ window: openWindow }); seed(fake);
    expect((await readSet(deps)).requestCounts).toEqual([
      { subjectId: A, subjectCode: 'LEC101', subjectName: 'Subject LEC101', creditHours: 3, classType: 'LECTURE', subjectCategory: 'Core', requestCount: 3 },
      { subjectId: C, subjectCode: 'NOT103', subjectName: 'Subject NOT103', creditHours: 3, classType: 'LECTURE', subjectCategory: 'Core', requestCount: 1 },
    ]);
  });

  const dashboardPath = 'offering-decisions/requests?' + QUERY;
  it('loads one no-store dashboard with scoped, ordered requesters and replies without per-subject reads', async () => {
    const { deps, fake } = fixture({ window: openWindow }); seed(fake);
    await deps.decisions.setReply(scope, C, 'No lecturer', COORDINATOR);
    const dashboard = vi.spyOn(deps.decisions, 'requestDashboard');
    const single = vi.spyOn(deps.decisions, 'requests');
    const response = await get(deps, dashboardPath);
    expect(response.status).toBe(200);
    expect(response.headers.get('cache-control')).toBe('no-store');
    const data = await readData<import('../../../../../packages/shared/src/forecasting/offering-decisions').SubjectRequestDashboard>(response);
    expect(data).toMatchObject({ scope, editable: true, phase: 'OPEN' });
    expect(data.subjects.map(s => s.requests.map(r => r.requestId))).toEqual([[2, 3, 1], [4]]);
    expect(data.subjects[1]).toMatchObject({ subjectId: C, decision: 'PENDING', reply: { remark: 'No lecturer' } });
    expect(dashboard).toHaveBeenCalledExactlyOnceWith(scope);
    expect(single).not.toHaveBeenCalled();
    expect(deps.repository.catalogue).not.toHaveBeenCalled();
  });
  it('returns an empty read-only dashboard after closing', async () => {
    const { deps } = fixture({ window: closedWindow });
    expect(await readData(await get(deps, dashboardPath))).toMatchObject({ scope, phase: 'CLOSED', editable: false, subjects: [] });
  });
  it('rejects unassigned, Short, malformed and non-GET dashboard requests before reading student information', async () => {
    const { deps } = fixture();
    const dashboard = vi.spyOn(deps.decisions, 'requestDashboard');
    expect((await get(deps, dashboardPath.replace('learningCentreId=1', 'learningCentreId=9'))).status).toBe(403);
    expect((await get(deps, dashboardPath.replace('targetSemesterId=2', 'targetSemesterId=3'))).status).toBe(400);
    expect((await get(deps, dashboardPath + '&studentId=4')).status).toBe(400);
    expect((await call(deps, dashboardPath, { method: 'POST' })).status).toBe(405);
    expect(dashboard).not.toHaveBeenCalled();
  });

  it('lists requests by priority with the reply, no-store, even without a decision', async () => {
    const { deps, fake } = fixture({ window: openWindow }); seed(fake);
    const response = await get(deps, requestsPath(A));
    expect(response.status).toBe(200);
    expect(response.headers.get('cache-control')).toBe('no-store');
    const data = await readData<SubjectRequestList>(response);
    expect(data).toMatchObject({ scope, subjectId: A, subjectCode: 'LEC101', subjectName: 'Subject LEC101', reply: null });
    expect(data.requests.map((request) => request.requestId)).toEqual([2, 3, 1]);
    expect(data.requests[0]).toEqual({ requestId: 2, studentId: 3, studentName: 'Ali Hassan', matricNo: null, reason: 'GRADUATION', notes: 'Final semester', createdAt: '2026-10-05T00:00:00.000Z' });
  });

  it('PUT declines with a trimmed remark, PUT again edits it, DELETE undoes it', async () => {
    const { deps, fake } = fixture({ window: openWindow }); seed(fake);
    const put = await putReply(deps, A, { scope, remark: '  No lecturer this semester  ' });
    expect(put.status).toBe(200);
    expect((await readData<SubjectRequestList>(await get(deps, requestsPath(A)))).reply).toMatchObject({ remark: 'No lecturer this semester', repliedBy: COORDINATOR });
    await putReply(deps, A, { scope, remark: 'Next year' });
    expect((await readData<SubjectRequestList>(await get(deps, requestsPath(A)))).reply).toMatchObject({ remark: 'Next year' });
    expect((await call(deps, replyPath(A, QUERY), { method: 'DELETE' })).status).toBe(200);
    expect((await readData<SubjectRequestList>(await get(deps, requestsPath(A)))).reply).toBeNull();
  });

  it('refuses a blank or too long remark and an unknown subject', async () => {
    const { deps } = fixture({ window: openWindow });
    expect((await putReply(deps, A, { scope, remark: '   ' })).status).toBe(400);
    expect((await putReply(deps, A, { scope, remark: 'a'.repeat(301) })).status).toBe(400);
    expect((await putReply(deps, A, { scope, remark: 'ok', extra: 1 })).status).toBe(400);
    expect((await putReply(deps, A, { scope, remark: 'a'.repeat(300) })).status).toBe(200);
    const unknown = await putReply(deps, 999, { scope, remark: 'ok' });
    expect(unknown.status).toBe(422);
    expect(await errorCode(unknown)).toBe('DECISION_SUBJECT_NOT_FOUND');
  });

  it('refuses to decline an approved subject, whose requests are already accepted (review)', async () => {
    const { deps, fake } = fixture({ window: openWindow }); seed(fake);
    await decide(deps, A, 'APPROVED', 'PENDING');
    const put = await putReply(deps, A, { scope, remark: 'No lecturer' });
    expect(put.status).toBe(409);
    expect(await errorCode(put)).toBe('REQUEST_SUBJECT_APPROVED');
    expect(fake.replies.size).toBe(0);
  });

  it('locks the reply once selection has closed, but still lists', async () => {
    const { deps, fake } = fixture({ window: closedWindow }); seed(fake);
    const put = await putReply(deps, A, { scope, remark: 'Too late' });
    expect(put.status).toBe(409);
    expect(await errorCode(put)).toBe('SELECTION_CLOSED');
    expect((await call(deps, replyPath(A, QUERY), { method: 'DELETE' })).status).toBe(409);
    expect((await get(deps, requestsPath(A))).status).toBe(200);
  });

  it('is scope-checked on every route and allows only the documented methods', async () => {
    const { deps } = fixture({ window: openWindow, scopes: assignedTo([5, 2]) });
    for (const response of [await get(deps, requestsPath(A)), await putReply(deps, A, { scope, remark: 'x' }), await call(deps, replyPath(A, QUERY), { method: 'DELETE' })]) {
      expect(response.status).toBe(403);
      expect(await errorCode(response)).toBe('SCOPE_NOT_ASSIGNED');
    }
    const { deps: open } = fixture({ window: openWindow });
    expect((await call(open, requestsPath(A), { method: 'POST' })).status).toBe(405);
    expect((await call(open, replyPath(A), { method: 'GET' })).status).toBe(405);
    expect((await get(open, requestsPath(A, QUERY + '&extra=1'))).status).toBe(400);
  });
});

describe('offering groups, move impact, clash flags and stale moves (S4-P004-027)', () => {
  const openWindow = { selectionOpensAt: '2026-10-01T00:00:00.000Z', selectionClosesAt: null };
  const roster = [
    { studentId: 7, studentName: 'Siti Aminah', matricNo: 'A22EC0007' },
    { studentId: 3, studentName: 'Ali Hassan', matricNo: 'A22EC0003' },
  ];

  it('moves an approved subject between groups keeping picks intact, audits the move, and reports clashing students', async () => {
    const { deps, fake } = fixture({ window: openWindow });
    fake.seedRoster(scope, roster, { maxSubjects: 3, maxCredits: 10 });
    expect((await decide(deps, A, 'APPROVED', 'PENDING', { group: 1 })).status).toBe(200);
    expect((await decide(deps, B, 'APPROVED', 'PENDING', { group: 2 })).status).toBe(200);
    const rejected = await decide(deps, C, 'APPROVED', 'PENDING', { group: 'NONE' });
    expect(rejected.status).toBe(400);
    expect(await errorCode(rejected)).toBe('INVALID_REQUEST');
    expect(fake.audit).toHaveLength(2);
    fake.seedPicks(scope, A, [roster[0]!]);
    fake.seedPicks(scope, B, [roster[0]!, roster[1]!]);

    // Dry-run move impact for moving B -> Group 1: 2 picked B, 1 (Siti) also picked A in Group 1.
    const impact = await get(deps, `offering-decisions/${B}/move-impact?${QUERY}&group=1`);
    expect(impact.status).toBe(200);
    expect(impact.headers.get('cache-control')).toBe('no-store');
    expect(await readData(impact)).toEqual({ scope, subjectId: B, subjectCode: 'LAB102', group: 1, pickedCount: 2, clashingStudents: 1 });

    // A scheduled subject cannot bypass clashes by moving out of the timetable.
    const noneImpact = await get(deps, `offering-decisions/${B}/move-impact?${QUERY}&group=NONE`);
    expect(noneImpact.status).toBe(400);
    expect(await errorCode(noneImpact)).toBe('INVALID_REQUEST');
    const invalidMove = await decide(deps, B, 'APPROVED', 'APPROVED', { expectedGroup: 2, group: 'NONE' });
    expect(invalidMove.status).toBe(400);
    expect(fake.audit).toHaveLength(2);

    // Execute the move B: Group 2 -> Group 1. Picks stay intact; Siti now has a clash.
    const moved = await decide(deps, B, 'APPROVED', 'APPROVED', { expectedGroup: 2, group: 1 });
    expect(moved.status).toBe(200);
    expect(await readData<DecideOfferingResult>(moved)).toMatchObject({
      subjectId: B, beforeStatus: 'APPROVED', afterStatus: 'APPROVED', beforeGroup: 2, afterGroup: 1, affectedPicks: 0, clashingStudents: 1,
    });
    expect(fake.withdrawals).toEqual([]);
    expect((await readSet(deps)).pickCounts).toEqual([{ subjectId: A, pickCount: 1 }, { subjectId: B, pickCount: 2 }]);

    // Pickers & Student Registrations expose group and clash flags.
    const bPickers = await readData<DecisionPickers>(await get(deps, `offering-decisions/${B}/pickers?${QUERY}`));
    expect(bPickers.pickers).toEqual([
      { studentId: 3, studentName: 'Ali Hassan', matricNo: 'A22EC0003', email: null, clash: false },
      { studentId: 7, studentName: 'Siti Aminah', matricNo: 'A22EC0007', email: null, clash: true },
    ]);
    const studentList = await readData<StudentPicksList>(await get(deps, `offering-decisions/students?${QUERY}`));
    expect(studentList.students.find((s) => s.studentId === 7)!.picks.map((p) => [p.subjectCode, p.group])).toEqual([['LAB102', 1], ['LEC101', 1]]);

    // Stale concurrent move returns 409 DECISION_STALE.
    const staleMove = await decide(deps, B, 'APPROVED', 'APPROVED', { expectedGroup: 2, group: 3 });
    expect(staleMove.status).toBe(409);
    expect(await errorCode(staleMove)).toBe('DECISION_STALE');
  });

  it('re-groups a subject whose stored group exceeds a lowered maxSubjects from expectedGroup null', async () => {
    const { deps, fake } = fixture({ window: openWindow });
    // Simulate a legacy row stored with group 4 before maxSubjects was lowered to 3.
    fake.decisions.set('5:1:2|' + A, {
      subjectId: A, subjectCode: 'LEC101', subjectName: 'Subject LEC101', creditHours: 3, classType: 'LECTURE', subjectCategory: 'Core',
      status: 'APPROVED', group: 4, decidedBy: COORDINATOR, decidedAt: '2026-11-01T10:00:00.000Z',
    });
    const regrouped = await decide(deps, A, 'APPROVED', 'APPROVED', { expectedGroup: null, group: 2 });
    expect(regrouped.status).toBe(200);
    expect(await readData<DecideOfferingResult>(regrouped)).toMatchObject({ beforeGroup: null, afterGroup: 2 });
  });

  it('move-impact enforces scope, GET only, and valid group query parameter', async () => {
    const forbidden = await get(fixture({ scopes: assignedTo([5, 2]) }).deps, `offering-decisions/${A}/move-impact?${QUERY}&group=1`);
    expect(forbidden.status).toBe(403);
    const { deps } = fixture({ window: openWindow });
    expect((await call(deps, `offering-decisions/${A}/move-impact?${QUERY}&group=1`, { method: 'POST' })).status).toBe(405);
    expect((await get(deps, `offering-decisions/${A}/move-impact?${QUERY}&group=4`)).status).toBe(400);
    expect((await get(deps, `offering-decisions/${A}/move-impact?${QUERY}&group=0`)).status).toBe(400);
  });
});

describe('no-class subject group lock (S4-P004-028)', () => {
  it('rejects Short-only decisions and moves but accepts a shared subject with a Normal version', async () => {
    const { deps, fake } = fixture();
    const onlyShort = { ...subjects[0]!, outsideNormalScope: true };
    vi.mocked(deps.repository.catalogue).mockResolvedValue(makeCatalogue([onlyShort]));
    expect((await decide(deps, A, 'APPROVED', 'PENDING')).status).toBe(400);
    expect((await get(deps, `offering-decisions/${A}/move-impact?${QUERY}&group=2`)).status).toBe(400);
    expect(fake.audit).toEqual([]);
    vi.mocked(deps.repository.catalogue).mockResolvedValue(makeCatalogue([onlyShort, subjects[0]!]));
    expect((await decide(deps, A, 'APPROVED', 'PENDING')).status).toBe(200);
  });

  it('rejects all manual decisions for automatically managed subjects', async () => {
    const { deps, fake } = fixture({ includeNoClass: true });
    for (const group of [1, 2, 3]) {
      const rejected = await decide(deps, P, 'APPROVED', 'PENDING', { group });
      expect(rejected.status).toBe(400);
      expect(await errorCode(rejected)).toBe('INVALID_REQUEST');
    }
    expect(fake.audit).toEqual([]);

    expect((await decide(deps, P, 'APPROVED', 'PENDING', { group: 'NONE' })).status).toBe(400);
    expect((await decide(deps, P, 'REMOVED', 'APPROVED', { expectedGroup: 'NONE' })).status).toBe(400);
    expect((await decide(deps, P, 'PENDING', 'REMOVED')).status).toBe(400);
    expect(fake.audit).toEqual([]);
  });

  it('preserves legacy conflicts for review and rejects manual moves', async () => {
    const { deps, fake } = fixture({ includeNoClass: true });
    fake.decisions.set('5:1:2|' + P, {
      subjectId: P, subjectCode: 'SECJ3032', subjectName: 'Subject SECJ3032', creditHours: 3, classType: 'LECTURE', subjectCategory: 'Core',
      hasScheduledClass: false, status: 'APPROVED', group: 1, decidedBy: COORDINATOR, decidedAt: '2026-11-01T10:00:00.000Z',
    });
    const blocked = await decide(deps, P, 'APPROVED', 'APPROVED', { expectedGroup: 1, group: 2 });
    expect(blocked.status).toBe(400);
    expect(await errorCode(blocked)).toBe('INVALID_REQUEST');

    const blockedImpact = await get(deps, `offering-decisions/${P}/move-impact?${QUERY}&group=2`);
    expect(blockedImpact.status).toBe(400);
    expect(await errorCode(blockedImpact)).toBe('INVALID_REQUEST');

    const noClassImpact = await get(deps, `offering-decisions/${P}/move-impact?${QUERY}&group=NONE`);
    expect(noClassImpact.status).toBe(400);

    const fixed = await decide(deps, P, 'APPROVED', 'APPROVED', { expectedGroup: 1, group: 'NONE' });
    expect(fixed.status).toBe(400);
    expect(fake.audit).toEqual([]);
  });
});
