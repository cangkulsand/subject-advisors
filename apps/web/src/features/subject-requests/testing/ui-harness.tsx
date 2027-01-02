/** Browser-test entry point only (S4-P004-005); never exported by the feature. All data is fictional. */
import { createRoot } from 'react-dom/client';
import { SubjectRequestsPage } from '../SubjectRequestsPage';
import { SubjectRequestApiError, type SubjectRequestsClient } from '../client';
import type { RequestableSubject, StudentSubjectRequest, SubjectRequestsPageData } from '../../../../../../packages/shared/src/offerings/subject-requests';
import type { OfferingWindow } from '../../../../../../packages/shared/src/offerings/offerings';

const scenario = new URLSearchParams(location.search).get('scenario') ?? 'open';
const bodies: unknown[] = [], withdrawals: string[] = [];
Object.assign(window, { __subjectRequestBodies: bodies, __subjectRequestWithdrawals: withdrawals });

const openWindow: OfferingWindow = { status: 'OPEN', targetSemesterId: '204', selectionOpensAt: '2020-01-01T00:00:00.000Z', selectionClosesAt: '2099-01-01T00:00:00.000Z', learningCentreName: 'Kuala Lumpur' };
const windows: Record<string, OfferingWindow> = {
  closed: { ...openWindow, status: 'CLOSED', selectionClosesAt: '2020-02-01T00:00:00.000Z' },
  'not-open': { ...openWindow, status: 'NOT_OPEN', selectionOpensAt: '2099-01-01T00:00:00.000Z', selectionClosesAt: null },
};
const requestable: RequestableSubject[] = [
  { subjectId: '101', curriculumSubjectId: '1', code: 'SECJ2013', name: 'Data Structure and Algorithm', creditHours: 4, prerequisiteNotice: [], otherRequests: 3 },
  { subjectId: '102', curriculumSubjectId: '2', code: 'SECR3104', name: 'Network Security', creditHours: 3, prerequisiteNotice: ['SECR2043 Operating Systems must be completed first'], otherRequests: 0 },
  { subjectId: '103', curriculumSubjectId: '3', code: 'SECV2223', name: 'Computer Graphics', creditHours: 3, prerequisiteNotice: [], otherRequests: 1 },
];
const request = (requestId: string, code: string, name: string, status: StudentSubjectRequest['status'], remark: string | null = null): StudentSubjectRequest =>
  ({ requestId, subjectId: '9' + requestId, code, name, semesterId: '204', reason: 'INTEREST', notes: null, createdAt: '2026-12-0' + requestId + 'T02:00:00.000Z', status, remark });
let requests: StudentSubjectRequest[] = scenario === 'statuses' || scenario === 'closed' || scenario === 'view-as' ? [
  request('1', 'SECD3761', 'Technopreneurship Seminar', 'WAITING'),
  request('2', 'SECJ3303', 'Internet Programming', 'ACCEPTED'),
  request('3', 'SECV3213', 'Fundamental of Image Processing', 'DECLINED', 'No lecturer this semester'),
  request('4', 'SECP3204', 'Software Engineering Project', 'NOT_OFFERED'),
] : [];
let nextId = 10;

const client: SubjectRequestsClient = {
  async load() {
    await new Promise(resolve => setTimeout(resolve, 50));
    const asked = new Set(requests.map(row => row.subjectId));
    const window = windows[scenario] ?? openWindow;
    const data: SubjectRequestsPageData = { window, semester: { semesterId: '204', academicYear: '2027/2028', semesterNo: 1 },
      curriculumSubjects: [...requestable,
        { subjectId: '104', curriculumSubjectId: '4', code: 'SECJ1013', name: 'Programming Technique', creditHours: 3 },
        { subjectId: '105', curriculumSubjectId: '5', code: 'SECR1023', name: 'Computer Networks', creditHours: 3 },
      ].map(item => ({ ...item, alreadyRequested: asked.has(item.subjectId),
        academicStatus: item.subjectId === '104' ? 'PASSED' : item.subjectId === '105' ? 'EXEMPTED' : item.subjectId === '102' ? 'FAILED' : 'NOT_TAKEN',
        offeringStatus: ['103','105'].includes(item.subjectId) ? 'OFFERED' : 'NOT_OFFERED' })),
      requestable: window.status === 'OPEN' ? requestable.filter(subject => subject.subjectId !== '103' && !asked.has(subject.subjectId)) : [], requests: structuredClone(requests) };
    return data;
  },
  async create(input) {
    bodies.push(structuredClone(input));
    if (scenario === 'create-fail') throw new SubjectRequestApiError(409, 'ALREADY_REQUESTED', 'You have already requested this subject.');
    const subject = requestable.find(candidate => candidate.subjectId === input.subjectId)!;
    const created: StudentSubjectRequest = { requestId: String(nextId++), subjectId: subject.subjectId, code: subject.code, name: subject.name, semesterId: '204',
      reason: input.reason, notes: input.notes, createdAt: '2026-12-03T02:00:00.000Z', status: 'WAITING', remark: null };
    requests = [created, ...requests];
    return created;
  },
  async withdraw(requestId) {
    withdrawals.push(requestId);
    requests = requests.filter(row => row.requestId !== requestId);
  },
};

createRoot(document.getElementById('root')!).render(<SubjectRequestsPage client={client}/>);
