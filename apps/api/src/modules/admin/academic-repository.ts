import type * as C from '../../../../../packages/shared/src/admin/academic-setup';
import { normaliseReason } from '../../../../../packages/shared/src/admin/admin';
import type { CoordinatorAssignment } from '../../../../../packages/shared/src/forecasting/confirmed-offerings';
import type { AcademicSetupRepository, AcademicScopeReader } from './academic-contracts';
import type { AdminQuery, AdminStatement, AdminTransaction } from './repository';
import { AcademicSetupDomainError, mapAcademicDatabaseError } from './academic-errors';

type Row = Record<string, unknown>;
const centreColumns = 'learning_centre_id AS "learningCentreId", centre_code AS "centreCode", centre_name AS "centreName", is_active AS "isActive"';
const facultyColumns = 'faculty_id AS "facultyId", faculty_code AS "facultyCode", faculty_name AS "facultyName", is_active AS "isActive"';
const departmentColumns = 'department_id AS "departmentId", department_code AS "departmentCode", department_name AS "departmentName", faculty_id AS "facultyId", is_active AS "isActive"';
const semesterColumns = `semester_id AS "semesterId", academic_year AS "academicYear", semester_no AS "semesterNo",
  semester_type AS "semesterType", max_subjects AS "maxSubjects", max_credits AS "maxCredits",
  start_date::text AS "startDate", end_date::text AS "endDate", is_current AS "isCurrent",
  to_char(selection_opens_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS "selectionOpensAt",
  to_char(selection_closes_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS "selectionClosesAt",
  (SELECT max(d.group_no)::int FROM public.offering_decision d WHERE d.semester_id = academic_semester.semester_id AND d.status = 'APPROVED' AND d.group_no >= 1) AS "highestApprovedGroup"`;
const programmeSelect = `SELECT p.programme_id AS "programmeId", p.programme_code AS "programmeCode", p.programme_name AS "programmeName", p.level AS "level",
  coalesce(upper(p.status),'ACTIVE')='ACTIVE' AS "programmeIsActive",
  p.faculty_id AS "facultyId", f.faculty_code AS "facultyCode", f.faculty_name AS "facultyName", f.is_active AS "isActive",
  p.department_id AS "departmentId", d.department_code AS "departmentCode", d.department_name AS "departmentName",
  d.faculty_id AS "departmentFacultyId", d.is_active AS "departmentIsActive"
  FROM public.programme p LEFT JOIN public.faculty f ON f.faculty_id=p.faculty_id
  LEFT JOIN public.department d ON d.department_id=p.department_id`;
const curriculumColumns = `c.curriculum_id AS "curriculumId", c.programme_id AS "programmeId", c.curriculum_version AS "curriculumVersion",
  c.total_credit_required AS "totalCreditRequired", c.effective_year AS "effectiveYear", coalesce(upper(c.status),'ACTIVE')='ACTIVE' AS "isActive",
  (SELECT count(*) FROM public.curriculum_subject cs WHERE cs.curriculum_id=c.curriculum_id)::int AS "subjectCount",
  coalesce((SELECT jsonb_agg(jsonb_build_object('intakeYear', i.intake_year, 'students', i.students) ORDER BY i.intake_year DESC NULLS LAST)
    FROM (SELECT sp.intake_year, count(*)::int AS students FROM public.student_profile sp WHERE sp.curriculum_id=c.curriculum_id GROUP BY sp.intake_year) i),
    '[]'::jsonb) AS "intakes"`;
const programmeFields = { programmeCode: 'programme_code', programmeName: 'programme_name', level: 'level', status: 'status' };
const curriculumFields = { curriculumVersion: 'curriculum_version', totalCreditRequired: 'total_credit_required', effectiveYear: 'effective_year', status: 'status' };
const withStatus = <T extends { isActive?: boolean }>(input: T): object => {
  const { isActive, ...rest } = input;
  return isActive === undefined ? rest : { ...rest, status: isActive ? 'ACTIVE' : 'INACTIVE' };
};
const assignmentColumns = `assignment_id AS "assignmentId", access_assignment_id AS "accountId", faculty_id AS "facultyId",
  programme_id AS "programmeId", learning_centre_id AS "learningCentreId", started_at AS "startedAt", ended_at AS "endedAt"`;
