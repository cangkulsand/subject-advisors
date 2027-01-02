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
    expect(solve().score[2]).toBe(2);
    expect(solve(1).explain(subject(2))).toMatchObject({ group: 1, extraOverlap: 10 });
  });
  it('protects a graduation pair ahead of a larger pool, then other recommendations ahead of eligibility', () => {
    const subjects = [subject(1, 1), subject(2), subject(3, 2)];
    const small = new Map([[2, new Map([[3, 1]])]]);
    const large = new Map([[1, new Map([[2, 12]])]]);
    const near = assignGroups(subjects, weights, 2, { graduation: small, recommended: large });
    expect(near.explain(subject(2))).toMatchObject({ group: 1, explanation: expect.stringContaining('1 student near graduation') });
    expect(near.score.slice(0, 3)).toEqual([0, 12, 12]);
    const other = assignGroups(subjects, weights, 2, { graduation: new Map(), recommended: small });
    expect(other.explain(subject(2))).toMatchObject({ group: 1, explanation: expect.stringContaining('recommended together') });
    const fallback = assignGroups(subjects, new Map(), 2);
    expect(fallback.explain(subject(2)).explanation).toBe('Balanced by subject mix only.');
    expect(assignGroups([subject(2)], new Map(), 1).explain(subject(2)).explanation).toMatch(/Only one/);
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
      expect(result.score[2]).toBeLessThanOrEqual(result.baseline[2]);
    }
  });
});
