import type { OfferingDecisionStatus } from '../offering-decisions';
import { catalogue, stageIds, type Id, type Recommendation, type Warning } from './catalogue';
import { explanation } from './copy';

// Only the staff-facing numbers are grouped. The API and old #rule-R… links carry the original step IDs.
type Step = Exclude<Id, Warning>;
const groups = [
  { id: 'R1', title: 'Subject availability', steps: ['R1', 'R2'] },
  { id: 'R2', title: 'Demand and class requirements', steps: ['R3', 'R4', 'R5'] },
  { id: 'R3', title: 'Minimum enrolment', steps: ['R6'] },
  { id: 'R4', title: 'Graduation exception', steps: ['R7'] },
  { id: 'R5', title: 'Unverified students', steps: ['R8'] },
  { id: 'R6', title: 'Other exceptions and shortfalls', steps: ['R9', 'R10', 'R11'] },
  { id: 'R7', title: 'Class numbers and sizes', steps: ['R12', 'R13', 'R14', 'R15'] },
  { id: 'R8', title: 'Subject priority', steps: ['R16'] },
] as const satisfies readonly { id: string; title: string; steps: readonly Step[] }[];

export const primaryRules = groups.map(group => ({
  ...group, description: group.steps.map(step => catalogue[step]).join(' '),
}));
// Keep the full reference for administrators and legacy links. Faculty advice targets Normal semesters.
export const normalRules = primaryRules.map(rule => {
  const steps = rule.steps.filter(step => step !== 'R10');
  return { ...rule, steps, description: steps.map(step => catalogue[step]).join(' ') };
});
export const warningIds = stageIds[4];
export const ruleGuide = 'After the availability check (R1), the first match in R2–R6 decides the recommendation. R7 plans classes and R8 ranks subjects.';

export function displayId(step?: string) {
  return primaryRules.find(rule => rule.steps.some(id => id === step))?.id ?? warningIds.find(id => id === step);
}

export function primaryExplanation(subject: Recommendation, status: OfferingDecisionStatus, target: string, rank: number, total: number) {
  const { lines, flags } = explanation(subject, status, target, rank, total);
  const decidedBy = displayId(subject.decidedBy);
  const checked = new Set(subject.trace.filter(step => step.outcome !== 'SKIPPED').map(step => step.id));
  const rows = (target === 'SHORT' ? primaryRules : normalRules).flatMap(rule => {
    const messages = rule.steps.flatMap(step => {
      // The absence of an exception limit explains why no classes were combined.
      const visible = checked.has(step) || (step === 'R13' && lines.R13);
      return visible && lines[step] ? [lines[step]] : [];
    });
    if (!messages.length) return [];
    return [{ id: rule.id, title: rule.title, matched: rule.id === decidedBy, text: messages.join('. ') }];
  });
  return { rows, flags };
}
