import { authJson } from '../auth';
import type { ForecastScope } from '../../../../../packages/shared/src/forecasting/contracts';
import {
  OFFERING_DECISION_STATUSES, type DecideOfferingRequest, type DecideOfferingResult, type MoveImpact, type OfferingDecisionSet, type OfferingDecisionStatus, type DecisionPickers,
  type RequestReplyInput, type SubjectRequestDashboard, type SubjectRequestList,
} from '../../../../../packages/shared/src/forecasting/offering-decisions';
import { isValidAssignedGroup, MAX_OFFERING_GROUP, type OfferingGroup } from '../../../../../packages/shared/src/offerings/groups';
import { compareRequestPriority, SUBJECT_REQUEST_REMARK_MAX } from '../../../../../packages/shared/src/offerings/subject-requests';
import { RUN_LIMITS } from '../../../../../packages/shared/src/forecasting/runs';
import type { StudentPicksList } from '../../../../../packages/shared/src/forecasting/student-picks';
import type { ForecastingDependencies, PortalContact } from './contracts';
import { ForecastingError } from './errors';
import { bad, decodeCursor, encodeCursor, methodNotAllowed, onlyParameters, positive, readJson } from './http';
import type { RequestEligibility } from '../../../../../packages/shared/src/forecasting/live';
import { subjectStudentOutcomes } from '../../../../../packages/shared/src/forecasting/engine';
import { loadLiveInput } from './live-input';
import { smartGroups } from './smart-groups';
import { resolveSemesterWindow } from './semester-window';

export const DECISION_ROUTE = /^offering-decisions(?:\/(audit|students|requests|group-preview|group-apply)|\/([1-9]\d*)\/(pickers|requests|request-eligibility|request-reply|move-impact))?$/;
const REQUIRED_DECISION_KEYS = ['scope', 'subjectId', 'status', 'expectedStatus', 'importBatchId'];
const ALLOWED_DECISION_KEYS = [...REQUIRED_DECISION_KEYS, 'group', 'expectedGroup'];
const now = (deps: ForecastingDependencies) => (deps.now ?? (() => new Date()))();

const isId = (value: unknown): value is number => typeof value === 'number' && Number.isInteger(value) && value >= 1 && value <= 2147483647;
function queryScope(url: URL): ForecastScope {
  return {
    programmeId: positive(url.searchParams.get('programmeId'), 'programmeId'), learningCentreId: positive(url.searchParams.get('learningCentreId'), 'learningCentreId'),
    targetSemesterId: positive(url.searchParams.get('targetSemesterId'), 'targetSemesterId'),
  };
}
function bodyScope(value: unknown): ForecastScope {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return bad('scope is required.');
  const scope = value as Record<string, unknown>;
  if (Object.keys(scope).some((key) => !['programmeId', 'learningCentreId', 'targetSemesterId'].includes(key))) bad('scope may only contain programmeId, learningCentreId and targetSemesterId.');
  if (!isId(scope.programmeId) || !isId(scope.learningCentreId) || !isId(scope.targetSemesterId)) bad('scope IDs must be positive integers.');
  return { programmeId: scope.programmeId as number, learningCentreId: scope.learningCentreId as number, targetSemesterId: scope.targetSemesterId as number };
}
function parseStatus(value: unknown, label: string): OfferingDecisionStatus {
  if (typeof value !== 'string' || !(OFFERING_DECISION_STATUSES as readonly string[]).includes(value)) return bad(label + ' must be PENDING, APPROVED or REMOVED.');
  return value as OfferingDecisionStatus;
}
function parseOptionalGroup(value: unknown, label: string): OfferingGroup {
  if (value === undefined || value === null) return null;
  if (value === 'NONE') return 'NONE';
  if (typeof value === 'number' && Number.isInteger(value) && value >= 1 && value <= MAX_OFFERING_GROUP) return value;
  return bad(label + ` must be 1-${MAX_OFFERING_GROUP}, 'NONE' or null.`);
}
function parseDecision(body: Record<string, unknown>): DecideOfferingRequest & { group: OfferingGroup; expectedGroup: OfferingGroup } {
  if (Object.keys(body).some((key) => !ALLOWED_DECISION_KEYS.includes(key)) || REQUIRED_DECISION_KEYS.some((key) => !(key in body))) {
    bad('The request must contain only the documented fields.');
  }
  if (!isId(body.subjectId)) bad('subjectId must be a positive integer.');
  if (body.importBatchId !== null && !isId(body.importBatchId)) bad('importBatchId must be a positive integer or null.');
  const status = parseStatus(body.status, 'status');
  const expectedStatus = parseStatus(body.expectedStatus, 'expectedStatus');
  const group = parseOptionalGroup(body.group, 'group');
  const expectedGroup = parseOptionalGroup(body.expectedGroup, 'expectedGroup');
  if (status !== 'APPROVED' && group !== null) bad('group is only allowed when status is APPROVED.');
  if (expectedStatus !== 'APPROVED' && expectedGroup !== null) bad('expectedGroup is only allowed when expectedStatus is APPROVED.');
  return {
    scope: bodyScope(body.scope), subjectId: body.subjectId as number, status, expectedStatus, group, expectedGroup,
    importBatchId: body.importBatchId as number | null,
  };
}
function parseQueryGroup(raw: string | null, maxSubjects: number): number | 'NONE' {
  if (raw === 'NONE') return 'NONE';
  if (raw !== null && /^[1-9]$/.test(raw)) {
    const n = Number(raw);
    if (isValidAssignedGroup(n, maxSubjects)) return n;
  }
  return bad(`group must be 1-${Math.min(maxSubjects, MAX_OFFERING_GROUP)} or NONE.`);
}

