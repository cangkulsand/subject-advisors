import { describe, expect, it } from 'vitest';
import type { PlanningInput, PlanningSubject } from '../planning/contracts';
import type { OfferingSubject } from '../offerings/offerings';
import type { EligibilityHistory } from '../offerings/eligibility';
import { fallbackSubjectNote, offeringsAdviceRules, OFFERINGS_ADVICE_STATUS_TEXT, rulesSummary, type OfferingsAdviceRulesInput } from './offerings-advice';

const plan = (id: number, code: string, extra: Partial<PlanningSubject> = {}): PlanningSubject => ({
  curriculumSubjectId: id, subjectCode: code, subjectName: 'Name ' + code, creditHours: 3, category: 'Core',
  compulsory: true, semesterTypes: ['NORMAL'], prerequisites: [], ...extra,
});
// A unlocks B; C needs D in the same semester; F's prerequisites could not be loaded (Check with your coordinator).
const planningSubjects = [plan(1, 'SECA1013'), plan(2, 'SECA2013', { prerequisites: [1] }), plan(3, 'SECC1013', { corequisites: [4] }),
  plan(4, 'SECD1013'), plan(5, 'SECF1013')];
const planning = (extra: Partial<PlanningInput> = {}): PlanningInput => ({
  programmeName: 'Demo', curriculumVersion: '2024', totalCredits: 15, earnedCredits: 0, subjects: planningSubjects,
  requirements: [{ requirementType: 'CORE', requiredSubjects: 5, requiredCredits: null }],
  passed: [], start: { academicYear: '2026/2027', semesterNo: 2 },
  limits: [{ semesterId: 21, academicYear: '2026/2027', semesterNo: 2, maxSubjects: 3, maxCredits: 9 }],
  approvedFirst: null, picked: [], ...extra,
});
const page = (id: number, code: string, prerequisites: OfferingSubject['prerequisites'] = { status: 'available', items: [] }): OfferingSubject =>
  ({ curriculumSubjectId: String(id), subjectId: String(100 + id), code, name: 'Name ' + code, creditHours: 3, prerequisites });
const pageSubjects: OfferingSubject[] = [
  page(1, 'SECA1013'),
  page(2, 'SECA2013', { status: 'available', items: [{ requiredCurriculumSubjectId: '1', requirementType: 'MANDATORY' }] }),
  page(3, 'SECC1013', { status: 'available', items: [{ requiredCurriculumSubjectId: '4', requirementType: 'COREQUISITE' }] }),
  page(4, 'SECD1013'),
  page(5, 'SECF1013', { status: 'unavailable' }),
];
const history: EligibilityHistory = { status: 'available', records: [] };
const rulesInput = (extra: Partial<OfferingsAdviceRulesInput> = {}): OfferingsAdviceRulesInput => ({
  planning: planning(), target: { academicYear: '2026/2027', semesterNo: 2 }, subjects: pageSubjects, catalogue: pageSubjects, history, ...extra,
});
const codes = (option: { subjects: { subjectCode: string }[] } | null) => option?.subjects.map(s => s.subjectCode) ?? [];

