import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { CoordinatorApiError, createCoordinatorClient } from './client';
import { keepAccountSession } from '../auth/account-cache';

type Fetch = (url: string, init?: RequestInit) => Promise<Response>;
beforeEach(() => keepAccountSession({ userId: 'user_coordinator_fixture', sessionId: 'session_fixture' }));
afterEach(() => { keepAccountSession(null); vi.unstubAllGlobals(); vi.useRealTimers(); });

const scope = { programmeId: 5, learningCentreId: 1, targetSemesterId: 2 };
const counts = { studentRows: 3, uniqueStudents: 2, validAttempts: 3, rejectedRows: 1, partialStudents: 0, unknownHistoryStudents: 0 };
const report = { validationId: '6f1c9d2e-0000-4000-8000-000000000001', validationRevision: 'sha256:abc', status: 'CORRECTION_REQUIRED', counts, issues: [], completenessChanges: [], subsetAcknowledgementRequired: true, acceptedSnapshot: null };
const accepted = { importBatchId: 9, ...scope, sourceDate: '2026-10-30', sourceLabel: 'Cohort', acceptedAt: '2026-11-01T00:00:00Z', sourceFingerprint: 'f', counts, snapshotStatus: 'ACCEPTED_IMMUTABLE', validationReport: { ...report, status: 'VALID' } };
const summary = { subjects: 1, excludedSubjects: 0, notOfferedInSemesterTypeSubjects: 0, configurationRequiredSubjects: 0, totalSupportedDemand: 1, totalUncertain: 0, totalSections: 1, pendingSections: 1, sectionsBelowMinimum: 0, sectionsBelowOptimal: 1, pendingSubjects: 1, subjectsBelowMinimum: 0 };
const detail = { forecastRunId: 3, importBatchId: 9, versionNumber: 1, status: 'DRAFT', revision: 'fr3.DRAFT.0', subjects: [], summary, ...scope };
const receipt = { resourceId: 3, ...scope, acceptedAt: '2026-11-01T00:00:00Z', revision: 'fr3.UNDER_REVIEW.1' };
const reply = (data: unknown, init: ResponseInit = {}) => new Response(JSON.stringify({ data }), { ...init, headers: { 'Content-Type': 'application/json', ...init.headers } });
const client = () => createCoordinatorClient(async () => 'TEST_ONLY');
const headersOf = (fetcher: ReturnType<typeof vi.fn>) => (fetcher.mock.calls.at(-1)![1] as RequestInit).headers as Record<string, string>;

it('reads with a live bearer token, no-store, no credentials and encoded scope query', async () => {
  const fetcher = vi.fn<Fetch>(async () => reply({ items: [] })); vi.stubGlobal('fetch', fetcher);
  await client().listImports(scope, { limit: 20, cursor: 'abc' });
  expect(fetcher).toHaveBeenCalledWith('/api/coordinator/forecast-imports?programmeId=5&learningCentreId=1&targetSemesterId=2&limit=20&cursor=abc',
    expect.objectContaining({ method: 'GET', credentials: 'omit', cache: 'no-store', headers: { Authorization: 'Bearer TEST_ONLY' } }));
});

it('loads the forecast context for a programme', async () => {
  const fetcher = vi.fn<Fetch>(async () => reply({ programmes: [], learningCentres: [], targetSemesters: [], curricula: [], subjects: [] })); vi.stubGlobal('fetch', fetcher);
  await client().context(5);
  expect(fetcher.mock.calls[0]![0]).toBe('/api/coordinator/forecast-context?programmeId=5');
});

it('downloads the template as text and takes the file name from Content-Disposition', async () => {
  vi.stubGlobal('fetch', vi.fn(async () => new Response('a,b\n', { headers: { 'Content-Type': 'text/csv', 'Content-Disposition': 'attachment; filename="uc20-import-template.csv"' } })));
  expect(await client().template()).toEqual({ filename: 'uc20-import-template.csv', text: 'a,b\n' });
});

it('asks for the coordinator template with the format query', async () => {
  const fetcher = vi.fn<Fetch>(async () => new Response('courseCode\n', { headers: { 'Content-Type': 'text/csv', 'Content-Disposition': 'attachment; filename="uc20-import-template-coordinator.csv"' } })); vi.stubGlobal('fetch', fetcher);
  expect(await client().template('coordinator')).toEqual({ filename: 'uc20-import-template-coordinator.csv', text: 'courseCode\n' });
  expect(fetcher.mock.calls[0]![0]).toBe('/api/coordinator/forecast-import-template?format=coordinator');
});

