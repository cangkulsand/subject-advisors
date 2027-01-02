import { authorize } from '../../middleware/auth';
import { AuthError, authErrorResponse, authJson } from '../auth/errors';
import type { OfferingDependencies } from './contracts';
import type { StoredSubjectRequest } from './subject-requests-repository';
import { PICKS_CLOSED_MESSAGE, PICKS_NOT_OPEN_MESSAGE } from './messages';
import type { SelectionPhase } from '../../../../../packages/shared/src/forecasting/selection-window';
import {
  curriculumRequestSubjects, requestableSubjects, subjectRequestStatus, validateCreateSubjectRequest, type StudentSubjectRequest, type SubjectRequestsPageData,
} from '../../../../../packages/shared/src/offerings/subject-requests';

export const SUBJECT_REQUESTS_PATH = '/api/subject-requests';
const ITEM = /^\/api\/subject-requests\/([1-9]\d{0,9})$/;
export const isSubjectRequestsPath = (path: string) => path === SUBJECT_REQUESTS_PATH || ITEM.test(path);
const UNAVAILABLE = { code: 'SUBJECT_REQUESTS_UNAVAILABLE', message: 'Subject requests could not be loaded or saved. Please retry.' };

function methodNotAllowed(allow: string): Response {
  const response = authJson({ error: { code: 'METHOD_NOT_ALLOWED', message: 'Use ' + allow + ' for subject requests.' } }, 405);
  response.headers.set('Allow', allow);
  return response;
}
const toPublic = (row: StoredSubjectRequest, phase: SelectionPhase): StudentSubjectRequest => {
  const status = subjectRequestStatus({ decision: row.decision, declined: row.remark !== null, phase });
  return { requestId: row.requestId, subjectId: row.subjectId, code: row.code, name: row.name, semesterId: row.semesterId,
    reason: row.reason, notes: row.notes, createdAt: row.createdAt, status, remark: status === 'DECLINED' ? row.remark : null };
};

/**
 * Subject requests (S4-P004-005, FR-C7): a student asks the coordinator to offer a subject that is not approved for the
 * coordinator's next regular semester. Sending and withdrawing are writes, so View as Student is refused by `authorize`.
 */
export async function handleSubjectRequests(request: Request, url: URL, deps: OfferingDependencies): Promise<Response> {
  try {
    const item = ITEM.exec(url.pathname);
    if (item ? request.method !== 'DELETE' : request.method !== 'GET' && request.method !== 'POST') return methodNotAllowed(item ? 'DELETE' : 'GET, POST');
    const account = await authorize(request, deps.auth, { roles: ['STUDENT'], requireProfile: true });
    if (url.search) throw new AuthError(400, 'INVALID_QUERY', 'Subject requests take no query parameters.');
    const repository = deps.requests;
    if (!repository) return authJson({ error: UNAVAILABLE }, 503);
    const context = await deps.contextFor(account.clerkUserId, { includePrerequisites: true, target: 'coordinator' });
    if (!context) throw new AuthError(403, 'PROFILE_SETUP_REQUIRED', 'Complete your academic profile before requesting subjects.');
    const { window } = context;
    const semester = context.semesters.find(candidate => candidate.semesterId === window.targetSemesterId) ?? null;
    const phase: SelectionPhase = window.status === 'OPEN' ? 'OPEN' : window.status === 'CLOSED' ? 'CLOSED' : 'PLANNING';
    const open = window.status === 'OPEN' && semester !== null && context.learningCentreId !== null;
    const stored = semester ? await repository.forStudent(context.studentId, semester.semesterId) : [];
    const subjectContext = {
      curriculum: context.curriculumSubjects ?? [], catalogue: context.curriculumSubjects ?? [], history: context.history ?? { status: 'unavailable' },
      approvedSubjectIds: new Set(context.approvedSubjectIds ?? []), requestedSubjectIds: new Set(stored.map(row => row.subjectId)),
    };
    const requestable = async () => !open ? [] : requestableSubjects({
      ...subjectContext, semesterNo: semester!.semesterNo,
      otherCounts: await repository.otherCounts({ programmeId: context.programmeId, learningCentreId: context.learningCentreId!, semesterId: semester!.semesterId }, context.studentId),
    });

    if (item) {
      const row = stored.find(candidate => candidate.requestId === item[1]);
      if (!row) throw new AuthError(404, 'REQUEST_NOT_FOUND', 'This request was not found.');
      if (!open || toPublic(row, phase).status !== 'WAITING') throw new AuthError(409, 'REQUEST_NOT_WAITING', 'Only a waiting request can be withdrawn while selection is open.');
      if (!(await repository.remove(context.studentId, row.requestId))) throw new AuthError(404, 'REQUEST_NOT_FOUND', 'This request was not found.');
      return authJson({ data: { requestId: row.requestId } });
    }

    if (request.method === 'POST') {
      let body: unknown;
      try { body = await request.json(); } catch { throw new AuthError(400, 'INVALID_REQUEST', 'The request must be JSON.'); }
      const input = validateCreateSubjectRequest(body);
      if (!input.ok) throw new AuthError(400, 'INVALID_REQUEST', input.error);
      if (window.status === 'CLOSED') throw new AuthError(409, 'PICKS_CLOSED', PICKS_CLOSED_MESSAGE);
      if (!open) throw new AuthError(409, 'PICKS_NOT_OPEN', PICKS_NOT_OPEN_MESSAGE);
      if (stored.some(row => row.subjectId === input.value.subjectId)) throw new AuthError(409, 'ALREADY_REQUESTED', 'You have already requested this subject.');
      const subject = (await requestable()).find(candidate => candidate.subjectId === input.value.subjectId);
      if (!subject) throw new AuthError(400, 'SUBJECT_NOT_REQUESTABLE', "This subject can't be requested.");
      const created = await repository.create({ studentId: context.studentId, programmeId: context.programmeId, learningCentreId: context.learningCentreId!,
        semesterId: semester!.semesterId, subjectId: subject.subjectId, reason: input.value.reason, notes: input.value.notes });
      if (created === 'DUPLICATE') throw new AuthError(409, 'ALREADY_REQUESTED', 'You have already requested this subject.');
      const data: StudentSubjectRequest = { requestId: created.requestId, subjectId: subject.subjectId, code: subject.code, name: subject.name, semesterId: semester!.semesterId,
        reason: input.value.reason, notes: input.value.notes, createdAt: created.createdAt, status: 'WAITING', remark: null };
      return authJson({ data }, 201);
    }

    const data: SubjectRequestsPageData = {
      window, semester, requestable: await requestable(), requests: stored.map(row => toPublic(row, phase)),
      curriculumSubjects: curriculumRequestSubjects({ ...subjectContext, semesters: context.semesters,
        semesterNo: context.learningCentreId === null ? undefined : semester?.semesterNo }),
    };
    return authJson({ data });
  } catch (error) {
    if (error instanceof AuthError) return authErrorResponse(error);
    return authJson({ error: UNAVAILABLE }, 503);
  }
}