describe('offeringsAdviceRules (S4-P004-002)', () => {
  it('advises only Eligible subjects and lists Check ones separately', () => {
    const result = offeringsAdviceRules(rulesInput());
    expect(result.status).toBe('READY');
    const advised = [result.recommendations.best!, ...result.recommendations.alternatives].flatMap(codes);
    expect(advised).not.toContain('SECF1013');
    expect(advised).not.toContain('SECA2013');
    expect(result.alsoPossible).toEqual([{ curriculumSubjectId: '5', subjectCode: 'SECF1013', subjectName: 'Name SECF1013' }]);
  });
  it('keeps corequisites together', () => {
    const tight = planning({ limits: [{ semesterId: 21, academicYear: '2026/2027', semesterNo: 2, maxSubjects: 2, maxCredits: 6 }] });
    const result = offeringsAdviceRules(rulesInput({ planning: tight }));
    const options = [result.recommendations.best!, ...result.recommendations.alternatives];
    expect(options.length).toBeGreaterThan(0);
    for (const option of options) if (codes(option).includes('SECC1013')) expect(codes(option)).toContain('SECD1013');
  });
  it('plans for the page target semester', () => {
    const result = offeringsAdviceRules(rulesInput({
      planning: planning({ start: { academicYear: '2026/2027', semesterNo: 3 }, limits: [
        { semesterId: 22, academicYear: '2026/2027', semesterNo: 3, maxSubjects: 3, maxCredits: 6 },
        { semesterId: 31, academicYear: '2027/2028', semesterNo: 1, maxSubjects: 2, maxCredits: 6 }] }),
      target: { academicYear: '2027/2028', semesterNo: 1 },
    }));
    expect(result.recommendations.semester).toEqual({ label: '2027/2028 – Semester 1', semesterType: 'NORMAL', maxSubjects: 2, maxCredits: 6 });
  });
  it('never advises a subject the page hides for the target semester (review)', () => {
    // A 2-credit subject without a category is shown only in Short semesters; the planner also treats it as Short-only.
    const withShort = planning({ subjects: [...planningSubjects, plan(6, 'ULAB1022', { creditHours: 2, semesterTypes: [] })],
      requirements: [{ requirementType: 'CORE', requiredSubjects: 6, requiredCredits: null }] });
    const result = offeringsAdviceRules(rulesInput({ planning: withShort, subjects: [...pageSubjects, { ...page(6, 'ULAB1022'), creditHours: 2 }] }));
    const advised = [result.recommendations.best!, ...result.recommendations.alternatives].flatMap(codes);
    expect(advised).not.toContain('ULAB1022');
    expect(result.alsoPossible.map(s => s.subjectCode)).not.toContain('ULAB1022');
  });
  it('never advises a subject the page shows as taken or exempted (review)', () => {
    // A COMPLETED record with partial credits: the planner still needs it, but the page lists it as taken and hides it.
    const taken: EligibilityHistory = { status: 'available', records: [{ subjectId: '101', status: 'COMPLETED', recognizedCredits: 1 }, { subjectId: '104', status: 'EXEMPTED', recognizedCredits: 0 }] };
    const result = offeringsAdviceRules(rulesInput({ history: taken }));
    const advised = [result.recommendations.best!, ...result.recommendations.alternatives].flatMap(codes);
    expect(advised).not.toContain('SECA1013');
    expect(advised).not.toContain('SECD1013');
  });
  it('ignores current picks', () => {
    const picked = offeringsAdviceRules(rulesInput({ planning: planning({ picked: [4] }) }));
    const none = offeringsAdviceRules(rulesInput());
    expect(codes(picked.recommendations.best)).toEqual(codes(none.recommendations.best));
  });
  it('status for no eligible, no candidates and done', () => {
    expect(offeringsAdviceRules(rulesInput({ subjects: [pageSubjects[1]!] })).status).toBe('NO_ELIGIBLE');
    const shortOnly = planning({ subjects: planningSubjects.map(s => ({ ...s, semesterTypes: ['SHORT' as const] })) });
    expect(offeringsAdviceRules(rulesInput({ planning: shortOnly })).status).toBe('NO_CANDIDATES');
    expect(offeringsAdviceRules(rulesInput({ planning: planning({ passed: [1, 2, 3, 4, 5] }) })).status).toBe('DONE');
    expect(OFFERINGS_ADVICE_STATUS_TEXT).toEqual({
      NO_ELIGIBLE: 'No approved subjects to advise on yet.',
      NO_CANDIDATES: 'None of the approved subjects can be taken next semester (prerequisites or semester type).',
      DONE: 'All required subjects are complete.',
    });
  });
  it('rules summary and fallback note quote the engine', () => {
    const best = offeringsAdviceRules(rulesInput()).recommendations.best!;
    expect(rulesSummary(best)).toBe(`Take these ${best.subjects.length} subjects (${best.credits} credits) to finish by ${best.completion!.label}.`);
    expect(rulesSummary({ ...best, completion: null })).toBe(`Take these ${best.subjects.length} subjects (${best.credits} credits) next semester.`);
    const a = best.subjects.find(s => s.subjectCode === 'SECA1013')!;
    expect(fallbackSubjectNote(a)).toBe('Unlocks 1 later subject.');
    expect(rulesSummary({ ...best, subjects: [a], credits: 3, completion: null })).toBe('Take these 1 subject (3 credits) next semester.');
  });
  it('excludes Not set subjects and never advises two subjects from the same numbered group (S4-P004-027)', () => {
    const groupedSubjects: OfferingSubject[] = [
      { ...page(1, 'SECA1013'), group: 1 },
      { ...page(3, 'SECC1013', { status: 'available', items: [{ requiredCurriculumSubjectId: '4', requirementType: 'COREQUISITE' }] }), group: 1 },
      { ...page(4, 'SECD1013'), group: 2 },
      { ...page(5, 'SECF1013', { status: 'unavailable' }), group: null }, // CHECK but Not set -> excluded from alsoPossible too
    ];
    const result = offeringsAdviceRules(rulesInput({ subjects: groupedSubjects, catalogue: groupedSubjects }));
    expect(result.status).toBe('READY');
    expect(result.alsoPossible).toEqual([]);
    // SECA1013 (G1) + SECD1013 (G2) is valid; SECA1013 (G1) + SECC1013 (G1) is forbidden.
    expect(codes(result.recommendations.best)).toEqual(['SECA1013', 'SECD1013']);
    expect(result.recommendations.best!.subjects.map(s => s.group)).toEqual([1, 2]);
    for (const option of [result.recommendations.best!, ...result.recommendations.alternatives]) {
      const g1 = option.subjects.filter(s => s.group === 1);
      expect(g1.length).toBeLessThanOrEqual(1);
    }

    // When all eligible subjects share Group 1, best set contains only 1 subject.
    const allGroup1: OfferingSubject[] = [
      { ...page(1, 'SECA1013'), group: 1 },
      { ...page(4, 'SECD1013'), group: 1 },
    ];
    const single = offeringsAdviceRules(rulesInput({ subjects: allGroup1, catalogue: allGroup1 }));
    expect(single.status).toBe('READY');
    expect(single.recommendations.best!.subjects).toHaveLength(1);
    expect(single.recommendations.best!.subjects[0]!.group).toBe(1);
  });
});
