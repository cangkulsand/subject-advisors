import type { GroupApply, GroupDraft, GroupPreview } from '../../../../../packages/shared/src/forecasting/smart-groups';
import { catalogue, decisions, stageIds, type RuleAdvice } from '../../../../../packages/shared/src/forecasting/rule-advice/catalogue';
import { viewAsHeaders } from '../auth/view-as-header';
import { accountSessionStamp, clearAccountCache } from '../auth/account-cache';
import type { LiveForecast, LiveSubjectStudents, RequestEligibility } from '../../../../../packages/shared/src/forecasting/live';
import type {
  AcceptedImport, ForecastContext, ForecastScope, ImportListData, ImportStudentListData, ImportValidationReport, OperationReceipt, Paginated,
  SystemSnapshotRequest,
} from '../../../../../packages/shared/src/forecasting/contracts';
import type {
  DecideOfferingRequest, DecideOfferingResult, DecisionPickers, MoveImpact, OfferingDecisionAuditEntry, OfferingDecisionSet, SubjectRequestDashboard, SubjectRequestList, SubjectRequestReply, RequestReplyInput,
} from '../../../../../packages/shared/src/forecasting/offering-decisions';
import { OFFERING_DECISION_STATUSES } from '../../../../../packages/shared/src/forecasting/offering-decisions';
import { SUBJECT_REQUEST_REASONS } from '../../../../../packages/shared/src/offerings/subject-requests';
import { MAX_OFFERING_GROUP } from '../../../../../packages/shared/src/offerings/groups';
import type { StudentPicksList } from '../../../../../packages/shared/src/forecasting/student-picks';
import type {
  ForecastRunDetail, GenerateRunRequest, RunSubjectStudents,
} from '../../../../../packages/shared/src/forecasting/runs';

/** Every non-2xx answer, timeout or unreadable body. `details` carries safe ids such as `pendingSubjectIds`; `report` the 422 import report. */
export class CoordinatorApiError extends Error {
  constructor(public status: number, public code: string, message: string, public details?: Record<string, unknown>, public report?: ImportValidationReport, public etag?: string) { super(message); }
}

export type UploadOutcome =
  | { kind: 'ACCEPTED'; replay: boolean; data: AcceptedImport }
  | { kind: 'CORRECTION_REQUIRED'; report: ImportValidationReport; revision: string }
  | { kind: 'FILE_REJECTED'; report: ImportValidationReport };
export interface UploadInput extends ForecastScope { sourceDate: string; sourceLabel: string; file: File }
export interface SystemSnapshotOutcome { replay: boolean; data: AcceptedImport }
export interface RunWithRevision { run: ForecastRunDetail; revision: string }
export interface MutationResult { receipt: OperationReceipt; revision: string; created: boolean }
export interface PageQuery { limit?: number; cursor?: string }

