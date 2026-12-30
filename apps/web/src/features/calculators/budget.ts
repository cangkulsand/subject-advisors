import type { SubjectOption } from '../../../../api/src/modules/profile/contracts';

// All costs are integer sen. Accept at most two decimals; never parse a partial amount.
export function toSen(input: string): number | undefined {
  const parts = /^(\d{1,9})(?:\.(\d{1,2}))?$/.exec(input.trim());
  if (!parts) return undefined;
  return Number(parts[1]) * 100 + Number((parts[2] ?? '').padEnd(2, '0'));
}

const ringgit = new Intl.NumberFormat('en-MY', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
export function money(sen: number) {
  return 'RM ' + ringgit.format(sen / 100);
}

export interface Costs {
  rate: string;
  budget: string;
  charges: { name: string; amount: string }[];
}

export function sharedCosts(costs: Costs) {
  const rate = toSen(costs.rate);
  const budget = toSen(costs.budget);
  if (rate === undefined || budget === undefined) return { error: 'Enter a rate and budget in RM, with up to two decimal places.' };
  let fixed = 0;
  for (const charge of costs.charges) {
    const value = toSen(charge.amount);
    if (!charge.name.trim() || value === undefined) return { error: 'Enter a name and valid amount for every fixed charge.' };
    fixed += value;
  }
  return { budget, rate, fixed };
}

export function estimate(subjects: SubjectOption[], costs: Costs) {
  const common = sharedCosts(costs);
  if (common.rate === undefined) return { error: common.error };
  const { budget, rate, fixed } = common;
  if (!subjects.length) return { error: 'Choose a subject to estimate this option.' };
  if (new Set(subjects.map(s => s.subjectId)).size !== subjects.length) return { error: 'Choose each subject only once.' };
  let credits = 0;
  for (const subject of subjects) {
    if (!Number.isSafeInteger(subject.creditHours) || subject.creditHours <= 0) return { error: 'Check the credits for ' + subject.subjectCode + '.' };
    credits += subject.creditHours;
  }
  const total = credits * rate + fixed;
  if (!Number.isSafeInteger(total) || total > 99_999_999_999) return { error: 'Total exceeds the supported amount. Check your entries.' };
  return { credits, fixed, total, balance: budget - total };
}
