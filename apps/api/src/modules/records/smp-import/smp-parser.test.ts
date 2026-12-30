import { describe, expect, it } from 'vitest';
import { parseSmpPreview } from './smp-parser';

const matric = 'SX000000DEMO00';

/** Synthetic copy of the real SMP "Keputusan Keseluruhan" export (text layer), with fake identity and subjects. */
const realLayoutText = [
  'Keputusan Keseluruhan', 'Maklumat Pelajar', 'Nama DEMO STUDENT', 'No. Matrik ' + matric,
  'No. Kad', 'Pengenalan', '000000000000', 'Program DEMO - SARJANA MUDA DEMO', 'Fakulti DEMO',
  '2023/2024 - 2', 'Kursus Gred Kredit Mata Nilai',
  'DEMO1013 - ASAS DEMO A 3 12.00', 'DEMO1023 - DEMO LANJUTAN B+ 3 9.99',
  'Semester Ini Semua', 'JKD 6 6', 'JKK 6 6', 'JMN 21.99 21.99', 'GPA 3.67', 'CPA 3.67',
  '12/7/26, 9:06 AM Sistem Maklumat Pelajar', 'https://www.utmspace.edu.my/smp/results 1/5',
  '2023/2024 - 3',
  '12/7/26, 9:06 AM Sistem Maklumat Pelajar', 'https://www.utmspace.edu.my/smp/results 2/5',
  'Kursus Gred Kredit Mata Nilai', 'DEMO2013 - DEMO SEMESTER PENDEK DENGAN NAMA YANG SANGAT PANJANG E 3 0.00',
  'Semester Ini Semua', 'JKD 3 9', 'GPA 0.00', 'CPA 2.44',
  '2024/2025 - 1', 'Kursus Gred Kredit Mata Nilai', 'DEMO2013 - DEMO SEMESTER PENDEK DENGAN NAMA YANG SANGAT PANJANG A- 3 11.01',
  'Semester Ini Semua', 'GPA 3.67', 'CPA 2.94',
].join('\n');

const realLayoutMarkdown = [
  '# Keputusan Keseluruhan', '| Maklumat Pelajar |  |', '| --- | --- |', '| Nama | DEMO STUDENT |',
  '| No. Matrik | ' + matric + ' |', '| No. Kad Pengenalan | 000000000000 |',
  '## 2023/2024 - 2', '| Kursus | Gred | Kredit | Mata Nilai |', '| --- | --- | --- | --- |',
  '| DEMO1013 - ASAS DEMO | A | 3 | 12.00 |', '| DEMO1023 - DEMO LANJUTAN | B+ | 3 | 9.99 |',
  '|  | Semester Ini | Semua |', '| --- | --- | --- |', '| JKD | 6 | 6 |', '| GPA | 3.67 |  |',
].join('\n');

