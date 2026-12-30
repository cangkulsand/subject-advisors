export type PreviewErrorCode =
  | 'INVALID_UPLOAD' | 'UPLOAD_TOO_LARGE' | 'CONVERTER_UNAVAILABLE' | 'CONVERSION_FAILED'
  | 'UNSUPPORTED_LAYOUT' | 'NO_RESULT_ROWS' | 'IDENTITY_UNVERIFIED' | 'STUDENT_MISMATCH';

export class PreviewError extends Error {
  readonly code: PreviewErrorCode;
  readonly status: number;

  constructor(code: PreviewErrorCode, status: number, message: string) {
    super(message);
    this.code = code;
    this.status = status;
  }
}

interface SourceLocation {
  page: number | null;
  line: number;
}

export interface ResultCandidate {
  subjectCode: string;
  academicYear: string | null;
  semesterNo: number | null;
  creditsOnPdf: number;
  gradeOnPdf: string;
  outcomeOnPdf?: string;
  source: SourceLocation;
}

export function sameResult(a: ResultCandidate, b: ResultCandidate): boolean {
  return a.creditsOnPdf === b.creditsOnPdf && a.gradeOnPdf === b.gradeOnPdf && a.outcomeOnPdf === b.outcomeOnPdf;
}

export interface ReviewIssue {
  code: 'UNRECOGNIZED_ROW' | 'MISSING_SEMESTER' | 'DUPLICATE_ROW' | 'CONFLICTING_ATTEMPT';
  source: SourceLocation;
  related?: SourceLocation;
}

export interface SmpPreview {
  requiresReview: true;
  rows: ResultCandidate[];
  issues: ReviewIssue[];
}

const titlePattern = /^keputusan keseluruhan(?: peperiksaan)?$/i;
const matricLabel = /\b(?:no\.?\s*matrik|nombor matrik|matric(?:ulation)?\s*(?:no|number))\b\.?/i;
const subjectCodePattern = /^(?=[A-Z0-9]*\d)[A-Z][A-Z0-9]{2,14}$/;
const compactHeader = /^(?:kod (?:kursus|subjek) (?:nama (?:kursus|subjek) )?(?:jam )?kredit gred|subject code (?:subject name )?credits grade)$/i;
const compactRow = /^([A-Z][A-Z0-9]{2,14})\s+(?:.*?\s+)?(\d{1,3})\s+([A-Z][A-Z0-9+-]{0,4})$/i;
// Real SMP export: "2023/2024 - 2", "Kursus Gred Kredit Mata Nilai", "SECD2613 - NAME A 3 12.00".
const smpTerm = /^(\d{4})\s*\/\s*(\d{4})\s*-\s*([1-3])$/;
const smpHeader = /^kursus gred kredit(?: mata nilai)?$/i;
const smpRow = /^([A-Z][A-Z0-9]{2,14})\s+-\s+.*?\s+([A-Z][A-Z0-9+-]{0,4})\s+(\d{1,3})(?:\s+\d+(?:\.\d+)?)?$/i;
// Semester totals after each table, and the browser's print header and footer on every page.
const totalsLine = /^(?:semester ini\b|(?:jkd|jkk|jmn|gpa|cpa)\b)/i;
const printLine = /^(?:\d{1,2}\/\d{1,2}\/\d{2,4},\s*\d{1,2}:\d{2}|https?:\/\/|sistem maklumat pelajar$|\d{1,3}\/\d{1,3}$)/i;

interface Term {
  academicYear: string;
  semesterNo: number;
}

interface TableColumns {
  width: number;
  subjectCode: number;
  credits: number;
  grade: number;
}

function normalizeMatric(value: string): string {
  return value.trim().toUpperCase().replace(/\s+/g, '');
}

function readTerm(line: string): Term | null {
  const session = /\b(?:sesi|session|academic year)\s*[:\-]?\s*(\d{4})\s*\/\s*(\d{4})\b/i.exec(line);
  const semester = /\bsemester\s*[:\-]?\s*([1-3])\b/i.exec(line);
  if (!session || !semester || Number(session[2]) !== Number(session[1]) + 1) return null;
  return { academicYear: session[1] + '/' + session[2], semesterNo: Number(semester[1]) };
}

function tableCells(line: string): string[] | null {
  if (!line.includes('|')) return null;
  return line.replace(/^\||\|$/g, '').split('|').map(cell => cell.trim());
}