it('uploads multipart without a JSON content type and returns accepted/replayed imports', async () => {
  const fetcher = vi.fn<Fetch>(async () => reply(accepted, { status: 201 })); vi.stubGlobal('fetch', fetcher);
  const input = { ...scope, sourceDate: '2026-10-30', sourceLabel: 'Cohort', file: new File(['x'], 'cohort.csv', { type: 'text/csv' }) };
  expect(await client().uploadImport(input)).toMatchObject({ kind: 'ACCEPTED', replay: false });
  const init = fetcher.mock.calls[0]![1] as RequestInit;
  expect(init.body).toBeInstanceOf(FormData);
  expect((init.body as FormData).get('sourceLabel')).toBe('Cohort');
  expect(headersOf(fetcher)).toEqual({ Authorization: 'Bearer TEST_ONLY', 'Idempotency-Key': expect.any(String) });
  fetcher.mockResolvedValueOnce(reply(accepted, { status: 200 }));
  expect(await client().uploadImport(input)).toMatchObject({ kind: 'ACCEPTED', replay: true });
});

it('maps a 422 correction report to an outcome with the ETag as revision', async () => {
  const body = { error: { code: 'IMPORT_CORRECTION_REQUIRED', message: 'Correct', report } };
  vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify(body), { status: 422, headers: { 'Content-Type': 'application/json', ETag: '"sha256:etag"' } })));
  const outcome = await client().uploadImport({ ...scope, sourceDate: '2026-10-30', sourceLabel: 'Cohort', file: new File(['x'], 'c.csv') });
  expect(outcome).toMatchObject({ kind: 'CORRECTION_REQUIRED', revision: 'sha256:etag' });
});

it('maps a rejected file to an outcome and other upload failures to errors', async () => {
  const rejected = { error: { code: 'IMPORT_FILE_REJECTED', message: 'No', report: { ...report, status: 'FILE_REJECTED', subsetAcknowledgementRequired: false } } };
  const fetcher = vi.fn<Fetch>(async () => new Response(JSON.stringify(rejected), { status: 422, headers: { 'Content-Type': 'application/json' } })); vi.stubGlobal('fetch', fetcher);
  const input = { ...scope, sourceDate: '2026-10-30', sourceLabel: 'Cohort', file: new File(['x'], 'c.csv') };
  expect(await client().uploadImport(input)).toMatchObject({ kind: 'FILE_REJECTED' });
  fetcher.mockResolvedValueOnce(new Response(JSON.stringify({ error: { code: 'TARGET_SEMESTER_NOT_ALLOWED', message: 'Wrong semester.' } }), { status: 422, headers: { 'Content-Type': 'application/json' } }));
  await expect(client().uploadImport(input)).rejects.toMatchObject({ status: 422, code: 'TARGET_SEMESTER_NOT_ALLOWED', message: 'Wrong semester.' });
});

it('accepts the valid subset with a quoted If-Match, the revision in the body and the acknowledgement', async () => {
  const fetcher = vi.fn<Fetch>(async () => reply(accepted, { status: 201 })); vi.stubGlobal('fetch', fetcher);
  await client().acceptSubset(scope, report, 'sha256:abc');
  expect(fetcher.mock.calls[0]![0]).toBe('/api/coordinator/forecast-imports/' + report.validationId + '/subset-acceptances');
  expect(headersOf(fetcher)).toMatchObject({ 'If-Match': '"sha256:abc"', 'Content-Type': 'application/json', 'Idempotency-Key': expect.any(String) });
  expect(JSON.parse((fetcher.mock.calls[0]![1] as RequestInit).body as string)).toEqual({ ...scope, validationRevision: 'sha256:abc', acknowledgeRejectedRows: true });
});

it('generates a run: 201 is new, 200 is a replay of the existing run, ETag wins as revision', async () => {
  const fetcher = vi.fn<Fetch>(async () => reply(receipt, { status: 201, headers: { ETag: '"fr3.DRAFT.0"' } })); vi.stubGlobal('fetch', fetcher);
  const request = { ...scope, importBatchId: 9, demandAssumption: 'SUPPORTED_ELIGIBLE_POOL' as const };
  expect(await client().generateRun(request)).toMatchObject({ created: true, revision: 'fr3.DRAFT.0', receipt: { resourceId: 3 } });
  expect(headersOf(fetcher)['If-Match']).toBeUndefined();
  expect(headersOf(fetcher)['Idempotency-Key']).toBeTruthy();
  fetcher.mockResolvedValueOnce(reply(receipt, { status: 200 }));
  expect(await client().generateRun(request)).toMatchObject({ created: false, revision: 'fr3.UNDER_REVIEW.1' });
});

