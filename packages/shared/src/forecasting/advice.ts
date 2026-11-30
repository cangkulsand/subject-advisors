/**
 * Coordinator advice on Class Offering Forecast (S4-P004-001). The rules here decide each subject's group and numbers;
 * the AI service only words them. Near-graduation students first, then subjects that fill a class, then the rest.
 */
import { resolveCapacityRule } from './engine/capacity';
import type { EngineCapacityRule } from './engine/types';
import type { LiveSubject } from './live';
import type { OfferingDecisionStatus } from './offering-decisions';

export type AdviceGroup = 'NEAR_GRADUATION' | 'FILLS_CLASS' | 'COULD_WAIT';
export const ADVICE_GROUPS: readonly AdviceGroup[] = ['NEAR_GRADUATION', 'FILLS_CLASS', 'COULD_WAIT'];

export interface AdviceSubject {
  subjectId: number; subjectCode: string; subjectName: string; creditHours: number; classType: string | null;
  group: AdviceGroup; status: OfferingDecisionStatus;
  eligible: number; nearGraduation: number; uncertain: number;
  classes: number | null; fillPercent: number | null; reachesBreakEven: boolean | null;
  minimum: number | null; shortBy: number | null; capacityMissing: boolean;
  /** Class size of the capacity rule (null without a rule), for the fill bar. */
  normalMaximum: number | null;
  /** Fewer eligible students than the minimum: a near-graduation subject like this needs a decision first. */
  belowMinimum: boolean;
}
export interface AdviceRanking { subjects: AdviceSubject[]; counts: Record<AdviceGroup, number> }
export interface AdviceNote { text: string; ai: boolean }
export type AdviceUnavailableReason = 'NO_KEY' | 'TIMEOUT' | 'NO_CREDIT' | 'REFUSED' | 'INVALID' | 'ERROR' | 'NO_STUDENTS';
export interface OfferingAdvice {
  programmeId: number; learningCentreId: number; targetSemesterId: number; calculatedAt: string;
  ranking: AdviceRanking; summary: string;
  /** True only when the summary was written by the AI (review: rules text never carries the AI label). */
  summaryAi: boolean;
  /** Keyed by subject code. */
  notes: Record<string, AdviceNote>;
  ai: { status: 'OK'; model: string } | { status: 'UNAVAILABLE'; reason: AdviceUnavailableReason };
}

export function offeringAdvice(subjects: LiveSubject[], rules: readonly EngineCapacityRule[], learningCentreId: number,
  statuses: ReadonlyMap<number, OfferingDecisionStatus>): AdviceRanking {
  const ranked: AdviceSubject[] = [];
  for (const s of subjects) {
    const eligible = s.supportedEligibleCount, nearGraduation = s.nearGraduationCount, uncertain = s.uncertainStudentCount;
    if (s.excluded || s.semesterTypeExcluded || (eligible === 0 && nearGraduation === 0 && uncertain === 0)) continue;
    const resolved = resolveCapacityRule({ subjectId: s.subjectId, classType: s.classType }, learningCentreId, rules);
    const rule = resolved.status === 'CONFIGURED' ? resolved.rule : null;
    const group: AdviceGroup = nearGraduation > 0 ? 'NEAR_GRADUATION' : rule && eligible >= rule.minimumEnrollment ? 'FILLS_CLASS' : 'COULD_WAIT';
    const classes = rule ? Math.max(1, Math.ceil(eligible / rule.normalMaximum)) : null;
    ranked.push({
      subjectId: s.subjectId, subjectCode: s.subjectCode, subjectName: s.subjectName, creditHours: s.creditHours, classType: s.classType,
      group, status: statuses.get(s.subjectId) ?? 'PENDING', eligible, nearGraduation, uncertain,
      classes, fillPercent: rule && classes ? Math.round(100 * eligible / (classes * rule.normalMaximum)) : null,
      reachesBreakEven: rule ? eligible >= rule.breakEvenTarget : null, minimum: rule ? rule.minimumEnrollment : null,
      shortBy: rule && group === 'COULD_WAIT' ? Math.max(0, rule.minimumEnrollment - eligible) : null, capacityMissing: !rule,
      normalMaximum: rule ? rule.normalMaximum : null, belowMinimum: rule ? eligible < rule.minimumEnrollment : false,
    });
  }
  const within = (a: AdviceSubject, b: AdviceSubject) =>
    a.group === 'NEAR_GRADUATION' ? Number(b.belowMinimum) - Number(a.belowMinimum) || b.nearGraduation - a.nearGraduation || b.eligible - a.eligible
      : a.group === 'FILLS_CLASS' ? (b.fillPercent ?? 0) - (a.fillPercent ?? 0) : b.eligible - a.eligible;
  ranked.sort((a, b) => ADVICE_GROUPS.indexOf(a.group) - ADVICE_GROUPS.indexOf(b.group) || within(a, b) || a.subjectCode.localeCompare(b.subjectCode));
  const counts = { NEAR_GRADUATION: 0, FILLS_CLASS: 0, COULD_WAIT: 0 };
  for (const s of ranked) counts[s.group]++;
  return { subjects: ranked, counts };
}

const plural = (n: number, one: string, many: string) => (n === 1 ? one : many);

/** The rules-written sentence for a subject, used when the AI gives none. */
export function fallbackNote(s: AdviceSubject): string {
  let text: string;
  if (s.group === 'NEAR_GRADUATION') text = `${s.nearGraduation} near-graduation ${plural(s.nearGraduation, 'student needs', 'students need')} this subject; ${s.eligible} eligible in total.`;
  else if (s.group === 'FILLS_CLASS') text = `${s.eligible} eligible students fill ${s.classes} ${plural(s.classes ?? 0, 'class', 'classes')} at ${s.fillPercent}% of the normal size.`;
  else if (s.capacityMissing) text = `${s.eligible} eligible students; no class size rule is set, so the class size cannot be judged.`;
  else text = `${s.eligible} eligible students, ${s.shortBy} short of the minimum of ${s.minimum}.`;
  if (s.status === 'REMOVED' && s.group !== 'COULD_WAIT') text += ' It is currently Removed.';
  if (s.status === 'APPROVED' && s.group === 'COULD_WAIT') text += ' It is currently Approved.';
  if (s.uncertain > 0) text += ` ${s.uncertain} more ${plural(s.uncertain, 'student', 'students')} might also need it.`;
  return text;
}
