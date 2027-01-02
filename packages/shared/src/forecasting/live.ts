/**
 * Live coordinator forecast (S3-P004-032): calculated from the students in the system on every read, never stored.
 * The subject and student shapes are the run shapes, so the Forecast page and the students dialog read them unchanged.
 */
import type { ForecastScope, Int32Id } from './contracts';
import type { RunSubject, RunSubjectStudents } from './runs';

export type LiveSubject = Pick<RunSubject,
  'subjectId' | 'subjectCode' | 'subjectName' | 'creditHours' | 'classType' | 'excluded' | 'semesterTypeExcluded'
  | 'supportedEligibleCount' | 'uncertainStudentCount' | 'nearGraduationCount' | 'breakdown'> & {
  subjectCategory?: string | null;
  hasScheduledClass?: boolean;
};

/** The demand table and coordinator advice use the same subject availability checks. */
export function inDemandForecast(subject: Pick<LiveSubject, 'excluded' | 'semesterTypeExcluded' | 'hasScheduledClass'>) {
  return !subject.excluded && !subject.semesterTypeExcluded && subject.hasScheduledClass !== false;
}

export interface LiveForecast {
  programmeId: Int32Id;
  learningCentreId: Int32Id;
  targetSemesterId: Int32Id;
  /** ISO time the forecast was calculated. */
  calculatedAt: string;
  /** Students of the scope included in the calculation. */
  studentsInScope: number;
  subjects: LiveSubject[];
}

/** Subject Requests needs only academic outcomes for current requesters. */
export interface RequestEligibility {
  scope: ForecastScope;
  subjectId: Int32Id;
  students: Pick<LiveSubjectStudents['students'][number], 'externalReference' | 'outcome' | 'nearGraduation' | 'remainingCredits'>[];
}

export type LiveSubjectStudents = Omit<RunSubjectStudents, 'forecastRunId' | 'catalogueMatchesRun'>;
