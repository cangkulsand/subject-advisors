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

/** Problems that block saving. `others` may include the semester itself (matched by id); it is ignored. */
export function semesterDateProblems(candidate: SemesterLike, others: SemesterLike[]): string[] {
  const problems: string[] = [];
  const years = /^(\d{4})\/(\d{4})$/.exec(candidate.academicYear);
  if (!years || Number(years[2]) !== Number(years[1]) + 1) return ['The academic year must be two consecutive years, such as 2026/2027.'];
  const rest = others.filter(o => !(candidate.semesterId !== undefined && o.semesterId === candidate.semesterId) && !(o.academicYear === candidate.academicYear && o.semesterNo === candidate.semesterNo));
  const { startDate: start, endDate: end } = candidate;
  if (start && end) {
    const from = `${years[1]}-09-01`, to = `${years[2]}-08-31`;
    if (start < from || end > to) problems.push(`${label(candidate)} must start and end between ${show(from)} and ${show(to)}.`);
    const overlapping = rest.filter(o => o.startDate && o.endDate && start <= o.endDate && end >= o.startDate);
    for (const o of overlapping) problems.push(`These dates overlap ${label(o)} (${show(o.startDate!)} to ${show(o.endDate!)}).`);
    const before = rest.filter(o => order(o) < order(candidate) && o.endDate).sort((a, b) => order(b) - order(a))[0];
    const after = rest.filter(o => order(o) > order(candidate) && o.startDate).sort((a, b) => order(a) - order(b))[0];
    if (before && !overlapping.includes(before) && start <= before.endDate!) problems.push(`${label(candidate)} must start after ${label(before)} ends (${show(before.endDate!)}).`);
    if (after && end >= after.startDate!) problems.push(`${label(candidate)} must end before ${label(after)} starts (${show(after.startDate!)}).`);
  }
  if (start && candidate.selectionClosesAt && candidate.selectionClosesAt.slice(0, 10) >= start) problems.push(`Subject selection must close before the semester starts (${show(start)}).`);
  return problems;
}

/** Today's date (YYYY-MM-DD) in Malaysia (UTC+8, no daylight saving). */
export function malaysiaToday(now: Date): string {
  return new Date(now.getTime() + 8 * 3_600_000).toISOString().slice(0, 10);
}
const PAST_FIELDS = [
  ['startDate', 'start date', false], ['endDate', 'end date', false],
  ['selectionOpensAt', 'selection opening date', true], ['selectionClosesAt', 'selection closing date', true],
] as const;
/**
 * Dates may not be set in the past. Only dates the admin adds or changes are checked (`previous` is the saved semester,
 * undefined for a new one), so a semester that has already started can still have its limits edited.
 */
export function semesterPastProblems(candidate: SemesterLike, previous: SemesterLike | undefined, now: Date): string[] {
  const today = malaysiaToday(now), problems: string[] = [];
  const years = /^(\d{4})\/(\d{4})$/.exec(candidate.academicYear);
  if (years && (!previous || previous.academicYear !== candidate.academicYear) && `${years[2]}-08-31` < today)
    problems.push(`${candidate.academicYear} has already ended. Choose a current or later academic year.`);
  for (const [key, name, stamp] of PAST_FIELDS) {
    const value = candidate[key], before = previous?.[key];
    if (!value) continue;
    const minute = (iso: string) => Math.floor(Date.parse(iso) / 60_000); // the form sends minutes only
    const same = before != null && (stamp ? minute(before) === minute(value) : before === value);
    const date = stamp ? malaysiaToday(new Date(value)) : value.slice(0, 10);
    if (!same && date < today) problems.push(`The ${name} (${show(date)}) is in the past. Choose today or a later date.`);
  }
  return problems;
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