it('uses a fresh Idempotency-Key for each mutation', async () => {
  const fetcher = vi.fn<Fetch>(async () => reply(receipt)); vi.stubGlobal('fetch', fetcher);
  await client().generateRun({ ...scope, importBatchId: 9, demandAssumption: 'SUPPORTED_ELIGIBLE_POOL' }); const first = headersOf(fetcher)['Idempotency-Key'];
  await client().generateRun({ ...scope, importBatchId: 9, demandAssumption: 'SUPPORTED_ELIGIBLE_POOL' }); expect(headersOf(fetcher)['Idempotency-Key']).not.toBe(first);
});

it('reads a run with its revision from the ETag header, falling back to the body', async () => {
  const fetcher = vi.fn<Fetch>(async () => reply(detail, { headers: { ETag: '"fr3.DRAFT.0"' } })); vi.stubGlobal('fetch', fetcher);
  expect(await client().getRun(3)).toMatchObject({ revision: 'fr3.DRAFT.0', run: { forecastRunId: 3 } });
  fetcher.mockResolvedValueOnce(reply({ ...detail, revision: 'fr3.UNDER_REVIEW.1' }));
  expect((await client().getRun(3)).revision).toBe('fr3.UNDER_REVIEW.1');
});

it('keeps the stable error code, safe details and a readable message', async () => {
  const error = { error: { code: 'IMPORT_NOT_FOUND', message: 'Import not found.', details: { importBatchId: 9 } } };
  vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify(error), { status: 404, headers: { 'Content-Type': 'application/json' } })));
  const failure = await client().getImport(9).catch(value => value);
  expect(failure).toBeInstanceOf(CoordinatorApiError);
  expect(failure).toMatchObject({ status: 404, code: 'IMPORT_NOT_FOUND', details: { importBatchId: 9 } });
});

it.each([401, 403])('turns an unreadable %s into a typed error', async status => {
  vi.stubGlobal('fetch', vi.fn(async () => new Response('not-json', { status })));
  await expect(client().context()).rejects.toMatchObject({ status, code: 'INVALID_RESPONSE' });
});

it('rejects a malformed success body instead of rendering it', async () => {
  vi.stubGlobal('fetch', vi.fn(async () => reply({ forecastRunId: 'x' })));
  await expect(client().getRun(3)).rejects.toMatchObject({ code: 'INVALID_RESPONSE' });
});

it('does not publish a response after the signed-in account changes', async () => {
  let finish!: (value: Response) => void;
  vi.stubGlobal('fetch', vi.fn(() => new Promise<Response>(resolve => { finish = resolve; })));
  const pending = client().listImports(scope).then(() => null, error => error);
  await vi.waitFor(() => expect(finish).toBeDefined());
  keepAccountSession({ userId: 'someone_else', sessionId: 'another_session' });
  finish(reply({ items: [] }));
  expect(await pending).toMatchObject({ code: 'SESSION_CHANGED' });
});

it('bounds a stalled token and never sends a late request', async () => {
  vi.useFakeTimers(); let token!: (value: string) => void; const fetcher = vi.fn(); vi.stubGlobal('fetch', fetcher);
  const pending = createCoordinatorClient(() => new Promise<string>(resolve => { token = resolve; })).context().then(() => null, error => error);
  await vi.advanceTimersByTimeAsync(20000);
  expect(await pending).toMatchObject({ code: 'FORECASTING_TIMEOUT' });
  token('LATE'); await Promise.resolve(); expect(fetcher).not.toHaveBeenCalled();
});

