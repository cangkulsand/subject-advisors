import type { SubjectOption } from '../../../../api/src/modules/profile/contracts';

export const grades = ['A', 'B', 'C', 'D', 'Fail'] as const;
export type Grade = typeof grades[number];
export type Scale = Record<Grade, string>;
// Illustration only. The student can edit the scale to match their programme.
export const exampleScale: Scale = { A: '4', B: '3', C: '2', D: '1', Fail: '0' };
export interface Baseline {
  cgpa: string;
  hours: string;
  firstTerm: boolean;
  qualityPoints: string;
}

export interface Prediction {
  subject: SubjectOption;
  grade: Grade | '';
  repeat: boolean;
  treatment: '' | 'count' | 'replace';
  priorHours: string;
  priorPoints: string;
}

export function newPrediction(subject: SubjectOption, repeat: boolean): Prediction {
  return { subject, grade: '', repeat, treatment: '', priorHours: '', priorPoints: '' };
}

// Keep points in hundredths and hours in whole credits until formatting.
function points(input: string) {
  if (!/^(?:\d{1,5}(?:\.\d{1,2})?|\.\d{1,2})$/.test(input.trim())) return NaN;
  return Math.round(Number(input) * 100);
}

function hours(input: string) {
  return /^\d{1,4}$/.test(input.trim()) ? Number(input) : NaN;
}

function rounded(numerator: number, denominator: number) {
  return Math.sign(numerator) * Math.floor((Math.abs(numerator) + denominator / 2) / denominator);
}

function average(value: number) {
  return (value / 100).toFixed(2);
}

function signedChange(delta: number, divisor: number) {
  if (delta === 0) return '0.00';
  const sign = delta > 0 ? '+' : '−';
  const difference = Math.abs(rounded(delta, divisor));
  return sign + (difference === 0 ? '<0.01' : average(difference));
}

export function baselineFor(data: Baseline, scale: Scale) {
  const values = grades.map(grade => points(scale[grade]));
  const max = values[0]!;
  if (values.some((value, i) => !Number.isFinite(value) || value > 400 || (i > 0 && value >= values[i - 1]!))) {
    return { error: 'Use decreasing grade points from A to Fail within the 0–4 scale.' } as const;
  }
  if (data.firstTerm) return { total: 0, hours: 0, cgpa: 0, max };
  const cgpa = points(data.cgpa);
  const priorHours = hours(data.hours);
  if (!(cgpa >= 0 && cgpa <= max && priorHours > 0)) {
    return { error: 'Enter your current CGPA and positive GPA credit hours from your results statement.' } as const;
  }
  const total = data.qualityPoints.trim() ? points(data.qualityPoints) : cgpa * priorHours;
  if (!(total >= 0 && total <= priorHours * max) || rounded(total, priorHours) !== cgpa) {
    return { error: 'Check that your cumulative quality points agree with your CGPA and GPA hours.' } as const;
  }
  return { total, hours: priorHours, cgpa, max };
}

export function project(data: Baseline, scale: Scale, rows: Prediction[]) {
  const base = baselineFor(data, scale);
  if ('error' in base) return { error: base.error };
  if (!rows.length) return { error: 'Choose a subject to see its impact.' };
  if (new Set(rows.map(r => r.subject.subjectId)).size !== rows.length) return { error: 'Choose each subject once.' };

  let priorHours = base.hours;
  let priorTotal = base.total;
  let semesterHours = 0;
  let semesterPoints = 0;
  for (const row of rows) {
    const { subjectCode, creditHours } = row.subject;
    if (!Number.isSafeInteger(creditHours) || creditHours <= 0 || creditHours > 9999) {
      return { error: 'Check credit hours for ' + subjectCode + '.' };
    }
    if (row.repeat) {
      if (data.firstTerm || !row.treatment) {
        return { error: 'Confirm prior GPA hours and the retake rule for ' + subjectCode + '.' };
      }
      if (row.treatment === 'replace') {
        const removedHours = hours(row.priorHours);
        const removedPoints = points(row.priorPoints);
        if (!(removedHours > 0 && removedPoints >= 0 && removedPoints <= removedHours * base.max)) {
          return { error: 'Enter the GPA hours and total quality points being replaced for ' + subjectCode + '.' };
        }
        priorHours -= removedHours;
        priorTotal -= removedPoints;
      }
    }
    if (!row.grade) return { error: 'Choose a grade for ' + subjectCode + ' to finish the projection.' };
    semesterHours += creditHours;
    semesterPoints += creditHours * points(scale[row.grade]);
  }
  if (priorHours < 0 || priorTotal < 0 || priorTotal > priorHours * base.max) {
    return { error: 'The replaced attempts conflict with your starting GPA hours or quality points.' };
  }
  const total = priorTotal + semesterPoints;
  const denominator = priorHours + semesterHours;
  return {
    semester: average(rounded(semesterPoints, semesterHours)),
    cgpa: average(rounded(total, denominator)),
    change: base.hours ? signedChange(total - base.cgpa * denominator, denominator) : 'First term',
    semesterHours,
  };
}
