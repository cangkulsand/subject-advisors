/** In-memory stand-in for the offering decisions repository, used by route tests only (never imported by production code). */
import type { ClassType, ForecastScope } from '../../../../../packages/shared/src/forecasting/contracts';
import type { OfferingDecisionAuditEntry, SubjectRequestList, SubjectRequestReply } from '../../../../../packages/shared/src/forecasting/offering-decisions';
import { effectiveOfferingGroup, type OfferingGroup } from '../../../../../packages/shared/src/offerings/groups';
import { ForecastingError } from './errors';
import type { DecisionRow, OfferingDecisionsRepository, PickerRow } from './decisions-contracts';
import type { OfferingPickLimits } from '../../../../../packages/shared/src/offerings/offerings';

export interface FakeDecisionSubject { subjectCode: string; subjectName: string; creditHours: number; classType: ClassType; subjectCategory?: string | null }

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

  const countClashes = (scope: ForecastScope, subjectId: number, group: OfferingGroup): number => {
    if (typeof group !== 'number' || group < 1) return 0;
    const prefix = scopeKey(scope) + '|';
    const picked = picks.get(prefix + subjectId) ?? [];
    if (!picked.length) return 0;
    const sameGroupOtherSubjectIds = new Set(
      [...decisions.entries()]
        .filter(([key, row]) => key.startsWith(prefix) && row.subjectId !== subjectId && row.status === 'APPROVED' && row.group === group)
        .map(([, row]) => row.subjectId),
    );
    if (!sameGroupOtherSubjectIds.size) return 0;
    let clashes = 0;
    for (const student of picked) {
      const hasOther = [...sameGroupOtherSubjectIds].some((otherId) =>
        (picks.get(prefix + otherId) ?? []).some((p) => p.studentId === student.studentId),
      );
      if (hasOther) clashes++;
    }
    return clashes;
  };

  const repository: OfferingDecisionsRepository = {
    get: async (scope) => [...decisions.entries()].filter(([key]) => key.startsWith(scopeKey(scope) + '|')).map(([, row]) => structuredClone(row))
      .sort((a, b) => a.subjectCode.localeCompare(b.subjectCode)),
    applyGroups: async ({ scope, changes, actor, maxSubjects }) => {
      for (const change of changes) await repository.decide({ scope, actor, maxSubjects, ...change,
        status: 'APPROVED', expectedGroup: null, importBatchId: null });
    },
    decide: async (input) => {
      const key = scopeKey(input.scope) + '|' + input.subjectId;
      const existing = decisions.get(key);
      const currentStatus = existing?.status ?? 'PENDING';
      const currentGroup: OfferingGroup = existing?.group ?? null;
      const effectiveCurrentGroup = effectiveOfferingGroup(currentGroup, input.maxSubjects);
      const groupMatches = currentGroup === input.expectedGroup
        || (input.expectedStatus === 'APPROVED' && input.expectedGroup === null && effectiveCurrentGroup === null);
      if (currentStatus !== input.expectedStatus || !groupMatches) throw new ForecastingError('DECISION_STALE');
      const meta = subjects.get(input.subjectId)!;
      if (input.status === 'PENDING') decisions.delete(key);
      else decisions.set(key, { subjectId: input.subjectId, ...meta, status: input.status, group: input.group, decidedBy: input.actor, decidedAt: clock() });
      // Leaving APPROVED withdraws the scoped picks; moving APPROVED -> APPROVED keeps picks intact.
      const leavingApproved = currentStatus === 'APPROVED' && input.status !== 'APPROVED';
      const withdrawn = leavingApproved ? picks.get(key) ?? [] : [];
      if (withdrawn.length) picks.delete(key);
      const clashingStudents = input.status === 'APPROVED' ? countClashes(input.scope, input.subjectId, input.group) : 0;
      const auditId = nextAudit++;
      for (const picker of withdrawn) withdrawals.push({ auditId, studentId: picker.studentId, subjectId: input.subjectId });
      audit.push({
        auditId, scope: { ...input.scope }, subjectId: input.subjectId, subjectCode: meta.subjectCode, subjectName: meta.subjectName,
        beforeStatus: currentStatus, afterStatus: input.status, beforeGroup: input.expectedGroup, afterGroup: input.group,
        importBatchId: input.importBatchId, affectedPicks: withdrawn.length, recordedBy: input.actor, recordedAt: clock(),
      });
      return {
        beforeStatus: currentStatus, afterStatus: input.status, beforeGroup: input.expectedGroup, afterGroup: input.group,
        affectedPicks: withdrawn.length, clashingStudents,
      };
    },
    moveImpact: async (scope, subjectId, group) => {
      const picked = picks.get(scopeKey(scope) + '|' + subjectId) ?? [];
      return { pickedCount: picked.length, clashingStudents: countClashes(scope, subjectId, group) };
    },
    listAudit: async (scope, limit, before) => audit.filter((entry) => scopeKey(entry.scope) === scopeKey(scope) && (before === null || entry.auditId < before))
      .sort((a, b) => b.auditId - a.auditId).slice(0, limit).map((entry) => structuredClone(entry)),
    pickCounts: async (scope) => [...picks.entries()].filter(([key, rows]) => key.startsWith(scopeKey(scope) + '|') && rows.length)
      .map(([key, rows]) => ({ subjectId: Number(key.split('|')[1]), pickCount: rows.length })).sort((a, b) => a.subjectId - b.subjectId),
    studentPicks: async (scope) => {
      const prefix = scopeKey(scope) + '|';
      const roster = rosters.get(scopeKey(scope)) ?? { students: [], limits: null };
      const scoped = [...picks.entries()].filter(([key]) => key.startsWith(prefix));
      const students = roster.students.map((student) => ({
        ...student,
        picks: scoped.filter(([, rows]) => rows.some((row) => row.studentId === student.studentId)).map(([key]) => {
          const subjectId = Number(key.split('|')[1]); const meta = subjects.get(subjectId)!;
          const decision = decisions.get(prefix + subjectId);
          const group = decision?.status === 'APPROVED' ? effectiveOfferingGroup(decision.group ?? null, roster.limits?.maxSubjects) : null;
          return { subjectId, subjectCode: meta.subjectCode, subjectName: meta.subjectName, creditHours: meta.creditHours, group };
        }).sort((a, b) => a.subjectCode.localeCompare(b.subjectCode)),
      })).sort((a, b) => a.studentName.localeCompare(b.studentName) || a.studentId - b.studentId);
      return { limits: roster.limits ? { ...roster.limits } : null, students };
    },
    pickers: async (scope, subjectId) => {
      const prefix = scopeKey(scope) + '|';
      const roster = rosters.get(scopeKey(scope));
      const decision = decisions.get(prefix + subjectId);
      const group = decision?.status === 'APPROVED' ? effectiveOfferingGroup(decision.group ?? null, roster?.limits?.maxSubjects) : null;
      const sameGroupOtherIds = typeof group === 'number'
        ? [...decisions.entries()]
          .filter(([key, row]) => key.startsWith(prefix) && row.subjectId !== subjectId && row.status === 'APPROVED' && effectiveOfferingGroup(row.group ?? null, roster?.limits?.maxSubjects) === group)
          .map(([, row]) => row.subjectId)
        : [];
      return [...(picks.get(prefix + subjectId) ?? [])]
        .map((row) => ({
          ...row,
          clash: sameGroupOtherIds.some((otherId) => (picks.get(prefix + otherId) ?? []).some((p) => p.studentId === row.studentId)),
        }))
        .sort((a, b) => a.studentName.localeCompare(b.studentName) || a.studentId - b.studentId);
    },
    requestCounts: async (scope) => [...requests.entries()].filter(([key, rows]) => key.startsWith(scopeKey(scope) + '|') && rows.length)
      .map(([key, rows]) => { const subjectId = Number(key.split('|')[1]); return { subjectId, ...subjects.get(subjectId)!, requestCount: rows.length }; })
      .sort((a, b) => a.subjectCode.localeCompare(b.subjectCode)),
    requestDashboard: async scope => [...requests.entries()].flatMap(([key, rows]) => {
      if (!key.startsWith(scopeKey(scope) + '|') || !rows.length) return [];
      const subjectId = Number(key.split('|')[1]);
      const subject = subjects.get(subjectId);
      if (!subject) return [];
      return [{ subjectId, subjectName: subject.subjectName, subjectCode: subject.subjectCode, creditHours: subject.creditHours,
        decision: decisions.get(key)?.status ?? 'PENDING', requests: structuredClone(rows), reply: structuredClone(replies.get(key) ?? null) }];
    }),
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