function readHeader(cells: string[]): TableColumns | null {
  const labels = cells.map(cell => cell.toLowerCase().replace(/\s+/g, ' '));
  const subjectCode = labels.findIndex(label => /^(?:kod (?:kursus|subjek)|subject code|kursus|course)$/.test(label));
  const credits = labels.findIndex(label => /^(?:kredit|jam kredit|credits|credit hours)$/.test(label));
  const grade = labels.findIndex(label => /^(?:gred|grade)$/.test(label));
  if ([subjectCode, credits, grade].includes(-1)) return null;
  return { width: labels.length, subjectCode, credits, grade };
}

function readRow(line: string, columns: TableColumns | 'compact' | 'smp'): [string, string, string] | null {
  if (columns === 'smp') {
    const match = smpRow.exec(line);
    return match ? [match[1]!, match[3]!, match[2]!] : null;
  }
  if (columns === 'compact') {
    const match = compactRow.exec(line);
    return match ? [match[1]!, match[2]!, match[3]!] : null;
  }
  const cells = tableCells(line);
  if (!cells || cells.length !== columns.width) return null;
  // A "Kursus" cell holds "CODE - NAME"; keep the code.
  const code = cells[columns.subjectCode]!.split(/\s+-\s+|\s+/, 1)[0]!;
  return [code, cells[columns.credits]!, cells[columns.grade]!];
}

const cellGrade = /^[A-Z][A-Z0-9+-]{0,4}$/;
const cellInteger = /^\d{1,3}$/;
const cellPoints = /^\d+\.\d+$/;

/**
 * PDF text layers often put each table cell on its own line ("No. Matrik", then the value;
 * "CODE - NAME", then grade, credits and points). Join those cells back into one line each.
 * Markdown table rows are left as they are.
 */
function joinCellLines(markdown: string): string[] {
  const lines = markdown.split(/\r?\n/);
  const at = (index: number) => (lines[index] ?? '').trim();
  const out: string[] = [];
  for (let i = 0; i < lines.length; i++) {
    const line = at(i);
    if (line.includes('|')) { out.push(lines[i]!); continue; }
    if (/^(?:no\.?\s*matrik|nombor matrik)$/i.test(line) && at(i + 1)) {
      out.push(line + ' ' + at(i + 1));
      i += 1;
      continue;
    }
    if (/^kursus$/i.test(line) && /^gred$/i.test(at(i + 1)) && /^kredit$/i.test(at(i + 2))) {
      const points = /^mata nilai$/i.test(at(i + 3));
      out.push('Kursus Gred Kredit' + (points ? ' Mata Nilai' : ''));
      i += points ? 3 : 2;
      continue;
    }
    if (/^[A-Z][A-Z0-9]{2,14}\s+-\s+\S/i.test(line)) {
      // The subject name may wrap onto following lines before the grade cell.
      const j = [i + 1, i + 2, i + 3].find(k => cellGrade.test(at(k)) && cellInteger.test(at(k + 1)));
      if (j !== undefined) {
        const name = [line, ...lines.slice(i + 1, j).map(part => part.trim())].join(' ');
        const withPoints = cellPoints.test(at(j + 2));
        out.push([name, at(j), at(j + 1), ...(withPoints ? [at(j + 2)] : [])].join(' '));
        i = withPoints ? j + 2 : j + 1;
        continue;
      }
    }
    out.push(lines[i]!);
  }
  return out;
}

const curriculumHeader = /\bkursus kredit gred lulus gred keputusan\b/i;
const curriculumFooter = /\bhttps:\/\/(?:www\.)?utmspace\.edu\.my\/smp\/subjects\/curriculum\b/i;
const curriculumCourse = /^([A-Z][A-Z0-9]{2,14})\s+[-–—]\s+/i;
const curriculumResult = /^(?:lulus|gagal)$/i;
const curriculumFields = /(?:^|\s)(\d{1,3})\s+[A-Z][A-Z0-9+-]{0,4}\s+([A-Z][A-Z0-9+-]{0,4})\s+(lulus|gagal)$/i;

function verifyMatric(expected: string, matricValues: Set<string>, invalidMatricLabel: boolean) {
  if (invalidMatricLabel || matricValues.size !== 1) {
    throw new PreviewError('IDENTITY_UNVERIFIED', 422, "We couldn't verify your matric number. Upload an SMP PDF showing it or enter your results manually.");
  }
  if (!matricValues.has(expected)) {
    throw new PreviewError('STUDENT_MISMATCH', 403, "This PDF isn't yours. The matric number doesn't match your profile.");
  }
}

