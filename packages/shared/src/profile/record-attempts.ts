interface Attempt {
  semesterId?: string | number | null;
  status: 'COMPLETED' | 'EXEMPTED' | 'FAILED' | 'WITHDRAWN';
  recognizedCredits: number;
}

/** A single legacy record remains valid. Multiple records must describe distinct dated attempts. */
export function hasAmbiguousAttempts(rows: readonly Attempt[]): boolean {
  return rows.length > 1 && (rows.some(row => row.semesterId == null) ||
    new Set(rows.map(row => String(row.semesterId))).size !== rows.length);
}

/** Mirrors Academic Progress: count a completed subject once, otherwise use the highest recognized exemption. */
export function academicOutcome<T extends Attempt>(rows: readonly T[]): T | undefined {
  if (hasAmbiguousAttempts(rows)) return undefined;
  const completed = rows.find(row => row.status === 'COMPLETED');
  if (completed) return completed;
  let exemption: T | undefined;
  for (const row of rows) {
    if (row.status === 'EXEMPTED' && (!exemption || row.recognizedCredits > exemption.recognizedCredits)) exemption = row;
  }
  return exemption ?? rows[0];
}
