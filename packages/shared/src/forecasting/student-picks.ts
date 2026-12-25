import type { ForecastScope, Int32Id, SemesterOption } from './contracts';
import type { SelectionPhase, SelectionWindow } from './selection-window';
import type { OfferingPickLimits } from '../offerings/offerings';
import { clashingGroups, type OfferingGroup } from '../offerings/groups';

/** One subject a student picked for the target semester (S4-P004-015). */
export interface StudentPick { subjectId: Int32Id; subjectCode: string; subjectName: string; creditHours: number; group?: OfferingGroup }

/** One student of the scope's roster and their picks; `picks` is empty when they have not picked. */
export interface StudentPicksRow {
  studentId: number;
  studentName: string;
  matricNo: string | null;
  /** Sign-in email; null when unavailable. */
  email: string | null;
  picks: StudentPick[];
}

/** Coordinator Student Picks (S4-P004-015): every student in the programme and learning centre with their picks. Read-only. */
export interface StudentPicksList {
  scope: ForecastScope;
  semester: SemesterOption & SelectionWindow;
  phase: SelectionPhase;
  asOf: string;
  /** The target semester's pick limits; null when the semester has none set. */
  limits: OfferingPickLimits | null;
  /** False when the sign-in emails could not be read; names and matric numbers are still returned. */
  emailsAvailable: boolean;
  students: StudentPicksRow[];
}

export function pickTotals(row: StudentPicksRow): { subjects: number; credits: number } {
  return { subjects: row.picks.length, credits: row.picks.reduce((total, pick) => total + pick.creditHours, 0) };
}

/** Picks are capped on save, so this is only true when the limits were lowered after the student picked. */
export function overLimit(row: StudentPicksRow, limits: OfferingPickLimits | null): boolean {
  if (!limits) return false;
  const totals = pickTotals(row);
  return totals.subjects > limits.maxSubjects || totals.credits > limits.maxCredits;
}

/** True when a student has two or more registered subjects in the same numbered group (S4-P004-027). */
export function hasGroupClash(row: StudentPicksRow): boolean {
  return clashingGroups(row.picks).size > 0;
}
