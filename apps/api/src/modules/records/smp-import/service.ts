import type { ImportPreview, ImportResult, ImportRowState, ImportSelection } from '../../../../../../packages/shared/src/profile/smp-import';
import { P001Error } from '../../profile/validation';
import type { Query } from '../../profile/contracts';
import { insertImportRecords, loadImportContext, type ImportContext, type ImportRecord, type StudentRecordTransaction } from './database';
import { PreviewError, previewSmpPdf, type MarkdownBinding } from './preview';
import { sameResult, type ResultCandidate } from './smp-parser';
import { createImportToken, MAX_IMPORT_ROWS, readImportToken } from './token';

type ImportableStatus = 'COMPLETED' | 'FAILED' | 'WITHDRAWN';
type GradeRules = Map<string, ImportableStatus>;

export interface SmpImportBindings {
  AI?: MarkdownBinding;
  SMP_IMPORT_KEY?: string;
  SMP_GRADE_RULES?: string;
}

export interface SmpImportService {
  available(userId: string): Promise<boolean>;
  preview(userId: string, file: File): Promise<ImportPreview>;
  confirm(userId: string, token: string, selection: ImportSelection[], ownCurriculumResults?: boolean): Promise<ImportResult>;
}

const allowedStatuses = new Set<string>(['COMPLETED', 'FAILED', 'WITHDRAWN']);
export const importGradePattern = /^[A-Z][A-Z0-9+-]{0,4}$/;

function configuredRules(raw: string | undefined): Map<string, GradeRules> {
  const result = new Map<string, GradeRules>();
  if (!raw) return result;
  try {
    const config: unknown = JSON.parse(raw);
    if (!config || typeof config !== 'object' || Array.isArray(config)) return result;
    for (const [programme, rules] of Object.entries(config)) {
      if (!rules || typeof rules !== 'object' || Array.isArray(rules)) return new Map();
      const entries = Object.entries(rules);
      if (!entries.length || entries.some(([grade, status]) => !importGradePattern.test(grade) || typeof status !== 'string' || !allowedStatuses.has(status))) {
        return new Map();
      }
      result.set(programme, new Map(entries as [string, ImportableStatus][]));
    }
  } catch { return new Map(); }
  return result;
}

function attemptKey(row: ResultCandidate): string {
  return [row.subjectCode, row.academicYear, row.semesterNo].join(':');
}

function documentConflicts(rows: ResultCandidate[]): Set<string> {
  const seen = new Map<string, ResultCandidate>();
  const conflicts = new Set<string>();
  for (const row of rows) {
    const attempt = attemptKey(row);
    const previous = seen.get(attempt);
    if (previous && !sameResult(previous, row)) conflicts.add(attempt);
    seen.set(attempt, row);
  }
  return conflicts;
}

type RowPlan = 'DATED' | 'UNDATED' | 'SUPERSEDED';

function semesterOf(row: ResultCandidate, context: ImportContext) {
  return context.semesters.find(item => item.academicYear === row.academicYear && item.semesterNo === row.semesterNo);
}

/**
 * The app may not have the past semesters an SMP transcript lists. When any attempt of a subject is
 * in such a semester, only the subject's latest attempt is imported (dated if its semester exists,
 * otherwise undated like a manual record) and older attempts are marked SUPERSEDED. When every
 * attempt's semester exists, each attempt is imported with its own semester.
 */
function planRows(rows: ResultCandidate[], context: ImportContext): RowPlan[] {
  const plans: RowPlan[] = rows.map(row => (semesterOf(row, context) ? 'DATED' : 'UNDATED'));
  const bySubject = new Map<string, number[]>();
  rows.forEach((row, index) => bySubject.set(row.subjectCode, [...(bySubject.get(row.subjectCode) ?? []), index]));
  for (const indexes of bySubject.values()) {
    if (indexes.every(index => plans[index] === 'DATED')) continue;
    const latest = indexes.reduce((best, index) => {
      const a = rows[index]!, b = rows[best]!;
      if (a.academicYear === null || b.academicYear === null || a.semesterNo === null || b.semesterNo === null) return best;
      return a.academicYear > b.academicYear || (a.academicYear === b.academicYear && a.semesterNo > b.semesterNo) ? index : best;
    });
    for (const index of indexes) if (index !== latest) plans[index] = 'SUPERSEDED';
  }
  return plans;
}

function assess(row: ResultCandidate, grade: string, context: ImportContext, rules: GradeRules, conflicts: Set<string>, plan: RowPlan):
  { state: ImportRowState; record?: ImportRecord } {
  if (conflicts.has(attemptKey(row))) return { state: 'PDF_CONFLICT' };
  const subjects = context.subjects.filter(subject => subject.subjectCode.toUpperCase() === row.subjectCode);
  const subject = subjects.length === 1 ? subjects[0] : undefined;
  if (!subject) return { state: 'SUBJECT_NOT_FOUND' };
  if (plan === 'SUPERSEDED') return { state: 'SUPERSEDED' };
  if (row.creditsOnPdf !== subject.creditHours) return { state: 'CREDIT_MISMATCH' };
  const status = rules.get(grade);
  if (!status) return { state: 'GRADE_UNRECOGNIZED' };
  const recognizedCredits = status === 'COMPLETED' ? subject.creditHours : 0;
  const prior = context.records.filter(item => item.subjectId === subject.subjectId);
  if (plan === 'UNDATED') {
    if (prior.some(item => item.semesterId !== null)) return { state: 'SAVED_CONFLICT' };
    const saved = prior.find(item => item.semesterId === null);
    if (saved) {
      const savedGrade = saved.grade?.trim().toUpperCase();
      const same = saved.status === status && saved.recognizedCredits === recognizedCredits && (!savedGrade || savedGrade === grade);
      return { state: same ? 'ALREADY_SAVED' : 'SAVED_CONFLICT' };
    }
    return { state: 'READY', record: { subjectId: subject.subjectId, semesterId: null, status, grade, recognizedCredits } };
  }
  const semester = semesterOf(row, context);
  if (!semester) return { state: 'SEMESTER_NOT_FOUND' };
  const dated = prior.find(item => item.semesterId === semester.semesterId);
  if (dated) {
    const same = dated.status === status && dated.grade?.trim().toUpperCase() === grade && dated.recognizedCredits === recognizedCredits;
    return { state: same ? 'ALREADY_SAVED' : 'SAVED_CONFLICT' };
  }
  if (prior.some(item => item.semesterId === null)) return { state: 'UNDATED_CONFLICT' };
  return { state: 'READY', record: { subjectId: subject.subjectId, semesterId: semester.semesterId, status, grade, recognizedCredits } };
}

