import type { ForecastScope } from '../../../../../packages/shared/src/forecasting/contracts';
import type { OfferingDecisionSet, SubjectRequestCount, SubjectRequestList, SubjectRequestReply } from '../../../../../packages/shared/src/forecasting/offering-decisions';
import type { LiveSubjectStudents } from '../../../../../packages/shared/src/forecasting/live';
import { SUBJECT_REQUEST_REASONS, subjectRequestStatus, compareRequestPriority, type SubjectRequestReason, type SubjectRequestStatus } from '../../../../../packages/shared/src/offerings/subject-requests';
import type { CoordinatorClient } from './client';

export interface RequestGroup {
  subject: SubjectRequestCount;
  list: SubjectRequestList;
  offered: boolean;
  status: SubjectRequestStatus;
  reasons: Record<SubjectRequestReason, number>;
}

export interface DashboardData {
  decisions: OfferingDecisionSet;
  lists: SubjectRequestList[];
}

/** Existing no-store, scope-authorized endpoints. Bound concurrency so many requested subjects do not flood the API. */
export async function loadRequestDashboard(client: Pick<CoordinatorClient, 'getDecisions' | 'getRequests'>, scope: ForecastScope, signal: AbortSignal): Promise<DashboardData> {
  const sameScope = (value: ForecastScope) => value.programmeId === scope.programmeId
    && value.learningCentreId === scope.learningCentreId && value.targetSemesterId === scope.targetSemesterId;
  const decisions = await client.getDecisions(scope, signal);
  if (!sameScope(decisions.scope) || decisions.semester.semesterType === 'SHORT') throw new Error('Scope changed');
  const lists: SubjectRequestList[] = [];
  const hidden = new Set(decisions.decisions.filter(row => row.outsideNormalScope || row.hasScheduledClass === false).map(row => row.subjectId));
  const subjects = decisions.requestCounts.filter(item => item.requestCount > 0 && !item.outsideNormalScope
    && item.hasScheduledClass !== false && !hidden.has(item.subjectId));
  for (let start = 0; start < subjects.length; start += 4) {
    signal.throwIfAborted();
    const batch = await Promise.all(subjects.slice(start, start + 4).map(subject => client.getRequests(scope, subject.subjectId, signal)));
    if (batch.some((list, index) => !sameScope(list.scope) || list.subjectId !== subjects[start + index]?.subjectId)) {
      throw new Error('Subject request scope changed');
    }
    lists.push(...batch);
  }
  signal.throwIfAborted();
  return { decisions, lists };
}

/** Count actual loaded request rows; avoid mixing counts from different moments on mutable data. */
export function groupRequests(data: DashboardData, replies: ReadonlyMap<number, SubjectRequestReply | null> = new Map()): RequestGroup[] {
  const decisions = new Map(data.decisions.decisions.map(item => [item.subjectId, item.status]));
  const metadata = new Map(data.decisions.requestCounts.map(subject => [subject.subjectId, subject]));
  return data.lists.flatMap(list => {
    const subject = metadata.get(list.subjectId);
    if (!subject || !list.requests.length) return [];
    const reply = replies.has(list.subjectId) ? replies.get(list.subjectId) ?? null : list.reply;
    const decision = decisions.get(list.subjectId) ?? 'PENDING';
    const reasons: Record<SubjectRequestReason, number> = { GRADUATION: 0, REPEATING: 0, PREREQUISITE: 0, TIMETABLE: 0, INTEREST: 0 };
    for (const request of list.requests) reasons[request.reason]++;
    return [{
      subject, list: { ...list, reply, requests: [...list.requests].sort(compareRequestPriority) },
      offered: decision === 'APPROVED',
      status: subjectRequestStatus({ decision, declined: reply !== null, phase: data.decisions.phase }),
      reasons,
    }];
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

export type ForecastStudent = LiveSubjectStudents['students'][number];
/** The live system snapshot uses PORTAL-<student_id>, not a possibly non-unique matric number. */
export function requesterForecast(data: LiveSubjectStudents | undefined, studentId: number): ForecastStudent | undefined {
  return data?.students.find(student => student.externalReference === 'PORTAL-' + studentId);
}
