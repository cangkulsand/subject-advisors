import { offeringsAdviceRules } from '../recommendations/offerings-advice';
import type { OfferingSubject } from '../offerings/offerings';
import { clashingGroups } from '../offerings/groups';
import type { PlanningInput, SemesterLimit } from '../planning/contracts';
import type { SemesterOption } from './contracts';
import { remainingCredits, type CurriculumIndex, type StudentContext } from './engine/demand';
import { isNearGraduation } from './engine/policy';
import type { ForecastEngineInput } from './engine/types';
import { sharedEligibility, type Weights } from './smart-groups';

interface Cohort {
  index: CurriculumIndex; context: StudentContext; eligible: Set<number>; near: boolean; count: number;
}

// Count the upper bound before the student engine enumerates subsets. Never rank a truncated set.
function combinationBound(n: number, limit: number) {
  let total = 0, term = 1;
  for (let i = 1; i <= Math.min(n, limit); i++) {
    term = term * (n - i + 1) / i;
    total += term;
  }
  return total;
}

function bestSet({ index, context, eligible }: Cohort, semester: SemesterOption, limits: SemesterLimit[],
  saved: Map<number, number | 'NONE'>) {
  const { curriculum } = index;
  const target = { academicYear: semester.academicYear, semesterNo: semester.semesterNumber };
  const catalogue: OfferingSubject[] = curriculum.subjects.map(s => ({
    curriculumSubjectId: String(s.curriculumSubjectId), subjectId: String(s.subjectId),
    code: s.subjectCode, name: s.subjectName, creditHours: s.creditHours, subjectCategory: s.subjectCategory ?? null,
    isCompulsory: s.isCompulsory ? 1 : 0,
    // Only saved assignments constrain the hypothetical semester. Never feed draft groups or pins back into scoring.
    ...(saved.has(s.subjectId) ? { group: saved.get(s.subjectId)! } : {}),
    prerequisites: {
      status: 'available', items: s.prerequisiteLinks.map(p => ({
        requiredCurriculumSubjectId: String(p.requiredCurriculumSubjectId), requirementType: p.requirementType,
      })),
      ...(s.conditionalPrerequisites.status === 'AVAILABLE' ? { details: s.conditionalPrerequisites.details } : {}),
    },
  }));
  const planning: PlanningInput = {
    programmeName: '', curriculumVersion: curriculum.curriculumVersion, totalCredits: curriculum.totalCreditsRequired,
    earnedCredits: context.earnedKnownCredits, requirements: curriculum.requirements, start: target, limits, approvedFirst: null,
    passed: curriculum.subjects.filter(s => context.history.get(s.subjectId)?.passed).map(s => s.curriculumSubjectId),
    subjects: curriculum.subjects.map(s => ({
      curriculumSubjectId: s.curriculumSubjectId, subjectCode: s.subjectCode, subjectName: s.subjectName,
      creditHours: s.creditHours, category: s.subjectCategory ?? '', compulsory: !!s.isCompulsory,
      semesterTypes: curriculum.subjectSemesterRules.filter(r => r.curriculumSubjectId === s.curriculumSubjectId).map(r => r.semesterType),
      prerequisites: s.prerequisiteLinks.filter(p => p.requirementType === 'MANDATORY').map(p => p.requiredCurriculumSubjectId),
      corequisites: s.prerequisiteLinks.filter(p => p.requirementType === 'COREQUISITE').map(p => p.requiredCurriculumSubjectId),
    })),
  };
  const subjects = catalogue.filter(s => eligible.has(Number(s.subjectId)));
  const result = offeringsAdviceRules({ planning, target, subjects, catalogue,
    history: { status: 'available', records: context.student.records.flatMap(r => r.status === 'IN_PROGRESS' ? [] : [{
      subjectId: String(r.subjectId), status: r.status,
      recognizedCredits: r.recognizedCredits ?? (r.status === 'COMPLETED' ? index.bySubjectId.get(r.subjectId)?.creditHours ?? 0 : 0),
    }]) },
  });
  return result.recommendations.best?.subjects.map(s => index.subjectIdByCurriculumSubjectId.get(s.curriculumSubjectId)!) ?? [];
}

/** In-memory aggregate of identical planning histories. Never return student identities or persist simulated picks. */
export function groupEvidence(input: ForecastEngineInput, ids: Set<number>, semester: SemesterOption,
  saved: Map<number, number | 'NONE'>, limits: SemesterLimit[]) {
  const { maxSubjects, maxCredits } = input.target;
  const graduation: Weights = new Map(), recommended: Weights = new Map();
  const cohorts = new Map<string, Cohort>();
  const eligible = sharedEligibility(input, ids, maxSubjects, maxCredits, (index, context, options) => {
    if (!context.reliable || context.earnedUnknownCount) return;
    const key = JSON.stringify([index.curriculum.curriculumId, context.student.records.map(r =>
      [r.subjectId, r.status, r.recognizedCredits]).sort()]);
    const existing = cohorts.get(key);
    if (existing) { existing.count++; return; }
    const near = isNearGraduation(remainingCredits(context, index.curriculum.totalCreditsRequired), maxCredits);
    cohorts.set(key, { index, context, near, eligible: new Set(options.keys()), count: 1 });
  });
  const sets: { ids: number[]; count: number }[] = [];
  // Fixed work budget, independent of wall time and query order. Prefer graduation cohorts, then the most shared histories.
  let budget = 2000, skipped = false;
  const ordered = [...cohorts].sort(([a, x], [b, y]) => Number(y.near) - Number(x.near) || y.count - x.count || a.localeCompare(b));
  for (const [, cohort] of ordered) {
    const cost = combinationBound(cohort.eligible.size, maxSubjects);
    if (cost > budget) { skipped = true; continue; }
    budget -= cost;
    const picks = bestSet(cohort, semester, limits, saved).filter(id => saved.get(id) !== 'NONE');
    if (picks.length < 2) continue;
    sets.push({ ids: picks, count: cohort.count });
    const matrix = cohort.near ? graduation : recommended;
    for (const a of picks) for (const b of picks) {
      if (a >= b || !eligible.get(a)?.has(b)) continue;
      if (!matrix.has(a)) matrix.set(a, new Map());
      const edges = matrix.get(a)!;
      edges.set(b, (edges.get(b) ?? 0) + cohort.count);
    }
  }
  // Recheck each simulated best set with the actual student timetable constraint, including saved groups.
  const clashes = (positions: Map<number, number>) => sets.reduce((sum, set) => sum +
    (clashingGroups(set.ids.map(id => ({ group: positions.get(id) }))).size ? set.count : 0), 0);
  return { eligible, graduation, recommended, skipped, clashes };
}