/** One row per covered programme x centre. A whole-faculty row (programme_id NULL, S3-P004-040) expands to every active
 * programme of its faculty, read live; DISTINCT folds a faculty row and a programme row for the same scope into one. */
const scopeSelect = `SELECT DISTINCT c.faculty_id AS "facultyId", p.programme_id AS "programmeId", c.learning_centre_id AS "learningCentreId"
  FROM public.coordinator_assignment c JOIN public.user_access_assignment a USING(access_assignment_id)
  JOIN public.user_role_assignment r ON r.access_assignment_id=a.access_assignment_id AND r.app_role='COORDINATOR'
  JOIN public.faculty f ON f.faculty_id=c.faculty_id AND f.is_active
  JOIN public.learning_centre l ON l.learning_centre_id=c.learning_centre_id AND l.is_active
  JOIN public.programme p ON (c.programme_id=p.programme_id OR (c.programme_id IS NULL AND p.faculty_id=c.faculty_id)) AND p.faculty_id=c.faculty_id
  WHERE a.clerk_user_id=$1 AND a.access_status='ACTIVE' AND c.ended_at IS NULL
  AND coalesce(upper(p.status),'ACTIVE')='ACTIVE'`;
const centre = (r: Row): C.LearningCentre => ({ learningCentreId: Number(r.learningCentreId), centreCode: String(r.centreCode), centreName: String(r.centreName), isActive: r.isActive === true });
const faculty = (r: Row): C.Faculty => ({ facultyId: Number(r.facultyId), facultyCode: String(r.facultyCode), facultyName: String(r.facultyName), isActive: r.isActive === true });
const semester = (r: Row): C.AcademicSemester => ({ semesterId: Number(r.semesterId), academicYear: String(r.academicYear), semesterNo: Number(r.semesterNo) as 1 | 2 | 3,
  semesterType: r.semesterType as C.SemesterType, maxSubjects: Number(r.maxSubjects), maxCredits: Number(r.maxCredits), startDate: r.startDate == null ? null : String(r.startDate), endDate: r.endDate == null ? null : String(r.endDate), isCurrent: r.isCurrent === true,
  selectionOpensAt: r.selectionOpensAt == null ? null : String(r.selectionOpensAt), selectionClosesAt: r.selectionClosesAt == null ? null : String(r.selectionClosesAt),
  ...(r.highestApprovedGroup !== undefined ? { highestApprovedGroup: r.highestApprovedGroup == null ? null : Number(r.highestApprovedGroup) } : {}) });
const department = (r: Row): C.Department => ({ departmentId: Number(r.departmentId), departmentCode: String(r.departmentCode), departmentName: String(r.departmentName), facultyId: Number(r.facultyId), isActive: r.isActive === true });
const programme = (r: Row): C.ProgrammeFaculty => ({ programmeId: Number(r.programmeId), programmeCode: String(r.programmeCode), programmeName: String(r.programmeName), level: r.level == null ? null : String(r.level), isActive: r.programmeIsActive === true, facultyId: r.facultyId == null ? null : Number(r.facultyId), faculty: r.facultyId == null ? null : faculty(r),
  departmentId: r.departmentId == null ? null : Number(r.departmentId),
  department: r.departmentId == null ? null : department({ departmentId: r.departmentId, departmentCode: r.departmentCode, departmentName: r.departmentName, facultyId: r.departmentFacultyId, isActive: r.departmentIsActive }) });
/** Students per intake year (S3-P004-037). The driver may hand jsonb back parsed or as text; anything else is a broken row. */
function intakes(value: unknown): C.CurriculumIntake[] {
  const list: unknown = typeof value === 'string' ? JSON.parse(value) : value ?? [];
  if (!Array.isArray(list)) throw new Error('Invalid curriculum intakes');
  return list.map(item => {
    const entry = item as Row | null, year = entry?.intakeYear, students = Number(entry?.students);
    if (!entry || (year !== null && !Number.isInteger(year)) || !Number.isSafeInteger(students) || students < 0) throw new Error('Invalid curriculum intakes');
    return { intakeYear: year === null ? null : Number(year), students };
  });
}
const curriculum = (r: Row): C.Curriculum => ({ curriculumId: Number(r.curriculumId), programmeId: Number(r.programmeId), curriculumVersion: String(r.curriculumVersion), totalCreditRequired: Number(r.totalCreditRequired),
  effectiveYear: r.effectiveYear == null ? null : Number(r.effectiveYear), isActive: r.isActive === true, subjectCount: Number(r.subjectCount), intakes: intakes(r.intakes) });