export interface CoordinatorClient {
  previewGroups(draft: GroupDraft, signal: AbortSignal): Promise<GroupPreview>;
  applyGroups(draft: GroupApply): Promise<void>;
  context(programmeId?: number, signal?: AbortSignal): Promise<ForecastContext>;
  template(format?: 'native' | 'coordinator', signal?: AbortSignal): Promise<{ filename: string; text: string }>;
  uploadImport(input: UploadInput, signal?: AbortSignal): Promise<UploadOutcome>;
  /** "Both": the students in the system plus the CSV students not already there, one snapshot. Same outcomes as `uploadImport`; subset acceptance uses `acceptSubset`. */
  uploadCombined(input: UploadInput, signal?: AbortSignal): Promise<UploadOutcome>;
  /** Snapshot of the students in the system (main data source); 201 created, 200 replay of the same data. */
  createSystemSnapshot(request: SystemSnapshotRequest, signal?: AbortSignal): Promise<SystemSnapshotOutcome>;
  acceptSubset(scope: ForecastScope, report: Pick<ImportValidationReport, 'validationId' | 'validationRevision'>, revision: string): Promise<AcceptedImport>;
  listImports(scope: ForecastScope, page?: PageQuery, signal?: AbortSignal): Promise<ImportListData>;
  getImport(importBatchId: number, signal?: AbortSignal): Promise<AcceptedImport>;
  /** Removes (hides) an accepted snapshot; repeating it is harmless (S3-P004-022). */
  removeImport(importBatchId: number): Promise<void>;
  listStudents(importBatchId: number, page?: PageQuery, signal?: AbortSignal): Promise<ImportStudentListData>;
  generateRun(request: GenerateRunRequest): Promise<MutationResult>;
  getRun(forecastRunId: number, signal?: AbortSignal): Promise<RunWithRevision>;
  /** View only: the students behind one subject's numbers. */
  getSubjectStudents(forecastRunId: number, subjectId: number, signal?: AbortSignal): Promise<RunSubjectStudents>;
  /** Live forecast of the scope's students right now; nothing is stored (S3-P004-032). */
  getLiveForecast(scope: ForecastScope, signal?: AbortSignal): Promise<LiveForecast>;
  /** Coordinator AI advice (S4-P004-001): rules ranking plus AI wording; never changes a decision. */
  getOfferingAdvice(scope: ForecastScope, signal?: AbortSignal, includeGroups?: boolean): Promise<RuleAdvice>;
  /** View only: the live students behind one subject's numbers, from the same calculation as `getLiveForecast`. */
  getRequestEligibility(scope: ForecastScope, subjectId: number, signal?: AbortSignal): Promise<RequestEligibility>;
  getLiveSubjectStudents(scope: ForecastScope, subjectId: number, signal?: AbortSignal): Promise<LiveSubjectStudents>;
  /** Decisions (Approved / Removed; no row is Pending) of one scope, with the selection phase of its semester. */
  getRequestDashboard(scope: ForecastScope, signal?: AbortSignal): Promise<SubjectRequestDashboard>;
  getDecisions(scope: ForecastScope, signal?: AbortSignal): Promise<OfferingDecisionSet>;
  /** One click, no reason: sets a subject to Pending, Approved (with group) or Removed. 409 DECISION_STALE when stored status or group differs. */
  decide(input: DecideOfferingRequest): Promise<DecideOfferingResult>;
  /** Dry-run count of registered students and potential clashes before moving an approved subject to a group (S4-P004-027). */
  getMoveImpact(scope: ForecastScope, subjectId: number, group: number | 'NONE', signal?: AbortSignal): Promise<MoveImpact>;
  listDecisionAudit(scope: ForecastScope, page?: PageQuery, signal?: AbortSignal): Promise<Paginated<OfferingDecisionAuditEntry>>;
  /** Students who picked one decided subject (personal data, served no-store); 404 OFFERING_DECISION_NOT_FOUND when the subject has no decision. */
  getPickers(scope: ForecastScope, subjectId: number, signal?: AbortSignal): Promise<DecisionPickers>;
  /** Every student of the scope with their picks for the target semester (S4-P004-015; personal data, no-store). */
  getStudentPicks(scope: ForecastScope, signal?: AbortSignal): Promise<StudentPicksList>;
  /** Students who asked for one subject, highest priority first, and the decline if any (S4-P004-004; personal data, no-store). */
  getRequests(scope: ForecastScope, subjectId: number, signal?: AbortSignal): Promise<SubjectRequestList>;
  /** Decline (or edit the decline of) a subject's requests; returns the stored reply. */
  setRequestReply(scope: ForecastScope, subjectId: number, remark: string): Promise<SubjectRequestReply | null>;
  deleteRequestReply(scope: ForecastScope, subjectId: number): Promise<void>;
}