it('creates a system-students snapshot with a JSON body, an idempotency key and 201 or 200 replay', async () => {
  const systemSnapshot = { ...accepted, source: 'SYSTEM', sourceLabel: 'System students' };
  const fetcher = vi.fn<Fetch>(async () => reply(systemSnapshot, { status: 201 })); vi.stubGlobal('fetch', fetcher);
  expect(await client().createSystemSnapshot(scope)).toMatchObject({ replay: false, data: { source: 'SYSTEM', importBatchId: 9 } });
  expect(fetcher.mock.calls[0]![0]).toBe('/api/coordinator/forecast-imports/system-snapshots');
  const init = fetcher.mock.calls[0]![1] as RequestInit;
  expect(init.method).toBe('POST');
  expect(JSON.parse(init.body as string)).toEqual(scope);
  expect(headersOf(fetcher)).toEqual({ Authorization: 'Bearer TEST_ONLY', 'Content-Type': 'application/json', 'Idempotency-Key': expect.any(String) });
  fetcher.mockResolvedValueOnce(reply(systemSnapshot, { status: 200 }));
  expect(await client().createSystemSnapshot({ ...scope, sourceLabel: 'Intake' })).toMatchObject({ replay: true });
  expect(JSON.parse((fetcher.mock.calls[1]![1] as RequestInit).body as string)).toEqual({ ...scope, sourceLabel: 'Intake' });
});

it('surfaces an empty system snapshot as a typed error', async () => {
  vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ error: { code: 'SYSTEM_SNAPSHOT_EMPTY', message: 'No students match.' } }), { status: 422, headers: { 'Content-Type': 'application/json' } })));
  await expect(client().createSystemSnapshot(scope)).rejects.toMatchObject({ status: 422, code: 'SYSTEM_SNAPSHOT_EMPTY' });
});

it('uploads the combined snapshot as multipart to its own endpoint, with replay and the 422 correction outcome', async () => {
  const combined = { ...accepted, source: 'COMBINED', sourceLabel: 'Both' };
  const fetcher = vi.fn<Fetch>(async () => reply(combined, { status: 201 })); vi.stubGlobal('fetch', fetcher);
  const input = { ...scope, sourceDate: '2026-10-30', sourceLabel: 'Both', file: new File(['x'], 'both.csv', { type: 'text/csv' }) };
  expect(await client().uploadCombined(input)).toMatchObject({ kind: 'ACCEPTED', replay: false, data: { source: 'COMBINED' } });
  expect(fetcher.mock.calls[0]![0]).toBe('/api/coordinator/forecast-imports/combined-snapshots');
  const init = fetcher.mock.calls[0]![1] as RequestInit;
  expect(init.body).toBeInstanceOf(FormData);
  expect((init.body as FormData).get('file')).toBeInstanceOf(File);
  expect(headersOf(fetcher)).toEqual({ Authorization: 'Bearer TEST_ONLY', 'Idempotency-Key': expect.any(String) });
  fetcher.mockResolvedValueOnce(reply(combined, { status: 200 }));
  expect(await client().uploadCombined(input)).toMatchObject({ replay: true });
  const body = { error: { code: 'IMPORT_CORRECTION_REQUIRED', message: 'Correct', report: { ...report, source: 'COMBINED' } } };
  fetcher.mockResolvedValueOnce(new Response(JSON.stringify(body), { status: 422, headers: { 'Content-Type': 'application/json', ETag: '"sha256:combined"' } }));
  expect(await client().uploadCombined(input)).toMatchObject({ kind: 'CORRECTION_REQUIRED', revision: 'sha256:combined' });
});

const decisionSet = {
  scope, semester: { semesterId: 2, academicYear: '2026/2027', semesterNumber: 2, selectionOpensAt: null, selectionClosesAt: null }, phase: 'PLANNING', asOf: '2026-11-01T00:00:00Z', editable: true,
  decisions: [{ subjectId: 7, subjectCode: 'SECJ1013', subjectName: 'Programming Technique I', creditHours: 3, classType: 'LAB', status: 'APPROVED', decidedBy: 'user_test', decidedAt: '2026-11-01T00:00:00Z' }], pickCounts: [], requestCounts: [],
};

it('reads the offering decisions of a scope with the phase', async () => {
  const fetcher = vi.fn<Fetch>(async () => reply(decisionSet)); vi.stubGlobal('fetch', fetcher);
  const set = await client().getDecisions(scope);
  expect(fetcher.mock.calls[0]![0]).toBe('/api/coordinator/offering-decisions?programmeId=5&learningCentreId=1&targetSemesterId=2');
  expect(set).toMatchObject({ phase: 'PLANNING', editable: true, decisions: [{ subjectId: 7, status: 'APPROVED' }], pickCounts: [] });
});

