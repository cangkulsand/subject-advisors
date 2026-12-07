import type { OfferingSemester, OfferingSubject } from './offerings';
import type { EligibilityHistory } from './eligibility';
import { academicOutcome, hasAmbiguousAttempts } from '../profile/record-attempts';

/**
 * Which approved subjects Semester offerings shows in each semester type (UC08 display policy). Shared so the student AI
 * advice (S4-P004-002) never advises a subject the page hides. It does not determine eligibility or saved IDs.
 */
export function normalizeOfferingCategory(category: string | null | undefined): string {
  return category?.trim().toUpperCase().replace(/[^A-Z0-9]+/g, ' ').trim().replace(/\s+/g, ' ') ?? '';
}

export function isElectiveUmumU1OrU2(category: string | null | undefined): boolean {
  const normalized = normalizeOfferingCategory(category);
  return normalized === 'ELECTIVE U1' || normalized === 'ELECTIVE U2' ||
    normalized === 'ELECTIVE UMUM U1' || normalized === 'ELECTIVE UMUM U2';
}

export function matchesOfferingSemesterDisplay(subject: OfferingSubject, semesterNo: OfferingSemester['semesterNo']): boolean {
  const projectI = new Set(['SECJ3032', 'SECR3032']).has(subject.code.trim().toUpperCase());
  if (semesterNo === 3) return !projectI &&
    (subject.creditHours === 2 || isElectiveUmumU1OrU2(subject.subjectCategory));
  return projectI ||
    !(subject.creditHours === 2 || isElectiveUmumU1OrU2(subject.subjectCategory));
}

/** The page's rule: a recorded category, Project I or a 2-credit subject follows the semester display policy; others always show. */
export function shownInOfferingSemester(subject: OfferingSubject, semesterNo: OfferingSemester['semesterNo']): boolean {
  if (subject.subjectCategory?.trim()) return matchesOfferingSemesterDisplay(subject, semesterNo);
  if (subject.code.trim().toUpperCase() === 'SECJ3032' || subject.creditHours === 2) return matchesOfferingSemesterDisplay(subject, semesterNo);
  return true;
}

/** Taken or exempted when the subject's one record, or its outcome across distinct dated attempts, is COMPLETED or EXEMPTED. */
export function shownAsTakenOrExempted(subject: OfferingSubject, history: EligibilityHistory): boolean {
  const matches = history.status === 'available' ? history.records.filter(record => record.subjectId === subject.subjectId) : [];
  if (hasAmbiguousAttempts(matches)) return false;
  const outcome = academicOutcome(matches);
  return outcome?.status === 'COMPLETED' || outcome?.status === 'EXEMPTED';
}
