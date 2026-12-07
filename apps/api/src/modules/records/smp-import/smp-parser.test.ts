import { describe, expect, it } from 'vitest';
import { parseSmpPreview } from './smp-parser';

const matric = 'SX000000DEMO00';

describe('SMP result parser', () => {
  it('flags a plain-text subject row that appears before any table header', () => {
    const markdown = [
      'KEPUTUSAN KESELURUHAN', 'No. Matrik: ' + matric,
      'DEMO2013 Stray subject 3 A',
      'Sesi 2024/2025 Semester 1', 'Kod Kursus Nama Kursus Kredit Gred', 'DEMO1013 Example subject 3 B+',
    ].join('\n');
    const preview = parseSmpPreview(markdown, matric);
    expect(preview.rows.map(row => row.subjectCode)).toEqual(['DEMO1013']);
    expect(preview.issues).toEqual([{ code: 'UNRECOGNIZED_ROW', source: { page: null, line: 3 } }]);
  });
});
