import { describe, expect, it } from 'vitest';
import { malaysiaToday, semesterAutoDates, semesterDateLimits, semesterDateProblems, semesterLengthWeeks, semesterPastProblems, semesterProblemsByField, semesterWarnings } from './semester-rules';
import type { AcademicSemester } from './academic-setup';

const sem = (semesterId: number, academicYear: string, semesterNo: 1 | 2 | 3, startDate: string | null, endDate: string | null, extra: Partial<AcademicSemester> = {}): AcademicSemester => ({
  semesterId, academicYear, semesterNo, semesterType: semesterNo === 3 ? 'SHORT' : 'NORMAL', maxSubjects: 3, maxCredits: 12,
  startDate, endDate, isCurrent: false, selectionOpensAt: null, selectionClosesAt: null, ...extra,
});
const live = [sem(1, '2026/2027', 1, '2026-10-01', '2027-02-06'), sem(2, '2026/2027', 2, '2027-03-01', '2027-08-01'), sem(3, '2026/2027', 3, null, null)];

describe('semester date rules, blocking (S3-P004-051)', () => {
  it('today\'s semesters pass', () => {
    for (const s of live) expect(semesterDateProblems(s, live)).toEqual([]);
  });
  it('the academic year must be consecutive years', () => {
    expect(semesterDateProblems(sem(9, '2026/2028', 1, null, null), [])).toEqual(['The academic year must be two consecutive years, such as 2026/2027.']);
  });
  it('dates must fall inside the academic year (1 September to 31 August)', () => {
    expect(semesterDateProblems(sem(9, '2027/2028', 1, '2027-08-20', '2027-12-01'), live)).toEqual(['2027/2028 – Semester 1 must start and end between 1 Sep 2027 and 31 Aug 2028.']);
  });
  it('a semester may not overlap another', () => {
    expect(semesterDateProblems(sem(3, '2026/2027', 3, '2027-07-15', '2027-08-30'), live)).toEqual(['These dates overlap 2026/2027 – Semester 2 (1 Mar 2027 to 1 Aug 2027).']);
  });
  it('semesters follow their order: S1, S2, S3, then the next year', () => {
    expect(semesterDateProblems(sem(3, '2026/2027', 3, '2027-02-10', '2027-02-25'), live))
      .toEqual(['2026/2027 – Semester 3 must start after 2026/2027 – Semester 2 ends (1 Aug 2027).']);
    const next = sem(4, '2027/2028', 1, '2027-09-01', '2027-12-01');
    expect(semesterDateProblems(sem(3, '2026/2027', 3, '2027-08-10', '2027-09-20'), [...live, next]))
      .toEqual(['2026/2027 – Semester 3 must start and end between 1 Sep 2026 and 31 Aug 2027.', 'These dates overlap 2027/2028 – Semester 1 (1 Sep 2027 to 1 Dec 2027).', '2026/2027 – Semester 3 must end before 2027/2028 – Semester 1 starts (1 Sep 2027).']);
  });
  it('the selection window must close before the semester starts', () => {
    expect(semesterDateProblems(sem(2, '2026/2027', 2, '2027-03-01', '2027-08-01', { selectionOpensAt: '2027-02-01T00:00:00Z', selectionClosesAt: '2027-03-05T00:00:00Z' }), live))
      .toEqual(['Subject selection must close before the semester starts (1 Mar 2027).']);
  });
});

describe('semester warnings, saving still allowed (S3-P004-051)', () => {
  it('warns about an unusual length or limits', () => {
    expect(semesterWarnings(sem(1, '2026/2027', 1, '2026-10-01', '2027-02-06'))).toEqual([]);
    expect(semesterWarnings(sem(2, '2026/2027', 2, '2027-03-01', '2027-08-01'))).toEqual(['A normal semester usually runs 14 to 20 weeks; this one runs 22 weeks.']);
    expect(semesterWarnings(sem(3, '2026/2027', 3, '2027-08-02', '2027-08-20', { maxSubjects: 4, maxCredits: 12 })))
      .toEqual(['A short semester usually runs 6 to 10 weeks; this one runs 3 weeks.', 'A short semester usually allows at most 3 subjects and 10 credits.']);
    expect(semesterWarnings(sem(1, '2026/2027', 1, null, null, { maxSubjects: 8, maxCredits: 21 }))).toEqual(['A normal semester usually allows at most 7 subjects and 20 credits.']);
  });
});