async function requireScope(deps: ForecastingDependencies, actor: string, scope: ForecastScope) {
  if (!(await deps.scopes.isScopeAssigned(actor, scope.programmeId, scope.learningCentreId))) throw new ForecastingError('SCOPE_NOT_ASSIGNED');
}

async function read(url: URL, deps: ForecastingDependencies, actor: string): Promise<Response> {
  onlyParameters(url, ['programmeId', 'learningCentreId', 'targetSemesterId']);
  const scope = queryScope(url);
  await requireScope(deps, actor, scope);
  const [window, decisions, pickCounts, requestCounts] = await Promise.all([resolveSemesterWindow(deps, scope.targetSemesterId), deps.decisions.get(scope), deps.decisions.pickCounts(scope), deps.decisions.requestCounts(scope)]);
  const set: OfferingDecisionSet = {
    scope, semester: window.semester, phase: window.phase, asOf: now(deps).toISOString(), editable: window.isNext && window.phase !== 'CLOSED', decisions, pickCounts, requestCounts,
  };
  return authJson({ data: set });
}

function requireScheduledSubject(scheduled: boolean | undefined) {
  if (scheduled === false) bad('Subjects without a scheduled class are managed automatically.');
}

async function decide(request: Request, deps: ForecastingDependencies, actor: string): Promise<Response> {
  const key = request.headers.get('idempotency-key');
  if (key !== null && (key.length < 1 || key.length > 128)) bad('Idempotency-Key must be 1-128 characters.');
  const input = parseDecision(await readJson(request));
  const { scope } = input;
  await requireScope(deps, actor, scope);
  // Only the next semester can be planned, and only until selection closes. Checked live against the admin dates on every change.
  const window = await resolveSemesterWindow(deps, scope.targetSemesterId);
  if (!window.isNext) throw new ForecastingError('SEMESTER_READ_ONLY');
  if (window.phase === 'CLOSED') throw new ForecastingError('SELECTION_CLOSED');
  const maxSubjects = Math.min(window.semester.maxSubjects ?? MAX_OFFERING_GROUP, MAX_OFFERING_GROUP);
  if (input.status === 'APPROVED' && !isValidAssignedGroup(input.group, maxSubjects)) {
    bad(`Choose a group between 1 and ${maxSubjects}.`);
  }

  const subject = await catalogueSubject(deps, scope, input.subjectId);
  // Excluded subjects cannot be approved, but an earlier decision must stay removable.
  if (!subject.includeInOfferingForecast && input.status === 'APPROVED') throw new ForecastingError('SUBJECT_EXCLUDED');
  requireScheduledSubject(subject.hasScheduledClass);
  if (input.group === 'NONE') bad('Choose a numbered group for a scheduled class.');
  if (input.importBatchId !== null) {
    const batch = await deps.repository.getBatch(input.importBatchId);
    // A removed snapshot (S3-P004-022) cannot be the source of a new decision (S3-P004-026).
    if (!batch || batch.status !== 'ACCEPTED' || batch.removedAt || batch.programmeId !== scope.programmeId || batch.learningCentreId !== scope.learningCentreId || batch.targetSemesterId !== scope.targetSemesterId) {
      throw new ForecastingError('IMPORT_NOT_FOUND');
    }
  }

  let outcome: Omit<DecideOfferingResult, 'subjectId' | 'phase'> = {
    beforeStatus: input.expectedStatus,
    afterStatus: input.status,
    beforeGroup: input.expectedGroup,
    afterGroup: input.group,
    affectedPicks: 0,
    clashingStudents: 0,
  };
  // Same status and group as the caller saw: nothing to change and nothing to audit (idempotent retry).
  if (input.status !== input.expectedStatus || input.group !== input.expectedGroup) {
    outcome = await deps.decisions.decide({
      scope,
      subjectId: input.subjectId,
      expectedStatus: input.expectedStatus,
      status: input.status,
      group: input.group,
      expectedGroup: input.expectedGroup,
      maxSubjects,
      actor,
      importBatchId: input.importBatchId,
    });
  }
  const result: DecideOfferingResult = { subjectId: input.subjectId, ...outcome, phase: window.phase };
  return authJson({ data: result });
}

