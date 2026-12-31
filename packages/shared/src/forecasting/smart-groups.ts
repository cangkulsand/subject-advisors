import type { ForecastScope } from './contracts';
import type { ForecastEngineInput } from './engine/types';
import { buildStudentContext, evaluateStudentSubject, indexCurriculum } from './engine/demand';
import type { Decision } from './rule-advice/catalogue';

export interface Placement { subjectId: number; group: number }
export interface GroupDraft { scope: ForecastScope; subjectIds: number[]; pins: Placement[] }
export interface GroupChange extends Placement { expectedStatus: 'PENDING' | 'APPROVED' }
export interface GroupApply extends GroupDraft { revision: string; changes: GroupChange[] }
export interface GroupChoice {
  subjectId: number; subjectCode: string; subjectName: string; eligible: number;
  decision: Decision; status: GroupChange['expectedStatus'];
}
export interface GroupRow {
  subjectId: number; subjectCode: string; status: 'PENDING' | 'APPROVED' | 'REMOVED';
  effectiveGroup: number | 'NONE' | null; subjectCategory: string | null; isCore: boolean;
}
export interface GroupPreview {
  rows: GroupRow[];
  revision: string; choices: GroupChoice[]; maxGroups: number;
  locked: { subjectCode: string; reason: string }[];
  changes: (GroupChange & { explanation: string; extraOverlap: number })[];
  hasOverlapData: boolean;
}
export interface GroupSubject {
  id: number; code: string; core: boolean; demand: number; fixed?: number; incomplete?: boolean;
}
export type Weights = Map<number, Map<number, number>>;

/** No student references leave this pass. In each curriculum a pair counts at most once per student. */
export function sharedEligibility(input: ForecastEngineInput, ids: Set<number>, maxGroups: number, maxCredits: number): Weights {
  const weights: Weights = new Map();
  if (maxGroups < 2 || ids.size < 2) return weights;
  const indexes = new Map(input.curricula.map(c => [c.curriculumId, indexCurriculum(c)]));
  for (const student of input.snapshot.students) {
    const index = indexes.get(student.curriculumId);
    if (!index) continue;
    const context = buildStudentContext(student, index, input.snapshot.rejectedRowsByStudent[student.externalReference] ?? 0);
    const eligible = new Map<number, number>();
    for (const option of index.curriculum.subjects) {
      if (!ids.has(option.subjectId) || eligible.has(option.subjectId)
        || evaluateStudentSubject(context, option, index, input.target).kind !== 'SUPPORTED') continue;
      for (const [other, credits] of eligible) {
        if (credits + option.creditHours > maxCredits) continue;
        const a = Math.min(other, option.subjectId), b = Math.max(other, option.subjectId);
        if (!weights.has(a)) weights.set(a, new Map());
        const edges = weights.get(a)!;
        edges.set(b, (edges.get(b) ?? 0) + 1);
      }
      eligible.set(option.subjectId, option.creditHours);
    }
  }
  return weights;
}

type Score = [number, number, number];
const compare = (a: Score, b: Score) => a[0] - b[0] || a[1] - b[1] || a[2] - b[2];
const byCode = (a: GroupSubject, b: GroupSubject) => (a.code < b.code ? -1 : a.code > b.code ? 1 : a.id - b.id);

/** Fixed includes saved placements and manual pins. All scores use unordered pairs, never distinct people. */
export function assignGroups(subjects: GroupSubject[], weights: Weights, count: number) {
  const groups = Array.from({ length: count }, (_, i) => i + 1);
  const weight = (a: number, b: number) => weights.get(Math.min(a, b))?.get(Math.max(a, b)) ?? 0;
  const ordered = [...subjects].sort(byCode);
  const totals = new Map(ordered.map(a => [a.id, ordered.reduce((n, b) => n + weight(a.id, b.id), 0)]));
  const free = ordered.filter(s => !s.fixed);
  const priority = [...free].sort((a, b) => totals.get(b.id)! - totals.get(a.id)! || b.demand - a.demand || byCode(a, b));

  function plan(baseline: boolean) {
    const positions = new Map<number, number>();
    const size = Array(count + 1).fill(0) as number[];
    const core = [...size];
    let overlap = 0;
    const cost = (id: number, group: number) => {
      let sum = 0;
      for (const [other, at] of positions) if (at === group) sum += weight(id, other);
      return sum;
    };
    function place(s: GroupSubject, group: number) {
      const old = positions.get(s.id);
      if (old) {
        positions.delete(s.id);
        overlap -= cost(s.id, old);
        size[old]!--;
        if (s.core) core[old]!--;
      }
      if (group) {
        overlap += cost(s.id, group);
        positions.set(s.id, group);
        size[group]!++;
        if (s.core) core[group]!++;
      }
    }
    // Same warnings as summarizeOfferingGroups: empty, all core, or all elective.
    const score = (): Score => [overlap, groups.filter(g => !core[g] || core[g] === size[g]).length,
      groups.reduce((sum, g) => sum + size[g]! ** 2, 0)];
    for (const s of ordered) if (s.fixed) place(s, s.fixed);
    for (const s of baseline ? free : priority) {
      let best = 1;
      let minimum: Score = [Infinity, 0, 0];
      for (const g of groups) {
        place(s, g);
        const value: Score = baseline ? [size[g]!, 0, 0] : score();
        if (compare(value, minimum) < 0) { minimum = value; best = g; }
      }
      place(s, best);
    }
    return { positions, score, place, cost };
  }

  const baseline = plan(true);
  const candidate = plan(false);
  const reference = baseline.score();
  const best = compare(candidate.score(), reference) <= 0 ? candidate : baseline;
  // Strict improvements only. Bound swap work even for unusually large programmes.
  let trials = 0;
  for (let pass = 0; pass < 3; pass++) {
    const start = best.score();
    for (const [i, a] of priority.entries()) {
      for (const g of groups) {
        const previous = best.positions.get(a.id)!;
        if (g === previous) continue;
        const before = best.score();
        best.place(a, g);
        if (compare(best.score(), before) >= 0) best.place(a, previous);
      }
      for (let j = i + 1; j < priority.length && trials++ < 6000; j++) {
        const b = priority[j]!;
        const x = best.positions.get(a.id)!, y = best.positions.get(b.id)!;
        if (x === y) continue;
        const before = best.score();
        best.place(a, y);
        best.place(b, x);
        if (compare(best.score(), before) >= 0) { best.place(a, x); best.place(b, y); }
      }
    }
    if (compare(best.score(), start) === 0) break;
  }
  function explain(a: GroupSubject) {
    const group = best.positions.get(a.id)!;
    const peers = ordered.filter(b => weight(a.id, b.id) > 0)
      .sort((b, c) => weight(a.id, c.id) - weight(a.id, b.id));
    const current = best.cost(a.id, group);
    const extraOverlap = current - Math.min(...groups.map(g => best.cost(a.id, g)));
    const peer = peers.find(b => (best.positions.get(b.id) === group) === (extraOverlap > 0)) ?? peers[0];
    let explanation = count === 1 ? 'Only one group is available.' : 'Balanced by subject mix and group size.';
    if (peer) {
      const n = weight(a.id, peer.id);
      explanation = `${n} ${n === 1 ? 'student is' : 'students are'} eligible for both ${a.code} and ${peer.code}. `
        + (best.positions.get(peer.id) === group ? 'They share this group.' : `Group ${group} keeps them apart.`);
    }
    if (a.incomplete) explanation += ' Eligibility evidence is incomplete.';
    return { group, explanation, extraOverlap };
  }
  return { explain, positions: best.positions, score: best.score(), baseline: reference };
}
