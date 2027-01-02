import type { ForecastScope } from '../../../../../packages/shared/src/forecasting/contracts';
import type { SubjectRequestDashboard, SubjectRequestList, SubjectRequestReply } from '../../../../../packages/shared/src/forecasting/offering-decisions';
import type { RequestEligibility } from '../../../../../packages/shared/src/forecasting/live';
import { SUBJECT_REQUEST_REASONS, subjectRequestStatus, compareRequestPriority, type SubjectRequestReason, type SubjectRequestStatus } from '../../../../../packages/shared/src/offerings/subject-requests';
import type { CoordinatorClient } from './client';

export interface RequestGroup {
  subject: Pick<SubjectRequestDashboard['subjects'][number], 'subjectId' | 'subjectName' | 'subjectCode' | 'creditHours'>;
  list: SubjectRequestList;
  offered: boolean;
  status: SubjectRequestStatus;
  reasons: Record<SubjectRequestReason, number>;
}

/** Never render a stale scope or a Short-semester response. */
export async function loadRequestDashboard(client: Pick<CoordinatorClient, 'getRequestDashboard'>, scope: ForecastScope, signal: AbortSignal) {
  signal.throwIfAborted();
  const data = await client.getRequestDashboard(scope, signal);
  signal.throwIfAborted();
  if (data.scope.programmeId !== scope.programmeId || data.scope.learningCentreId !== scope.learningCentreId
    || data.scope.targetSemesterId !== scope.targetSemesterId || data.semester.semesterId !== scope.targetSemesterId
    || data.semester.semesterType === 'SHORT' || data.semester.semesterNumber === 3) throw new Error('Subject request scope changed');
  return data;
}

/** Counts, decisions and requester rows come from the same snapshot. */
export function groupRequests(data: SubjectRequestDashboard, replies: ReadonlyMap<number, SubjectRequestReply | null> = new Map()): RequestGroup[] {
  return data.subjects.map(({ decision, requests, reply: originalReply, subjectId, subjectName, subjectCode, creditHours }) => {
    const subject = { subjectId, subjectName, subjectCode, creditHours };
    const reply = replies.has(subjectId) ? replies.get(subjectId) ?? null : originalReply;
    const list = { scope: data.scope, subjectId, subjectName, subjectCode, reply, requests };
    const reasons: Record<SubjectRequestReason, number> = { GRADUATION: 0, REPEATING: 0, PREREQUISITE: 0, TIMETABLE: 0, INTEREST: 0 };
    for (const request of list.requests) reasons[request.reason]++;
    return {
      subject, list: { ...list, requests: [...requests].sort(compareRequestPriority) },
      offered: decision === 'APPROVED',
      status: subjectRequestStatus({ decision, declined: reply !== null, phase: data.phase }),
      reasons,
    };
  }).sort((a, b) => b.list.requests.length - a.list.requests.length || a.subject.subjectCode.localeCompare(b.subject.subjectCode));
}

export function requestMetrics(groups: readonly RequestGroup[]) {
  return groups.reduce((result, group) => ({
    requests: result.requests + group.list.requests.length,
    subjects: result.subjects + 1,
    pending: result.pending + (group.status === 'WAITING' ? group.list.requests.length : 0),
    notOffered: result.notOffered + (group.offered ? 0 : 1),
  }), { requests: 0, subjects: 0, pending: 0, notOffered: 0 });
}

export function filterRequestGroups(groups: readonly RequestGroup[], query: string, status: string, reason: string) {
  const needle = query.trim().toLowerCase();
  return groups.filter(group => (!needle || [group.subject.subjectName, group.subject.subjectCode].some(value => value.toLowerCase().includes(needle)))
    && (!status || group.status === status)
    && (!reason || SUBJECT_REQUEST_REASONS.some(key => key === reason && group.reasons[key] > 0)));
}

export type ForecastStudent = RequestEligibility['students'][number];
/** The live system snapshot uses PORTAL-<student_id>, not a possibly non-unique matric number. */
export function requesterForecast(data: RequestEligibility | undefined, studentId: number): ForecastStudent | undefined {
  return data?.students.find(student => student.externalReference === 'PORTAL-' + studentId);
}
