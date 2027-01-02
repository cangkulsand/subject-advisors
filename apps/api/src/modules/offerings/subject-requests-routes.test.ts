import { describe, expect, it, vi } from 'vitest';
import type { AccessAssignment, VerifiedIdentity } from '../auth/contracts';
import type { OfferingDependencies, StudentOfferingContext } from './contracts';
import type { StoredSubjectRequest, SubjectRequestsRepository } from './subject-requests-repository';
import { handleOfferingRequest } from './routes';
import type { SubjectRequestsPageData, StudentSubjectRequest } from '../../../../../packages/shared/src/offerings/subject-requests';

const BASE = 'https://test.invalid/api/subject-requests';
type Curriculum = NonNullable<StudentOfferingContext['curriculumSubjects']>[number];
const subject = (id: number, code: string, extra: Partial<Curriculum> = {}): Curriculum => ({
  curriculumSubjectId: String(id), subjectId: String(100 + id), code, name: 'Name ' + code, creditHours: 3,
  prerequisites: { status: 'available', items: [] }, includeInOfferingForecast: true, ...extra,
});
const curriculum = [
  subject(1, 'SECA1013'), subject(2, 'SECB1013'), subject(3, 'SECC1013'), subject(4, 'SECD1013'),
  subject(5, 'SECE1013', { includeInOfferingForecast: false }),
];
const stored = (extra: Partial<StoredSubjectRequest> = {}): StoredSubjectRequest => ({
  requestId: '9', subjectId: '102', code: 'SECB1013', name: 'Name SECB1013', semesterId: '204', reason: 'GRADUATION', notes: null,
  createdAt: '2026-12-02T00:00:00.000Z', decision: 'PENDING', remark: null, ...extra,
});