async function moveImpact(url: URL, subjectId: number, deps: ForecastingDependencies, actor: string): Promise<Response> {
  onlyParameters(url, ['programmeId', 'learningCentreId', 'targetSemesterId', 'group']);
  const scope = queryScope(url);
  await requireScope(deps, actor, scope);
  const window = await resolveSemesterWindow(deps, scope.targetSemesterId);
  const maxSubjects = Math.min(window.semester.maxSubjects ?? MAX_OFFERING_GROUP, MAX_OFFERING_GROUP);
  const group = parseQueryGroup(url.searchParams.get('group'), maxSubjects);
  const subject = await catalogueSubject(deps, scope, subjectId);
  requireScheduledSubject(subject.hasScheduledClass);
  if (group === 'NONE') bad('Choose a numbered group for a scheduled class.');
  const counts = await deps.decisions.moveImpact(scope, subjectId, group);
  const data: MoveImpact = { scope, subjectId, subjectCode: subject.subjectCode, group, ...counts };
  return authJson({ data });
}

async function auditPage(url: URL, deps: ForecastingDependencies, actor: string): Promise<Response> {
  onlyParameters(url, ['programmeId', 'learningCentreId', 'targetSemesterId', 'limit', 'cursor']);
  const scope = queryScope(url);
  const limit = url.searchParams.has('limit') ? positive(url.searchParams.get('limit'), 'limit') : RUN_LIMITS.defaultPageSize;
  if (limit > RUN_LIMITS.maxPageSize) bad('limit must be between 1 and ' + RUN_LIMITS.maxPageSize + '.');
  const cursor = url.searchParams.has('cursor') ? decodeCursor(url.searchParams.get('cursor')!) : null;
  await requireScope(deps, actor, scope);
  const entries = await deps.decisions.listAudit(scope, limit + 1, cursor);
  const page = entries.slice(0, limit);
  const last = page[page.length - 1];
  return authJson({ data: { items: page, ...(entries.length > limit && last ? { nextCursor: encodeCursor(last.auditId) } : {}) } });
}

/** Students who picked one subject in the scope. Names and matric numbers from the database; sign-in emails live, never stored; personal data, so `no-store`. */
async function pickers(url: URL, subjectId: number, deps: ForecastingDependencies, actor: string): Promise<Response> {
  if (subjectId > 2147483647) bad('Invalid subjectId.');
  onlyParameters(url, ['programmeId', 'learningCentreId', 'targetSemesterId']);
  const scope = queryScope(url);
  await requireScope(deps, actor, scope);
  const stored = (await deps.decisions.get(scope)).find((decision) => decision.subjectId === subjectId);
  if (!stored) throw new ForecastingError('OFFERING_DECISION_NOT_FOUND');
  const rows = await deps.decisions.pickers(scope, subjectId);
  // Same contact merge as the subject student list (runs-routes.ts): a failed lookup keeps the list usable without emails.
  let contacts = new Map<number, PortalContact>(), emailsAvailable = true;
  if (rows.length && deps.portalContacts) {
    try { ({ contacts, emailsAvailable } = await deps.portalContacts(rows.map((row) => row.studentId))); } catch { emailsAvailable = false; }
  }
  const data: DecisionPickers = {
    scope, subjectId, subjectCode: stored.subjectCode, subjectName: stored.subjectName, pickCount: rows.length, emailsAvailable,
    pickers: rows.map((row) => {
      const contact = contacts.get(row.studentId);
      return {
        studentId: row.studentId, studentName: row.studentName, matricNo: row.matricNo ?? contact?.matricNo ?? null, email: contact?.email ?? null,
        ...(row.clash !== undefined ? { clash: row.clash } : {}),
      };
    }),
  };
  return authJson({ data });
}

