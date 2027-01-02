import type { PlanningInput } from '../planning/contracts';
import type { OfferingSubject } from '../offerings/offerings';
import type { OfferingGroup } from '../offerings/groups';
import { evaluateOfferingEligibility, type EligibilityHistory } from '../offerings/eligibility';
import { shownAsTakenOrExempted, shownInOfferingSemester } from '../offerings/display';
import { recommend, type BottleneckWarning, type RecommendationOption, type RecommendedSubject, type Recommendations } from './recommend';

/**
 * Student AI advice on Semester offerings (S4-P004-002, FR-C6). The rules decide the set: the engine plans for the page's
 * target semester, only over approved subjects the page marks Eligible, never splitting a corequisite pair, and ignoring the
 * student's current picks. The AI only explains the result.
 */

export type OfferingsAdviceStatus = 'READY' | 'NO_ELIGIBLE' | 'NO_CANDIDATES' | 'DONE';
export interface OfferingsAdviceRulesInput {
  planning: PlanningInput;
  target: { academicYear: string; semesterNo: 1 | 2 | 3 };
  /** The page's approved subjects, with prerequisites. */
  subjects: readonly OfferingSubject[];
  /** prerequisiteCatalogue ?? subjects. */
  catalogue: readonly OfferingSubject[];
  history: EligibilityHistory;
}
export interface AlsoPossibleSubject { curriculumSubjectId: string; subjectCode: string; subjectName: string }
export interface OfferingsAdviceRules { status: OfferingsAdviceStatus; recommendations: Recommendations; alsoPossible: AlsoPossibleSubject[] }

export type OfferingsAdviceUnavailableReason = 'NO_KEY' | 'TIMEOUT' | 'NO_CREDIT' | 'REFUSED' | 'INVALID' | 'ERROR' | 'NOT_NEEDED';
export interface OfferingsAdvice {
  targetSemesterId: string; calculatedAt: string; status: OfferingsAdviceStatus;
  semester: Recommendations['semester']; best: RecommendationOption | null; alternatives: RecommendationOption[];
  warnings: BottleneckWarning[]; alsoPossible: AlsoPossibleSubject[];
  summary: string; summaryAi: boolean;
  /** Keyed by subjectCode; best subjects only. */
  notes: Record<string, { text: string; ai: boolean }>;
  ai: { status: 'OK'; model: string } | { status: 'UNAVAILABLE'; reason: OfferingsAdviceUnavailableReason };
}

export const OFFERINGS_ADVICE_STATUS_TEXT: Record<Exclude<OfferingsAdviceStatus, 'READY'>, string> = {
  NO_ELIGIBLE: 'No approved subjects to advise on yet.',
  NO_CANDIDATES: 'None of the approved subjects can be taken next semester (prerequisites or semester type).',
  DONE: 'All required subjects are complete.',
};

export function offeringsAdviceRules(input: OfferingsAdviceRulesInput): OfferingsAdviceRules {
  const { subjects, catalogue, history } = input;
  // Only a corequisite depends on the other picks. All other rules are fixed for this calculation.
  const withCorequisites = new Map(subjects.filter(subject => subject.prerequisites?.status === 'available'
    && subject.prerequisites.items.some(item => item.requirementType === 'COREQUISITE')).map(subject => [subject.curriculumSubjectId, subject]));
  const blocked = (subject: OfferingSubject, picked: readonly string[]) =>
    evaluateOfferingEligibility({ subject, catalogue, history, pickedCurriculumSubjectIds: picked }).reasons.some(reason => reason.blocking);
  const everyId = subjects.map(subject => subject.curriculumSubjectId);
  const advisable: string[] = [];
  const alsoPossible: AlsoPossibleSubject[] = [];
  // Only subjects the page shows in select mode can be advised: hidden by the semester display policy, or listed as taken /
  // exempted (exactly one COMPLETED or EXEMPTED record), or Not set (group === null) cannot be selected yet.
  const offeringGroups: Record<number, OfferingGroup> = {};
  let hasGroups = false;
  for (const subject of subjects) {
    if (subject.group !== undefined) {
      offeringGroups[Number(subject.curriculumSubjectId)] = subject.group;
      hasGroups = true;
    }
    if (subject.group === null) continue;
    if (!shownInOfferingSemester(subject, input.target.semesterNo) || shownAsTakenOrExempted(subject, history)) continue;
    const status = evaluateOfferingEligibility({ subject, catalogue, history, pickedCurriculumSubjectIds: everyId }).status;
    if (status === 'ELIGIBLE') advisable.push(subject.curriculumSubjectId);
    else if (status === 'CHECK') alsoPossible.push({ curriculumSubjectId: subject.curriculumSubjectId, subjectCode: subject.code, subjectName: subject.name });
  }
  alsoPossible.sort((left, right) => left.subjectCode.localeCompare(right.subjectCode));
  // The page would refuse a set that leaves a corequisite behind (MISSING_COREQUISITE), so such sets are never ranked.
  const accept = (ids: number[]) => {
    const picked = ids.map(String);
    return picked.every(id => { const subject = withCorequisites.get(id); return !subject || !blocked(subject, picked); });
  };
  const recommendations = recommend({
    ...input.planning, start: { academicYear: input.target.academicYear, semesterNo: input.target.semesterNo },
    approvedFirst: advisable.map(Number), picked: [],
    ...(hasGroups ? { offeringGroups } : {}),
  }, withCorequisites.size ? { accept } : {});
  const status: OfferingsAdviceStatus = recommendations.status === 'DONE' ? 'DONE'
    : advisable.length === 0 ? 'NO_ELIGIBLE' : recommendations.status;
  return { status, recommendations, alsoPossible };
}

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;

export function rulesSummary(option: RecommendationOption): string {
  const lead = `Take these ${plural(option.subjects.length, 'subject')} (${option.credits} credits)`;
  return option.completion ? `${lead} to finish by ${option.completion.label}.` : `${lead} next semester.`;
}

export function fallbackSubjectNote(subject: RecommendedSubject): string {
  return (subject.reasons[0] ?? 'Recommended for next semester') + '.';
}