const scope = (r: Row): CoordinatorAssignment => ({ facultyId: Number(r.facultyId), programmeId: Number(r.programmeId), learningCentreId: Number(r.learningCentreId) });
const timestamp = (v: unknown) => (v instanceof Date ? v : new Date(String(v))).toISOString();
const assignment = (r: Row): C.AdminCoordinatorAssignment => ({ ...scope(r), programmeId: r.programmeId == null ? null : Number(r.programmeId), assignmentId: Number(r.assignmentId), accountId: Number(r.accountId), startedAt: timestamp(r.startedAt), endedAt: r.endedAt == null ? null : timestamp(r.endedAt) });
const semesterFields = { academicYear: 'academic_year', semesterNo: 'semester_no', semesterType: 'semester_type', maxSubjects: 'max_subjects', maxCredits: 'max_credits', startDate: 'start_date', endDate: 'end_date', selectionOpensAt: 'selection_opens_at', selectionClosesAt: 'selection_closes_at' };

/** Each mutation submits context + bound statements in one non-interactive transaction. */
export function createAcademicSetupRepository(query: AdminQuery, transaction: AdminTransaction): AcademicSetupRepository & AcademicScopeReader {
  async function read<T>(text: string, values: unknown[], map: (row: Row) => T): Promise<T[]> {
    try { return (await query(text, values)).map(map); }
    catch (error) { throw mapAcademicDatabaseError(error); }
  }
  async function write<T>(actor: string, reason: string, statements: AdminStatement[], map: (row: Row) => T): Promise<T> {
    const normalized = normaliseReason(reason);
    if (!actor.trim() || !normalized) throw new AcademicSetupDomainError('INVALID_REQUEST');
    try {
      const results = await transaction([{ text: "SELECT set_config('app.access_actor',$1,true), set_config('app.access_reason',$2,true)", values: [actor, normalized] }, ...statements]);
      const row = results.at(-1)?.[0];
      if (!row) throw new AcademicSetupDomainError('NOT_FOUND');
      return map(row);
    } catch (error) { throw mapAcademicDatabaseError(error); }
  }
  async function writeAll<T>(actor: string, reason: string, statements: AdminStatement[], map: (row: Row) => T): Promise<T[]> {
    const normalized = normaliseReason(reason);
    if (!actor.trim() || !normalized) throw new AcademicSetupDomainError('INVALID_REQUEST');
    try {
      const results = await transaction([{ text: "SELECT set_config('app.access_actor',$1,true), set_config('app.access_reason',$2,true)", values: [actor, normalized] }, ...statements]);
      const rows = results.at(-1) ?? [];
      if (!rows.length) throw new AcademicSetupDomainError('NOT_FOUND');
      return rows.map(map);
    } catch (error) { throw mapAcademicDatabaseError(error); }
  }
  function patch(table: string, key: string, id: number, input: object, fields: Record<string, string>, columns: string): AdminStatement {
    const supplied = Object.entries(fields).filter(([field]) => Object.prototype.hasOwnProperty.call(input, field));
    if (!supplied.length) throw new AcademicSetupDomainError('INVALID_REQUEST');
    const record = input as Row;
    // Identifiers only come from closed maps below. Explicit null, false and zero remain supplied values.
    return { text: `UPDATE public.${table} SET ${supplied.map(([, column], i) => `${column}=$${i + 2}`).join(', ')} WHERE ${key}=$1 RETURNING ${columns}`,
      values: [id, ...supplied.map(([field]) => record[field])] };
  }
  const statement = (text: string, values: unknown[]): AdminStatement => ({ text, values });
  return {
    listLearningCentres: includeInactive => read(`SELECT ${centreColumns} FROM public.learning_centre ${includeInactive ? '' : 'WHERE is_active'} ORDER BY centre_code, learning_centre_id`, [], centre),
    createLearningCentre: (input, actor) => write(actor, input.reason, [statement(`INSERT INTO public.learning_centre(centre_code,centre_name) VALUES ($1,$2) RETURNING ${centreColumns}`, [input.centreCode, input.centreName])], centre),
    updateLearningCentre: (id, input, actor) => write(actor, input.reason, [patch('learning_centre', 'learning_centre_id', id, input, { centreCode: 'centre_code', centreName: 'centre_name', isActive: 'is_active' }, centreColumns)], centre),
    listFaculties: includeInactive => read(`SELECT ${facultyColumns} FROM public.faculty ${includeInactive ? '' : 'WHERE is_active'} ORDER BY faculty_code, faculty_id`, [], faculty),
    createFaculty: (input, actor) => write(actor, input.reason, [statement(`INSERT INTO public.faculty(faculty_code,faculty_name) VALUES ($1,$2) RETURNING ${facultyColumns}`, [input.facultyCode, input.facultyName])], faculty),
    updateFaculty: (id, input, actor) => write(actor, input.reason, [patch('faculty', 'faculty_id', id, input, { facultyCode: 'faculty_code', facultyName: 'faculty_name', isActive: 'is_active' }, facultyColumns)], faculty),
    listProgrammeFaculties: () => read(programmeSelect + ' ORDER BY p.programme_code, p.programme_id', [], programme),
    listDepartments: includeInactive => read(`SELECT ${departmentColumns} FROM public.department ${includeInactive ? '' : 'WHERE is_active'} ORDER BY department_code, department_id`, [], department),
    createDepartment: (input, actor) => write(actor, input.reason, [statement(`INSERT INTO public.department(department_code,department_name,faculty_id) VALUES ($1,$2,$3) RETURNING ${departmentColumns}`, [input.departmentCode, input.departmentName, input.facultyId])], department),
    updateDepartment: (id, input, actor) => write(actor, input.reason, [patch('department', 'department_id', id, input, { departmentCode: 'department_code', departmentName: 'department_name', facultyId: 'faculty_id', isActive: 'is_active' }, departmentColumns)], department),
    // The faculty is derived from the department in the same statement; the programme department guard re-verifies it under a row lock.
    setProgrammeDepartment: (id, input, actor) => write(actor, input.reason, [statement(`UPDATE public.programme SET department_id=$2::integer, faculty_id=CASE WHEN $2::integer IS NULL THEN CASE WHEN department_id IS NULL THEN faculty_id END ELSE (SELECT d.faculty_id FROM public.department d WHERE d.department_id=$2::integer) END WHERE programme_id=$1 RETURNING programme_id`, [id, input.departmentId]),
      statement(programmeSelect + ' WHERE p.programme_id=$1', [id])], programme),
    // Faculty comes from the department row in the INSERT itself; unknown department yields no row (NOT_FOUND), an inactive one trips the 0010 guard.
    createProgramme: (input, actor) => write(actor, input.reason, [statement(`WITH created AS (INSERT INTO public.programme(programme_code,programme_name,level,status,department_id,faculty_id)
      SELECT $1,$2,$3,'ACTIVE',d.department_id,d.faculty_id FROM public.department d WHERE d.department_id=$4 RETURNING *)
      ` + programmeSelect.replace('FROM public.programme p', 'FROM created p'), [input.programmeCode, input.programmeName, input.level, input.departmentId])], programme),
    updateProgramme: (id, input, actor) => write(actor, input.reason, [patch('programme', 'programme_id', id, withStatus(input), programmeFields, 'programme_id'),
      statement(programmeSelect + ' WHERE p.programme_id=$1', [id])], programme),
    listCurricula: () => read(`SELECT ${curriculumColumns} FROM public.curriculum c JOIN public.programme p ON p.programme_id=c.programme_id ORDER BY p.programme_code, c.curriculum_version, c.curriculum_id`, [], curriculum),
    createCurriculum: (input, actor) => write(actor, input.reason, [statement(`WITH c AS (INSERT INTO public.curriculum(programme_id,curriculum_version,total_credit_required,status,effective_year)
      VALUES ($1,$2,$3,'ACTIVE',$4) RETURNING *) SELECT ${curriculumColumns} FROM c`, [input.programmeId, input.curriculumVersion, input.totalCreditRequired, input.effectiveYear])], curriculum),
    updateCurriculum: (id, input, actor) => write(actor, input.reason, [patch('curriculum', 'curriculum_id', id, withStatus(input), curriculumFields, 'curriculum_id'),
      statement(`SELECT ${curriculumColumns} FROM public.curriculum c WHERE c.curriculum_id=$1`, [id])], curriculum),
    listAcademicSemesters: () => read(`SELECT ${semesterColumns} FROM public.academic_semester ORDER BY academic_year, semester_no, semester_id`, [], semester),
    createAcademicSemester: (input, actor) => write(actor, input.reason, [statement(`INSERT INTO public.academic_semester(academic_year,semester_no,semester_type,max_subjects,max_credits,start_date,end_date,selection_opens_at,selection_closes_at)
      VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING ${semesterColumns}`, [input.academicYear, input.semesterNo, input.semesterType, input.maxSubjects, input.maxCredits, input.startDate, input.endDate, input.selectionOpensAt ?? null, input.selectionClosesAt ?? null])], semester),
    // A closing time without or not after the opening time is rejected atomically by academic_semester_selection_window_rule (23514 -> INVALID_REQUEST), like the other merged semester invariants.
    updateAcademicSemester: (id, input, actor) => write(actor, input.reason, [patch('academic_semester', 'semester_id', id, input, semesterFields, semesterColumns)], semester),
    async getCurrentAcademicSemester() { return (await read(`SELECT ${semesterColumns} FROM public.academic_semester WHERE is_current`, [], semester))[0] ?? null; },
    setCurrentAcademicSemester: (input, actor) => write(actor, input.reason, [statement('SELECT public.db_set_current_semester($1::integer)', [input.semesterId]),
      statement(`SELECT ${semesterColumns} FROM public.academic_semester WHERE semester_id=$1 AND is_current`, [input.semesterId])], semester),
    listCoordinatorAssignments: filters => read(`SELECT ${assignmentColumns} FROM public.coordinator_assignment
      WHERE ($1::integer IS NULL OR access_assignment_id=$1) AND ($2::integer IS NULL OR programme_id=$2)
      AND ($3::integer IS NULL OR learning_centre_id=$3) ORDER BY assignment_id DESC`, [filters.accountId ?? null, filters.programmeId ?? null, filters.learningCentreId ?? null], assignment),
    // One row per centre in one statement, so a duplicate at any centre refuses the whole add (S3-P004-040).
    createCoordinatorAssignment: (input, actor) => writeAll(actor, input.reason, [statement(`INSERT INTO public.coordinator_assignment(access_assignment_id,faculty_id,programme_id,learning_centre_id)
      SELECT $1,$2,$3::integer,centre FROM unnest($4::integer[]) AS centre RETURNING ${assignmentColumns}`, [input.accountId, input.facultyId, input.programmeId, input.learningCentreIds])], assignment),
    endCoordinatorAssignment: (id, input, actor) => write(actor, input.reason, [statement(`UPDATE public.coordinator_assignment SET ended_at=clock_timestamp() WHERE assignment_id=$1 RETURNING ${assignmentColumns}`, [id])], assignment),
    async currentSemesterId() { return (await read('SELECT semester_id AS id FROM public.academic_semester WHERE is_current', [], row => Number(row.id)))[0] ?? null; },
    listActiveLearningCentres: () => read(`SELECT ${centreColumns} FROM public.learning_centre WHERE is_active ORDER BY centre_code, learning_centre_id`, [], centre),
    listScopes: clerkUserId => read(scopeSelect + ' ORDER BY "facultyId", "programmeId", "learningCentreId"', [clerkUserId], scope),
    async isScopeAssigned(clerkUserId, programmeId, learningCentreId) { return (await read(scopeSelect + ' AND p.programme_id=$2 AND c.learning_centre_id=$3 LIMIT 1', [clerkUserId, programmeId, learningCentreId], scope)).length > 0; },
  };
}