/** Student Picks (S4-P004-015): the scope's roster with each student's picks for the target semester. Read-only. */
async function studentPicks(url: URL, deps: ForecastingDependencies, actor: string): Promise<Response> {
  onlyParameters(url, ['programmeId', 'learningCentreId', 'targetSemesterId']);
  const scope = queryScope(url);
  await requireScope(deps, actor, scope);
  const [window, { limits, students }] = await Promise.all([resolveSemesterWindow(deps, scope.targetSemesterId), deps.decisions.studentPicks(scope)]);
  // Same contact merge as the pickers list: a failed lookup keeps the list usable without emails.
  let contacts = new Map<number, PortalContact>(), emailsAvailable = true;
  if (students.length && deps.portalContacts) {
    try { ({ contacts, emailsAvailable } = await deps.portalContacts(students.map((student) => student.studentId))); } catch { emailsAvailable = false; }
  }
  const data: StudentPicksList = {
    scope, semester: window.semester, phase: window.phase, asOf: now(deps).toISOString(), limits, emailsAvailable,
    students: students.map((student) => {
      const contact = contacts.get(student.studentId);
      return { studentId: student.studentId, studentName: student.studentName, matricNo: student.matricNo ?? contact?.matricNo ?? null, email: contact?.email ?? null, picks: student.picks };
    }),
  };
  return authJson({ data });
}

/** The subject from the programme catalogue; requests may name a subject without a decision. */
async function catalogueSubject(deps: ForecastingDependencies, scope: ForecastScope, subjectId: number) {
  const catalogue = await deps.repository.catalogue(scope.programmeId);
  if (!catalogue) throw new ForecastingError('SCOPE_NOT_FOUND');
  const versions = catalogue.curricula.flatMap(curriculum => curriculum.subjects).filter(candidate => candidate.subjectId === subjectId);
  if (!versions.length) throw new ForecastingError('DECISION_SUBJECT_NOT_FOUND');
  return versions.find(candidate => !candidate.outsideNormalScope) ?? bad('This subject does not run in a Normal semester.');
}

async function requestEligibility(url: URL, subjectId: number, deps: ForecastingDependencies, actor: string): Promise<Response> {
  onlyParameters(url, ['programmeId', 'learningCentreId', 'targetSemesterId']);
  const scope = queryScope(url);
  await requireScope(deps, actor, scope);
  const { semester, isNext } = await resolveSemesterWindow(deps, scope.targetSemesterId);
  if (semester.semesterType === 'SHORT' || semester.semesterNumber === 3) return bad('Choose a Normal semester.');
  if (!isNext) throw new ForecastingError('SEMESTER_READ_ONLY');
  const { request } = await loadLiveInput(deps, scope, semester, subjectId);
  const students = request ? subjectStudentOutcomes(request, subjectId).students : [];
  const data: RequestEligibility = {
    scope, subjectId,
    students: students.map(({ externalReference, outcome, nearGraduation, remainingCredits }) =>
      ({ externalReference, outcome, nearGraduation, remainingCredits })),
  };
  return authJson({ data });
}

async function requestDashboard(url: URL, deps: ForecastingDependencies, actor: string): Promise<Response> {
  onlyParameters(url, ['programmeId', 'learningCentreId', 'targetSemesterId']);
  const scope = queryScope(url);
  await requireScope(deps, actor, scope);
  const window = await resolveSemesterWindow(deps, scope.targetSemesterId);
  if (window.semester.semesterType === 'SHORT' || window.semester.semesterNumber === 3) return bad('Choose a Normal semester.');
  const subjects = await deps.decisions.requestDashboard(scope);
  for (const subject of subjects) subject.requests.sort(compareRequestPriority);
  const data: SubjectRequestDashboard = {
    scope, semester: window.semester, phase: window.phase, asOf: now(deps).toISOString(),
    editable: window.isNext && window.phase !== 'CLOSED', subjects,
  };
  return authJson({ data });
}

/** One subject's requests, highest priority first, with the decline. Names and matric numbers are personal data (`no-store` like pickers). */
async function requestList(url: URL, subjectId: number, deps: ForecastingDependencies, actor: string): Promise<Response> {
  onlyParameters(url, ['programmeId', 'learningCentreId', 'targetSemesterId']);
  const scope = queryScope(url);
  await requireScope(deps, actor, scope);
  const subject = await catalogueSubject(deps, scope, subjectId);
  const [requests, reply] = await Promise.all([deps.decisions.requests(scope, subjectId), deps.decisions.reply(scope, subjectId)]);
  const data: SubjectRequestList = { scope, subjectId, subjectCode: subject.subjectCode, subjectName: subject.subjectName, requests: [...requests].sort(compareRequestPriority), reply };
  return authJson({ data });
}

