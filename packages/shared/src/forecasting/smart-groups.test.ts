import { describe, expect, it } from 'vitest';
import { assignGroups, type GroupSubject, type Weights } from './smart-groups';

describe('Smart groups', () => {
  const subject = (id: number, fixed?: number): GroupSubject => ({
    id, code: String.fromCharCode(64 + id), core: id % 2 === 0, demand: id, ...(fixed ? { fixed } : {}),
  });
  const weights: Weights = new Map([[1, new Map([[2, 12]])], [2, new Map([[3, 2]])]]);
  it('keeps the 12-student pair apart, respects a pin and measures its effect', () => {
    const solve = (pin?: number) => assignGroups([subject(1, 1), subject(2, pin), subject(3, 2)], weights, 2);
    expect(solve().explain(subject(2))).toMatchObject({ group: 2, extraOverlap: 0, explanation: expect.stringContaining('12 students') });
    expect(solve().score[0]).toBe(2);
    expect(solve(1).explain(subject(2))).toMatchObject({ group: 1, extraOverlap: 10 });
  });
  it.each([1, 2, 3, 9])('is stable and no worse than lightest first with %i groups', count => {
    const subjects = Array.from({ length: 36 }, (_, i) => subject(i + 1, i < 5 ? 1 : undefined));
    for (const edges of [weights, new Map(), new Map(subjects.map(a => [a.id,
      new Map(subjects.filter(b => a.id < b.id).map(b => [b.id, (a.id * b.id) % 11]))]))]) {
      const result = assignGroups(subjects, edges, count);
      expect(result.positions).toEqual(assignGroups([...subjects].reverse(), edges, count).positions);
      expect(result.positions.size).toBe(36);
      expect(result.positions.get(4)).toBe(1);
      expect(Math.max(...result.positions.values())).toBeLessThanOrEqual(count);
      expect(result.score[0]).toBeLessThanOrEqual(result.baseline[0]);
    }
  });
});
