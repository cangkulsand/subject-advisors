import { expect, it } from 'vitest';
import { settings, type RuleAdvice } from './catalogue';
import { evaluate } from './engine';
import { chatgptConsistency, compareResults, comparisonPrompt, parseResultTable, resultTable } from './compare';
import type { LiveSubject } from '../live';

const subjects = [6,0,10,43,52,53,92].map((eligible,i) => evaluate({
  subjectId: i+1, subjectCode: 'S' + (7-i), subjectName: 'Course | ' + i,
} as LiveSubject, {
  eligible, nearGraduation: i === 0 ? 2 : 0, blocked: 0, uncertain: 0, core: true, scheduled: true,
  excluded: false, semesterTypeExcluded: false, unlocks: 1, shortOnly: false, problem: null,
  rule: { minimum: 10, breakEven: 15, normal: 40, exception: 45 },
},'NORMAL'));
const data: RuleAdvice = { programmeId: 1, learningCentreId: 2, targetSemesterId: 3, targetType: 'NORMAL',
  settings, subjects, calculatedAt: '2026-12-26', counts: { OFFER: 5, OFFER_EXCEPTION: 1, CHECK: 0, DO_NOT_OFFER: 1 } };
const results = parseResultTable(resultTable(data));

it('exports only aggregate inputs in code order and includes rules only on request', () => {
  const prompt = comparisonPrompt(data,'DATA_ONLY');
  expect(prompt).not.toMatch(/R6 |R9 |subjectId|programmeId|OFFER_EXCEPTION/);
  expect(prompt).toContain('Eligible | Unverified | Near graduation');
  expect(prompt).toContain('records do not yet confirm eligibility');
  expect(prompt).not.toMatch(/\buncertain(?:ty)?\b/i);
  expect(prompt).toContain('S7 | Course   0 | 6 | 0 | 2 | 0 | 10 | 15 | 40 | 45');
  expect(prompt.indexOf('S1 |')).toBeLessThan(prompt.indexOf('S7 |'));
  const withRules = comparisonPrompt(data,'WITH_RULES');
  expect(withRules.match(/^R\d+/gm)).toEqual(['R1','R2','R3','R4','R5','R6','R7','R8']);
  expect(withRules).toMatch(/^R2 .*Needs a check/m);
  expect(withRules).toMatch(/^R4 .*Offer as exception/m);
  expect(withRules).toMatch(/^R5 .*Needs a check/m);
  expect(withRules).toMatch(/^R6 .*Offer as exception.*Do not offer/m);
  expect(withRules).not.toMatch(/short[- ]only|short semester/i);
  expect(comparisonPrompt({ ...data, targetType: 'SHORT' }, 'WITH_RULES')).toContain('short-only subject');
  expect(withRules).toContain('one fewer class');
  expect(resultTable(data)).toContain('S7 | Offer as exception | 1 class of 6 | 2 near graduation, 6 eligible (minimum 10)');
  expect(results.map(s => [s.code,s.decision,s.classes])).toEqual(subjects.map(s => [s.subjectCode,s.decision,s.classSizes]));
});
it('handles markdown and reports missing, extra and unrecognised answers separately', () => {
  const other = parseResultTable('Intro\n| Code | Decision | Classes | Reason |\n| --- | --- | --- | --- |\n| **s3** | OFFER | 2 x 26 | Yes |\n| S6 | Do Not Offer | – | None |\n| X | Maybe | unclear | ? |\nEnd');
  expect(other[2]).toMatchObject({ decision: null, classes: null });
  expect(compareResults(results,other)).toMatchObject({ decisionAgreement: 100, classAgreement: 100,
    missing: ['S7','S5','S4','S2','S1'], extra: ['X'] });
  expect(compareResults(results,[]).decisionAgreement).toBeNull();
  expect(() => parseResultTable(resultTable(data) + '\nS7 | Offer | 2 | Test')).toThrow(/duplicate/);
});
it('counts agreement and consistency only over shared codes', () => {
  const different = results.map((r,i) => i ? r : { ...r, decision: null });
  expect(compareResults(results,different).decisionAgreement).toBe(86);
  expect(chatgptConsistency([results,different,different])).toBe(86);
});
