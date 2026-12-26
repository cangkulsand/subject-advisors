import { NEAR_GRADUATION_SEMESTERS } from '../engine/policy';
import type { ForecastScope } from '../contracts';

export const settings = {
  nearGraduationSemesters: NEAR_GRADUATION_SEMESTERS, exceptionPercent: 50, unlockMinimum: 2, uncertainWarningPercent: 30,
};
export const labels = {
  OFFER: 'Offer', OFFER_EXCEPTION: 'Offer as exception', CHECK: 'Needs a check', DO_NOT_OFFER: 'Do not offer',
};
export type Decision = keyof typeof labels;
export const decisions = Object.keys(labels) as Decision[];
export const stages = ['Can it be decided?', 'Decision', 'Classes', 'Order', 'Warnings'];
export const catalogue = {
  R1: 'An administrator excluded the subject. Do not offer it.',
  R2: 'It cannot run in the target semester type. Do not offer it.',
  R3: 'There are no eligible or uncertain students. Do not offer it.',
  R4: 'Ask for a check if a scheduled class has no usable class size rule.',
  R5: 'Ask for a check if all potential students have uncertain eligibility.',
  R6: 'Offer when eligible students meet the minimum. One eligible student is enough for a subject without a scheduled class.',
  R7: 'Make an exception below minimum if an eligible student is near graduation.',
  R8: 'Ask for a check if uncertain students could bring demand up to the minimum.',
  R9: `Make an exception for a core subject required by at least ${settings.unlockMinimum} later subjects if demand reaches ${settings.exceptionPercent}% of the minimum.`,
  R10: `In a short semester, make an exception for a short-only subject if demand reaches ${settings.exceptionPercent}% of the minimum.`,
  R11: 'Otherwise, do not offer. Show how many more eligible students are needed.',
  R12: 'Divide eligible students by normal class size and round up. Split them as evenly as possible.',
  R13: 'Use one fewer class if everyone fits within the exception limit.',
  R14: 'Plan one class for an exception.',
  R15: 'Plan no classes for checks, subjects without scheduled classes or subjects that should not run.',
  R16: 'Prioritise graduation exceptions, then other offers needed for graduation, core offers, other offers, other exceptions, checks and finally subjects to leave out. Break ties by more students near graduation, more eligible students, then subject code.',
  W1: 'The smallest class falls below break-even.',
  W2: `At least ${settings.uncertainWarningPercent}% of potential students have uncertain eligibility.`,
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
  targetType: 'NORMAL' | 'SHORT'; calculatedAt: string; settings: typeof settings;
  subjects: Recommendation[]; counts: Record<Decision, number>;
}
