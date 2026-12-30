import type { CurriculumPrerequisiteExpression } from '../../curriculum-reference';
import { isCoreSubjectCategory } from '../../offerings/groups';
import { resolveCapacityRule } from '../engine/capacity';
import { indexCurriculum } from '../engine/demand';
import type { EngineCurriculum, EngineCapacityRule } from '../engine/types';
import { inDemandForecast, type LiveSubject } from '../live';
import { settings, type RuleAdvice, type Facts, type Id, type Recommendation, type Decision, type Warning } from './catalogue';

// A course in only one branch of an OR expression is not a mandatory prerequisite.
function requiredCodes(expression: CurriculumPrerequisiteExpression): Set<string> {
  if (expression.operator === 'course') return new Set([expression.code]);
  const sets = expression.operands.map(requiredCodes);
  if (expression.operator === 'allOf') return new Set(sets.flatMap(set => [...set]));
  return new Set([...(sets[0] ?? [])].filter(code => sets.every(set => set.has(code))));
}

export function curriculumFacts(curricula: EngineCurriculum[]) {
  const facts = new Map<number, { unlocks: number; shortOnly: boolean }>();
  for (const curriculum of curricula) {
    const index = indexCurriculum(curriculum);
    const unlocked = new Map<number, Set<number>>();
    for (const subject of curriculum.subjects) {
      const details = subject.conditionalPrerequisites.status === 'AVAILABLE' ? subject.conditionalPrerequisites.details : null;
      const required = details && (details.expression || details.conditions.length || details.topicDependent)
        ? (details.expression ? [...requiredCodes(details.expression)].map(code => index.subjectIdByCode.get(code)) : [])
        : subject.prerequisiteLinks.filter(link => link.requirementType === 'MANDATORY')
          .map(link => index.subjectIdByCurriculumSubjectId.get(link.requiredCurriculumSubjectId));
      for (const id of required) {
        if (id === undefined || id === subject.subjectId) continue;
        const set = unlocked.get(id) ?? new Set<number>();
        set.add(subject.subjectId);
        unlocked.set(id, set);
      }
    }
    for (const subject of curriculum.subjects) {
      const types = index.semesterTypes.get(subject.curriculumSubjectId);
      const previous = facts.get(subject.subjectId);
      // Never combine unrelated chains across curriculum versions. A short-only restriction must hold in every version.
      facts.set(subject.subjectId, {
        unlocks: Math.max(previous?.unlocks ?? 0, unlocked.get(subject.subjectId)?.size ?? 0),
        shortOnly: (previous?.shortOnly ?? true) && types?.size === 1 && types.has('SHORT'),
      });
    }
  }
  return facts;
}