const BAD = 'Forecasting data could not be read. Please retry.';
function invalid(): never { throw new CoordinatorApiError(502, 'INVALID_RESPONSE', BAD); }
function object(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) invalid();
  return value as Record<string, unknown>;
}
function requireKeys(value: unknown, numbers: string[], strings: string[], lists: string[]) {
  const item = object(value);
  for (const key of numbers) if (typeof item[key] !== 'number') invalid();
  for (const key of strings) if (typeof item[key] !== 'string') invalid();
  for (const key of lists) if (!Array.isArray(item[key])) invalid();
  return item;
}
function page<T>(value: unknown, read: (item: unknown) => void): Paginated<T> {
  const data = requireKeys(value, [], [], ['items']);
  (data.items as unknown[]).forEach(read);
  if (data.nextCursor !== undefined && typeof data.nextCursor !== 'string') invalid();
  return data as unknown as Paginated<T>;
}
function acceptedImport(value: unknown) { requireKeys(value, ['importBatchId', 'programmeId', 'learningCentreId', 'targetSemesterId'], ['sourceDate', 'sourceLabel'], []); object(object(value).counts); return value as AcceptedImport; }
function report(value: unknown): ImportValidationReport {
  const item = requireKeys(value, [], ['validationId', 'validationRevision', 'status'], ['issues']);
  object(item.counts);
  return item as unknown as ImportValidationReport;
}
function receipt(value: unknown) { requireKeys(value, ['resourceId'], ['acceptedAt', 'revision'], []); return value as OperationReceipt; }
function runDetail(value: unknown) { requireKeys(value, ['forecastRunId', 'versionNumber'], ['status', 'revision'], ['subjects']); object(object(value).summary); return value as ForecastRunDetail; }
function liveForecast(value: unknown) { requireKeys(value, ['programmeId', 'learningCentreId', 'targetSemesterId', 'studentsInScope'], ['calculatedAt'], ['subjects']); return value as LiveForecast; }
function offeringAdvice(value: unknown, scope: ForecastScope): RuleAdvice {
  const data = requireKeys(value, ['programmeId', 'learningCentreId', 'targetSemesterId'], ['calculatedAt', 'targetType'], ['subjects']);
  if (scope.programmeId !== data.programmeId || scope.learningCentreId !== data.learningCentreId || scope.targetSemesterId !== data.targetSemesterId) {
    throw new CoordinatorApiError(409, 'SCOPE_CHANGED', 'Semester or programme changed. Reload before getting advice.');
  }
  if (data.targetType !== 'NORMAL' && data.targetType !== 'SHORT') invalid();
  if (data.groups !== undefined) requireKeys(data.groups, ['maxGroups'], ['revision'], ['choices', 'rows', 'changes', 'locked']);
  requireKeys(data.counts, decisions, [], []);
  requireKeys(data.settings, ['nearGraduationSemesters', 'uncertainWarningPercent', 'unlockMinimum', 'exceptionPercent'], [], []);
  const traceIds = stageIds.flat().filter(id => id !== 'W4');
  const seen = new Set<number>();
  const actual = { OFFER: 0, OFFER_EXCEPTION: 0, CHECK: 0, DO_NOT_OFFER: 0 };
  for (const row of (value as RuleAdvice).subjects) {
    requireKeys(row, ['subjectId', 'level'], ['subjectCode', 'subjectName', 'decision', 'decidedBy'], ['classSizes', 'warnings', 'trace']);
    if (!decisions.includes(row.decision) || !Object.hasOwn(catalogue, row.decidedBy) || row.level < 1 || row.level > 7) invalid();
    requireKeys(row.facts, ['eligible', 'uncertain', 'nearGraduation', 'blocked', 'unlocks'], [], []);
    if (seen.has(row.subjectId) || !/^R([1-9]|10|11)$/.test(row.decidedBy) || row.trace.length !== traceIds.length) invalid();
    seen.add(row.subjectId);
    actual[row.decision]++;
    const f = row.facts;
    if ([f.core,f.shortOnly,f.excluded,f.semesterTypeExcluded,f.scheduled].some(v => typeof v !== 'boolean') ||
        (f.problem !== null && typeof f.problem !== 'string') || (row.shortBy !== null && !Number.isSafeInteger(row.shortBy))) invalid();
    if (f.rule !== null) {
      requireKeys(f.rule, ['minimum', 'breakEven', 'normal'], [], []);
      if (f.rule.exception !== null && !Number.isSafeInteger(f.rule.exception)) invalid();
    }
    for (const [i,step] of row.trace.entries()) {
      requireKeys(step, [], ['id', 'outcome'], []);
      if (traceIds[i] !== step.id || !['MATCHED', 'NOT_MATCHED', 'SKIPPED'].includes(step.outcome)) invalid();
    }
    if (!row.classSizes.every(Number.isSafeInteger) || !row.warnings.every(id => ['W1','W2','W3'].includes(id))) invalid();
  }
  if (decisions.some(key => actual[key] !== (value as RuleAdvice).counts[key])) invalid();
  return value as RuleAdvice;
}
function requestEligibility(value: unknown, scope: ForecastScope, subjectId: number): RequestEligibility {
  const data = requireKeys(value, ['subjectId'], [], ['students']);
  const selected = object(data.scope);
  if (data.subjectId !== subjectId || selected.programmeId !== scope.programmeId || selected.learningCentreId !== scope.learningCentreId
    || selected.targetSemesterId !== scope.targetSemesterId) invalid();
  const seen = new Set<string>();
  for (const item of data.students as unknown[]) {
    const row = requireKeys(item, [], ['externalReference', 'outcome'], []);
    const reference = String(row.externalReference);
    if (!/^PORTAL-[1-9]\d*$/.test(reference) || seen.has(reference) || typeof row.nearGraduation !== 'boolean'
      || (row.remainingCredits !== null && typeof row.remainingCredits !== 'number')
      || !['PASSED', 'NOT_OFFERED', 'PREREQUISITE_NOT_MET', 'SUPPORTED', 'UNCERTAIN'].includes(String(row.outcome))) invalid();
    seen.add(reference);
  }
  return data as unknown as RequestEligibility;
}
function liveSubjectStudents(value: unknown) { requireKeys(value, ['subjectId'], ['subjectCode'], ['students']); object(object(value).summary); return value as LiveSubjectStudents; }
function subjectStudents(value: unknown) { requireKeys(value, ['forecastRunId', 'subjectId'], ['subjectCode'], ['students']); object(object(value).summary); return value as RunSubjectStudents; }
function checkOptionalGroup(value: unknown) {
  if (value === undefined || value === null || value === 'NONE') return;
  if (typeof value === 'number' && Number.isInteger(value) && value >= 1 && value <= MAX_OFFERING_GROUP) return;
  invalid();
}
function checkAssignedGroup(value: unknown) {
  if (value === 'NONE') return;
  if (typeof value === 'number' && Number.isInteger(value) && value >= 1 && value <= MAX_OFFERING_GROUP) return;
  invalid();
}
function decisionSet(value: unknown) {
  const item = requireKeys(value, [], ['phase', 'asOf'], ['decisions', 'pickCounts', 'requestCounts']);
  object(item.scope); object(item.semester);
  if (typeof item.editable !== 'boolean') invalid();
  for (const decision of item.decisions as unknown[]) {
    const row = object(decision);
    checkOptionalGroup(row.group);
  }
  return item as unknown as OfferingDecisionSet;
}
function decideResult(value: unknown) {
  const item = requireKeys(value, ['subjectId', 'affectedPicks'], ['beforeStatus', 'afterStatus', 'phase'], []);
  checkOptionalGroup(item.beforeGroup);
  checkOptionalGroup(item.afterGroup);
  if (item.clashingStudents !== undefined && (typeof item.clashingStudents !== 'number' || !Number.isInteger(item.clashingStudents) || item.clashingStudents < 0)) invalid();
  return item as unknown as DecideOfferingResult;
}
function moveImpact(value: unknown) {
  const item = requireKeys(value, ['subjectId', 'pickedCount', 'clashingStudents'], ['subjectCode'], []);
  object(item.scope);
  checkAssignedGroup(item.group);
  return item as unknown as MoveImpact;
}
function studentPicksList(value: unknown) {
  const item = requireKeys(value, [], ['asOf', 'phase'], ['students']);
  object(item.scope); object(item.semester);
  if (typeof item.emailsAvailable !== 'boolean') invalid();
  if (item.limits !== null) requireKeys(item.limits, ['maxSubjects', 'maxCredits'], [], []);
  for (const student of item.students as unknown[]) {
    const row = requireKeys(student, ['studentId'], ['studentName'], ['picks']);
    for (const pick of row.picks as unknown[]) {
      const p = requireKeys(pick, ['subjectId', 'creditHours'], ['subjectCode', 'subjectName'], []);
      checkOptionalGroup(p.group);
    }
  }
  return item as unknown as StudentPicksList;
}
function decisionPickers(value: unknown) {
  const item = requireKeys(value, ['subjectId', 'pickCount'], ['subjectCode', 'subjectName'], ['pickers']);
  object(item.scope);
  if (typeof item.emailsAvailable !== 'boolean') invalid();
  for (const picker of item.pickers as unknown[]) {
    const p = requireKeys(picker, ['studentId'], ['studentName'], []);
    if (p.clash !== undefined && typeof p.clash !== 'boolean') invalid();
  }
  return item as unknown as DecisionPickers;
}
function requestList(value: unknown) {
  const item = requireKeys(value, ['subjectId'], ['subjectCode', 'subjectName'], ['requests']);
  object(item.scope);
  for (const request of item.requests as unknown[]) requireKeys(request, ['requestId', 'studentId'], ['studentName', 'reason', 'createdAt'], []);
  if (item.reply !== null) requireKeys(item.reply, [], ['remark', 'repliedBy', 'repliedAt'], []);
  return item as unknown as SubjectRequestList;
}
function requestDashboard(value: unknown): SubjectRequestDashboard {
  const data = requireKeys(value, [], ['phase', 'asOf'], ['subjects']);
  requireKeys(data.scope, ['programmeId', 'learningCentreId', 'targetSemesterId'], [], []);
  const semester = requireKeys(data.semester, ['semesterId', 'semesterNumber'], ['academicYear'], []);
  if (typeof data.editable !== 'boolean' || !['PLANNING', 'OPEN', 'CLOSED'].includes(String(data.phase))
    || ![1, 2].includes(Number(semester.semesterNumber)) || (semester.semesterType !== undefined && semester.semesterType !== 'NORMAL')) invalid();
  const ids = new Set<number>();
  for (const subject of data.subjects as unknown[]) {
    const item = requireKeys(subject, ['creditHours'], ['decision'], []);
    const list = requestList({ ...item, scope: data.scope });
    if (ids.has(list.subjectId) || !list.requests.length || !OFFERING_DECISION_STATUSES.some(status => status === item.decision)
      || list.requests.some(row => !SUBJECT_REQUEST_REASONS.includes(row.reason)
        || (row.notes !== null && typeof row.notes !== 'string')
        || (row.matricNo !== null && typeof row.matricNo !== 'string'))) invalid();
    ids.add(list.subjectId);
  }
  return data as unknown as SubjectRequestDashboard;
}
function replyResult(value: unknown) {
  const item = requireKeys(value, ['subjectId'], [], []);
  if (item.reply !== null) requireKeys(item.reply, [], ['remark', 'repliedBy', 'repliedAt'], []);
  return item.reply as SubjectRequestReply | null;
}
function query(values: object) {
  const parameters = new URLSearchParams();
  for (const [key, value] of Object.entries(values)) if (value !== undefined && value !== '') parameters.set(key, String(value));
  const text = parameters.toString();
  return text ? '?' + text : '';
}
/** The live forecast always targets the next Normal semester on the server, so only the programme and centre are sent. */
const liveQuery = (scope: ForecastScope) => query({ programmeId: scope.programmeId, learningCentreId: scope.learningCentreId });
const scopeQuery = (scope: ForecastScope, page: PageQuery = {}) => query({ programmeId: scope.programmeId, learningCentreId: scope.learningCentreId, targetSemesterId: scope.targetSemesterId, limit: page.limit, cursor: page.cursor });
/** Callers may pass richer scope objects (labels); the API accepts only the three ids. */
const plainScope = (scope: ForecastScope): ForecastScope => ({ programmeId: scope.programmeId, learningCentreId: scope.learningCentreId, targetSemesterId: scope.targetSemesterId });
const unquote = (etag: string | null) => etag ? etag.trim().replace(/^W\//, '').replace(/^"(.*)"$/, '$1') : null;
const quote = (revision: string) => '"' + revision.replace(/"/g, '') + '"';
function idempotencyKey() {
  return typeof crypto !== 'undefined' && 'randomUUID' in crypto ? crypto.randomUUID() : 'k' + Date.now().toString(36) + Math.random().toString(36).slice(2);
}

interface Raw { status: number; etag: string | null; data: unknown; disposition: string | null }
interface Init { method: 'GET' | 'POST' | 'PUT' | 'DELETE'; headers?: Record<string, string>; body?: BodyInit; text?: boolean; timeoutMs?: number }

export function createCoordinatorClient(getToken: () => Promise<string | null>, baseUrl = ''): CoordinatorClient {
  const base = baseUrl.replace(/\/+$/, '');
  async function request(path: string, init: Init, signal?: AbortSignal): Promise<Raw> {
    const expected = accountSessionStamp(), controller = new AbortController();
    const assertSession = () => { if (expected !== accountSessionStamp()) throw new CoordinatorApiError(401, 'SESSION_CHANGED', 'Your account changed. Reload this page.'); };
    const cancel = () => controller.abort(signal?.reason ?? new DOMException('Cancelled', 'AbortError'));
    if (signal?.aborted) cancel(); else signal?.addEventListener('abort', cancel, { once: true });
    let abort!: () => void;
    const stopped = new Promise<never>((_resolve, reject) => { abort = () => reject(controller.signal.reason); controller.signal.addEventListener('abort', abort, { once: true }); if (controller.signal.aborted) abort(); });
    const timer = setTimeout(() => controller.abort(new CoordinatorApiError(503, 'FORECASTING_TIMEOUT', 'Forecasting is taking too long. Please retry.')), init.timeoutMs ?? 20000);
    const run = async (): Promise<Raw> => {
      assertSession();
      const token = await getToken(); assertSession();
      if (controller.signal.aborted) throw controller.signal.reason;
      if (!token) { clearAccountCache(); throw new CoordinatorApiError(401, 'SESSION_REQUIRED', 'Your session has ended. Sign in again.'); }
      const response = await fetch(base + path, { method: init.method, headers: { Authorization: 'Bearer ' + token, ...viewAsHeaders(), ...init.headers }, body: init.body, credentials: 'omit', cache: 'no-store', signal: controller.signal });
      assertSession();
      if ([401, 403].includes(response.status)) clearAccountCache();
      const etag = unquote(response.headers.get('ETag')), disposition = response.headers.get('Content-Disposition');
      if (response.ok && init.text) return { status: response.status, etag, data: await response.text(), disposition };
      let body: Record<string, unknown>;
      try { body = object(await response.json()); }
      catch { throw new CoordinatorApiError(response.status || 503, 'INVALID_RESPONSE', BAD); }
      assertSession();
      if (!response.ok) {
        const error = body.error && typeof body.error === 'object' ? object(body.error) : {};
        const details = error.details && typeof error.details === 'object' && !Array.isArray(error.details) ? error.details as Record<string, unknown> : undefined;
        let reportBody: ImportValidationReport | undefined;
        try { if (error.report) reportBody = report(error.report); } catch { reportBody = undefined; }
        throw new CoordinatorApiError(response.status, typeof error.code === 'string' ? error.code : 'FORECASTING_UNAVAILABLE',
          typeof error.message === 'string' ? error.message : 'Forecasting data is unavailable. Please retry.', details, reportBody, etag ?? undefined);
      }
      return { status: response.status, etag, data: body.data, disposition };
    };
    try { return await Promise.race([run(), stopped]); }
    finally { clearTimeout(timer); signal?.removeEventListener('abort', cancel); controller.signal.removeEventListener('abort', abort); }
  }
  const prefix = '/api/coordinator/';
  const json = (body: unknown) => JSON.stringify(body);
  const jsonHeaders = (revision?: string): Record<string, string> => ({ 'Content-Type': 'application/json', 'Idempotency-Key': idempotencyKey(), ...(revision ? { 'If-Match': quote(revision) } : {}) });
  async function mutate(path: string, revision: string | undefined, body: unknown): Promise<MutationResult> {
    const raw = await request(prefix + path, { method: 'POST', headers: jsonHeaders(revision), body: json(body) });
    const data = receipt(raw.data);
    return { receipt: data, revision: raw.etag ?? data.revision, created: raw.status === 201 };
  }
  async function upload(path: string, input: UploadInput, signal?: AbortSignal): Promise<UploadOutcome> {
    const form = new FormData();
    form.set('programmeId', String(input.programmeId)); form.set('learningCentreId', String(input.learningCentreId)); form.set('targetSemesterId', String(input.targetSemesterId));
    form.set('sourceDate', input.sourceDate); form.set('sourceLabel', input.sourceLabel); form.set('file', input.file);
    try {
      const raw = await request(prefix + path, { method: 'POST', headers: { 'Idempotency-Key': idempotencyKey() }, body: form, timeoutMs: 60000 }, signal);
      return { kind: 'ACCEPTED', replay: raw.status === 200, data: acceptedImport(raw.data) };
    } catch (error) {
      if (error instanceof CoordinatorApiError && error.report) {
        if (error.code === 'IMPORT_CORRECTION_REQUIRED') return { kind: 'CORRECTION_REQUIRED', report: error.report, revision: error.etag ?? error.report.validationRevision };
        if (error.code === 'IMPORT_FILE_REJECTED') return { kind: 'FILE_REJECTED', report: error.report };
      }
      throw error;
    }
  }
  return {
    context: async (programmeId, signal) => {
      const data = requireKeys((await request(prefix + 'forecast-context' + query({ programmeId }), { method: 'GET' }, signal)).data, [], [], ['programmes', 'learningCentres', 'targetSemesters']);
      return data as unknown as ForecastContext;
    },
    template: async (format, signal) => {
      const raw = await request(prefix + 'forecast-import-template' + (format === 'coordinator' ? '?format=coordinator' : ''), { method: 'GET', text: true }, signal);
      const name = /filename="?([^";]+)"?/.exec(raw.disposition ?? '')?.[1];
      return { filename: name ?? (format === 'coordinator' ? 'uc20-import-template-coordinator.csv' : 'uc20-import-template.csv'), text: String(raw.data) };
    },
    uploadImport: (input, signal) => upload('forecast-imports', input, signal),
    uploadCombined: (input, signal) => upload('forecast-imports/combined-snapshots', input, signal),
    createSystemSnapshot: async (input, signal) => {
      const raw = await request(prefix + 'forecast-imports/system-snapshots', {
        method: 'POST', headers: jsonHeaders(), timeoutMs: 60000,
        body: json({ programmeId: input.programmeId, learningCentreId: input.learningCentreId, targetSemesterId: input.targetSemesterId, ...(input.sourceLabel ? { sourceLabel: input.sourceLabel } : {}) }),
      }, signal);
      return { replay: raw.status === 200, data: acceptedImport(raw.data) };
    },
    acceptSubset: async (scope, validation, revision) => {
      const raw = await request(prefix + 'forecast-imports/' + encodeURIComponent(validation.validationId) + '/subset-acceptances', {
        method: 'POST', headers: jsonHeaders(revision),
        body: json({ programmeId: scope.programmeId, learningCentreId: scope.learningCentreId, targetSemesterId: scope.targetSemesterId, validationRevision: validation.validationRevision, acknowledgeRejectedRows: true }),
      });
      return acceptedImport(raw.data);
    },
    listImports: async (scope, paging, signal) => page((await request(prefix + 'forecast-imports' + scopeQuery(scope, paging), { method: 'GET' }, signal)).data, item => requireKeys(item, ['importBatchId'], ['sourceLabel'], [])) as ImportListData,
    getImport: async (id, signal) => acceptedImport((await request(prefix + 'forecast-imports/' + id, { method: 'GET' }, signal)).data),
    removeImport: async (id) => { await request(prefix + 'forecast-imports/' + id, { method: 'DELETE' }); },
    listStudents: async (id, paging, signal) => page((await request(prefix + 'forecast-imports/' + id + '/students' + query({ limit: paging?.limit, cursor: paging?.cursor }), { method: 'GET' }, signal)).data, item => requireKeys(item, ['importedStudentId'], ['externalReference'], [])) as ImportStudentListData,
    generateRun: request0 => mutate('forecast-runs', undefined, request0),
    getRun: async (id, signal) => {
      const raw = await request(prefix + 'forecast-runs/' + id, { method: 'GET' }, signal);
      const run = runDetail(raw.data);
      return { run, revision: raw.etag ?? run.revision };
    },
    getSubjectStudents: async (id, subjectId, signal) => subjectStudents((await request(prefix + 'forecast-runs/' + id + '/subjects/' + subjectId + '/students', { method: 'GET' }, signal)).data),
    getLiveForecast: async (scope, signal) => liveForecast((await request(prefix + 'forecast-live' + liveQuery(scope), { method: 'GET' }, signal)).data),
    getOfferingAdvice: async (scope, signal, includeGroups) => offeringAdvice((await request(prefix + 'forecast-live/advice' + liveQuery(scope) + (includeGroups ? '&includeGroups=1' : ''), { method: 'GET' }, signal)).data, scope),
    getRequestEligibility: async (scope, subjectId, signal) => requestEligibility(
      (await request(prefix + 'offering-decisions/' + subjectId + '/request-eligibility' + scopeQuery(scope), { method: 'GET' }, signal)).data, scope, subjectId),
    getLiveSubjectStudents: async (scope, subjectId, signal) => liveSubjectStudents((await request(prefix + 'forecast-live/subjects/' + subjectId + '/students' + liveQuery(scope), { method: 'GET' }, signal)).data),
    getDecisions: async (scope, signal) => decisionSet((await request(prefix + 'offering-decisions' + scopeQuery(scope), { method: 'GET' }, signal)).data),
    previewGroups: async (draft, signal) => {
      const { data } = await request(prefix + 'offering-decisions/group-preview', {
        method: 'POST', headers: jsonHeaders(), body: json({ ...draft, scope: plainScope(draft.scope) }),
      }, signal);
      requireKeys(data, ['maxGroups'], ['revision'], ['choices', 'rows', 'changes', 'locked']);
      return data as GroupPreview;
    },
    applyGroups: async draft => {
      const { data } = await request(prefix + 'offering-decisions/group-apply', {
        method: 'POST', headers: jsonHeaders(), body: json({ ...draft, scope: plainScope(draft.scope) }),
      });
      if (object(data).applied !== draft.changes.length) invalid();
    },
    decide: async input => {
      const body: DecideOfferingRequest = {
        scope: plainScope(input.scope), subjectId: input.subjectId, status: input.status, expectedStatus: input.expectedStatus,
        group: input.group ?? null, expectedGroup: input.expectedGroup ?? null, importBatchId: input.importBatchId,
      };
      return decideResult((await request(prefix + 'offering-decisions', { method: 'POST', headers: jsonHeaders(), body: json(body) })).data);
    },
    getMoveImpact: async (scope, subjectId, group, signal) => moveImpact((await request(prefix + 'offering-decisions/' + subjectId + '/move-impact' + query({
      programmeId: scope.programmeId, learningCentreId: scope.learningCentreId, targetSemesterId: scope.targetSemesterId, group,
    }), { method: 'GET' }, signal)).data),
    listDecisionAudit: async (scope, paging, signal) => page<OfferingDecisionAuditEntry>((await request(prefix + 'offering-decisions/audit' + scopeQuery(scope, paging), { method: 'GET' }, signal)).data, item => {
      const entry = requireKeys(item, ['auditId'], ['beforeStatus', 'afterStatus', 'recordedAt'], []);
      checkOptionalGroup(entry.beforeGroup);
      checkOptionalGroup(entry.afterGroup);
    }),
    getPickers: async (scope, subjectId, signal) => decisionPickers((await request(prefix + 'offering-decisions/' + subjectId + '/pickers' + scopeQuery(scope), { method: 'GET' }, signal)).data),
    getStudentPicks: async (scope, signal) => studentPicksList((await request(prefix + 'offering-decisions/students' + scopeQuery(scope), { method: 'GET' }, signal)).data),
    getRequestDashboard: async (scope, signal) => requestDashboard((await request(prefix + 'offering-decisions/requests' + scopeQuery(scope), { method: 'GET' }, signal)).data),
    getRequests: async (scope, subjectId, signal) => requestList((await request(prefix + 'offering-decisions/' + subjectId + '/requests' + scopeQuery(scope), { method: 'GET' }, signal)).data),
    setRequestReply: async (scope, subjectId, remark) => {
      const body: RequestReplyInput = { scope: plainScope(scope), remark };
      return replyResult((await request(prefix + 'offering-decisions/' + subjectId + '/request-reply', { method: 'PUT', headers: jsonHeaders(), body: json(body) })).data);
    },
    deleteRequestReply: async (scope, subjectId) => { await request(prefix + 'offering-decisions/' + subjectId + '/request-reply' + scopeQuery(scope), { method: 'DELETE' }); },
  };
}
