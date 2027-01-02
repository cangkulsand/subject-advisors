import { NEAR_GRADUATION_SEMESTERS } from '../engine/policy';
import type { ForecastScope } from '../contracts';

export const settings = {
  nearGraduationSemesters: NEAR_GRADUATION_SEMESTERS, exceptionPercent: 50, unlockMinimum: 2, uncertainWarningPercent: 30,
};
// Display wording only. UNCERTAIN remains distinct from PREREQUISITE_NOT_MET.
export const unverifiedDefinition = '“Unverified” means the available records do not yet confirm eligibility.';
export const labels = {
  OFFER: 'Offer', OFFER_EXCEPTION: 'Offer as exception', CHECK: 'Needs a check', DO_NOT_OFFER: 'Do not offer',
};
export type Decision = keyof typeof labels;
export const decisions = Object.keys(labels) as Decision[];
export const catalogue = {
  R1: 'Skip subjects excluded by an administrator.',
  R2: 'Skip subjects that cannot run this semester. Neither group appears in the recommendations.',
  R3: 'Do not offer if both the Eligible and Unverified counts are zero.',
  R4: `Choose “${labels.CHECK}” if a scheduled class lacks a valid size rule.`,
  R5: 'Also request a check if everyone is marked Unverified.',
  R6: 'Offer when eligible demand meets the minimum. Without a scheduled class, one eligible student is enough.',
  R7: `Choose “${labels.OFFER_EXCEPTION}” below the minimum if any eligible student is near graduation.`,
  R8: `Choose “${labels.CHECK}” if students marked Unverified could meet the minimum once verified.`,
  R9: `Choose “${labels.OFFER_EXCEPTION}” for a core subject required by at least ${settings.unlockMinimum} later subjects if eligible demand reaches ${settings.exceptionPercent}% of the minimum.`,
  R10: `The same exception applies to a short-only subject in a short semester at ${settings.exceptionPercent}% of the minimum or more.`,
  R11: `Otherwise, choose “${labels.DO_NOT_OFFER}” and show the shortfall.`,
  R12: 'Divide eligible demand by the normal class limit, round up and split evenly.',
  R13: 'Use one fewer class if everyone fits within the exception limit.',
  R14: 'Plan one class for an exception.',
  R15: 'Plan no classes for reviews, declined subjects or subjects without a scheduled class.',
  R16: 'Prioritise graduation exceptions, then other offers needed for graduation, core offers, other offers, other exceptions, checks and finally subjects to leave out. Break ties by more students near graduation, more eligible students, then subject code.',
  W1: 'The smallest class falls below break-even.',
  W2: `At least ${settings.uncertainWarningPercent}% of potential students are marked Unverified.`,
  W3: 'Enough students to meet the minimum are waiting on prerequisites.',
  W4: 'A saved decision differs from a recommendation. Pending decisions and checks never trigger this warning.',
};
export type Id = keyof typeof catalogue;
export type Warning = Extract<Id, `W${number}`>;
export const stageIds = [
  ['R1','R2','R3','R4','R5'], ['R6','R7','R8','R9','R10','R11'],
  ['R12','R13','R14','R15'], ['R16'], ['W1','W2','W3','W4'],
] as const;
export interface Facts {
  eligible: number; uncertain: number; nearGraduation: number; blocked: number;
  core: boolean; unlocks: number; shortOnly: boolean; scheduled: boolean;
  excluded: boolean; semesterTypeExcluded: boolean;
  rule: { minimum: number; breakEven: number; normal: number; exception: number | null } | null;
  problem: string | null;
}
export type Level = 1 | 2 | 3 | 4 | 5 | 6 | 7;
export interface Recommendation {
  subjectId: number; subjectCode: string; subjectName: string; facts: Facts;
  decision: Decision; decidedBy: Id; level: Level; classSizes: number[]; shortBy: number | null;
  warnings: Warning[]; trace: { id: Id; outcome: 'MATCHED' | 'NOT_MATCHED' | 'SKIPPED' }[];
}
export interface RuleAdvice extends ForecastScope {
  groups?: import('../smart-groups').GroupPreview;
  targetType: 'NORMAL' | 'SHORT'; calculatedAt: string; settings: typeof settings;
  subjects: Recommendation[]; counts: Record<Decision, number>;
}
