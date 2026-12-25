import { describe, expect, it } from 'vitest';
import { hasGroupClash, overLimit, pickTotals, type StudentPicksRow } from './student-picks';

const row = (credits: number[]): StudentPicksRow => ({
  studentId: 1, studentName: 'DEMO Student', matricNo: null, email: null,
  picks: credits.map((creditHours, index) => ({ subjectId: index + 1, subjectCode: 'DEMO10' + index, subjectName: 'Demo ' + index, creditHours })),
});

describe('student picks (S4-P004-015)', () => {
  it('totals the picked subjects and credits', () => {
    expect(pickTotals(row([3, 3, 4]))).toEqual({ subjects: 3, credits: 10 });
    expect(pickTotals(row([]))).toEqual({ subjects: 0, credits: 0 });
  });

  it('is over the limit only when subjects or credits exceed it', () => {
    const limits = { maxSubjects: 7, maxCredits: 20 };
    expect(overLimit(row([3, 3, 3, 3, 3, 3, 2]), limits)).toBe(false);
    expect(overLimit(row([1, 1, 1, 1, 1, 1, 1, 1]), limits)).toBe(true);
    expect(overLimit(row([4, 4, 4, 4, 5]), limits)).toBe(true);
    expect(overLimit(row([4, 4, 4, 4, 5]), null)).toBe(false);
  });

  it('flags a clash only when two picks share a numbered group (S4-P004-027)', () => {
    const withGroups = (groups: Array<number | 'NONE' | null | undefined>): StudentPicksRow => ({
      studentId: 1, studentName: 'DEMO Student', matricNo: null, email: null,
      picks: groups.map((group, index) => ({
        subjectId: index + 1, subjectCode: 'DEMO10' + index, subjectName: 'Demo ' + index, creditHours: 3, group,
      })),
    });
    expect(hasGroupClash(withGroups([1, 2, 'NONE', 'NONE', null, null]))).toBe(false);
    expect(hasGroupClash(withGroups([1, 1, 2]))).toBe(true);
  });
});
