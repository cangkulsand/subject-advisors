import type { AuthDependencies } from '../auth/contracts';
import type { OfferingContext, OfferingSelection, OfferingWindow, WithdrawnOffering } from '../../../../../packages/shared/src/offerings/offerings';
import type { EligibilityHistory } from '../../../../../packages/shared/src/offerings/eligibility';
import type { PlanningRepository } from '../planning/repository';
import type { OfferingsAdviceWriter } from './ai-advice';
import type { SubjectRequestsRepository } from './subject-requests-repository';

export interface StudentOfferingContext extends OfferingContext {
  /** Resolved by P001 from the verified Clerk ID, never from request parameters. */
  studentId: string;
  window: OfferingWindow;
  withdrawnSubjects: WithdrawnOffering[];
  programmeId: string;
  /** Null until the student chooses a learning centre (NO_LEARNING_CENTRE). */
  learningCentreId: string | null;
  /** Server-only academic history for the PUT eligibility check; never part of the GET response. Loaded with prerequisites. */
  history?: EligibilityHistory;
  /** `target: 'coordinator'` only (S4-P004-005): every curriculum subject, with prerequisites when requested and the offering flag. */
  curriculumSubjects?: Array<OfferingContext['subjects'][number] & { includeInOfferingForecast: boolean }>;
  /** `target: 'coordinator'` only: subjects APPROVED for the student's scope in that semester. */
  approvedSubjectIds?: string[];
}
/** `student` (default): the semester after the admin current one. `coordinator`: the next NORMAL semester coordinators plan (subject requests). */
export type OfferingContextTarget = 'student' | 'coordinator';
export interface OfferingScope {
  clerkUserId: string;
  studentId: string;
  curriculumId: string;
  programmeId: string;
  learningCentreId: string;
}
export interface OfferingRepository {
  read(scope: OfferingScope, semesterId: string): Promise<OfferingSelection>;
  /** Must validate and replace atomically; a failure retains the complete previous set. */
  replace(scope: OfferingScope, input: OfferingSelection): Promise<OfferingSelection>;
}
export interface OfferingDependencies {
  auth: AuthDependencies;
  /** FOUNDATION/P001 supply this reader; null means profile setup is required. */
  contextFor(clerkUserId: string, options?: { includePrerequisites?: boolean; target?: OfferingContextTarget }): Promise<StudentOfferingContext | null>;
  repository: OfferingRepository;
  /** Student AI advice (S4-P004-002): the planning input the engine runs on, and the AI wording. */
  planning?: PlanningRepository;
  adviceWriter?: OfferingsAdviceWriter;
  /** Subject requests (S4-P004-005). */
  requests?: SubjectRequestsRepository;
  now?: () => Date;
}
