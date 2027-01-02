import { describe, expect, it } from 'vitest';
import type { EngineCapacityRule, EngineCurriculum } from '../engine/types';
import type { LiveSubject } from '../live';
import { curriculumFacts, evaluate, rank } from './engine';
import { classesText, explanation, savedDiffers } from './copy';
import { displayId, primaryExplanation, primaryRules, warningIds } from './presentation';
import { stageIds } from './catalogue';

const rule: EngineCapacityRule = { capacityRuleId: 1, scopeKind: 'GLOBAL', classType: 'LECTURE', minimumEnrollment: 10,
  breakEvenTarget: 15, normalMaximum: 40, exceptionMaximum: 45, isActive: true };
function subject(eligible: number, near = 0, uncertain = 0, extra: Partial<LiveSubject> = {}): LiveSubject {
  return { subjectId: 1, subjectCode: 'A', subjectName: 'Subject A', creditHours: 3, classType: 'LECTURE',
    supportedEligibleCount: eligible, nearGraduationCount: near, uncertainStudentCount: uncertain,
    excluded: false, semesterTypeExcluded: false, breakdown: null, ...extra };
}
const run = (s: LiveSubject, rules = [rule]) => rank([s], rules, 1, 'NORMAL').subjects[0]!;
function curriculum(ids: number[]): EngineCurriculum {
  return { curriculumId: 1, curriculumVersion: 'V', totalCreditsRequired: 30, effectiveYear: 2024, status: 'ACTIVE',
    catalogueFingerprint: 'fp', requirements: [], subjectSemesterRules: [{ ruleId: 1, curriculumSubjectId: 101, semesterType: 'SHORT' }],
    subjects: [1,...ids].map(id => ({
      curriculumSubjectId: id + 100, curriculumId: 1, subjectId: id, subjectCode: id === 1 ? 'A' : 'B' + id,
      subjectName: 'Subject ' + id, creditHours: 3, classType: 'LECTURE', subjectCategory: 'Core',
      includeInOfferingForecast: true, exclusionReason: null, conditionalPrerequisites: { status: 'UNAVAILABLE', reason: 'none' },
      prerequisiteLinks: id === 1 ? [] : [{ prerequisiteId: id, curriculumSubjectId: id + 100, requiredCurriculumSubjectId: 101, requirementType: 'MANDATORY' }],
    })) };
}