function fixture(options: { status?: 'OPEN' | 'CLOSED' | 'NOT_OPEN'; centre?: string | null; rows?: StoredSubjectRequest[] } = {}) {
  const identity: VerifiedIdentity = { clerkUserId: 'fictional_a', sessionId: 'fictional_session', primaryEmail: { address: 'fictional@graduate.utm.my', verified: true } };
  const assignment: AccessAssignment = { clerkUserId: identity.clerkUserId, appRole: 'STUDENT', roles: ['STUDENT'], accessStatus: 'ACTIVE' };
  const status = options.status ?? 'OPEN', centre = options.centre === undefined ? '601' : options.centre;
  const context: StudentOfferingContext = {
    studentId: '301', programmeId: '501', learningCentreId: centre, withdrawnSubjects: [],
    curriculum: { curriculumId: '401', name: 'Fictional v1', programmeName: 'Fictional programme' },
    subjects: [], semesters: [{ semesterId: '204', academicYear: '2027/2028', semesterNo: 1 }],
    window: { status: centre === null ? 'NO_LEARNING_CENTRE' : status, targetSemesterId: '204', selectionOpensAt: '2026-12-01T00:00:00.000Z', selectionClosesAt: null, learningCentreName: centre ? 'Kuala Lumpur' : null },
    history: { status: 'available', records: [{ subjectId: '104', status: 'COMPLETED', recognizedCredits: 3 }] },
    curriculumSubjects: curriculum, approvedSubjectIds: ['103'],
  };
  let rows = [...(options.rows ?? [])];
  const requests: SubjectRequestsRepository = {
    forStudent: vi.fn(async () => rows.map(row => ({ ...row }))),
    otherCounts: vi.fn(async () => new Map([['101', 2]])),
    create: vi.fn(async (row) => {
      if (rows.some(r => r.subjectId === row.subjectId)) return 'DUPLICATE' as const;
      const created = { requestId: '10', createdAt: '2026-12-03T00:00:00.000Z' };
      rows.push(stored({ ...created, subjectId: row.subjectId, reason: row.reason, notes: row.notes }));
      return created;
    }),
    remove: vi.fn(async (_studentId, requestId) => { const before = rows.length; rows = rows.filter(r => r.requestId !== requestId); return rows.length < before; }),
  };
  const deps: OfferingDependencies = {
    auth: {
      verify: vi.fn(async () => identity),
      access: { find: vi.fn(async () => assignment), initializeStudent: vi.fn(async () => assignment) },
      profiles: { stateFor: vi.fn(async () => 'COMPLETE' as const) },
    },
    contextFor: vi.fn(async () => context),
    repository: { read: vi.fn(), replace: vi.fn() },
    requests,
  };
  const call = async (path = '', init: RequestInit = {}) => (await handleOfferingRequest(new Request(BASE + path, init), deps))!;
  const post = (body: unknown) => call('', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  return { deps, requests, call, post };
}
const data = async <T>(response: Response) => (await response.json() as { data: T }).data;
const code = async (response: Response) => (await response.json() as { error: { code: string } }).error.code;

describe('student subject requests (S4-P004-005, FR-C7)', () => {
  it('GET lists requestable subjects with counts and the student\'s requests with statuses, for the coordinator\'s semester', async () => {
    const f = fixture({ rows: [stored(), stored({ requestId: '8', subjectId: '103', code: 'SECC1013', decision: 'APPROVED' }), stored({ requestId: '7', subjectId: '101', code: 'SECA1013', decision: 'REMOVED', remark: 'No lecturer' })] });
    const response = await f.call();
    expect(response.status).toBe(200);
    expect(response.headers.get('cache-control')).toBe('no-store');
    const page = await data<SubjectRequestsPageData>(response);
    expect(f.deps.contextFor).toHaveBeenCalledWith('fictional_a', { includePrerequisites: true, target: 'coordinator' });
    expect(page.semester).toEqual({ semesterId: '204', academicYear: '2027/2028', semesterNo: 1 });
    // SECA1013 and SECB1013 are already requested, SECC1013 approved, SECD1013 taken, SECE1013 not offerable.
    expect(page.requestable).toEqual([]);
    expect(page.curriculumSubjects?.map(s => [s.subjectId, s.academicStatus, s.offeringStatus, s.alreadyRequested])).toEqual([
      ['101','NOT_TAKEN','NOT_OFFERED',true], ['102','NOT_TAKEN','NOT_OFFERED',true],
      ['103','NOT_TAKEN','OFFERED',true], ['104','PASSED','NOT_OFFERED',false], ['105','NOT_TAKEN','OUT_OF_SCOPE',false],
    ]);
    expect(JSON.stringify(page.curriculumSubjects)).not.toMatch(/studentId|matricNo|otherRequests|remark|notes/);
    expect(page.requests.map(r => [r.code, r.status, r.remark])).toEqual([['SECB1013', 'WAITING', null], ['SECC1013', 'ACCEPTED', null], ['SECA1013', 'DECLINED', 'No lecturer']]);
    expect(f.requests.forStudent).toHaveBeenCalledWith('301', '204');
  });

  it('GET counts other students for requestable subjects', async () => {
    const f = fixture();
    const page = await data<SubjectRequestsPageData>(await f.call());
    expect(page.requestable.map(s => [s.code, s.otherRequests])).toEqual([['SECA1013', 2], ['SECB1013', 0]]);
    expect(f.requests.otherCounts).toHaveBeenCalledWith({ programmeId: '501', learningCentreId: '601', semesterId: '204' }, '301');
  });

  it('GET before opening or without a learning centre lists nothing requestable and still answers 200', async () => {
    for (const f of [fixture({ status: 'NOT_OPEN' }), fixture({ centre: null })]) {
      const response = await f.call();
      expect(response.status).toBe(200);
      expect((await data<SubjectRequestsPageData>(response)).requestable).toEqual([]);
    }
  });

  it('GET after closing shows waiting requests as Not offered', async () => {
    const page = await data<SubjectRequestsPageData>(await fixture({ status: 'CLOSED', rows: [stored()] }).call());
    expect(page.requests[0]!.status).toBe('NOT_OFFERED');
  });

  it('POST creates a waiting request', async () => {
    const f = fixture();
    const response = await f.post({ subjectId: '101', reason: 'GRADUATION', notes: ' evenings ' });
    expect(response.status).toBe(201);
    expect(await data<StudentSubjectRequest>(response)).toEqual({ requestId: '10', subjectId: '101', code: 'SECA1013', name: 'Name SECA1013', semesterId: '204',
      reason: 'GRADUATION', notes: 'evenings', createdAt: '2026-12-03T00:00:00.000Z', status: 'WAITING', remark: null });
    expect(f.requests.create).toHaveBeenCalledWith({ studentId: '301', programmeId: '501', learningCentreId: '601', semesterId: '204', subjectId: '101', reason: 'GRADUATION', notes: 'evenings' });
  });

  it('POST refuses approved, taken, not offerable and unknown subjects, and invalid bodies', async () => {
    const f = fixture();
    for (const subjectId of ['103', '104', '105', '999']) {
      const response = await f.post({ subjectId, reason: 'INTEREST' });
      expect(response.status, subjectId).toBe(400);
      expect(await code(response)).toBe('SUBJECT_NOT_REQUESTABLE');
    }
    const bad = await f.post({ subjectId: '101', reason: 'OTHER' });
    expect(bad.status).toBe(400);
    expect(await code(bad)).toBe('INVALID_REQUEST');
    expect(f.requests.create).not.toHaveBeenCalled();
  });

  it('POST twice gives one request and 409 ALREADY_REQUESTED, also when the database catches the duplicate', async () => {
    const f = fixture();
    expect((await f.post({ subjectId: '101', reason: 'INTEREST' })).status).toBe(201);
    const again = await f.post({ subjectId: '101', reason: 'INTEREST' });
    expect(again.status).toBe(409);
    expect(await code(again)).toBe('ALREADY_REQUESTED');
    const race = fixture();
    vi.mocked(race.requests.create).mockResolvedValueOnce('DUPLICATE');
    const raced = await race.post({ subjectId: '101', reason: 'INTEREST' });
    expect(raced.status).toBe(409);
    expect(await code(raced)).toBe('ALREADY_REQUESTED');
  });

  it('POST outside the open window is refused', async () => {
    const closed = await fixture({ status: 'CLOSED' }).post({ subjectId: '101', reason: 'INTEREST' });
    expect(closed.status).toBe(409); expect(await code(closed)).toBe('PICKS_CLOSED');
    for (const f of [fixture({ status: 'NOT_OPEN' }), fixture({ centre: null })]) {
      const response = await f.post({ subjectId: '101', reason: 'INTEREST' });
      expect(response.status).toBe(409); expect(await code(response)).toBe('PICKS_NOT_OPEN');
    }
  });

  it('DELETE withdraws only the student\'s own waiting request while open', async () => {
    const f = fixture({ rows: [stored(), stored({ requestId: '8', subjectId: '103', decision: 'APPROVED' }), stored({ requestId: '7', subjectId: '101', remark: 'No' })] });
    expect((await f.call('/9', { method: 'DELETE' })).status).toBe(200);
    expect(f.requests.remove).toHaveBeenCalledWith('301', '9');
    for (const id of ['8', '7']) {
      const response = await f.call('/' + id, { method: 'DELETE' });
      expect(response.status, id).toBe(409); expect(await code(response)).toBe('REQUEST_NOT_WAITING');
    }
    const missing = await f.call('/42', { method: 'DELETE' });
    expect(missing.status).toBe(404); expect(await code(missing)).toBe('REQUEST_NOT_FOUND');
    const closed = fixture({ status: 'CLOSED', rows: [stored()] });
    expect((await closed.call('/9', { method: 'DELETE' })).status).toBe(409);
    expect(f.requests.remove).toHaveBeenCalledTimes(1);
  });

  it('allows only the documented methods and no query', async () => {
    const f = fixture();
    expect((await f.call('', { method: 'PUT' })).status).toBe(405);
    expect((await f.call('/9', { method: 'GET' })).status).toBe(405);
    expect((await f.call('?x=1')).status).toBe(400);
  });

  it('never returns another student\'s identity and hides failures', async () => {
    const f = fixture({ rows: [stored()] });
    const text = await (await f.call()).text();
    expect(text).not.toContain('fictional_a');
    vi.mocked(f.requests.forStudent).mockRejectedValueOnce(new Error('db down: secret detail'));
    const failed = await f.call();
    expect(failed.status).toBe(503);
    expect(await failed.text()).not.toContain('secret');
  });
});
