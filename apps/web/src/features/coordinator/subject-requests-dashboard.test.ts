import { describe, expect, it, vi } from 'vitest';
import type { OfferingDecisionSet, SubjectRequestCount, SubjectRequestList } from '../../../../../packages/shared/src/forecasting/offering-decisions';
import type { LiveSubjectStudents } from '../../../../../packages/shared/src/forecasting/live';
import { filterRequestGroups, groupRequests, loadRequestDashboard, requesterForecast, requestMetrics, type DashboardData } from './subject-requests-dashboard';

const scope = { programmeId: 5, learningCentreId: 1, targetSemesterId: 2 };
const date = '2026-12-20T00:00:00Z';
const subject = (id: number): SubjectRequestCount => ({ subjectId: id, subjectCode: 'SECJ' + id, subjectName: 'Subject ' + id, creditHours: 3, classType: null, requestCount: 2 });
const list = (id: number): SubjectRequestList => ({ scope, subjectId: id, subjectCode: 'SECJ' + id, subjectName: 'Subject ' + id, reply: null, requests: [
  { requestId: id * 10, studentId: 9, studentName: 'First Student', matricNo: null, reason: 'REPEATING', notes: null, createdAt: date },
  { requestId: id * 10 + 1, studentId: 11, studentName: 'Second Student', matricNo: null, reason: 'GRADUATION', notes: null, createdAt: date },
] });
const decisions = (ids: number[]): OfferingDecisionSet => ({
  scope, semester: { semesterId: 2, academicYear: '2026/2027', semesterNumber: 2, selectionOpensAt: null, selectionClosesAt: null },
  phase: 'OPEN', asOf: date, editable: true, decisions: [{ ...subject(1), status: 'APPROVED', decidedBy: 'test', decidedAt: date }],
  pickCounts: [], requestCounts: ids.map(subject),
});
const fixture = (): DashboardData => ({ decisions: decisions([1, 2]), lists: [list(1), list(2)] });

describe('coordinator request dashboard', () => {
  it('counts actual rows, all reason categories, approval and pending separately, with priority ordering', () => {
    const data = fixture();
    data.decisions.requestCounts = [{ ...subject(1), requestCount: 99 }, subject(2)];
    const groups = groupRequests(data);
    expect(requestMetrics(groups)).toEqual({ requests: 4, subjects: 2, pending: 2, notOffered: 1 });
    expect(groups[0]?.reasons).toEqual({ GRADUATION: 1, REPEATING: 1, PREREQUISITE: 0, TIMETABLE: 0, INTEREST: 0 });
    expect(groups[0]?.list.requests.map(row => row.reason)).toEqual(['GRADUATION', 'REPEATING']);
    expect(groups.map(row => row.status)).toEqual(['ACCEPTED', 'WAITING']);
  });
  it('reflects decline, undo, closed window, and approval precedence', () => {
    const data = fixture(), reply = { remark: 'No lecturer', repliedBy: 'test', repliedAt: date };
    data.lists = [list(1), { ...list(2), reply }];
    expect(groupRequests(data)[1]?.status).toBe('DECLINED');
    expect(groupRequests(data, new Map([[2, null]]))[1]?.status).toBe('WAITING');
    data.decisions.phase = 'CLOSED';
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
    const data = { students: [{ externalReference: 'PORTAL-9', outcome: 'SUPPORTED' }, { externalReference: 'A22EC0011', outcome: 'SUPPORTED' }] } as LiveSubjectStudents;
    expect(requesterForecast(data, 9)?.outcome).toBe('SUPPORTED');
    expect(requesterForecast(data, 11)).toBeUndefined();
    expect(requesterForecast(undefined, 9)).toBeUndefined();
  });
  it('uses the selected scope and at most four parallel reads', async () => {
    let active = 0, max = 0;
    const signal = new AbortController().signal;
    const client = { getDecisions: vi.fn(async () => decisions([1, 2, 3, 4, 5, 6])), getRequests: vi.fn(async (_scope: typeof scope, id: number) => {
      active++; max = Math.max(max, active);
      await Promise.resolve();
      active--; return list(id);
    }) };
    const data = await loadRequestDashboard(client, scope, signal);
    expect(client.getDecisions).toHaveBeenCalledWith(scope, signal);
    expect(client.getRequests.mock.calls.every(call => call[0] === scope)).toBe(true);
    expect(max).toBe(4);
    expect(data.lists).toHaveLength(6);
  });
  it('skips automatic offerings and Short-only records before loading student details', async () => {
    const set = decisions([1, 2, 3, 4]);
    set.requestCounts = [subject(1), { ...subject(2), hasScheduledClass: false }, { ...subject(3), outsideNormalScope: true }, subject(4)];
    set.decisions[0]!.hasScheduledClass = false;
    const client = { getDecisions: async () => set, getRequests: vi.fn(async (_scope: typeof scope, id: number) => list(id)) };
    const result = await loadRequestDashboard(client, scope, new AbortController().signal);
    expect(client.getRequests.mock.calls.map(call => call[1])).toEqual([4]);
    expect(requestMetrics(groupRequests(result)).subjects).toBe(1);
  });
  it('rejects a response for another centre or subject', async () => {
    const client = { getDecisions: async () => decisions([1]), getRequests: async () => ({ ...list(1), scope: { ...scope, learningCentreId: 99 } }) };
    await expect(loadRequestDashboard(client, scope, new AbortController().signal)).rejects.toThrow(/scope changed/);
    await expect(loadRequestDashboard({ ...client, getRequests: async () => list(2) }, scope, new AbortController().signal)).rejects.toThrow(/scope changed/);
  });
  it('stops new request reads when a scope load is aborted', async () => {
    const controller = new AbortController();
    const client = { getDecisions: vi.fn(async () => { controller.abort(); return decisions([1]); }), getRequests: vi.fn(async () => list(1)) };
    await expect(loadRequestDashboard(client, scope, controller.signal)).rejects.toMatchObject({ name: 'AbortError' });
    expect(client.getRequests).not.toHaveBeenCalled();
  });
});
