import type { ClassType, ForecastScope, Int32Id, SemesterOption } from './contracts';
import type { SelectionPhase, SelectionWindow } from './selection-window';
import type { SubjectRequestReason } from '../offerings/subject-requests';
import type { OfferingGroup } from '../offerings/groups';

/** No stored row means PENDING; only APPROVED and REMOVED are stored. */
export const OFFERING_DECISION_STATUSES = ['PENDING', 'APPROVED', 'REMOVED'] as const;
export type OfferingDecisionStatus = (typeof OFFERING_DECISION_STATUSES)[number];

export interface OfferingDecision {
  subjectId: Int32Id;
  subjectCode: string;
  subjectName: string;
  creditHours: number;
  classType: ClassType;
  status: 'APPROVED' | 'REMOVED';
  /** Numbered timetable group, 'NONE' for automatic offerings, or null for Not set / REMOVED. */
  group?: OfferingGroup;
  subjectCategory?: string | null;
  hasScheduledClass?: boolean;
  outsideNormalScope?: boolean;
  decidedBy: string;
  decidedAt: string;
}

export interface OfferingDecisionSet {
  scope: ForecastScope;
  semester: SemesterOption & SelectionWindow;
  phase: SelectionPhase;
  asOf: string;
  /** True only for the next semester while selection has not closed. */
  editable: boolean;
  decisions: OfferingDecision[];
  /** Students who picked each decided subject in this scope; subjects nobody picked are absent. */
  pickCounts: Array<{ subjectId: Int32Id; pickCount: number }>;
  /** Students who asked for each subject to be offered in this scope (S4-P004-004); subjects nobody asked for are absent. */
  requestCounts: SubjectRequestCount[];
}
export interface SubjectRequestCount { subjectId: Int32Id; subjectCode: string; subjectName: string; creditHours: number; classType: ClassType; subjectCategory?: string | null; hasScheduledClass?: boolean; outsideNormalScope?: boolean; requestCount: number }
/** One subject's requests in a scope, highest priority first, and the coordinator's decline if any (S4-P004-004). */
export interface SubjectRequestList {
  scope: ForecastScope;
  subjectId: Int32Id;
  subjectCode: string;
  subjectName: string;
  requests: Array<{ requestId: number; studentId: number; studentName: string; matricNo: string | null; reason: SubjectRequestReason; notes: string | null; createdAt: string }>;
  reply: SubjectRequestReply | null;
}
/** The dashboard has one scope and one window for all requested subjects. */
export interface SubjectRequestDashboard extends Pick<OfferingDecisionSet, 'scope' | 'semester' | 'phase' | 'asOf' | 'editable'> {
  subjects: Array<Omit<SubjectRequestList, 'scope'> & { creditHours: number; decision: OfferingDecisionStatus }>;
}

export interface SubjectRequestReply { remark: string; repliedBy: string; repliedAt: string }
export interface RequestReplyInput { scope: ForecastScope; remark: string }

export interface DecideOfferingRequest {
  scope: ForecastScope;
  subjectId: Int32Id;
  /** The status to set; PENDING removes the stored decision. */
  status: OfferingDecisionStatus;
  /** The status the caller last saw; a different current status is a stale change (409 DECISION_STALE). */
  expectedStatus: OfferingDecisionStatus;
  /** Manual approval requires 1..maxSubjects for scheduled classes. Automatic offerings are read-only. */
  group?: OfferingGroup;
  /** The group the caller last saw when expectedStatus is APPROVED; guards concurrent moves (409 DECISION_STALE). */
  expectedGroup?: OfferingGroup;
  /** The snapshot shown when deciding, kept in the audit. */
  importBatchId: Int32Id | null;
}

export interface DecideOfferingResult {
  subjectId: Int32Id;
  beforeStatus: OfferingDecisionStatus;
  afterStatus: OfferingDecisionStatus;
  beforeGroup?: OfferingGroup;
  afterGroup?: OfferingGroup;
  affectedPicks: number;
  clashingStudents?: number;
  phase: SelectionPhase;
}

export interface OfferingDecisionAuditEntry {
  auditId: number;
  scope: ForecastScope;
  subjectId: Int32Id;
  subjectCode: string;
  subjectName: string;
  beforeStatus: OfferingDecisionStatus;
  afterStatus: OfferingDecisionStatus;
  beforeGroup?: OfferingGroup;
  afterGroup?: OfferingGroup;
  importBatchId: Int32Id | null;
  affectedPicks: number;
  recordedBy: string;
  /** The recorder holds SYSTEM_ADMIN (a decision made in View as Coordinator, S3-P004-033). */
  recordedByAdmin?: boolean;
  recordedAt: string;
}

export interface MoveImpact {
  scope: ForecastScope;
  subjectId: Int32Id;
  subjectCode: string;
  /** Move previews enforce the same target restriction as DecideOfferingRequest.group. */
  group: number | 'NONE';
  pickedCount: number;
  clashingStudents: number;
}

export interface DecisionPicker {
  studentId: number;
  studentName: string;
  matricNo: string | null;
  /** Sign-in email, shown when there is no matric number or for contacting the student; null when unavailable. */
  email: string | null;
  /** True when the student has another approved subject in the same numbered group (S4-P004-027). */
  clash?: boolean;
}

/** Students who picked one subject in a scope (personal data: served `no-store`). Sorted by name, then student id. */
export interface DecisionPickers {
  scope: ForecastScope;
  subjectId: Int32Id;
  subjectCode: string;
  subjectName: string;
  pickCount: number;
  /** False when the sign-in emails could not be read; matric numbers are still returned. */
  emailsAvailable: boolean;
  pickers: DecisionPicker[];
}
