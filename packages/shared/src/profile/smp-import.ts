export const SMP_IMPORT_ROOT = '/api/academic-records/import';

export type ImportRowState =
  | 'READY' | 'ALREADY_SAVED' | 'SUBJECT_NOT_FOUND' | 'SEMESTER_NOT_FOUND'
  | 'CREDIT_MISMATCH' | 'GRADE_UNRECOGNIZED' | 'UNDATED_CONFLICT'
  | 'SAVED_CONFLICT' | 'PDF_CONFLICT' | 'SUPERSEDED';

export interface ImportSource {
  page: number | null;
  line: number;
}

export interface ImportPreviewRow {
  id: number;
  subjectCode: string;
  academicYear: string | null;
  semesterNo: number | null;
  creditsOnPdf: number;
  gradeOnPdf: string;
  source: ImportSource;
  state: ImportRowState;
}

export interface ImportIssue {
  code: 'UNRECOGNIZED_ROW' | 'MISSING_SEMESTER' | 'DUPLICATE_ROW' | 'CONFLICTING_ATTEMPT';
  source: ImportSource;
  related?: ImportSource;
}

export interface ImportPreview {
  token: string;
  rows: ImportPreviewRow[];
  issues: ImportIssue[];
  allowedGrades: string[];
  requiresOwnershipConfirmation?: true;
}

export interface ImportSelection {
  id: number;
  grade?: string;
}

export interface ImportResult {
  inserted: number;
  skipped: number;
}