function parseCurriculumPreview(
  markdown: string, expected: string, matricValues: Set<string>, invalidMatricLabel: boolean,
): SmpPreview | null {
  const lines = markdown.split(/\r?\n/).map(line => line.trim().replace(/^#{1,6}\s+/, '').replace(/\*\*|__/g, ''));
  const flattened = lines.join(' ').replace(/\|/g, ' ').replace(/\s+/g, ' ');
  const hasSections = /\bkursus wajib\b/i.test(flattened) && /\bkursus elektif\b/i.test(flattened);
  if (!curriculumHeader.test(flattened) || !/\bjumlah kredit\b/i.test(flattened) ||
      !(hasSections || curriculumFooter.test(flattened))) return null;

  verifyMatric(expected, matricValues, invalidMatricLabel);

  const rows: ResultCandidate[] = [];
  const issues: ReviewIssue[] = [];
  const firstBySubject = new Map<string, ResultCandidate>();
  let page: number | null = null;
  for (const [index, line] of lines.entries()) {
    const pageHeading = /^page\s+(\d+)$/i.exec(line);
    if (pageHeading) {
      page = Number(pageHeading[1]);
      continue;
    }
    const cells = tableCells(line);
    const course = curriculumCourse.exec(cells?.[0] ?? line);
    if (!course) continue;
    const following = lines.slice(index + 1, index + 5);
    const splitFields = following.length === 4 && cellInteger.test(following[0]!) &&
      cellGrade.test(following[1]!.toUpperCase()) && cellGrade.test(following[2]!.toUpperCase()) &&
      curriculumResult.test(following[3]!);
    const rowFields = cells ? null : curriculumFields.exec(line) ??
      (splitFields ? curriculumFields.exec(following.join(' ')) : null);
    const [credit = '', grade = '', outcome = ''] = cells?.length === 5
      ? [cells[1], cells[3], cells[4]] : rowFields?.slice(1) ?? [];
    const source = { page, line: index + 1 };
    if (!outcome || /^[-–—]$/.test(outcome)) continue;
    const subjectCode = course[1]!.toUpperCase();
    if (!curriculumResult.test(outcome) || !subjectCodePattern.test(subjectCode) ||
        !cellInteger.test(credit) || !cellGrade.test(grade.toUpperCase())) {
      issues.push({ code: 'UNRECOGNIZED_ROW', source });
      continue;
    }
    const row = { subjectCode, academicYear: null, semesterNo: null, creditsOnPdf: Number(credit),
      gradeOnPdf: grade.toUpperCase(), outcomeOnPdf: outcome.toUpperCase(), source };
    const first = firstBySubject.get(subjectCode);
    if (first) {
      const same = sameResult(first, row);
      issues.push({ code: same ? 'DUPLICATE_ROW' : 'CONFLICTING_ATTEMPT', source, related: first.source });
      if (same) continue;
    } else {
      firstBySubject.set(subjectCode, row);
    }
    rows.push(row);
  }
  if (!rows.length) {
    throw new PreviewError('NO_RESULT_ROWS', 422, 'This curriculum PDF has no results with a grade and an outcome.');
  }
  return { requiresReview: true, rows, issues };
}

export function parseSmpPreview(markdown: string, expectedMatricNo: string): SmpPreview {
  const expected = normalizeMatric(expectedMatricNo);
  if (!/^[A-Z0-9]{4,30}$/.test(expected)) {
    throw new PreviewError('IDENTITY_UNVERIFIED', 422, 'Add your matric number to your profile first.');
  }

  const rows: ResultCandidate[] = [];
  const issues: ReviewIssue[] = [];
  const matricValues = new Set<string>();
  const firstAttempts = new Map<string, ResultCandidate>();
  let page: number | null = null;
  let term: Term | null = null;
  let columns: TableColumns | 'compact' | 'smp' | null = null;
  let foundTitle = false;
  let foundHeader = false;
  let invalidMatricLabel = false;

  for (const [index, original] of joinCellLines(markdown).entries()) {
    const line = original.trim().replace(/^#{1,6}\s+/, '').replace(/\*\*|__/g, '').trim();
    if (!line || /^[-:\s|]+$/.test(line)) continue;
    const pageHeading = /^page\s+(\d+)$/i.exec(line);
    if (pageHeading) {
      page = Number(pageHeading[1]);
      continue;
    }
    const source = { page, line: index + 1 };
    const cells = tableCells(line);
    // A student details table may put several label/value pairs on one line.
    const fields = cells?.filter(Boolean) ?? [line];
    const plain = fields.join(' ');
    let hasMatric = false;
    for (const [i, field] of fields.entries()) {
      // Some converters split the label itself across two cells.
      const pair = field + ' ' + (fields[i + 1] ?? '');
      const splitLabel = /^(?:no[.]?|nombor|matric|matriculation)$/i.test(field) && matricLabel.test(pair);
      const text = splitLabel ? pair : field;
      const label = matricLabel.exec(text);
      if (!label) continue;
      hasMatric = true;
      // The separator can share a cell with the label, the value, or neither.
      const inline = text.slice(label.index + label[0].length).trim();
      const valueIndex = i + (splitLabel ? 2 : 1);
      const next = fields[valueIndex] ?? '';
      const adjacent = /^[:-]$/.test(next) ? fields[valueIndex + 1] ?? '' : next;
      const raw = inline.replace(/^[:-]/, '').trim() || adjacent.replace(/^[:-]/, '');
      const value = normalizeMatric(raw);
      if (/^[A-Z0-9]{4,30}$/.test(value)) matricValues.add(value);
      else invalidMatricLabel = true;
    }
    if (hasMatric) continue;
    if (printLine.test(plain)) continue;
    if (totalsLine.test(plain)) {
      columns = null;
      continue;
    }
    if (titlePattern.test(plain)) {
      foundTitle = true;
      continue;
    }
    const smpSession = smpTerm.exec(plain);
    if (smpSession) {
      term = Number(smpSession[2]) === Number(smpSession[1]) + 1
        ? { academicYear: smpSession[1] + '/' + smpSession[2], semesterNo: Number(smpSession[3]) } : null;
      columns = null;
      continue;
    }
    if (/^(?:sesi|session|academic year|semester)\b/i.test(plain)) {
      term = readTerm(plain);
      columns = null;
      continue;
    }
    const header = cells && readHeader(cells);
    const flatLine = line.replace(/\s+/g, ' ');
    if (header || compactHeader.test(flatLine) || smpHeader.test(flatLine)) {
      columns = header || (smpHeader.test(flatLine) ? 'smp' : 'compact');
      foundHeader = true;
      continue;
    }
    if (!columns) {
      const leadingCode = ((cells?.[0] ?? line).split(/\s+/, 1)[0] ?? '').toUpperCase();
      if (foundTitle && subjectCodePattern.test(leadingCode)) {
        issues.push({ code: 'UNRECOGNIZED_ROW', source });
      }
      continue;
    }
    if (/^\|?\s*(?:jumlah|total)\b/i.test(line)) {
      columns = null;
      continue;
    }

    const values = readRow(line, columns);
    const [code = '', credits = '', grade = ''] = values || [];
    const subjectCode = code.toUpperCase();
    const gradeOnPdf = grade.toUpperCase();
    if (!subjectCodePattern.test(subjectCode) || !/^\d{1,3}$/.test(credits) || !/^[A-Z][A-Z0-9+-]{0,4}$/.test(gradeOnPdf)) {
      issues.push({ code: 'UNRECOGNIZED_ROW', source });
      continue;
    }
    if (!term) {
      issues.push({ code: 'MISSING_SEMESTER', source });
      continue;
    }

    const row = { subjectCode, ...term, creditsOnPdf: Number(credits), gradeOnPdf, source };
    const attemptKey = [row.subjectCode, row.academicYear, row.semesterNo].join(':');
    const first = firstAttempts.get(attemptKey);
    if (first) {
      const same = sameResult(first, row);
      issues.push({ code: same ? 'DUPLICATE_ROW' : 'CONFLICTING_ATTEMPT', source, related: first.source });
      if (same) continue;
    } else {
      firstAttempts.set(attemptKey, row);
    }
    rows.push(row);
  }

  if (!foundTitle) {
    const curriculum = parseCurriculumPreview(markdown, expected, matricValues, invalidMatricLabel);
    if (curriculum) return curriculum;
  }
  if (!foundTitle || !foundHeader) {
    throw new PreviewError('UNSUPPORTED_LAYOUT', 422, 'Upload Keputusan Keseluruhan or the curriculum page from SMP.');
  }
  verifyMatric(expected, matricValues, invalidMatricLabel);
  if (!rows.length) {
    throw new PreviewError('NO_RESULT_ROWS', 422, 'No results found in this PDF.');
  }
  return { requiresReview: true, rows, issues };
}
