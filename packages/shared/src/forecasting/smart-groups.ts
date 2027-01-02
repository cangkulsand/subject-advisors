import type { ForecastScope } from './contracts';
import type { ForecastEngineInput } from './engine/types';
import { buildStudentContext, evaluateStudentSubject, indexCurriculum, type CurriculumIndex, type StudentContext } from './engine/demand';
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
  changes: (GroupChange & { explanation: string; extraOverlap: number; singleReason?: boolean })[];
  hasOverlapData: boolean;
  hasRecommendationData?: boolean;
  recommendationClashes?: number;
  partialRecommendations?: boolean;
}
export interface GroupSubject {
  id: number; code: string; core: boolean; demand: number; fixed?: number; incomplete?: boolean;
}
export type Weights = Map<number, Map<number, number>>;

/** No student references leave this pass. In each curriculum a pair counts at most once per student. */
export function sharedEligibility(input: ForecastEngineInput, ids: Set<number>, maxGroups: number, maxCredits: number,
  visit?: (index: CurriculumIndex, context: StudentContext, eligible: Map<number, number>) => void): Weights {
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
    if (eligible.size >= 2) visit?.(index, context, eligible);
  }
  return weights;
}

export interface Priorities { graduation: Weights; recommended: Weights }
type Cost = [number, number, number];
type Score = [...Cost, number, number];
const compare = (a: readonly number[], b: readonly number[]) => {
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return a[i]! - b[i]!;
  return 0;
};
const byCode = (a: GroupSubject, b: GroupSubject) => (a.code < b.code ? -1 : a.code > b.code ? 1 : a.id - b.id);

/** Fixed includes saved placements and manual pins. All scores use unordered pairs, never distinct people. */
export function assignGroups(subjects: GroupSubject[], weights: Weights, count: number, priorities?: Priorities) {
  const groups = Array.from({ length: count }, (_, i) => i + 1);
  const matrices = [priorities?.graduation, priorities?.recommended, weights];
  const ordered = [...subjects].sort(byCode);
  // Build each vector once. Reuse it in greedy placement, bounded moves, swaps and the explanation.
  const edges = new Map(ordered.map(a => [a.id, new Map(ordered.map(b => [b.id,
    matrices.map(m => m?.get(Math.min(a.id, b.id))?.get(Math.max(a.id, b.id)) ?? 0) as Cost]))]));
  function add(sum: Cost, cost: Cost, sign = 1) {
    sum[0] += sign * cost[0];
    sum[1] += sign * cost[1];
    sum[2] += sign * cost[2];
    return sum;
  }
  const totals = new Map(ordered.map(a => [a.id, [...edges.get(a.id)!.values()].reduce<Cost>((n, v) => add(n, v), [0, 0, 0])]));
  const free = ordered.filter(s => !s.fixed);
  const priority = [...free].sort((a, b) => compare(totals.get(b.id)!, totals.get(a.id)!) || b.demand - a.demand || byCode(a, b));

  function plan(baseline: boolean) {
    const positions = new Map<number, number>();
    const size = Array(count + 1).fill(0) as number[];
    const core = [...size];
    const overlap: Cost = [0, 0, 0];
    const cost = (id: number, group: number) => {
      const sum: Cost = [0, 0, 0];
      for (const [other, at] of positions) if (at === group) add(sum, edges.get(id)!.get(other)!);
      return sum;
    };
    function place(s: GroupSubject, group: number) {
      const old = positions.get(s.id);
      if (old) {
        positions.delete(s.id);
        add(overlap, cost(s.id, old), -1);
        size[old]!--;
        if (s.core) core[old]!--;
      }
      if (group) {
        add(overlap, cost(s.id, group));
        positions.set(s.id, group);
        size[group]!++;
        if (s.core) core[group]!++;
      }
    }
    // Same warnings as summarizeOfferingGroups: empty, all core, or all elective.
    const score = (): Score => [...overlap, groups.filter(g => !core[g] || core[g] === size[g]).length,
      groups.reduce((sum, g) => sum + size[g]! ** 2, 0)];
    for (const s of ordered) if (s.fixed) place(s, s.fixed);
    for (const s of baseline ? free : priority) {
      let best = 1;
      let minimum: Score = [Infinity, 0, 0, 0, 0];
      for (const g of groups) {
        place(s, g);
        const value: Score = baseline ? [size[g]!, 0, 0, 0, 0] : score();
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
    const current = best.cost(a.id, group);
    const alternatives = groups.filter(g => g !== group).map(g => ({ group: g, cost: best.cost(a.id, g) }));
    const extraOverlap = current[2] - Math.min(current[2], ...alternatives.map(v => v.cost[2]));
    const edge = (peer: GroupSubject) => edges.get(a.id)!.get(peer.id)!;
    const peers = ordered.filter(b => edge(b)[2] > 0).sort((b, c) => compare(edge(c), edge(b)));
    const different = alternatives.filter(v => compare(current, v.cost) < 0);
    let explanation = count === 1 ? 'Only one group is available.' : 'Balanced by subject mix only.';
    let singleReason = true;
    if (peers.length && count > 1) {
      const tier = [0, 1, 2].find(i => different.some(v => v.cost[i]! > current[i]!));
      const peer = peers.find(b => best.positions.get(b.id) !== group && tier !== undefined && edge(b)[tier]) ?? peers[0]!;
      const level = tier ?? edge(peer).findIndex(n => n > 0);
      const n = edge(peer)[level]!;
      const pair = a.code + ' and ' + peer.code;
      explanation = level === 2
        ? n + (n === 1 ? ' student is' : ' students are') + ' eligible for both ' + pair + '. '
        : pair + ' were recommended together for ' + n + (n === 1 ? ' student' : ' students')
          + (level === 0 ? ' near graduation. ' : '. ');
      explanation += best.positions.get(peer.id) === group ? 'They share this group.' : 'Group ' + group + ' keeps them apart.';
      singleReason = tier !== undefined && alternatives.every(v => v.cost[level]! > current[level]!);
      if (!singleReason && !a.fixed) {
        explanation += alternatives.some(v => compare(current, v.cost) === 0)
          ? ' Subject mix and group size break ties.' : ' The placement also accounts for other subject pairs.';
      }
      if (current[2] && best.positions.get(peer.id) !== group) {
        const other = peers.find(b => best.positions.get(b.id) === group)!;
        explanation += ' ' + edge(other)[2] + (edge(other)[2] === 1 ? ' student is' : ' students are')
          + ' eligible for both ' + a.code + ' and ' + other.code + ' in Group ' + group + '.';
      }
    }
    if (a.incomplete) explanation += ' Eligibility evidence is incomplete.';
    return { group, explanation, extraOverlap, singleReason };
  }
  return { explain, positions: best.positions, score: best.score(), baseline: reference };
}
