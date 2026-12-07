import { expect, it } from 'vitest';
import { academicOutcome, hasAmbiguousAttempts } from './record-attempts';

const failed = { semesterId: 1, status: 'FAILED' as const, recognizedCredits: 0 };
const passed = { semesterId: 2, status: 'COMPLETED' as const, recognizedCredits: 3 };

it('counts a passed subject once across distinct semesters', () => {
  expect(academicOutcome([failed, passed, { ...passed, semesterId: 3 }])).toEqual(passed);
});

it('preserves an undated manual record and flags ambiguous histories', () => {
  const manual = { ...passed, semesterId: null };
  expect(academicOutcome([manual])).toEqual(manual);
  expect(hasAmbiguousAttempts([manual, failed])).toBe(true);
  expect(academicOutcome([passed, { ...failed, semesterId: passed.semesterId }])).toBeUndefined();
});