describe('coordinator offering advice', () => {
  it('presents every calculation step exactly once and preserves legacy links', () => {
    const steps = stageIds.slice(0,4).flat();
    expect(primaryRules.flatMap(rule => [...rule.steps])).toEqual(steps);
    expect(steps.map(displayId)).toEqual(['R1','R1','R2','R2','R2','R3','R4','R5','R6','R6','R6','R7','R7','R7','R7','R8']);
    expect(warningIds.map(displayId)).toEqual(['W1','W2','W3','W4']);
    expect(displayId('R17')).toBeUndefined();
    expect(displayId()).toBeUndefined();
  });
  it('shows the final class count, ranking and live warnings without changing advice', () => {
    const s = run(subject(43));
    const original = structuredClone(s);
    const { rows, flags } = primaryExplanation(s,'REMOVED','NORMAL',2,7);
    expect(rows.map(row => row.id)).toEqual(['R1','R2','R3','R7','R8']);
    expect(rows[3]?.text).toContain('One fewer class');
    expect(rows[4]?.text).toContain('Listed 2 of 7');
    expect(flags.map(w => w.id)).toEqual(['W4']);
    expect(s).toEqual(original);
  });
  it.each([[true,true,'R1'],[false,true,'R2']] as const)('retains standalone availability check %#', (excluded,semesterTypeExcluded,id) => {
    const s = subject(0);
    const result = evaluate(s,{ ...run(s).facts, excluded, semesterTypeExcluded },'NORMAL');
    expect(result).toMatchObject({ decidedBy: id, decision: 'DO_NOT_OFFER', classSizes: [] });
    expect(primaryExplanation(result,'PENDING','NORMAL',1,1).rows.find(r => r.matched)?.id).toBe('R1');
  });
  it('omits unavailable subjects before counting and ranking, including an excluded 31% warning', () => {
    const hidden = [
      subject(69,1,31,{ subjectId: 2, subjectCode: 'UKQT3001', excluded: true }),
      subject(0,0,0,{ subjectId: 3, subjectCode: 'SECD3761', semesterTypeExcluded: true }),
    ];
    const active = [subject(9), subject(0,0,0,{ subjectId: 4, subjectCode: 'B' }), subject(45,1,0,{ subjectId: 5, subjectCode: 'C' })];
    const result = rank([...hidden,...active],[rule],1,'NORMAL');
    expect(result).toEqual(rank(active,[rule],1,'NORMAL'));
    expect(result.subjects.map(s => s.subjectCode)).toEqual(['C','A','B']);
    expect(result.counts.DO_NOT_OFFER).toBe(2);
    expect(rank(hidden,[rule],1,'NORMAL')).toMatchObject({
      subjects: [], counts: { OFFER: 0, OFFER_EXCEPTION: 0, CHECK: 0, DO_NOT_OFFER: 0 },
    });
  });
  it.each([
    [subject(0,0,0,{ classType: null }), 'R3', 'DO_NOT_OFFER'],
    [subject(40,1,0,{ classType: null }), 'R4', 'CHECK'],
    [subject(0,0,11), 'R5', 'CHECK'], [subject(10,1), 'R6', 'OFFER'], [subject(11), 'R6', 'OFFER'],
    [subject(9,1,2), 'R7', 'OFFER_EXCEPTION'], [subject(7,0,3), 'R8', 'CHECK'], [subject(9), 'R11', 'DO_NOT_OFFER'],
  ] as const)('applies the first matching rule %#', (s, id, decision) => {
    const result = run(s);
    expect(result).toMatchObject({ decidedBy: id, decision, shortBy: id === 'R11' ? 1 : null });
    expect(result.trace.map(t => t.id)).toEqual(stageIds.flat().filter(key => key !== 'W4'));
    expect(result.trace.slice(0,11).filter(t => t.outcome === 'MATCHED').map(t => t.id)).toEqual([id]);
    const { rows } = primaryExplanation(result,'PENDING','NORMAL',1,1);
    expect(rows.filter(row => row.matched).map(row => row.id)).toEqual([displayId(id)]);
    expect(rows.every(row => row.text && !row.text.includes('undefined'))).toBe(true);
    const { lines } = explanation(result, 'PENDING', 'NORMAL', 1, 1);
    for (const step of result.trace.filter(t => t.outcome !== 'SKIPPED')) {
      expect(lines[step.id]).toBeTruthy();
      expect(lines[step.id]).not.toContain('undefined');
    }
  });
  it('distinguishes no scheduled class from a missing size rule', () => {
    expect(run(subject(1), [])).toMatchObject({ decidedBy: 'R4', classSizes: [] });
    expect(run(subject(1,1,0,{ hasScheduledClass: false }), [])).toMatchObject({ decidedBy: 'R6', level: 2, classSizes: [], warnings: [] });
    expect(run(subject(0,0,1,{ hasScheduledClass: false }), []).decidedBy).toBe('R5');
  });
  it('applies the half-minimum boundary and only counts mandatory unlocks within a version', () => {
    const core = (n: number) => subject(n,0,0,{ subjectCategory: 'Core' });
    const versions = [curriculum([2]), curriculum([3])];
    expect(curriculumFacts(versions).get(1)?.unlocks).toBe(1);
    const full = curriculum([2,3]);
    const pick = (s: LiveSubject, target: 'NORMAL' | 'SHORT') => rank([s],[rule],1,target,[full]).subjects[0]!;
    expect(pick(core(5),'SHORT')).toMatchObject({ decidedBy: 'R9', classSizes: [5], level: 5 });
    expect(pick(subject(5),'SHORT').decidedBy).toBe('R10');
    expect(pick(subject(5),'NORMAL').decidedBy).toBe('R11');
    expect(pick(core(4),'SHORT').decidedBy).toBe('R11');
    expect(pick(core(5),'NORMAL').decidedBy).toBe('R9');
    expect(pick({ ...core(5), uncertainStudentCount: 5 },'SHORT').decidedBy).toBe('R8');
    versions[0]!.subjectSemesterRules = [];
    expect(curriculumFacts(versions).get(1)?.shortOnly).toBe(false);
  });
  it('counts an OR dependency only if every alternative requires the same subject', () => {
    const c = curriculum([2,3]);
    const a = { operator: 'course' as const, code: 'A' }, b = { operator: 'course' as const, code: 'B2' };
    const subjectB = c.subjects[2]!;
    subjectB.conditionalPrerequisites = { status: 'AVAILABLE', details: {
      expression: { operator: 'anyOf', operands: [a,b] },
      conditions: [], conditionNote: null,
    } };
    expect(curriculumFacts([c]).get(1)?.unlocks).toBe(1);
    subjectB.conditionalPrerequisites.details.expression = {
      operator: 'anyOf', operands: [a, { operator: 'allOf', operands: [a,b] }],
    };
    expect(curriculumFacts([c]).get(1)?.unlocks).toBe(2);
  });
  it('splits evenly, combines at most once and respects an absent exception limit', () => {
    expect(run(subject(43)).classSizes).toEqual([43]);
    expect(run(subject(45)).classSizes).toEqual([45]);
    expect(run(subject(52)).classSizes).toEqual([26,26]);
    expect(run(subject(53)).classSizes).toEqual([27,26]);
    const noException = run(subject(43), [{ ...rule, exceptionMaximum: null }]);
    expect(noException.classSizes).toEqual([22,21]);
    expect(noException.trace.find(t => t.id === 'R13')?.outcome).toBe('SKIPPED');
    expect(classesText([27,26])).toBe('2 classes of 27 and 26');
    for (let n = 10; n <= 400; n++) {
      const sizes = run(subject(n)).classSizes;
      expect(sizes.reduce((a,b) => a+b,0)).toBe(n);
      expect(Math.max(...sizes)).toBeLessThanOrEqual(45);
      expect(Math.max(...sizes)-Math.min(...sizes)).toBeLessThanOrEqual(1);
      expect(sizes.length).toBeGreaterThanOrEqual(Math.ceil(n/40)-1);
    }
  });
  it('ranks all seven levels, then breaks ties by graduation, demand and code', () => {
    const rows = [subject(5,0,0,{ subjectCategory: 'Core' }), subject(0), subject(9,1), subject(8,2),
      subject(7,0,3), subject(25), subject(26), subject(10,1), subject(11,0,0,{ subjectCategory: 'Core' }), subject(25)]
      .map((s,i) => ({ ...s, subjectId: i+1, subjectCode: String.fromCharCode(65+i) }));
    const result = rank(rows.reverse(),[rule],1,'NORMAL',[curriculum([2,3])]);
    expect(result.subjects.map(s => s.subjectCode)).toEqual(['D','C','H','I','G','F','J','A','E','B']);
    expect(result.counts).toEqual({ OFFER: 5, OFFER_EXCEPTION: 3, CHECK: 1, DO_NOT_OFFER: 1 });
  });
  it('labels pending verification separately from unmet prerequisites in R5 and W2', () => {
    const result = run(subject(7,0,3,{ breakdown: { prerequisiteNotMet: 4 } as LiveSubject['breakdown'] }));
    expect(result).toMatchObject({ decision: 'CHECK', facts: { eligible: 7, uncertain: 3, blocked: 4 } });
    const { rows, flags } = primaryExplanation(result,'PENDING','NORMAL',1,1);
    expect(rows.find(r => r.matched)).toMatchObject({ id: 'R5', title: 'Unverified students',
      text: expect.stringContaining('3 marked Unverified') });
    expect(flags).toEqual([{ id: 'W2', text: '30% Unverified' }]);
    const example = primaryExplanation(run(subject(13,1,9,{ breakdown: { prerequisiteNotMet: 41 } as LiveSubject['breakdown'] })), 'PENDING', 'NORMAL', 1, 1);
    expect(example.flags).toContainEqual({ id: 'W2', text: '41% Unverified' });
    expect(example.flags).toContainEqual({ id: 'W3', text: '41 waiting on a prerequisite' });
    expect(JSON.stringify({ rows, flags })).not.toMatch(/\buncertain(?:ty)?\b/i);
  });
  it('keeps warnings informational and compares only definite decisions with live saves', () => {
    const s = run(subject(14,0,6,{ breakdown: { prerequisiteNotMet: 10 } as LiveSubject['breakdown'] }));
    expect(s.warnings).toEqual(['W1','W2','W3']);
    expect(run(subject(15,0,6)).warnings).toEqual([]);
    expect(run(subject(15), [{ ...rule, minimumEnrollment: 0 }]).warnings).toEqual([]);
    expect(explanation(s,'REMOVED','NORMAL',1,1).flags.map(w => w.id)).toEqual(['W1','W2','W3','W4']);
    expect(savedDiffers('APPROVED','DO_NOT_OFFER')).toBe(true);
    expect(savedDiffers('APPROVED','OFFER_EXCEPTION')).toBe(false);
    expect(savedDiffers('PENDING','OFFER')).toBe(false);
    expect(savedDiffers('REMOVED','CHECK')).toBe(false);
  });
});
