import type { OfferingDecisionStatus as Status } from '../offering-decisions';
import { labels, settings, type Recommendation, type Decision, type Warning, type Id } from './catalogue';

export function advisedStatus(decision: Decision): 'APPROVED' | 'REMOVED' | null {
  return decision === 'CHECK' ? null : decision === 'DO_NOT_OFFER' ? 'REMOVED' : 'APPROVED';
}
export function savedDiffers(status: Status, decision: Decision) {
  const advised = advisedStatus(decision);
  return status !== 'PENDING' && advised !== null && status !== advised;
}
export function classesText(sizes: number[]) {
  if (!sizes.length) return '';
  if (sizes.length === 1) return `1 class of ${sizes[0]}`;
  const first = sizes[0], last = sizes[sizes.length - 1];
  if (first === last) return `${sizes.length} classes of ${first}`;
  if (sizes.length === 2) return `2 classes of ${first} and ${last}`;
  const larger = sizes.filter(n => n === first).length;
  return `${sizes.length} classes (${larger} × ${first}, ${sizes.length - larger} × ${last})`;
}
export function reason(s: Recommendation, target: string) {
  const f = s.facts, min = f.rule?.minimum;
  switch (s.decidedBy) {
    case 'R1': return 'Excluded by the administrator';
    case 'R2': return `Does not run in ${target.toLowerCase()} semesters`;
    case 'R3': return 'No eligible students or records awaiting verification';
    case 'R4': return f.problem ?? 'Check the class size rule';
    case 'R5': return `All marked Unqualified · Verify records (${f.uncertain})`;
    case 'R6': return f.scheduled ? `${f.eligible} eligible, minimum ${min}` : `${f.eligible} eligible, no scheduled class`;
    case 'R7': return `${f.nearGraduation} near graduation, ${f.eligible} eligible (minimum ${min})`;
    case 'R8': return `${f.eligible} eligible + ${f.uncertain} marked Unqualified could meet the minimum of ${min} after verification`;
    case 'R9': return `Core subject required by ${f.unlocks} later subjects, ${f.eligible} eligible, minimum ${min}`;
    case 'R10': return `Short semester only, ${f.eligible} eligible, minimum ${min}`;
    default: return `${s.shortBy} short of the minimum (${f.eligible} of ${min})`;
  }
}
export function warnings(s: Recommendation, status: Status) {
  const ids = [...s.warnings];
  if (savedDiffers(status, s.decision)) ids.push('W4');
  const f = s.facts;
  const text: Record<Warning, string> = {
    W1: `Below break-even (${f.rule?.breakEven})`,
    W2: `${Math.round(100 * f.uncertain / (f.eligible + f.uncertain || 1))}% Unqualified · Verify records`,
    W3: `${f.blocked} waiting on a prerequisite`,
    W4: status === 'APPROVED' ? 'Saved as Approved' : 'Saved as Not offered',
  };
  return ids.map(id => ({ id, text: text[id] }));
}

export const priority = ['Graduation exception', 'Needed near graduation', 'Core subject', 'Other subject', 'Other exception', 'Needs review', 'Do not offer'];
export function explanation(s: Recommendation, status: Status, target: string, rank: number, total: number) {
  const f = s.facts, c = f.rule;
  const lines: Partial<Record<Id, string>> = {
    R1: 'No administrator exclusion', R2: 'Allowed this semester', R3: `${f.eligible + f.uncertain} potential students`,
    R4: f.scheduled ? 'Class size rule available' : 'No class size rule needed',
    R5: `${f.eligible} eligible students`, R6: `${f.eligible} eligible, below the minimum of ${c?.minimum}`,
    R7: 'No eligible students near graduation', R8: `${f.eligible} eligible + ${f.uncertain} marked Unqualified still fall short`,
    R9: !f.core ? 'Outside the core category' : f.unlocks < settings.unlockMinimum ? `Required by only ${f.unlocks} later subjects` : `Below ${settings.exceptionPercent}% of the minimum`,
    R10: target !== 'SHORT' ? 'This is a normal semester' : !f.shortOnly ? 'Also available in normal semesters' : `Below ${settings.exceptionPercent}% of the minimum`,
    R16: `Listed ${rank} of ${total} · ${priority[s.level - 1]}`,
    W1: 'No class below break-even', W2: `Unqualified share below ${settings.uncertainWarningPercent}%`, W3: 'No prerequisite warning',
    W4: status === 'PENDING' ? 'No saved decision yet' : s.decision === 'CHECK' ? 'No decision to compare' : 'Saved decision agrees',
  };
  lines[s.decidedBy] = `${labels[s.decision]} · ${reason(s, target)}`;
  if (c && s.decision === 'OFFER') {
    const count = Math.ceil(f.eligible / c.normal);
    lines.R12 = `${f.eligible} eligible at up to ${c.normal} per class → ${count} ${count === 1 ? 'class' : 'classes'}`;
    lines.R13 = c.exception === null ? 'No exception class size' : count === 1 ? 'Already one class'
      : count > s.classSizes.length ? `One fewer class fits at up to ${c.exception} each` : `One fewer class would exceed ${c.exception} per class`;
  }
  lines.R14 = classesText(s.classSizes);
  lines.R15 = 'No classes planned';
  const flags = warnings(s, status);
  for (const flag of flags) lines[flag.id] = flag.text;
  return { lines, flags };
}