export function createSmpImportService(env: SmpImportBindings, query: Query, transaction: StudentRecordTransaction): SmpImportService | undefined {
  const secret = env.SMP_IMPORT_KEY;
  const ai = env.AI;
  const policies = configuredRules(env.SMP_GRADE_RULES);
  if (!secret || new TextEncoder().encode(secret).length < 32 || !ai || !policies.size) return undefined;
  function rulesFor(context: ImportContext): GradeRules {
    const rules = policies.get(context.programmeCode);
    if (!rules) throw new P001Error(503, 'IMPORT_RULES_UNAVAILABLE', 'SMP import is not configured for your programme.');
    return rules;
  }
  return {
    async available(userId) {
      return policies.has((await loadImportContext(query, userId)).programmeCode);
    },
    async preview(userId, file) {
      const context = await loadImportContext(query, userId);
      const rules = rulesFor(context);
      let parsed;
      try { parsed = await previewSmpPdf(file, ai, context.matricNo ?? ''); }
      catch (error) {
        if (error instanceof PreviewError) throw new P001Error(error.status, error.code, error.message);
        throw error;
      }
      // Capture the current profile version only if it is the same context used for matric verification.
      const current = await loadImportContext(query, userId);
      if (context.studentId !== current.studentId || context.curriculumId !== current.curriculumId ||
          context.profileVersion !== current.profileVersion) {
        throw new P001Error(409, 'IMPORT_PROFILE_CHANGED', 'Your academic profile changed. Read the PDF again.');
      }
      if (parsed.rows.length > MAX_IMPORT_ROWS || parsed.issues.length > MAX_IMPORT_ROWS) {
        throw new P001Error(422, 'IMPORT_TOO_MANY_ROWS', 'This PDF contains too many rows or review issues.');
      }
      const conflicts = documentConflicts(parsed.rows);
      const plans = planRows(parsed.rows, current);
      const token = await createImportToken(secret, {
        userId, studentId: current.studentId, curriculumId: current.curriculumId,
        profileVersion: current.profileVersion, rows: parsed.rows,
      });
      return {
        token, issues: parsed.issues, allowedGrades: [...rules.keys()],
        ...(parsed.rows.some(row => row.academicYear === null) ? { requiresOwnershipConfirmation: true as const } : {}),
        rows: parsed.rows.map((row, id) => ({
          id, subjectCode: row.subjectCode, academicYear: row.academicYear, semesterNo: row.semesterNo,
          gradeOnPdf: row.gradeOnPdf, creditsOnPdf: row.creditsOnPdf, source: row.source,
          state: assess(row, row.gradeOnPdf, current, rules, conflicts, plans[id]!).state,
        })),
      };
    },
    async confirm(userId, token, selection, ownCurriculumResults) {
      const snapshot = await readImportToken(secret, token, userId);
      if (snapshot.rows.some(row => row.academicYear === null) && ownCurriculumResults !== true) {
        throw new P001Error(400, 'IMPORT_OWNERSHIP_REQUIRED', 'Confirm these are your own results before importing.');
      }
      const conflicts = documentConflicts(snapshot.rows);
      return transaction(userId, async locked => {
        const context = await loadImportContext(locked, userId);
        if (snapshot.studentId !== context.studentId || snapshot.curriculumId !== context.curriculumId ||
            snapshot.profileVersion !== context.profileVersion) {
          throw new P001Error(409, 'IMPORT_PROFILE_CHANGED', 'Your academic profile changed. Read the PDF again.');
        }
        const rules = rulesFor(context);
        const plans = planRows(snapshot.rows, context);
        const inserts: ImportRecord[] = [];
        let skipped = 0;
        for (const item of selection) {
          const row = snapshot.rows[item.id];
          if (!row) throw new P001Error(400, 'INVALID_IMPORT_SELECTION', 'Select rows from the current preview.');
          const decision = assess(row, item.grade ?? row.gradeOnPdf, context, rules, conflicts, plans[item.id]!);
          if (decision.state === 'ALREADY_SAVED') { skipped++; continue; }
          if (!decision.record) {
            throw new P001Error(409, 'IMPORT_ROW_CONFLICT', row.subjectCode + ' cannot be saved. Review the PDF and your current records.');
          }
          inserts.push(decision.record);
        }
        return { inserted: await insertImportRecords(locked, context.studentId, inserts), skipped };
      });
    },
  };
}
