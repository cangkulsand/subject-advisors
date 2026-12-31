import { describe, expect, it } from 'vitest';
import { estimate, money, toSen } from './budget';
import { baselineFor, exampleScale, grades, newPrediction, project, subjectGroups, type Baseline, type Grade } from './cgpa';

const subject = (id: number, credits = 3) => ({
  subjectId: id, subjectName: 'Example ' + id, subjectCode: 'EX' + id, creditHours: credits,
});
const costs = { budget: '1200', rate: '150', charges: [{ name: 'Semester fee', amount: '100' }] };
const base: Baseline = { cgpa: '3.20', hours: '60', qualityPoints: '', firstTerm: false };
const predict = (id: number, grade: Grade | '', credits = 3) => ({ ...newPrediction(subject(id, credits), false), grade });

describe('UC28 semester estimates', () => {
  it('compares independent lists with shared charges exactly once, including an exact match', () => {
    const a = [subject(1), subject(2)];
    const b = [...a, subject(3, 2)];
    expect(estimate(a, costs)).toEqual({ total: 100000, balance: 20000, credits: 6, fixed: 10000 });
    expect(estimate(b, costs)).toEqual({ total: 130000, balance: -10000, credits: 8, fixed: 10000 });
    expect(estimate(b, { ...costs, budget: '1300' }).balance).toBe(0);
    expect(estimate(a, costs).total).toBe(100000);
  });
  it('calculates to the sen including a zero budget, zero rate and no fees', () => {
    expect(estimate([subject(1)], { budget: '0', rate: '1.10', charges: [] }).balance).toBe(-330);
    expect(estimate([subject(1)], { budget: '0', rate: '0', charges: [] }).total).toBe(0);
    expect(money(100000)).toBe('RM 1,000.00');
    expect(toSen('5.1')).toBe(510);
  });
  it('rejects partial input, negative amounts, duplicate subjects, invalid credits and incomplete charges', () => {
    for (const rate of ['', ' ', '1x', '-1', '2.500', 'Infinity', '1e3', '1,0']) {
      expect(estimate([subject(1)], { ...costs, rate }).total).toBeUndefined();
    }
    for (const list of [[], [subject(1), subject(1)], [subject(1, 0)], [subject(1, NaN)]]) {
      expect(estimate(list, costs).total).toBeUndefined();
    }
    expect(estimate([subject(1)], { ...costs, charges: [{ name: 'Lab fee', amount: '' }] }).total).toBeUndefined();
  });
});

describe('UC29 CGPA scenarios', () => {
  it('compares each grade against the same 60-hour baseline', () => {
    expect(grades.map(g => {
      const result = project(base, exampleScale, [predict(1, g)]);
      return [g, exampleScale[g], result.cgpa, result.change];
    })).toEqual([
      ['A+', '4.00', '3.24', '+0.04'], ['A', '4.00', '3.24', '+0.04'], ['A-', '3.67', '3.22', '+0.02'],
      ['B+', '3.33', '3.21', '+0.01'], ['B', '3.00', '3.19', '−0.01'], ['B-', '2.67', '3.17', '−0.03'],
      ['C+', '2.33', '3.16', '−0.04'], ['C', '2.00', '3.14', '−0.06'], ['C-', '1.67', '3.13', '−0.07'],
      ['D+', '1.33', '3.11', '−0.09'], ['D', '1.00', '3.10', '−0.10'], ['D-', '0.67', '3.08', '−0.12'],
      ['E', '0.00', '3.05', '−0.15'],
    ]);
  });
  it('allows a tie only for A+ and A and weights intermediate points before rounding', () => {
    for (const change of [{ 'A+': '3.99' }, { 'B+': '3' }, { 'C-': '' }, { E: '-1' }, { 'D-': '0.671' }]) {
      expect(baselineFor(base, { ...exampleScale, ...change })).toHaveProperty('error');
    }
    expect(project(base, exampleScale, [predict(1, 'A-'), predict(2, 'B+', 2)])).toMatchObject({
      semester: '3.53', cgpa: '3.23',
    });
  });
  it('separates new subjects, repeat attempts and exemptions regardless of record order', () => {
    const { isNew, isRepeat } = subjectGroups([
      { subjectId: 1, status: 'FAILED' }, { subjectId: 1, status: 'COMPLETED' },
      { subjectId: 2, status: 'FAILED' }, { subjectId: 2, status: 'WITHDRAWN' },
      { subjectId: 3, status: 'WITHDRAWN' }, { subjectId: 4, status: 'EXEMPTED' },
      { subjectId: 6, status: 'COMPLETED' },
    ]);
    const list = [1, 2, 3, 4, 5, 6].map(id => subject(id));
    expect(list.filter(isNew)).toEqual([subject(3), subject(5)]);
    expect(list.filter(isRepeat)).toEqual([subject(1), subject(2), subject(6)]);
  });
  it('recomputes weighted projections on edits with no stale results', () => {
    const a = predict(1, 'A');
    expect(project(base, exampleScale, [a, predict(2, 'B')])).toMatchObject({ semester: '3.50', cgpa: '3.23' });
    expect(project(base, exampleScale, [a, predict(2, 'C')])).toMatchObject({ semester: '3.00', cgpa: '3.18' });
    expect(project(base, exampleScale, [a, predict(2, 'D', 2)])).toMatchObject({ semester: '2.80', cgpa: '3.17' });
    expect(project(base, exampleScale, [a, predict(2, '')]).cgpa).toBeUndefined();
    expect(project(base, exampleScale, [a, a]).cgpa).toBeUndefined();
  });
  it('distinguishes unknown, count both and replace, including failed attempts with GPA hours', () => {
    const row = { ...predict(1, 'A'), repeat: true };
    expect(project(base, exampleScale, [row]).cgpa).toBeUndefined();
    expect(project(base, exampleScale, [{ ...row, treatment: 'count' }]).cgpa).toBe('3.24');
    const replace = { ...row, treatment: 'replace' as const, priorHours: '3', priorPoints: '0' };
    expect(project(base, exampleScale, [replace]).cgpa).toBe('3.40');
    expect(project(base, exampleScale, [{ ...replace, priorPoints: '6' }]).cgpa).toBe('3.30');
    for (const priorHours of ['0', '', '61', '51']) {
      expect(project(base, exampleScale, [{ ...replace, priorHours }]).cgpa).toBeUndefined();
    }
  });
  it('handles the first semester, missing transcript data, tiny changes and custom points', () => {
    const a = predict(1, 'A');
    expect(project({ ...base, firstTerm: true }, exampleScale, [a])).toMatchObject({ cgpa: '4.00', semester: '4.00' });
    expect(project({ ...base, hours: '0' }, exampleScale, [a]).cgpa).toBeUndefined();
    expect(project({ ...base, qualityPoints: '192.12' }, exampleScale, [a]).cgpa).toBe('3.24');
    expect(project({ ...base, qualityPoints: '0' }, exampleScale, [a]).cgpa).toBeUndefined();
    expect(project(base, { ...exampleScale, B: '3.22' }, [predict(1, 'B')]).change).toBe('+<0.01');
    expect(project(base, { ...exampleScale, B: '4.4' }, [a]).cgpa).toBeUndefined();
    for (const cgpa of ['', '5.00', '2.122', 'NaN', '-1']) {
      expect(baselineFor({ ...base, cgpa }, exampleScale)).toHaveProperty('error');
    }
  });
});
