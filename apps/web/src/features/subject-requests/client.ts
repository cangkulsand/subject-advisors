import { viewAsHeaders } from '../auth/view-as-header';
import { REQUEST_ACADEMIC_STATUS_LABELS, REQUEST_OFFERING_STATUS_LABELS, type CreateSubjectRequestInput, type StudentSubjectRequest, type SubjectRequestsPageData } from '../../../../../packages/shared/src/offerings/subject-requests';

/** Subject requests API (S4-P004-005, FR-C7). Never cached: requests and their answers change while the page is open. */
export class SubjectRequestApiError extends Error {
  constructor(public readonly status: number, public readonly code: string, message: string) { super(message); }
}
export interface SubjectRequestsClient {
  load(signal?: AbortSignal): Promise<SubjectRequestsPageData>;
  create(input: CreateSubjectRequestInput): Promise<StudentSubjectRequest>;
  withdraw(requestId: string): Promise<void>;
}

const UNAVAILABLE = 'Subject requests could not be loaded. Please retry.';
const isObject = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);

function readPage(value: unknown): SubjectRequestsPageData {
  if (!isObject(value) || !isObject(value.window) || !Array.isArray(value.requestable) || (value.curriculumSubjects !== undefined && !Array.isArray(value.curriculumSubjects)) || !Array.isArray(value.requests)) throw new Error(UNAVAILABLE);
  for (const subject of value.requestable) if (!isObject(subject) || typeof subject.subjectId !== 'string' || typeof subject.code !== 'string' || !Array.isArray(subject.prerequisiteNotice)) throw new Error(UNAVAILABLE);
  for (const subject of value.curriculumSubjects ?? []) if (!isObject(subject) || typeof subject.subjectId !== 'string' || typeof subject.code !== 'string' ||
    typeof subject.name !== 'string' || typeof subject.academicStatus !== 'string' || !Object.hasOwn(REQUEST_ACADEMIC_STATUS_LABELS, subject.academicStatus) ||
    typeof subject.offeringStatus !== 'string' || !Object.hasOwn(REQUEST_OFFERING_STATUS_LABELS, subject.offeringStatus) ||
    typeof subject.curriculumSubjectId !== 'string' || typeof subject.creditHours !== 'number' || typeof subject.alreadyRequested !== 'boolean') throw new Error(UNAVAILABLE);
  for (const request of value.requests) if (!isObject(request) || typeof request.requestId !== 'string' || typeof request.status !== 'string' || typeof request.code !== 'string') throw new Error(UNAVAILABLE);
  return value as unknown as SubjectRequestsPageData;
}

export function createSubjectRequestsClient(getToken: () => Promise<string | null>, apiBaseUrl = ''): SubjectRequestsClient {
  const base = apiBaseUrl.replace(/\/+$/, '');
  async function request(path: string, init: RequestInit): Promise<unknown> {
    const token = await getToken();
    if (!token) throw new SubjectRequestApiError(401, 'SESSION_REQUIRED', 'Your session has ended. Sign in again to continue.');
    const response = await fetch(base + path, { ...init, headers: { ...init.headers, ...viewAsHeaders(), Authorization: 'Bearer ' + token }, credentials: 'omit', cache: 'no-store' });
    let body: unknown;
    try { body = await response.json(); } catch { throw new Error(UNAVAILABLE); }
    if (!response.ok) {
      const error = isObject(body) && isObject(body.error) ? body.error : null;
      if (error && typeof error.code === 'string' && typeof error.message === 'string') throw new SubjectRequestApiError(response.status, error.code, error.message);
      throw new Error(UNAVAILABLE);
    }
    if (!isObject(body) || !('data' in body)) throw new Error(UNAVAILABLE);
    return body.data;
  }
  return {
    load: async signal => readPage(await request('/api/subject-requests', { method: 'GET', signal })),
    create: async input => {
      const data = await request('/api/subject-requests', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(input) });
      if (!isObject(data) || typeof data.requestId !== 'string') throw new Error(UNAVAILABLE);
      return data as unknown as StudentSubjectRequest;
    },
    withdraw: async requestId => { await request('/api/subject-requests/' + encodeURIComponent(requestId), { method: 'DELETE' }); },
  };
}
