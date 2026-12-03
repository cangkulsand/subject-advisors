/**
 * Semester rules (S3-P004-051). Date rules block saving; length and limit rules only warn, because real calendars have
 * odd semesters. The academic year runs 1 September to 31 August (the owner's proposal was 1 August to 31 July, moved
 * because the live 2026/2027 Semester 2 ends on 1 August 2027).
 */
import type { AcademicSemester } from './academic-setup';

type SemesterLike = Pick<AcademicSemester, 'academicYear' | 'semesterNo' | 'semesterType' | 'maxSubjects' | 'maxCredits' | 'startDate' | 'endDate'>
  & Partial<Pick<AcademicSemester, 'semesterId' | 'selectionOpensAt' | 'selectionClosesAt'>>;

export const SEMESTER_GUIDE = {
  NORMAL: { minWeeks: 14, maxWeeks: 20, maxSubjects: 7, maxCredits: 20 },
  SHORT: { minWeeks: 6, maxWeeks: 10, maxSubjects: 3, maxCredits: 10 },
} as const;

const label = (s: Pick<SemesterLike, 'academicYear' | 'semesterNo'>) => `${s.academicYear} – Semester ${s.semesterNo}`;
const day = (iso: string) => new Date(iso.slice(0, 10) + 'T00:00:00Z');
const show = (iso: string) => day(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' }).replace(/Sept/, 'Sep');
const order = (s: Pick<SemesterLike, 'academicYear' | 'semesterNo'>) => Number(s.academicYear.slice(0, 4)) * 10 + s.semesterNo;

/** The form field a blocking problem belongs to (S4-P004-008), so the dialog can show it under that field. */
export type SemesterField = 'academicYear' | 'startDate' | 'endDate' | 'selectionOpensAt' | 'selectionClosesAt';
export interface SemesterProblem { field: SemesterField; message: string }

function dateProblemList(candidate: SemesterLike, others: SemesterLike[]): SemesterProblem[] {
  const problems: SemesterProblem[] = [];
  const years = /^(\d{4})\/(\d{4})$/.exec(candidate.academicYear);
  if (!years || Number(years[2]) !== Number(years[1]) + 1) return [{ field: 'academicYear', message: 'The academic year must be two consecutive years, such as 2026/2027.' }];
  const rest = others.filter(o => !(candidate.semesterId !== undefined && o.semesterId === candidate.semesterId) && !(o.academicYear === candidate.academicYear && o.semesterNo === candidate.semesterNo));
  const { startDate: start, endDate: end } = candidate;
  if (start && end) {
    const from = `${years[1]}-09-01`, to = `${years[2]}-08-31`;
    if (start < from || end > to) problems.push({ field: start < from ? 'startDate' : 'endDate', message: `${label(candidate)} must start and end between ${show(from)} and ${show(to)}.` });
    const overlapping = rest.filter(o => o.startDate && o.endDate && start <= o.endDate && end >= o.startDate);
    for (const o of overlapping) problems.push({ field: 'startDate', message: `These dates overlap ${label(o)} (${show(o.startDate!)} to ${show(o.endDate!)}).` });
    const before = rest.filter(o => order(o) < order(candidate) && o.endDate).sort((a, b) => order(b) - order(a))[0];
    const after = rest.filter(o => order(o) > order(candidate) && o.startDate).sort((a, b) => order(a) - order(b))[0];
    if (before && !overlapping.includes(before) && start <= before.endDate!) problems.push({ field: 'startDate', message: `${label(candidate)} must start after ${label(before)} ends (${show(before.endDate!)}).` });
    if (after && end >= after.startDate!) problems.push({ field: 'endDate', message: `${label(candidate)} must end before ${label(after)} starts (${show(after.startDate!)}).` });
  }
  if (start && candidate.selectionClosesAt && candidate.selectionClosesAt.slice(0, 10) >= start) problems.push({ field: 'selectionClosesAt', message: `Subject selection must close before the semester starts (${show(start)}).` });
  return problems;
}

/** Problems that block saving. `others` may include the semester itself (matched by id); it is ignored. */
export function semesterDateProblems(candidate: SemesterLike, others: SemesterLike[]): string[] {
  return dateProblemList(candidate, others).map(problem => problem.message);
}

/** Today's date (YYYY-MM-DD) in Malaysia (UTC+8, no daylight saving). */
export function malaysiaToday(now: Date): string {
  return new Date(now.getTime() + 8 * 3_600_000).toISOString().slice(0, 10);
}
const PAST_FIELDS = [
  ['startDate', 'start date', false], ['endDate', 'end date', false],
  ['selectionOpensAt', 'selection opening date', true], ['selectionClosesAt', 'selection closing date', true],
] as const;
function pastProblemList(candidate: SemesterLike, previous: SemesterLike | undefined, now: Date): SemesterProblem[] {
  const today = malaysiaToday(now), problems: SemesterProblem[] = [];
  const years = /^(\d{4})\/(\d{4})$/.exec(candidate.academicYear);
  if (years && (!previous || previous.academicYear !== candidate.academicYear) && `${years[2]}-08-31` < today)
    problems.push({ field: 'academicYear', message: `${candidate.academicYear} has already ended. Choose a current or later academic year.` });
  for (const [key, name, stamp] of PAST_FIELDS) {
    const value = candidate[key], before = previous?.[key];
    if (!value) continue;
    const minute = (iso: string) => Math.floor(Date.parse(iso) / 60_000); // the form sends minutes only
    const same = before != null && (stamp ? minute(before) === minute(value) : before === value);
    const date = stamp ? malaysiaToday(new Date(value)) : value.slice(0, 10);
    if (!same && date < today) problems.push({ field: key, message: `The ${name} (${show(date)}) is in the past. Choose today or a later date.` });
  }
  return problems;
}
/**
 * Dates may not be set in the past. Only dates the admin adds or changes are checked (`previous` is the saved semester,
 * undefined for a new one), so a semester that has already started can still have its limits edited.
 */
export function semesterPastProblems(candidate: SemesterLike, previous: SemesterLike | undefined, now: Date): string[] {
  return pastProblemList(candidate, previous, now).map(problem => problem.message);
}
/** Every blocking problem with its field, in the order the save would report them (S4-P004-008). */
export function semesterProblemsByField(candidate: SemesterLike, others: SemesterLike[], previous: SemesterLike | undefined, now: Date): SemesterProblem[] {
  return [...dateProblemList(candidate, others), ...pastProblemList(candidate, previous, now)];
}

/** Defaults when the admin picks a start date (owner 2026-12-03): Normal 18 weeks, Short 8 weeks, never past 31 August. */
export const SEMESTER_DEFAULT_WEEKS = { NORMAL: 18, SHORT: 8 } as const;
const addDays = (date: string, days: number) => new Date(Date.parse(date + 'T00:00:00Z') + days * 86_400_000).toISOString().slice(0, 10);
/** A Malaysian wall-clock time (UTC+8) as an ISO instant. */
const malaysiaInstant = (date: string, time: string) => new Date(Date.parse(`${date}T${time}:00Z`) - 8 * 3_600_000).toISOString();
/**
 * End date and selection window filled in from the start date: the end is start + 18 (Normal) or 8 (Short) weeks, capped at
 * 31 August; selection opens 4 weeks before the start at 09:00 (or now, when that has passed) and closes 1 week before at
 * 23:59, Malaysian time. Null without a valid start date and academic year.
 */
export function semesterAutoDates(input: { startDate: string; semesterType: AcademicSemester['semesterType']; academicYear: string }, now: Date):
  { endDate: string; selectionOpensAt: string; selectionClosesAt: string } | null {
  const years = /^(\d{4})\/(\d{4})$/.exec(input.academicYear);
  if (!years || !/^\d{4}-\d{2}-\d{2}$/.test(input.startDate) || Number.isNaN(Date.parse(input.startDate))) return null;
  const capped = addDays(input.startDate, SEMESTER_DEFAULT_WEEKS[input.semesterType] * 7 - 1), last = `${years[2]}-08-31`;
  const opens = malaysiaInstant(addDays(input.startDate, -28), '09:00');
  return {
    endDate: capped > last ? last : capped,
    selectionOpensAt: Date.parse(opens) < now.getTime() ? new Date(Math.ceil(now.getTime() / 60_000) * 60_000).toISOString() : opens,
    selectionClosesAt: malaysiaInstant(addDays(input.startDate, -7), '23:59'),
  };
}
/** The dates the start and end pickers allow: inside the academic year and not before today (Malaysia). */
export function semesterDateLimits(academicYear: string, now: Date): { min: string; max: string } | null {
  const years = /^(\d{4})\/(\d{4})$/.exec(academicYear);
  if (!years || Number(years[2]) !== Number(years[1]) + 1) return null;
  const from = `${years[1]}-09-01`, today = malaysiaToday(now);
  return { min: today > from ? today : from, max: `${years[2]}-08-31` };
}
/** Length in whole weeks, rounded; null without both dates. */
export function semesterLengthWeeks(startDate: string | null | undefined, endDate: string | null | undefined): number | null {
  if (!startDate || !endDate) return null;
  return Math.round((day(endDate).getTime() - day(startDate).getTime()) / (7 * 86_400_000));
}

/** Unusual length or limits: shown to the admin, saving still allowed. */
export function semesterWarnings(candidate: SemesterLike): string[] {
  const guide = SEMESTER_GUIDE[candidate.semesterType], kind = candidate.semesterType === 'SHORT' ? 'short' : 'normal';
  const warnings: string[] = [];
  if (candidate.startDate && candidate.endDate) {
    const weeks = Math.round((day(candidate.endDate).getTime() - day(candidate.startDate).getTime()) / (7 * 86_400_000));
    if (weeks < guide.minWeeks || weeks > guide.maxWeeks) warnings.push(`A ${kind} semester usually runs ${guide.minWeeks} to ${guide.maxWeeks} weeks; this one runs ${weeks} weeks.`);
  }
  if (candidate.maxSubjects > guide.maxSubjects || candidate.maxCredits > guide.maxCredits) warnings.push(`A ${kind} semester usually allows at most ${guide.maxSubjects} subjects and ${guide.maxCredits} credits.`);
  return warnings;
}
