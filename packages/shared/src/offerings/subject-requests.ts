import type { OfferingSemester, OfferingSubject, OfferingWindow } from './offerings';
import { evaluateOfferingEligibility, type EligibilityHistory } from './eligibility';
import { shownAsTakenOrExempted, shownInOfferingSemester } from './display';
import type { SelectionPhase } from '../forecasting/selection-window';

/**
 * Subject requests (S4-P004-004 / S4-P004-005, FR-H18 / FR-C7). A student asks the coordinator to offer a curriculum subject
 * that is not approved for the coordinator's next regular semester. The status is derived from the coordinator's decision and
 * an optional decline, never stored.
 */
export const SUBJECT_REQUEST_REASONS = ['GRADUATION', 'REPEATING', 'PREREQUISITE', 'TIMETABLE', 'INTEREST'] as const;
export type SubjectRequestReason = (typeof SUBJECT_REQUEST_REASONS)[number];
export const SUBJECT_REQUEST_REASON_LABELS: Record<SubjectRequestReason, { label: string; tag: 'Highest priority' | 'High priority' | null }> = {
  GRADUATION: { label: 'Required for graduation this semester', tag: 'Highest priority' },
  REPEATING: { label: 'Failed / repeating subject', tag: 'High priority' },
  PREREQUISITE: { label: "Prerequisite for next semester's subjects", tag: null },
  TIMETABLE: { label: 'Timetable clash with current available sections', tag: null },
  INTEREST: { label: 'Elective / personal interest', tag: null },
};
export const SUBJECT_REQUEST_NOTES_MAX = 500;
export const SUBJECT_REQUEST_REMARK_MAX = 300;
export type SubjectRequestStatus = 'WAITING' | 'ACCEPTED' | 'DECLINED' | 'NOT_OFFERED';
export const SUBJECT_REQUEST_STATUS_LABELS: Record<SubjectRequestStatus, string> = { WAITING: 'Waiting', ACCEPTED: 'Accepted', DECLINED: 'Declined', NOT_OFFERED: 'Not offered' };
export const SUBJECT_REQUEST_NOTICE = "A request doesn't guarantee the subject will be offered.";

export interface RequestableSubject { subjectId: string; curriculumSubjectId: string; code: string; name: string; creditHours: number; prerequisiteNotice: string[]; otherRequests: number }
export interface StudentSubjectRequest {
  requestId: string; subjectId: string; code: string; name: string; semesterId: string;
  reason: SubjectRequestReason; notes: string | null; createdAt: string; status: SubjectRequestStatus; remark: string | null;
}
export interface SubjectRequestsPageData { window: OfferingWindow; semester: OfferingSemester | null; requestable: RequestableSubject[]; requests: StudentSubjectRequest[] }
export interface CreateSubjectRequestInput { subjectId: string; reason: SubjectRequestReason; notes: string | null }

export function validateCreateSubjectRequest(body: unknown): { ok: true; value: CreateSubjectRequestInput } | { ok: false; error: string } {
  if (typeof body !== 'object' || body === null || Array.isArray(body)) return { ok: false, error: 'The request must be a JSON object.' };
  const r = body as Record<string, unknown>;
  if (Object.keys(r).some(key => !['subjectId', 'reason', 'notes'].includes(key))) return { ok: false, error: 'Only subjectId, reason and notes are allowed.' };
  if (typeof r.subjectId !== 'string' || !/^[1-9]\d{0,9}$/.test(r.subjectId)) return { ok: false, error: 'Choose a subject.' };
  if (typeof r.reason !== 'string' || !(SUBJECT_REQUEST_REASONS as readonly string[]).includes(r.reason)) return { ok: false, error: 'Choose a reason.' };
  if (r.notes !== undefined && r.notes !== null && typeof r.notes !== 'string') return { ok: false, error: 'Notes must be text.' };
  const notes = typeof r.notes === 'string' && r.notes.trim() ? r.notes.trim() : null;
  if (notes && notes.length > SUBJECT_REQUEST_NOTES_MAX) return { ok: false, error: `Notes can be at most ${SUBJECT_REQUEST_NOTES_MAX} characters.` };
  return { ok: true, value: { subjectId: r.subjectId, reason: r.reason as SubjectRequestReason, notes } };
}

/** Curriculum subjects a student may request: not taken, shown in this semester type, offerable, not approved, not asked for yet. */
export function requestableSubjects(input: {
  curriculum: Array<OfferingSubject & { includeInOfferingForecast: boolean }>;
  catalogue: readonly OfferingSubject[];
  history: EligibilityHistory;
  approvedSubjectIds: ReadonlySet<string>;
  requestedSubjectIds: ReadonlySet<string>;
  semesterNo: 1 | 2 | 3;
  otherCounts: ReadonlyMap<string, number>;
}): RequestableSubject[] {
  const result: RequestableSubject[] = [];
  for (const subject of input.curriculum) {
    const id = subject.subjectId;
    if (id === undefined || !subject.includeInOfferingForecast || input.approvedSubjectIds.has(id) || input.requestedSubjectIds.has(id)) continue;
    if (!shownInOfferingSemester(subject, input.semesterNo) || shownAsTakenOrExempted(subject, input.history)) continue;
    const eligibility = evaluateOfferingEligibility({ subject, catalogue: input.catalogue, history: input.history, pickedCurriculumSubjectIds: [] });
    result.push({
      subjectId: id, curriculumSubjectId: subject.curriculumSubjectId, code: subject.code, name: subject.name, creditHours: subject.creditHours,
      prerequisiteNotice: eligibility.status === 'ELIGIBLE' ? [] : eligibility.reasons.map(reason => reason.message), otherRequests: input.otherCounts.get(id) ?? 0,
    });
  }
  return result.sort((a, b) => a.code.localeCompare(b.code));
}

/** Approval wins; then a decline; then Not offered once selection has closed; otherwise Waiting. */
export function subjectRequestStatus(input: { decision: 'PENDING' | 'APPROVED' | 'REMOVED'; declined: boolean; phase: SelectionPhase }): SubjectRequestStatus {
  if (input.decision === 'APPROVED') return 'ACCEPTED';
  if (input.declined) return 'DECLINED';
  return input.phase === 'CLOSED' ? 'NOT_OFFERED' : 'WAITING';
}

const RANK: Record<SubjectRequestReason, number> = { GRADUATION: 0, REPEATING: 1, PREREQUISITE: 2, TIMETABLE: 2, INTEREST: 2 };
/** Graduation first, then repeating, then the rest; oldest first within a rank. */
export function compareRequestPriority(a: { reason: SubjectRequestReason; createdAt: string }, b: { reason: SubjectRequestReason; createdAt: string }): number {
  return RANK[a.reason] - RANK[b.reason] || Date.parse(a.createdAt) - Date.parse(b.createdAt);
}