it('rejects a decision set without a phase or without the lists', async () => {
  const { phase: _phase, ...withoutPhase } = decisionSet; void _phase;
  vi.stubGlobal('fetch', vi.fn(async () => reply(withoutPhase)));
  await expect(client().getDecisions(scope)).rejects.toMatchObject({ code: 'INVALID_RESPONSE' });
  vi.stubGlobal('fetch', vi.fn(async () => reply({ ...decisionSet, pickCounts: undefined })));
  await expect(client().getDecisions(scope)).rejects.toMatchObject({ code: 'INVALID_RESPONSE' });
});

it('decides with an Idempotency-Key, the exact body and no If-Match', async () => {
  const fetcher = vi.fn<Fetch>(async () => reply({ subjectId: 7, beforeStatus: 'PENDING', afterStatus: 'APPROVED', beforeGroup: null, afterGroup: 2, affectedPicks: 0, clashingStudents: 0, phase: 'PLANNING' })); vi.stubGlobal('fetch', fetcher);
  const result = await client().decide({ scope: { ...scope, programmeLabel: 'x' } as typeof scope, subjectId: 7, status: 'APPROVED', expectedStatus: 'PENDING', group: 2, expectedGroup: null, importBatchId: 9 });
  expect(result).toMatchObject({ afterStatus: 'APPROVED', afterGroup: 2, affectedPicks: 0, clashingStudents: 0 });
  expect(fetcher.mock.calls[0]![0]).toBe('/api/coordinator/offering-decisions');
  expect((fetcher.mock.calls[0]![1] as RequestInit).method).toBe('POST');
  expect(headersOf(fetcher)).toMatchObject({ 'Content-Type': 'application/json', 'Idempotency-Key': expect.any(String) });
  expect(headersOf(fetcher)).not.toHaveProperty('If-Match');
  expect(JSON.parse((fetcher.mock.calls[0]![1] as RequestInit).body as string)).toEqual({ scope, subjectId: 7, status: 'APPROVED', expectedStatus: 'PENDING', group: 2, expectedGroup: null, importBatchId: 9 });
});

it('keeps the DECISION_STALE code and reads the decision audit', async () => {
  vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ error: { code: 'DECISION_STALE', message: 'Changed.' } }), { status: 409, headers: { 'Content-Type': 'application/json' } })));
  await expect(client().decide({ scope, subjectId: 7, status: 'REMOVED', expectedStatus: 'PENDING', importBatchId: null })).rejects.toMatchObject({ status: 409, code: 'DECISION_STALE' });
  const fetcher = vi.fn<Fetch>(async () => reply({ items: [{ auditId: 1, beforeStatus: 'PENDING', afterStatus: 'APPROVED', recordedAt: '2026-11-01T00:00:00Z' }] })); vi.stubGlobal('fetch', fetcher);
  expect((await client().listDecisionAudit(scope, { limit: 20 })).items).toHaveLength(1);
  expect(fetcher.mock.calls[0]![0]).toBe('/api/coordinator/offering-decisions/audit?programmeId=5&learningCentreId=1&targetSemesterId=2&limit=20');
});

it('reads the student picks of a scope and rejects a malformed student (S4-P004-015)', async () => {
  const body = { scope, semester: {}, phase: 'OPEN', asOf: '2026-11-01T00:00:00Z', limits: { maxSubjects: 5, maxCredits: 15 }, emailsAvailable: true,
    students: [{ studentId: 3, studentName: 'Aisyah', matricNo: null, email: null, picks: [{ subjectId: 7, subjectCode: 'SECJ1013', subjectName: 'Programming Technique I', creditHours: 3 }] }] };
  const fetcher = vi.fn<Fetch>(async () => reply(body)); vi.stubGlobal('fetch', fetcher);
  expect(await client().getStudentPicks(scope)).toMatchObject({ students: [{ studentId: 3, picks: [{ subjectCode: 'SECJ1013' }] }] });
  expect(fetcher.mock.calls[0]![0]).toBe('/api/coordinator/offering-decisions/students?programmeId=5&learningCentreId=1&targetSemesterId=2');
  vi.stubGlobal('fetch', vi.fn(async () => reply({ ...body, students: [{ studentId: 3, studentName: 'Aisyah', picks: [{ subjectId: 7 }] }] })));
  await expect(client().getStudentPicks(scope)).rejects.toMatchObject({ code: 'INVALID_RESPONSE' });
  // Review fix: the page reads phase, semester and limits too.
  for (const broken of [{ ...body, phase: undefined }, { ...body, semester: undefined }, { ...body, limits: { maxSubjects: 5 } }]) {
    vi.stubGlobal('fetch', vi.fn(async () => reply(broken)));
    await expect(client().getStudentPicks(scope)).rejects.toMatchObject({ code: 'INVALID_RESPONSE' });
  }
  vi.stubGlobal('fetch', vi.fn(async () => reply({ ...body, limits: null })));
  expect((await client().getStudentPicks(scope)).limits).toBeNull();
});

