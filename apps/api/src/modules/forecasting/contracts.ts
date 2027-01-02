import type { AdviceWriter } from './ai-advice';
import type { AuthDependencies } from '../auth/contracts';
import type { ForecastScope, ImportedStudentSummary, ImportSummary, ImportValidationReport, SemesterOption, StoredValidationInternals } from '../../../../../packages/shared/src/forecasting/contracts';
import type { ScopeProvider } from './scope-provider';
import type { OfferingDecisionsRepository } from './decisions-contracts';
import type { ForecastRunsRepository } from './runs-contracts';
import type { CatalogueCurriculum, ImportCatalogue, RecordToStore, StudentToStore } from './validation';

export type { ScopeProvider };

export type ImportBatchStatus = 'UPLOADED' | 'VALIDATED' | 'ACCEPTED' | 'REJECTED';
/** What is persisted in `academic_import_batch.validation_summary`: the public report body plus private internals. */
export interface StoredValidationSummary extends Omit<ImportValidationReport, 'acceptedSnapshot'> { internal: StoredValidationInternals }

export interface ImportBatchRow extends ForecastScope {
  importBatchId: number;
  status: ImportBatchStatus;
  sourceDate: string;
  sourceLabel: string;
  providedBy: string;
  sourceFingerprint: string;
  acceptedAt: string | null;
  acceptedBy: string | null;
  summary: StoredValidationSummary;
  /** Set once a coordinator removed (hid) the snapshot (S3-P004-022); the frozen rows themselves are never deleted. */
  removedAt: string | null;
}

/** A roster row as stored; the route adds the per-student `source`. */
export type StoredStudentSummary = Omit<ImportedStudentSummary, 'source'>;

/** One student in the system (student_profile) of the requested programme, as read for a system-students snapshot. */
export interface PortalStudentRow {
  studentId: number;
  studentName: string;
  /** Only used in memory to match CSV students of a combined snapshot; never stored. */
  matricNo?: string | null;
  curriculumId: number;
  /** ACTIVE access assignment that also holds the STUDENT role. */
  eligible: boolean;
}
export interface PortalRecordRow { studentId: number; subjectId: number; status: string; semesterId: number | null; recognizedCredits: number }
export interface PortalStudentSelection {
  students: PortalStudentRow[];
  /** Records of the eligible students above (read-only copy of academic_record). */
  records: PortalRecordRow[];
  /** Student profiles whose curriculum belongs to another programme. */
  otherProgrammeStudents: number;
}

export interface ProgrammeCatalogue extends ImportCatalogue {
  curricula: CatalogueCurriculum[];
  prerequisites: Array<{ prerequisiteId: number; curriculumSubjectId: number; requiredCurriculumSubjectId: number; requirementType: 'MANDATORY' | 'RECOMMENDED' | 'COREQUISITE' }>;
}

export interface StoreImportInput extends ForecastScope {
  validationId: string;
  sourceDate: string;
  sourceLabel: string;
  actor: string;
  sourceFingerprint: string;
  /** Final lifecycle state the batch is driven to inside the same transaction. */
  outcome: 'ACCEPTED' | 'VALIDATED' | 'REJECTED';
  summary: StoredValidationSummary;
  students: StudentToStore[];
  records: RecordToStore[];
}

/** Data access. Every method is parameterised SQL; `storeImport`/`acceptValidated` are atomic. */
export interface ForecastingRepository {
  semesters(): Promise<SemesterOption[]>;
  /** Null when the programme does not exist. */
  catalogue(programmeId: number): Promise<ProgrammeCatalogue | null>;
  /** Read-only selection of the students in the system for a programme (never writes student tables). */
  systemStudents(programmeId: number): Promise<PortalStudentSelection>;
  /** Active students of this centre only. Pass a subject to restrict the read to its current requesters. */
  liveStudents(scope: ForecastScope, requestedSubjectId?: number): Promise<PortalStudentSelection>;
  /** Removed snapshots are skipped, so the same data creates a new snapshot. */
  findAcceptedByFingerprint(scope: ForecastScope, fingerprint: string): Promise<ImportBatchRow | null>;
  /** One transaction: batch UPLOADED, students, records, then VALIDATED/REJECTED (and ACCEPTED when asked). */
  storeImport(input: StoreImportInput): Promise<ImportBatchRow>;
  getBatch(importBatchId: number): Promise<ImportBatchRow | null>;
  findByValidationId(validationId: string): Promise<ImportBatchRow | null>;
  /** Accepted snapshots that were not removed, newest first. */
  listAccepted(scope: ForecastScope, limit: number, beforeImportBatchId: number | null): Promise<ImportBatchRow[]>;
  /** Records that `actor` removed an accepted snapshot; a second call changes nothing (S3-P004-022). */
  removeAccepted(importBatchId: number, actor: string): Promise<void>;
  /** Retained roster students of a batch, keyset-paged by imported_student_id. */
  listStudents(importBatchId: number, limit: number, afterImportedStudentId: number | null): Promise<StoredStudentSummary[]>;
  /** VALIDATED -> ACCEPTED guarded by status; returns null when the batch was not VALIDATED any more. */
  acceptValidated(importBatchId: number, actor: string): Promise<ImportBatchRow | null>;
}

export interface PortalContact { matricNo: string | null; email: string | null }

export interface ForecastingDependencies {
  auth: AuthDependencies;
  repository: ForecastingRepository;
  /** Forecast runs (UC20 Package 6). */
  runs: ForecastRunsRepository;
  /** Per-scope offering decisions: Pending / Approved / Removed (S2-P004-018). */
  decisions: OfferingDecisionsRepository;
  scopes: ScopeProvider;
  /**
   * Live matric number (student_profile) and sign-in email (primary Clerk email) of portal students by `student_id`, for display in the
   * subject student list only; never stored. Absent in tests and local tools: the list then shows the student reference.
   * `emailsAvailable` is false when the identity provider could not be read (matric numbers are still returned).
   */
  portalContacts?: (studentIds: number[]) => Promise<{ contacts: Map<number, PortalContact>; emailsAvailable: boolean }>;
  now?: () => Date;
  /** Coordinator AI advice wording (S4-P004-001); absent means the rules-written advice only. */
  adviceWriter?: AdviceWriter;
}

export type { ImportSummary };
