/** In-memory stand-in for the offering decisions repository, used by route tests only (never imported by production code). */
import type { ClassType, ForecastScope } from '../../../../../packages/shared/src/forecasting/contracts';
import type { OfferingDecisionAuditEntry, SubjectRequestList, SubjectRequestReply } from '../../../../../packages/shared/src/forecasting/offering-decisions';
import { ForecastingError } from './errors';
import type { DecisionRow, OfferingDecisionsRepository, PickerRow } from './decisions-contracts';
import type { OfferingPickLimits } from '../../../../../packages/shared/src/offerings/offerings';

export interface FakeDecisionSubject { subjectCode: string; subjectName: string; creditHours: number; classType: ClassType }

export function fakeDecisionsRepository(subjects: Map<number, FakeDecisionSubject>) {
  const decisions = new Map<string, DecisionRow>();
  const audit: OfferingDecisionAuditEntry[] = [];
  // Picks and the withdrawal records, keyed like the decisions.
  const picks = new Map<string, PickerRow[]>();
  const withdrawals: Array<{ auditId: number; studentId: number; subjectId: number }> = [];
  const requests = new Map<string, SubjectRequestList['requests']>();
  const replies = new Map<string, SubjectRequestReply>();
  const rosters = new Map<string, { students: PickerRow[]; limits: OfferingPickLimits | null }>();
  let nextAudit = 1; let tick = 0;
  const clock = () => new Date(Date.UTC(2026, 10, 1, 12, 0, tick++)).toISOString();
  const scopeKey = (scope: ForecastScope) => scope.programmeId + ':' + scope.learningCentreId + ':' + scope.targetSemesterId;

  const repository: OfferingDecisionsRepository = {
    get: async (scope) => [...decisions.entries()].filter(([key]) => key.startsWith(scopeKey(scope) + '|')).map(([, row]) => structuredClone(row))
      .sort((a, b) => a.subjectCode.localeCompare(b.subjectCode)),
    decide: async (input) => {
      const key = scopeKey(input.scope) + '|' + input.subjectId;
      const current = decisions.get(key)?.status ?? 'PENDING';
      if (current !== input.expectedStatus) throw new ForecastingError('DECISION_STALE');
      const meta = subjects.get(input.subjectId)!;
      if (input.status === 'PENDING') decisions.delete(key);
      else decisions.set(key, { subjectId: input.subjectId, ...meta, status: input.status, decidedBy: input.actor, decidedAt: clock() });
      // Leaving APPROVED withdraws the scoped picks, as the SQL repository does in the same transaction.
      const withdrawn = current === 'APPROVED' ? picks.get(key) ?? [] : [];
      if (withdrawn.length) picks.delete(key);
      const auditId = nextAudit++;
      for (const picker of withdrawn) withdrawals.push({ auditId, studentId: picker.studentId, subjectId: input.subjectId });
      audit.push({
        auditId, scope: { ...input.scope }, subjectId: input.subjectId, subjectCode: meta.subjectCode, subjectName: meta.subjectName,
        beforeStatus: current, afterStatus: input.status, importBatchId: input.importBatchId, affectedPicks: withdrawn.length, recordedBy: input.actor, recordedAt: clock(),
      });
      return { beforeStatus: current, afterStatus: input.status, affectedPicks: withdrawn.length };
    },
    listAudit: async (scope, limit, before) => audit.filter((entry) => scopeKey(entry.scope) === scopeKey(scope) && (before === null || entry.auditId < before))
      .sort((a, b) => b.auditId - a.auditId).slice(0, limit).map((entry) => structuredClone(entry)),
    pickCounts: async (scope) => [...picks.entries()].filter(([key, rows]) => key.startsWith(scopeKey(scope) + '|') && rows.length)
      .map(([key, rows]) => ({ subjectId: Number(key.split('|')[1]), pickCount: rows.length })).sort((a, b) => a.subjectId - b.subjectId),
    studentPicks: async (scope) => {
      const roster = rosters.get(scopeKey(scope)) ?? { students: [], limits: null };
      const scoped = [...picks.entries()].filter(([key]) => key.startsWith(scopeKey(scope) + '|'));
      const students = roster.students.map((student) => ({
        ...student,
        picks: scoped.filter(([, rows]) => rows.some((row) => row.studentId === student.studentId)).map(([key]) => {
          const subjectId = Number(key.split('|')[1]); const meta = subjects.get(subjectId)!;
          return { subjectId, subjectCode: meta.subjectCode, subjectName: meta.subjectName, creditHours: meta.creditHours };
        }).sort((a, b) => a.subjectCode.localeCompare(b.subjectCode)),
      })).sort((a, b) => a.studentName.localeCompare(b.studentName) || a.studentId - b.studentId);
      return { limits: roster.limits ? { ...roster.limits } : null, students };
    },
    pickers: async (scope, subjectId) => [...(picks.get(scopeKey(scope) + '|' + subjectId) ?? [])]
      .sort((a, b) => a.studentName.localeCompare(b.studentName) || a.studentId - b.studentId),
    requestCounts: async (scope) => [...requests.entries()].filter(([key, rows]) => key.startsWith(scopeKey(scope) + '|') && rows.length)
      .map(([key, rows]) => { const subjectId = Number(key.split('|')[1]); return { subjectId, ...subjects.get(subjectId)!, requestCount: rows.length }; })
      .sort((a, b) => a.subjectCode.localeCompare(b.subjectCode)),
    requests: async (scope, subjectId) => structuredClone(requests.get(scopeKey(scope) + '|' + subjectId) ?? []),
    reply: async (scope, subjectId) => structuredClone(replies.get(scopeKey(scope) + '|' + subjectId) ?? null),
    setReply: async (scope, subjectId, remark, actor) => { replies.set(scopeKey(scope) + '|' + subjectId, { remark, repliedBy: actor, repliedAt: clock() }); },
    deleteReply: async (scope, subjectId) => { replies.delete(scopeKey(scope) + '|' + subjectId); },
  };
  const seedPicks = (scope: ForecastScope, subjectId: number, students: PickerRow[]) => { picks.set(scopeKey(scope) + '|' + subjectId, students.map((student) => ({ ...student }))); };
  const seedRequests = (scope: ForecastScope, subjectId: number, rows: SubjectRequestList['requests']) => { requests.set(scopeKey(scope) + '|' + subjectId, rows.map((row) => ({ ...row }))); };
  const seedRoster = (scope: ForecastScope, students: PickerRow[], limits: OfferingPickLimits | null) => { rosters.set(scopeKey(scope), { students: students.map((student) => ({ ...student })), limits }); };
  return { repository, decisions, audit, picks, withdrawals, seedPicks, seedRequests, seedRoster, replies };
}