it('reads the pickers of a subject and rejects a body without the list', async () => {
  const body = { scope, subjectId: 7, subjectCode: 'SECJ1013', subjectName: 'Programming Technique I', pickCount: 1, emailsAvailable: true, pickers: [{ studentId: 3, studentName: 'Aisyah', matricNo: null, email: 'a@graduate.utm.my' }] };
  const fetcher = vi.fn<Fetch>(async () => reply(body)); vi.stubGlobal('fetch', fetcher);
  expect(await client().getPickers(scope, 7)).toMatchObject({ pickCount: 1, pickers: [{ studentId: 3 }] });
  expect(fetcher.mock.calls[0]![0]).toBe('/api/coordinator/offering-decisions/7/pickers?programmeId=5&learningCentreId=1&targetSemesterId=2');
  vi.stubGlobal('fetch', vi.fn(async () => reply({ ...body, pickers: undefined })));
  await expect(client().getPickers(scope, 7)).rejects.toMatchObject({ code: 'INVALID_RESPONSE' });
  vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ error: { code: 'OFFERING_DECISION_NOT_FOUND', message: 'None.' } }), { status: 404, headers: { 'Content-Type': 'application/json' } })));
  await expect(client().getPickers(scope, 8)).rejects.toMatchObject({ status: 404, code: 'OFFERING_DECISION_NOT_FOUND' });
});

it('removes a snapshot with DELETE on the import and surfaces a not-found error (S3-P004-022)', async () => {
  const fetcher = vi.fn<Fetch>(async () => reply({ importBatchId: 9, removed: true })); vi.stubGlobal('fetch', fetcher);
  await client().removeImport(9);
  expect(fetcher).toHaveBeenCalledWith('/api/coordinator/forecast-imports/9', expect.objectContaining({ method: 'DELETE', credentials: 'omit', cache: 'no-store' }));
  vi.stubGlobal('fetch', vi.fn<Fetch>(async () => new Response(JSON.stringify({ error: { code: 'IMPORT_NOT_FOUND', message: 'The import was not found.' } }), { status: 404, headers: { 'Content-Type': 'application/json' } })));
  const failure = await client().removeImport(9).catch(value => value);
  expect(failure).toBeInstanceOf(CoordinatorApiError);
  expect(failure).toMatchObject({ status: 404, code: 'IMPORT_NOT_FOUND' });
});

it('reads the live forecast for a scope (S3-P004-032)', async () => {
  const live = { programmeId: 5, learningCentreId: 1, targetSemesterId: 2, calculatedAt: '2026-11-21T10:00:00.000Z', studentsInScope: 3, subjects: [] };
  const fetcher = vi.fn<Fetch>(async () => reply(live)); vi.stubGlobal('fetch', fetcher);
  expect(await client().getLiveForecast(scope)).toEqual(live);
  expect(fetcher.mock.calls[0]![0]).toBe('/api/coordinator/forecast-live?programmeId=5&learningCentreId=1');
});

it('reads the live students of one subject and rejects a malformed reply', async () => {
  const students = { subjectId: 101, subjectCode: 'LEC101', subjectName: 'Lecture', summary: { counted: 1 }, students: [], emailsAvailable: true };
  const fetcher = vi.fn<Fetch>(async () => reply(students)); vi.stubGlobal('fetch', fetcher);
  expect(await client().getLiveSubjectStudents(scope, 101)).toEqual(students);
  expect(fetcher.mock.calls[0]![0]).toBe('/api/coordinator/forecast-live/subjects/101/students?programmeId=5&learningCentreId=1');
  vi.stubGlobal('fetch', vi.fn<Fetch>(async () => reply({ subjectId: 101 })));
  await expect(client().getLiveSubjectStudents(scope, 101)).rejects.toMatchObject({ code: 'INVALID_RESPONSE' });
  vi.stubGlobal('fetch', vi.fn<Fetch>(async () => reply({ calculatedAt: 'x' })));
  await expect(client().getLiveForecast(scope)).rejects.toMatchObject({ code: 'INVALID_RESPONSE' });
});

