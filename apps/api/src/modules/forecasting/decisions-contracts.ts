import type { ForecastScope, Int32Id } from '../../../../../packages/shared/src/forecasting/contracts';
import type { OfferingDecision, OfferingDecisionAuditEntry, OfferingDecisionStatus, SubjectRequestCount, SubjectRequestDashboard, SubjectRequestList, SubjectRequestReply } from '../../../../../packages/shared/src/forecasting/offering-decisions';
import type { GroupChange } from '../../../../../packages/shared/src/forecasting/smart-groups';
import type { StudentPick } from '../../../../../packages/shared/src/forecasting/student-picks';
import type { OfferingPickLimits } from '../../../../../packages/shared/src/offerings/offerings';
import type { OfferingGroup } from '../../../../../packages/shared/src/offerings/groups';

/** One stored decision (`offering_decision`); no row means Pending. */
export type DecisionRow = OfferingDecision;

export interface DecideInput {
  scope: ForecastScope;
  subjectId: Int32Id;
  /** The status the caller saw; the transaction aborts with DECISION_STALE when the stored one differs. */
  expectedStatus: OfferingDecisionStatus;
  status: OfferingDecisionStatus;
  /** Target group when status is APPROVED (1..maxSubjects or 'NONE'); null otherwise (S4-P004-027). */
  group: OfferingGroup;
  /** The group the caller last saw when expectedStatus is APPROVED; guards concurrent moves (409 DECISION_STALE). */
  expectedGroup: OfferingGroup;
  /** Target semester max_subjects (upper bound for effective groups; defaults to 9 when unconfigured). */
  maxSubjects: number;
  actor: string;
  importBatchId: Int32Id | null;
}
/** One student who picked a subject in a scope. */
export interface PickerRow { studentId: number; studentName: string; matricNo: string | null; clash?: boolean }
/** A student of the scope's roster with their picks for the target semester (S4-P004-015). */
export interface StudentPickRow extends PickerRow { picks: StudentPick[] }
export interface DecideOutcome {
  beforeStatus: OfferingDecisionStatus;
  afterStatus: OfferingDecisionStatus;
  beforeGroup: OfferingGroup;
  afterGroup: OfferingGroup;
  affectedPicks: number;
  clashingStudents: number;
}
export interface MoveImpactCounts { pickedCount: number; clashingStudents: number }

/**
 * Data access for coordinator offering decisions. `decide` is one atomic transaction that also writes the audit and,
 * when an approved subject stops being approved, withdraws the scoped student picks and records the withdrawals.
 */
export interface OfferingDecisionsRepository {
  applyGroups(input: {
    scope: ForecastScope; actor: string; maxSubjects: number; maxCredits: number; phase: 'OPEN' | 'PLANNING';
    expected: DecisionRow[]; changes: GroupChange[];
    curriculumIds: number[]; lockIds: number[];
  }): Promise<void>;
  get(scope: ForecastScope): Promise<DecisionRow[]>;
  decide(input: DecideInput): Promise<DecideOutcome>;
  /** Dry-run impact of moving an approved subject to a group (counts only; S4-P004-027). */
  moveImpact(scope: ForecastScope, subjectId: Int32Id, group: number | 'NONE'): Promise<MoveImpactCounts>;
  /** Newest first, keyset by audit id. */
  listAudit(scope: ForecastScope, limit: number, beforeAuditId: number | null): Promise<OfferingDecisionAuditEntry[]>;
  /** Picks per subject for the scope (programme + centre + semester); subjects nobody picked are absent. */
  pickCounts(scope: ForecastScope): Promise<Array<{ subjectId: Int32Id; pickCount: number }>>;
  /** Students who picked the subject in the scope, sorted by name then id. */
  pickers(scope: ForecastScope, subjectId: Int32Id): Promise<PickerRow[]>;
  /** Every student whose profile is in the programme and centre, with their picks (empty when none), sorted by name then id; plus the target semester's pick limits. */
  studentPicks(scope: ForecastScope): Promise<{ limits: OfferingPickLimits | null; students: StudentPickRow[] }>;
  /** Subject requests (S4-P004-004): counts per subject in the scope, one subject's requests (unsorted), and its decline. */
  requestDashboard(scope: ForecastScope): Promise<SubjectRequestDashboard['subjects']>;
  requestCounts(scope: ForecastScope): Promise<SubjectRequestCount[]>;
  requests(scope: ForecastScope, subjectId: Int32Id): Promise<SubjectRequestList['requests']>;
  reply(scope: ForecastScope, subjectId: Int32Id): Promise<SubjectRequestReply | null>;
  /** Insert or replace the subject's decline. */
  setReply(scope: ForecastScope, subjectId: Int32Id, remark: string, actor: string): Promise<void>;
  deleteReply(scope: ForecastScope, subjectId: Int32Id): Promise<void>;
}