describe('SMP result parser', () => {
  const curriculumText = [
    'Jumlah Kredit', 'Kursus Wajib   Kursus Elektif', 'Kursus Kredit Gred Lulus Gred Keputusan',
    'DEMO1003 - PLANNED SUBJECT 3 E',
    'DEMO2003 - FINISHED SUBJECT 3 E B+ Lulus',
    'DEMO3004 - FINISHED SUBJECT', '4', 'E', 'A', 'Lulus',
  ].join('\n');

  const identifiedCurriculum = 'No. Matrik: ' + matric + '\n' + curriculumText;

  it('rejects a different or ambiguous matric number anywhere in the student details', () => {
    for (const label of ['| Nama | DEMO | No. Matrik | OTHER001 |', 'Nama: DEMO No. Matrik: OTHER001']) {
      expect(() => parseSmpPreview(label + '\n' + curriculumText, matric))
        .toThrow(expect.objectContaining({ code: 'STUDENT_MISMATCH' }));
      for (const report of [realLayoutMarkdown, identifiedCurriculum]) {
        expect(() => parseSmpPreview(report + '\n' + label, matric))
          .toThrow(expect.objectContaining({ code: 'IDENTITY_UNVERIFIED' }));
      }
    }
  });

  it.each([': ', ': | ', '- | ', '| '])('keeps transcript matric cells with separator %s', separator => {
    const label = '| No. Matrik | ' + separator;
    const report = realLayoutMarkdown.replace('| No. Matrik | ', label);
    expect(parseSmpPreview(report, matric).rows).toHaveLength(2);
    expect(() => parseSmpPreview(report + '\n' + label + 'OTHER001 |', matric))
      .toThrow(expect.objectContaining({ code: 'IDENTITY_UNVERIFIED' }));
  });

  it('keeps a transcript when the matric label itself spans two cells', () => {
    const report = realLayoutMarkdown.replace('No. Matrik', 'No. | Matrik');
    expect(parseSmpPreview(report, matric).rows).toHaveLength(2);
    expect(() => parseSmpPreview(report, 'OTHER001'))
      .toThrow(expect.objectContaining({ code: 'STUDENT_MISMATCH' }));
  });

  it('reads a matching matric label after other table cells', () => {
    const report = '| Nama | DEMO | No. Matrik | ' + matric + ' | Program | DEMO |\n' + curriculumText;
    expect(parseSmpPreview(report, matric).rows).toHaveLength(2);
  });

  it('requires a matric number even for a curriculum report', () => {
    expect(() => parseSmpPreview(curriculumText, matric))
      .toThrow(expect.objectContaining({ code: 'IDENTITY_UNVERIFIED' }));
  });

  it('uses the actual grade for flat and split-cell curriculum results, and skips planned subjects', () => {
    expect(parseSmpPreview(identifiedCurriculum, matric).rows).toMatchObject([
      { subjectCode: 'DEMO2003', academicYear: null, semesterNo: null, creditsOnPdf: 3, gradeOnPdf: 'B+' },
      { subjectCode: 'DEMO3004', academicYear: null, semesterNo: null, creditsOnPdf: 4, gradeOnPdf: 'A' },
    ]);
  });

  it('rejects incomplete curriculum signatures and any printed matric belonging to someone else', () => {
    expect(() => parseSmpPreview(curriculumText.replace('Jumlah Kredit', ''), matric))
      .toThrow(expect.objectContaining({ code: 'UNSUPPORTED_LAYOUT' }));
    expect(() => parseSmpPreview(curriculumText + '\n| No. Matrik | OTHER001 |', matric))
      .toThrow(expect.objectContaining({ code: 'STUDENT_MISMATCH' }));
    expect(() => parseSmpPreview(identifiedCurriculum.split('\n').slice(0, 5).join('\n'), matric))
      .toThrow(expect.objectContaining({ code: 'NO_RESULT_ROWS' }));
  });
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

  it('reads the real SMP layout as text: "YYYY/YYYY - N" terms, Kursus Gred Kredit Mata Nilai rows, totals and page footers', () => {
    const preview = parseSmpPreview(realLayoutText, matric);
    expect(preview.rows.map(row => [row.subjectCode, row.academicYear, row.semesterNo, row.gradeOnPdf, row.creditsOnPdf])).toEqual([
      ['DEMO1013', '2023/2024', 2, 'A', 3],
      ['DEMO1023', '2023/2024', 2, 'B+', 3],
      ['DEMO2013', '2023/2024', 3, 'E', 3],
      ['DEMO2013', '2024/2025', 1, 'A-', 3],
    ]);
    expect(preview.issues).toEqual([]);
  });

  it('reads the real SMP layout as Markdown tables', () => {
    const preview = parseSmpPreview(realLayoutMarkdown, matric);
    expect(preview.rows.map(row => [row.subjectCode, row.academicYear, row.semesterNo, row.gradeOnPdf, row.creditsOnPdf])).toEqual([
      ['DEMO1013', '2023/2024', 2, 'A', 3],
      ['DEMO1023', '2023/2024', 2, 'B+', 3],
    ]);
    expect(preview.issues).toEqual([]);
  });

  it('reads the real SMP layout when every table cell is on its own line', () => {
    const cellPerLine = [
      'Keputusan Keseluruhan', 'Maklumat Pelajar', 'Nama', 'DEMO STUDENT', 'No. Matrik', matric, 'No. Kad', 'Pengenalan', '000000000000',
      'Program', 'DEMO - SARJANA MUDA DEMO', 'KEPUJIAN', '2023/2024 - 2', 'Kursus', 'Gred', 'Kredit', 'Mata Nilai',
      'DEMO1013 - ASAS DEMO', 'A', '3', '12.00',
      '12/7/26, 9:06 AM', 'Sistem Maklumat Pelajar', 'https://www.utmspace.edu.my/smp/results', '1/5', '',
      'Kursus', 'Gred', 'Kredit', 'Mata Nilai',
      'DEMO2154 - PENGATURCARAAN BERORENTASIKAN', 'OBJEK', 'A+', '4', '16.00',
      ' ', 'Semester Ini', 'Semua', 'JKD', '7', '7', 'GPA', '4.00', 'CPA', '4.00',
      '12/7/26, 9:06 AM Sistem Maklumat Pelajar', 'https://www.utmspace.edu.my/smp/results 1/5',
    ].join('\n');
    const preview = parseSmpPreview(cellPerLine, matric);
    expect(preview.rows.map(row => [row.subjectCode, row.academicYear, row.semesterNo, row.gradeOnPdf, row.creditsOnPdf])).toEqual([
      ['DEMO1013', '2023/2024', 2, 'A', 3],
      ['DEMO2154', '2023/2024', 2, 'A+', 4],
    ]);
    expect(preview.issues).toEqual([]);
  });

  it('reads Cloudflare toMarkdown output for the real SMP export (headings, page markers, wrapped cells)', () => {
    const cloudflare = [
      '# smp-result.pdf', '## Contents', '### Page 1', '', '![Logo]()', '', '## Keputusan Keseluruhan', '', '### Maklumat Pelajar', '',
      '| Nama |  DEMO STUDENT|', '| - | - |', '| No. Matrik |  ' + matric + ' |', '| No. Kad', 'Pengenalan | 000000000000 |',
      '| Program |  DEMO - SARJANA MUDA DEMO', 'KEPUJIAN |', '| Fakulti |  DEMO |', '### 2023/2024 - 2', '',
      '| Kursus |  Gred |  Kredit |  Mata Nilai |', '| - | - | - | - |',
      '| DEMO1013 - ASAS DEMO |  A |  3 |  12.00 |', '| DEMO1023 - DEMO LANJUTAN |  B+ |  3 |  9.99 |',
      '| Semester Ini |  Semua |', '| - | - |', '| JKD |  6 |  6 |', '| GPA |  3.67 |', '| CPA |  3.67 |', '', '', '',
      '### Page 2', '### 2023/2024 - 3', '', '| Kursus |  Gred |  Kredit |  Mata Nilai |', '| - | - | - | - |',
      '| DEMO2013 - DEMO PENDEK |  E |  3 |  0.00 |', '| Semester Ini |  Semua |', '| - | - |', '| GPA |  0.00 |',
    ].join('\n');
    const preview = parseSmpPreview(cloudflare, matric);
    expect(preview.rows.map(row => [row.subjectCode, row.academicYear, row.semesterNo, row.gradeOnPdf, row.creditsOnPdf, row.source.page])).toEqual([
      ['DEMO1013', '2023/2024', 2, 'A', 3, 1],
      ['DEMO1023', '2023/2024', 2, 'B+', 3, 1],
      ['DEMO2013', '2023/2024', 3, 'E', 3, 2],
    ]);
    expect(preview.issues).toEqual([]);
  });

  it('still refuses a PDF for another matric number', () => {
    expect(() => parseSmpPreview(realLayoutText, 'SX999999OTHER9')).toThrow(/matric/i);
  });
});
