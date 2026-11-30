import { describe, expect, it } from 'vitest';
import { fallbackNote, offeringAdvice, type AdviceSubject } from './advice';
import type { EngineCapacityRule } from './engine/types';
import type { LiveSubject } from './live';

const rule: EngineCapacityRule = { capacityRuleId: 1, scopeKind: 'GLOBAL', classType: 'LECTURE', minimumEnrollment: 15, breakEvenTarget: 25, normalMaximum: 45, exceptionMaximum: null, isActive: true };
const codes = ['A', 'B', 'C', 'D', 'E', 'F', 'X', 'G'];
const idOf = (code: string) => codes.indexOf(code) + 1;
const live = (code: string, eligible: number, near: number, uncertain: number, extra: Partial<LiveSubject> = {}): LiveSubject => ({
  subjectId: idOf(code), subjectCode: code, subjectName: 'Subject ' + code, creditHours: 3, classType: 'LECTURE', excluded: false, semesterTypeExcluded: false,
  supportedEligibleCount: eligible, uncertainStudentCount: uncertain, nearGraduationCount: near, breakdown: {} as LiveSubject['breakdown'], ...extra,
});
const subjects = [live('A', 18, 4, 0), live('B', 50, 0, 0), live('C', 30, 0, 0), live('D', 9, 0, 2), live('E', 0, 0, 12), live('F', 0, 0, 0),
  live('X', 40, 3, 0, { excluded: true }), live('G', 20, 0, 0, { classType: null })];
const rank = (statuses = new Map()) => offeringAdvice(subjects, [rule], 1, statuses);
const find = (list: AdviceSubject[], code: string) => list.find(s => s.subjectCode === code)!;

describe('coordinator advice ranking (S4-P004-001)', () => {
  it('groups and orders subjects: near graduation, fills a class, could wait', () => {
    const { subjects: list, counts } = rank();
    expect(list.map(s => s.subjectCode)).toEqual(['A', 'C', 'B', 'G', 'D', 'E']);
    expect(find(list, 'A')).toMatchObject({ group: 'NEAR_GRADUATION', classes: 1, fillPercent: 40, status: 'PENDING' });
    expect(find(list, 'C')).toMatchObject({ group: 'FILLS_CLASS', fillPercent: 67, shortBy: null });
    expect(find(list, 'B')).toMatchObject({ group: 'FILLS_CLASS', classes: 2, fillPercent: 56, reachesBreakEven: true });
    expect(find(list, 'G')).toMatchObject({ group: 'COULD_WAIT', capacityMissing: true, classes: null, fillPercent: null, minimum: null, shortBy: null });
    expect(find(list, 'D')).toMatchObject({ group: 'COULD_WAIT', shortBy: 6, minimum: 15, uncertain: 2 });
    expect(find(list, 'E')).toMatchObject({ group: 'COULD_WAIT', shortBy: 15, uncertain: 12 });
    expect(counts).toEqual({ NEAR_GRADUATION: 1, FILLS_CLASS: 2, COULD_WAIT: 3 });
  });
  it('near-graduation subjects below the minimum come first and every subject carries the class size (UX)', () => {
    const list = offeringAdvice([live('A', 18, 4, 0), live('B', 10, 2, 0), live('C', 30, 0, 0)], [rule], 1, new Map()).subjects;
    expect(list.map(s => s.subjectCode)).toEqual(['B', 'A', 'C']);
    expect(list[0]).toMatchObject({ belowMinimum: true, normalMaximum: 45 });
    expect(list[1]).toMatchObject({ belowMinimum: false, normalMaximum: 45 });
    expect(offeringAdvice([live('G', 20, 0, 0, { classType: null })], [rule], 1, new Map()).subjects[0]).toMatchObject({ belowMinimum: false, normalMaximum: null });
  });
  it('carries the stored decision status', () => {
    const list = rank(new Map([[idOf('B'), 'REMOVED'], [idOf('D'), 'APPROVED']])).subjects;
    expect(find(list, 'B').status).toBe('REMOVED');
    expect(find(list, 'D').status).toBe('APPROVED');
    expect(find(list, 'C').status).toBe('PENDING');
  });
  it('fallback notes quote the ranking numbers', () => {
    const list = rank(new Map([[idOf('B'), 'REMOVED'], [idOf('D'), 'APPROVED']])).subjects;
    expect(fallbackNote(find(list, 'A'))).toBe('4 near-graduation students need this subject; 18 eligible in total.');
    expect(fallbackNote(find(list, 'B'))).toBe('50 eligible students fill 2 classes at 56% of the normal size. It is currently Removed.');
    expect(fallbackNote(find(list, 'D'))).toBe('9 eligible students, 6 short of the minimum of 15. It is currently Approved. 2 more students might also need it.');
    expect(fallbackNote(find(list, 'G'))).toBe('20 eligible students; no class size rule is set, so the class size cannot be judged.');
    expect(fallbackNote({ ...find(list, 'A'), nearGraduation: 1 })).toBe('1 near-graduation student needs this subject; 18 eligible in total.');
  });
});