const problems = {
  CLASS_TYPE_MISSING: 'No class type set', NO_ACTIVE_CAPACITY_RULE: 'No class size rule',
  AMBIGUOUS_CAPACITY_RULE: 'Conflicting class size rules', INVALID_CAPACITY_RULE: 'Invalid class size rule',
};
export function evaluate(subject: LiveSubject, f: Facts, target: RuleAdvice['targetType']): Recommendation {
  const { eligible: e, uncertain: u, nearGraduation: n, rule, scheduled } = f;
  const min = rule?.minimum ?? 1;
  const threshold = 100 * e >= settings.exceptionPercent * min;
  const trace: Recommendation['trace'] = [];
  let winner: { decision: Decision; id: Id } | undefined;
  const step = (id: Id, result: boolean | null) => trace.push({ id, outcome: result === null ? 'SKIPPED' : result ? 'MATCHED' : 'NOT_MATCHED' });
  const decide = (id: Id, matched: boolean, decision: Decision) => {
    step(id, winner ? null : matched);
    if (!winner && matched) winner = { id, decision };
  };
  decide('R1', f.excluded, 'DO_NOT_OFFER');
  decide('R2', f.semesterTypeExcluded, 'DO_NOT_OFFER');
  decide('R3', e + u === 0, 'DO_NOT_OFFER');
  decide('R4', scheduled && !rule, 'CHECK');
  decide('R5', e === 0 && u > 0, 'CHECK');
  decide('R6', !scheduled || e >= min, 'OFFER');
  decide('R7', n > 0, 'OFFER_EXCEPTION');
  decide('R8', e + u >= min, 'CHECK');
  decide('R9', f.core && f.unlocks >= settings.unlockMinimum && threshold, 'OFFER_EXCEPTION');
  decide('R10', target === 'SHORT' && f.shortOnly && threshold, 'OFFER_EXCEPTION');
  decide('R11', true, 'DO_NOT_OFFER');
  const { decision, id: decidedBy } = winner!;
  const normal = decision === 'OFFER' && rule !== null && scheduled;
  let count = normal ? Math.ceil(e / rule.normal) : 0;
  step('R12', normal ? true : null);
  const combine = normal && rule.exception !== null && count > 1 && e <= (count - 1) * rule.exception;
  step('R13', normal && rule.exception !== null ? combine : null);
  if (combine) count--;
  if (decision === 'OFFER_EXCEPTION') count = 1;
  step('R14', decision === 'OFFER_EXCEPTION' ? true : null);
  step('R15', count === 0 ? true : null);
  const classSizes = Array.from({ length: count }, (_, i) => Math.floor(e / count) + Number(i < e % count));
  const level = decision === 'OFFER_EXCEPTION' ? (decidedBy === 'R7' ? 1 : 5)
    : decision === 'OFFER' ? (n > 0 ? 2 : f.core ? 3 : 4) : decision === 'CHECK' ? 6 : 7;
  step('R16', true);
  const warnings: Warning[] = [];
  function warn(id: Warning, matched: boolean) { step(id, matched); if (matched) warnings.push(id); }
  warn('W1', !!rule && count > 0 && classSizes[count - 1]! < rule.breakEven);
  warn('W2', e + u > 0 && 100 * u >= settings.uncertainWarningPercent * (e + u));
  warn('W3', !!rule && f.blocked > 0 && f.blocked >= min);
  return { subjectId: subject.subjectId, subjectCode: subject.subjectCode, subjectName: subject.subjectName,
    facts: f, decision, decidedBy, level, classSizes, shortBy: decidedBy === 'R11' ? min - e : null, warnings, trace };
}

export function rank(subjects: LiveSubject[], rules: readonly EngineCapacityRule[], centre: number, target: RuleAdvice['targetType'], curricula: EngineCurriculum[] = []) {
  const context = curriculumFacts(curricula);
  const counts = { OFFER: 0, OFFER_EXCEPTION: 0, CHECK: 0, DO_NOT_OFFER: 0 };
  const ranked = subjects.filter(inDemandForecast).map(s => {
    const scheduled = s.hasScheduledClass !== false;
    const resolution = resolveCapacityRule(s, centre, rules);
    const c = scheduled && resolution.status === 'CONFIGURED' ? resolution.rule : null;
    const result = evaluate(s, {
      eligible: s.supportedEligibleCount, nearGraduation: s.nearGraduationCount, uncertain: s.uncertainStudentCount,
      blocked: s.breakdown?.prerequisiteNotMet ?? 0, scheduled, excluded: s.excluded, semesterTypeExcluded: s.semesterTypeExcluded,
      core: isCoreSubjectCategory(s.subjectCategory), ...context.get(s.subjectId) ?? { unlocks: 0, shortOnly: false },
      rule: c ? { minimum: c.minimumEnrollment, breakEven: c.breakEvenTarget, normal: c.normalMaximum, exception: c.exceptionMaximum } : null,
      problem: scheduled && resolution.status !== 'CONFIGURED' ? problems[resolution.issue] : null,
    }, target);
    counts[result.decision]++;
    return result;
  });
  ranked.sort((a,b) => a.level - b.level || b.facts.nearGraduation - a.facts.nearGraduation ||
    b.facts.eligible - a.facts.eligible || a.subjectCode.localeCompare(b.subjectCode));
  return { subjects: ranked, counts, settings };
}