describe('semester dates may not be set in the past', () => {
  const now = new Date('2026-12-02T03:00:00Z'); // 2 Dec 2026, 11:00 in Malaysia
  const current = sem(1, '2026/2027', 1, '2026-10-01', '2027-02-06', { selectionOpensAt: '2026-09-01T00:00:00.000Z', selectionClosesAt: '2026-09-20T00:00:00.000Z' });
  it('uses the Malaysian date for today', () => {
    expect(malaysiaToday(new Date('2026-12-01T16:30:00Z'))).toBe('2026-12-02');
    expect(malaysiaToday(new Date('2026-12-01T15:30:00Z'))).toBe('2026-12-01');
  });
  it('blocks a new semester in an academic year that has ended', () => {
    expect(semesterPastProblems(sem(9, '2023/2024', 2, null, null), undefined, now)).toEqual(['2023/2024 has already ended. Choose a current or later academic year.']);
  });
  it('blocks past dates on a new semester', () => {
    expect(semesterPastProblems(sem(9, '2026/2027', 2, '2026-11-01', '2027-03-01', { selectionOpensAt: '2026-12-01T16:00:00.000Z', selectionClosesAt: '2026-12-10T00:00:00.000Z' }), undefined, now))
      .toEqual(['The start date (1 Nov 2026) is in the past. Choose today or a later date.']);
    expect(semesterPastProblems(sem(9, '2026/2027', 2, '2027-03-01', '2027-07-01', { selectionOpensAt: '2026-11-30T00:00:00.000Z', selectionClosesAt: '2026-12-01T00:00:00.000Z' }), undefined, now))
      .toEqual(['The selection opening date (30 Nov 2026) is in the past. Choose today or a later date.', 'The selection closing date (1 Dec 2026) is in the past. Choose today or a later date.']);
  });
  it('lets past dates stay when they are not changed, so the current semester stays editable', () => {
    expect(semesterPastProblems({ ...current, maxSubjects: 5 }, current, now)).toEqual([]);
  });
  it('blocks moving a date into the past, and moving a semester into an ended year', () => {
    expect(semesterPastProblems({ ...current, endDate: '2026-12-01' }, current, now)).toEqual(['The end date (1 Dec 2026) is in the past. Choose today or a later date.']);
    expect(semesterPastProblems({ ...current, startDate: '2026-09-30' }, current, now)).toEqual(['The start date (30 Sep 2026) is in the past. Choose today or a later date.']);
    const future = sem(2, '2026/2027', 2, null, null);
    expect(semesterPastProblems({ ...future, academicYear: '2023/2024' }, future, now)).toEqual(['2023/2024 has already ended. Choose a current or later academic year.']);
  });
  it('treats a selection time re-sent by the form (minute precision) as unchanged', () => {
    const saved = { ...current, selectionOpensAt: '2026-09-01T00:00:42.500Z' };
    expect(semesterPastProblems({ ...saved, selectionOpensAt: '2026-09-01T00:00:00.000Z' }, saved, now)).toEqual([]);
  });
  it('allows today and later', () => {
    expect(semesterPastProblems(sem(9, '2026/2027', 2, '2026-12-02', '2027-03-01', { selectionOpensAt: '2026-12-01T16:00:00.000Z', selectionClosesAt: '2026-12-01T17:00:00.000Z' }), undefined, now)).toEqual([]);
  });
});

describe('semester form helpers (S4-P004-008)', () => {
  const now = new Date('2026-11-01T00:00:00Z'); // 1 Nov 2026, 08:00 in Malaysia
  it('fills a normal semester 18 weeks long and the selection window 4 weeks to 1 week before the start', () => {
    expect(semesterAutoDates({ startDate: '2027-02-20', semesterType: 'NORMAL', academicYear: '2026/2027' }, now)).toEqual({
      endDate: '2027-06-25', selectionOpensAt: '2027-01-23T01:00:00.000Z', selectionClosesAt: '2027-02-13T15:59:00.000Z',
    });
  });
  it('fills a short semester 8 weeks long', () => {
    expect(semesterAutoDates({ startDate: '2027-07-01', semesterType: 'SHORT', academicYear: '2026/2027' }, now)?.endDate).toBe('2027-08-25');
  });
  it('never ends after 31 August of the academic year', () => {
    expect(semesterAutoDates({ startDate: '2027-07-01', semesterType: 'NORMAL', academicYear: '2026/2027' }, now)?.endDate).toBe('2027-08-31');
  });
  it('opens selection now when four weeks before the start has passed', () => {
    expect(semesterAutoDates({ startDate: '2026-11-20', semesterType: 'NORMAL', academicYear: '2026/2027' }, now)?.selectionOpensAt).toBe('2026-11-01T00:00:00.000Z');
  });
  it('gives nothing without a valid start date or academic year', () => {
    expect(semesterAutoDates({ startDate: '', semesterType: 'NORMAL', academicYear: '2026/2027' }, now)).toBeNull();
    expect(semesterAutoDates({ startDate: '2027-02-20', semesterType: 'NORMAL', academicYear: '2026' }, now)).toBeNull();
  });
  it('limits the date pickers to the academic year and today', () => {
    expect(semesterDateLimits('2026/2027', now)).toEqual({ min: '2026-11-01', max: '2027-08-31' });
    expect(semesterDateLimits('2027/2028', now)).toEqual({ min: '2027-09-01', max: '2028-08-31' });
    expect(semesterDateLimits('bad', now)).toBeNull();
  });
  it('counts weeks', () => {
    expect(semesterLengthWeeks('2026-10-01', '2027-02-06')).toBe(18);
    expect(semesterLengthWeeks('', '2027-02-06')).toBeNull();
  });
  it('tags each problem with the field it belongs to, with the same messages', () => {
    const candidate = sem(2, '2026/2027', 2, '2027-02-20', '2027-09-01', { selectionOpensAt: '2027-01-01T00:00:00.000Z', selectionClosesAt: '2027-03-01T00:00:00.000Z' });
    expect(semesterProblemsByField(candidate, live, undefined, now)).toEqual([
      { field: 'endDate', message: '2026/2027 – Semester 2 must start and end between 1 Sep 2026 and 31 Aug 2027.' },
      { field: 'selectionClosesAt', message: 'Subject selection must close before the semester starts (20 Feb 2027).' },
    ]);
    const overlap = sem(3, '2026/2027', 3, '2027-07-15', '2027-08-30');
    expect(semesterProblemsByField(overlap, live, undefined, now)).toEqual([{ field: 'startDate', message: 'These dates overlap 2026/2027 – Semester 2 (1 Mar 2027 to 1 Aug 2027).' }]);
    expect(semesterProblemsByField(sem(9, '2023/2024', 2, null, null), [], undefined, now)).toEqual([{ field: 'academicYear', message: '2023/2024 has already ended. Choose a current or later academic year.' }]);
  });
});
