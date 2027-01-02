import { describe, expect, it, vi } from 'vitest';
import type { SubjectRequestDashboard, SubjectRequestList } from '../../../../../packages/shared/src/forecasting/offering-decisions';
import type { RequestEligibility } from '../../../../../packages/shared/src/forecasting/live';
import { filterRequestGroups, groupRequests, loadRequestDashboard, requesterForecast, requestMetrics } from './subject-requests-dashboard';

const scope = { programmeId: 5, learningCentreId: 1, targetSemesterId: 2 };
const date = '2026-12-20T00:00:00Z';
const list = (id: number): SubjectRequestList => ({ scope, subjectId: id, subjectCode: 'SECJ' + id, subjectName: 'Subject ' + id, reply: null, requests: [
  { requestId: id * 10, studentId: 9, studentName: 'First Student', matricNo: null, reason: 'REPEATING', notes: null, createdAt: date },
  { requestId: id * 10 + 1, studentId: 11, studentName: 'Second Student', matricNo: null, reason: 'GRADUATION', notes: null, createdAt: date },
] });
const fixture = (ids = [1, 2]): SubjectRequestDashboard => ({
  scope, semester: { semesterId: 2, academicYear: '2026/2027', semesterNumber: 2, selectionOpensAt: null, selectionClosesAt: null },
  phase: 'OPEN', asOf: date, editable: true,
  subjects: ids.map(id => ({ ...list(id), creditHours: 3, decision: id === 1 ? 'APPROVED' : 'PENDING' })),
});

describe('coordinator request dashboard', () => {
  it('counts actual rows, all reason categories, approval and pending separately, with priority ordering', () => {
    const data = fixture();
    const groups = groupRequests(data);
    expect(requestMetrics(groups)).toEqual({ requests: 4, subjects: 2, pending: 2, notOffered: 1 });
    expect(groups[0]?.reasons).toEqual({ GRADUATION: 1, REPEATING: 1, PREREQUISITE: 0, TIMETABLE: 0, INTEREST: 0 });
    expect(groups[0]?.list.requests.map(row => row.reason)).toEqual(['GRADUATION', 'REPEATING']);
    expect(groups.map(row => row.status)).toEqual(['ACCEPTED', 'WAITING']);
  });
  it('reflects decline, undo, closed window, and approval precedence', () => {
    const data = fixture(), reply = { remark: 'No lecturer', repliedBy: 'test', repliedAt: date };
    data.subjects[1]!.reply = reply;
    expect(groupRequests(data)[1]?.status).toBe('DECLINED');
    expect(groupRequests(data, new Map([[2, null]]))[1]?.status).toBe('WAITING');
    data.phase = 'CLOSED';
    expect(groupRequests(data, new Map([[1, reply], [2, null]])).map(row => row.status)).toEqual(['ACCEPTED', 'NOT_OFFERED']);
  });
  it('filters subject name/code, status and reason without changing scope totals', () => {
    const groups = groupRequests(fixture());
    expect(filterRequestGroups(groups, ' secj2 ', 'WAITING', 'GRADUATION')).toHaveLength(1);
    expect(filterRequestGroups(groups, 'subject 2', 'ACCEPTED', '')).toHaveLength(0);
    expect(filterRequestGroups(groups, '', '', 'TIMETABLE')).toHaveLength(0);
    expect(requestMetrics(groups).requests).toBe(4);
  });
  it('returns only matching portal identities; no ambiguous matric-based matching', () => {
    const data = { students: [{ externalReference: 'PORTAL-9', outcome: 'SUPPORTED' }, { externalReference: 'A22EC0011', outcome: 'SUPPORTED' }] } as RequestEligibility;
    expect(requesterForecast(data, 9)?.outcome).toBe('SUPPORTED');
    expect(requesterForecast(data, 11)).toBeUndefined();
    expect(requesterForecast(undefined, 9)).toBeUndefined();
  });
  it.each([0, 1, 10, 36])('uses one scoped dashboard read for %i requested subjects', async count => {
    const dashboard = fixture(Array.from({ length: count }, (_, i) => i + 1));
    const client = { getRequestDashboard: vi.fn(async () => dashboard) };
    const signal = new AbortController().signal;
    const data = await loadRequestDashboard(client, scope, signal);
    expect(client.getRequestDashboard).toHaveBeenCalledExactlyOnceWith(scope, signal);
    expect(groupRequests(data)).toHaveLength(count);
  });
  it('rejects a different scope, a stale target or a Short semester', async () => {
    const data = fixture();
    for (const stale of [
      { ...data, scope: { ...scope, learningCentreId: 99 } },
      { ...data, scope: { ...scope, programmeId: 6 } },
      { ...data, scope: { ...scope, targetSemesterId: 3 } },
      { ...data, semester: { ...data.semester, semesterId: 3 } },
      { ...data, semester: { ...data.semester, semesterType: 'SHORT' as const } },
    ]) await expect(loadRequestDashboard({ getRequestDashboard: async () => stale }, scope, new AbortController().signal)).rejects.toThrow(/scope changed/);
  });
  it('ignores a late response and starts no work after cancellation', async () => {
    const controller = new AbortController();
    const client = { getRequestDashboard: vi.fn(async () => { controller.abort(); return fixture(); }) };
    await expect(loadRequestDashboard(client, scope, controller.signal)).rejects.toMatchObject({ name: 'AbortError' });
    await expect(loadRequestDashboard(client, scope, controller.signal)).rejects.toMatchObject({ name: 'AbortError' });
    expect(client.getRequestDashboard).toHaveBeenCalledTimes(1);
  });
});