it('reads rule advice and rejects malformed results and stale semesters', async () => {
  const advice = { ...scope, calculatedAt: '2026-11-30T10:00:00.000Z', targetType: 'NORMAL', subjects: [],
    counts: { OFFER: 0, OFFER_EXCEPTION: 0, CHECK: 0, DO_NOT_OFFER: 0 },
    settings: { nearGraduationSemesters: 2, uncertainWarningPercent: 30, unlockMinimum: 2, exceptionPercent: 50 } };
  const fetcher = vi.fn<Fetch>(async () => reply(advice)); vi.stubGlobal('fetch', fetcher);
  expect(await client().getOfferingAdvice(scope)).toEqual(advice);
  expect(fetcher.mock.calls[0]![0]).toBe('/api/coordinator/forecast-live/advice?programmeId=5&learningCentreId=1');
  expect(fetcher.mock.calls[0]![1]!.method).toBe('GET');
  const groups = { revision: 'revision', maxGroups: 3, rows: [], choices: [], changes: [], locked: [], hasOverlapData: false };
  fetcher.mockImplementationOnce(async () => reply({ ...advice, groups }));
  expect((await client().getOfferingAdvice(scope, undefined, true)).groups).toEqual(groups);
  expect(fetcher.mock.calls[1]![0]).toBe('/api/coordinator/forecast-live/advice?programmeId=5&learningCentreId=1&includeGroups=1');
  fetcher.mockImplementationOnce(async () => reply({ ...advice, groups: {} }));
  await expect(client().getOfferingAdvice(scope, undefined, true)).rejects.toMatchObject({ code: 'INVALID_RESPONSE' });
  vi.stubGlobal('fetch', vi.fn<Fetch>(async () => reply({ ...advice, subjects: [{}] })));
  await expect(client().getOfferingAdvice(scope)).rejects.toMatchObject({ code: 'INVALID_RESPONSE' });
  vi.stubGlobal('fetch', vi.fn<Fetch>(async () => reply({ ...advice, targetSemesterId: 99 })));
  await expect(client().getOfferingAdvice(scope)).rejects.toMatchObject({ code: 'SCOPE_CHANGED' });
});

it('reads one dashboard per scope and rejects malformed subject groups', async () => {
  const subject = { subjectId: 7, subjectCode: 'DEMO', subjectName: 'Example', creditHours: 3, decision: 'PENDING', reply: null,
    requests: [{ requestId: 1, studentId: 3, studentName: 'Demo', matricNo: null, reason: 'INTEREST', notes: null, createdAt: decisionSet.asOf }] };
  const data = { scope, semester: decisionSet.semester, phase: 'OPEN', editable: true, asOf: decisionSet.asOf, subjects: [subject] };
  const fetcher = vi.fn<Fetch>(async () => reply(data));
  vi.stubGlobal('fetch', fetcher);
  expect(await client().getRequestDashboard(scope)).toEqual(data);
  expect(fetcher.mock.calls[0]![0]).toBe('/api/coordinator/offering-decisions/requests?programmeId=5&learningCentreId=1&targetSemesterId=2');
  for (const subjects of [null, [subject, subject], [{ ...subject, decision: 'BAD' }], [{ ...subject, reply: {} }],
    [{ ...subject, requests: [] }], [{ ...subject, requests: [{ ...subject.requests[0], reason: 'BAD' }] }],
    [{ ...subject, requests: [{ ...subject.requests[0], notes: {} }] }],
    [{ ...subject, requests: [{ ...subject.requests[0], matricNo: 123 }] }]]) {
    fetcher.mockImplementationOnce(async () => reply({ ...data, subjects }));
    await expect(client().getRequestDashboard(scope)).rejects.toMatchObject({ code: 'INVALID_RESPONSE' });
  }
});