/** Decline (PUT, upsert) or undo the decline (DELETE) of a subject's requests; locked like decisions (S4-P004-004). */
async function requestReply(request: Request, url: URL, subjectId: number, deps: ForecastingDependencies, actor: string): Promise<Response> {
  let scope: ForecastScope, remark: string | null = null;
  if (request.method === 'PUT') {
    onlyParameters(url, []);
    const body = await readJson(request);
    if (Object.keys(body).some((key) => key !== 'scope' && key !== 'remark') || !('scope' in body) || !('remark' in body)) bad('The request must contain exactly scope and remark.');
    const input = body as unknown as RequestReplyInput;
    scope = bodyScope(input.scope);
    if (typeof input.remark !== 'string' || !input.remark.trim() || input.remark.trim().length > SUBJECT_REQUEST_REMARK_MAX) bad('remark must be 1-' + SUBJECT_REQUEST_REMARK_MAX + ' characters.');
    remark = input.remark.trim();
  } else {
    onlyParameters(url, ['programmeId', 'learningCentreId', 'targetSemesterId']);
    scope = queryScope(url);
  }
  await requireScope(deps, actor, scope);
  const window = await resolveSemesterWindow(deps, scope.targetSemesterId);
  if (!window.isNext) throw new ForecastingError('SEMESTER_READ_ONLY');
  if (window.phase === 'CLOSED') throw new ForecastingError('SELECTION_CLOSED');
  await catalogueSubject(deps, scope, subjectId);
  // Approval wins over a decline, so declining an approved subject would tell the coordinator something students never see (review).
  if (remark !== null && (await deps.decisions.get(scope)).some((decision) => decision.subjectId === subjectId && decision.status === 'APPROVED')) throw new ForecastingError('REQUEST_SUBJECT_APPROVED');
  if (remark === null) await deps.decisions.deleteReply(scope, subjectId);
  else await deps.decisions.setReply(scope, subjectId, remark, actor);
  return authJson({ data: { subjectId, reply: await deps.decisions.reply(scope, subjectId) } });
}

/** Handles `offering-decisions`, `offering-decisions/audit`, `offering-decisions/students`, and per-subject subroutes. The caller already authenticated a COORDINATOR and passes the verified actor. */
export async function handleDecisionRoute(route: string, request: Request, url: URL, deps: ForecastingDependencies, actor: string): Promise<Response | null> {
  const match = DECISION_ROUTE.exec(route);
  if (!match) return null;
  const method = request.method;
  if (match[2]) {
    const subjectId = Number(match[2]);
    if (subjectId > 2147483647) bad('Invalid subjectId.');
    if (match[3] === 'request-reply') {
      if (method !== 'PUT' && method !== 'DELETE') return methodNotAllowed(['PUT', 'DELETE']);
      return await requestReply(request, url, subjectId, deps, actor);
    }
    if (method !== 'GET') return methodNotAllowed(['GET']);
    if (match[3] === 'request-eligibility') return await requestEligibility(url, subjectId, deps, actor);
    if (match[3] === 'move-impact') return await moveImpact(url, subjectId, deps, actor);
    return match[3] === 'requests' ? await requestList(url, subjectId, deps, actor) : await pickers(url, subjectId, deps, actor);
  }
  if (match[1] === 'group-preview' || match[1] === 'group-apply') {
    if (method !== 'POST') return methodNotAllowed(['POST']);
    onlyParameters(url, []);
    const body = await readJson(request);
    const scope = bodyScope(body.scope);
    await requireScope(deps, actor, scope);
    return smartGroups(deps, actor, scope, body, match[1] === 'group-apply');
  }
  if (match[1]) {
    if (method !== 'GET') return methodNotAllowed(['GET']);
    if (match[1] === 'requests') return await requestDashboard(url, deps, actor);
    return match[1] === 'students' ? await studentPicks(url, deps, actor) : await auditPage(url, deps, actor);
  }
  if (method === 'GET') return await read(url, deps, actor);
  if (method !== 'POST') return methodNotAllowed(['GET', 'POST']);
  onlyParameters(url, []);
  return await decide(request, deps, actor);
}