it('requests only scoped eligibility and rejects a stale or malformed result', async () => {
  const row = { externalReference: 'PORTAL-7', outcome: 'SUPPORTED', nearGraduation: false, remainingCredits: 27 };
  const data = { scope, subjectId: 101, students: [row] };
  const fetcher = vi.fn<Fetch>(async () => reply(data));
  vi.stubGlobal('fetch', fetcher);
  expect(await client().getRequestEligibility(scope, 101)).toEqual(data);
  expect(fetcher.mock.calls[0]![0]).toBe('/api/coordinator/offering-decisions/101/request-eligibility?programmeId=5&learningCentreId=1&targetSemesterId=2');
  for (const invalid of [{ subjectId: 102 }, { scope: { ...scope, learningCentreId: 4 } }, { scope: { ...scope, targetSemesterId: 3 } },
    { students: [row, row] }, { students: [{ ...row, remainingCredits: 'unknown' }] }, { students: [{ ...row, outcome: 'OTHER' }] }]) {
    fetcher.mockImplementationOnce(async () => reply({ ...data, ...invalid }));
    await expect(client().getRequestEligibility(scope, 101)).rejects.toMatchObject({ code: 'INVALID_RESPONSE' });
  }
});

it('reads, declines and undoes subject requests (S4-P004-004)', async () => {
  const list = { scope, subjectId: 7, subjectCode: 'SECJ1013', subjectName: 'Programming Technique I', reply: null,
    requests: [{ requestId: 1, studentId: 3, studentName: 'Ali', matricNo: null, reason: 'GRADUATION', notes: null, createdAt: '2026-11-01T00:00:00Z' }] };
  const stored = { remark: 'No lecturer', repliedBy: 'user_test', repliedAt: '2026-11-02T00:00:00Z' };
  const fetcher = vi.fn<Fetch>(async (_url, init) => init?.method === 'PUT' ? reply({ subjectId: 7, reply: stored }) : init?.method === 'DELETE' ? reply({ subjectId: 7, reply: null }) : reply(list));
  vi.stubGlobal('fetch', fetcher);
  expect(await client().getRequests(scope, 7)).toMatchObject({ subjectId: 7, requests: [{ requestId: 1, reason: 'GRADUATION' }], reply: null });
  expect(fetcher.mock.calls[0]![0]).toBe('/api/coordinator/offering-decisions/7/requests?programmeId=5&learningCentreId=1&targetSemesterId=2');
  expect(await client().setRequestReply(scope, 7, 'No lecturer')).toEqual(stored);
  expect(fetcher.mock.calls[1]![0]).toBe('/api/coordinator/offering-decisions/7/request-reply');
  expect(fetcher.mock.calls[1]![1]).toMatchObject({ method: 'PUT' });
  expect(JSON.parse(String(fetcher.mock.calls[1]![1]!.body))).toEqual({ scope, remark: 'No lecturer' });
  await client().deleteRequestReply(scope, 7);
  expect(fetcher.mock.calls[2]![0]).toBe('/api/coordinator/offering-decisions/7/request-reply?programmeId=5&learningCentreId=1&targetSemesterId=2');
  expect(fetcher.mock.calls[2]![1]).toMatchObject({ method: 'DELETE' });
  fetcher.mockImplementationOnce(async () => reply({ ...list, requests: [{ requestId: 1 }] }));
  await expect(client().getRequests(scope, 7)).rejects.toMatchObject({ code: 'INVALID_RESPONSE' });
});

it('reads move impact and rejects malformed offering group values (S4-P004-027)', async () => {
  const impact = { scope, subjectId: 7, subjectCode: 'SECJ1013', group: 1, pickedCount: 14, clashingStudents: 3 };
  const fetcher = vi.fn<Fetch>(async () => reply(impact));
  vi.stubGlobal('fetch', fetcher);
  expect(await client().getMoveImpact(scope, 7, 1)).toEqual(impact);
  expect(fetcher.mock.calls[0]![0]).toBe('/api/coordinator/offering-decisions/7/move-impact?programmeId=5&learningCentreId=1&targetSemesterId=2&group=1');

  for (const badGroup of [0, 10, 'GROUP_1']) {
    vi.stubGlobal('fetch', vi.fn(async () => reply({ ...impact, group: badGroup })));
    await expect(client().getMoveImpact(scope, 7, 1)).rejects.toMatchObject({ code: 'INVALID_RESPONSE' });
    vi.stubGlobal('fetch', vi.fn(async () => reply({ ...decisionSet, decisions: [{ ...decisionSet.decisions[0]!, group: badGroup }] })));
    await expect(client().getDecisions(scope)).rejects.toMatchObject({ code: 'INVALID_RESPONSE' });
  }
});
