// TEST-ONLY fictional coordinator forecasting API. Stateful, mirrors the documented routes, headers and error codes of
// apps/api/src/modules/forecasting. No credentials, no database, no network.
import { fixtureResponse } from '../admin/fixtures.mjs';

const generatedAt = '2026-11-01T08:00:00.000Z';
const programmes = [
  { programmeId: 5, programmeCode: 'SECJ', programmeName: 'Bachelor of Computer Science (Software Engineering)' },
  { programmeId: 7, programmeCode: 'SECRH', programmeName: 'Bachelor of Computer Science (Computer Networks and Security)' },
];
const learningCentres = [
  { learningCentreId: 1, centreCode: 'KL', centreName: 'UTMSPACE Kuala Lumpur' },
  { learningCentreId: 2, centreCode: 'JB', centreName: 'UTMSPACE Johor Bahru' },
  { learningCentreId: 3, centreCode: 'PENANG', centreName: 'UTMSPACE Penang' },
];
const assignedScopes = [{ programmeId: 5, learningCentreId: 1 }, { programmeId: 5, learningCentreId: 2 }, { programmeId: 7, learningCentreId: 1 }];
const target = { semesterId: 2, academicYear: '2026/2027', semesterNumber: 2, maxSubjects: 3, maxCredits: 10 };
const capacity = { LAB: { min: 15, optimal: 25, normal: 35 }, LECTURE: { min: 15, optimal: 25, normal: 45 } };
export const scopeOf = { programmeId: 5, learningCentreId: 1, targetSemesterId: 2 };

const failure = (status, code, message, details, headers) => ({ status, headers, payload: { error: { code, message, ...(details ? { details } : {}) } } });
const ok = (data, status = 200, headers) => ({ status, headers, payload: { data } });
const counts = { studentRows: 120, uniqueStudents: 55, validAttempts: 118, rejectedRows: 0, partialStudents: 3, unknownHistoryStudents: 1 };
const coverage = { studentsFound: 52, studentsWithRecords: 49, studentsWithoutRecords: 3, recordsMapped: 301, recordsUnmapped: 2, withdrawnStoredAsFailed: 4, excluded: { otherProgramme: 118, otherCentre: 0, inactiveAccess: 6 },
  centreNote: 'Students are counted under the learning centre saved in their profile. Students without a learning centre are excluded (counted under other centre).' };
const systemCounts = { studentRows: 52, uniqueStudents: 52, validAttempts: 301, rejectedRows: 0, partialStudents: 0, unknownHistoryStudents: 3 };
const SYSTEM_FINGERPRINT = 's'.repeat(64);
const reportOf = (extra) => ({ validationId: '6f1c9d2e-0000-4000-8000-000000000001', validationRevision: 'sha256:rev1', status: 'VALID', counts, issues: [], completenessChanges: [], subsetAcknowledgementRequired: false, acceptedSnapshot: null, ...extra });
const errorIssues = [
  { severity: 'ERROR', code: 'UNKNOWN_SUBJECT_CODE', row: 14, field: 'subject_code', message: 'Subject code SECJ9999 is not in the curriculum.', correctiveAction: 'Use a subject code from the curriculum, or remove the row.' },
  { severity: 'ERROR', code: 'SEMESTER_ID_INVALID', row: 31, field: 'record_semester_id', message: 'Semester id must be a whole number.', correctiveAction: 'Enter the numeric semester id or leave it blank.' },
  { severity: 'WARNING', code: 'HISTORY_PARTIAL', row: null, field: null, message: '2 students have incomplete history after the rejected rows.', correctiveAction: 'Review those students if you need a precise forecast.' },
];

export function createState(options = {}) {
  const state = { seed: options.seed ?? 'empty', imports: [], runs: new Map(), nextImport: 1, nextRun: 1, pendingValidation: null, requests: [], bodies: [], failNext: null, staleNext: false, roles: ['COORDINATOR'], phase: 'planning', decisions: new Map(), decisionAudit: [], nextDecisionAudit: 1, picks: new Map(), ...options };
  if (state.seed !== 'empty' && state.seed !== 'system') addImport(state, 'September cohort');
  if (state.seed === 'system') { addSystemImport(state); addRun(state, 1); }
  if (state.seed === 'run') addRun(state, 1);
  if (state.smartExample) {
    for (let i = 0; i < 31; i++) {
      decisionCatalogue.set(300+i, ['TEST'+(300+i), 'Example course '+(i+1), 3, 'LECTURE', i%2 ? 'Core' : 'Elective E1', i>1]);
      if (i < 12) decideSubject(state, 300+i, 'APPROVED', i<2 ? 'NONE' : (i-2)%3+1);
    }
    decideSubject(state, 102, 'REMOVED');
  }
  if (state.seed === 'decided') {
    addRun(state, 1);
    if (state.secondImport) addImport(state, 'October cohort');
    decideSubject(state, 101, 'APPROVED', 1); decideSubject(state, 102, 'REMOVED', null); decideSubject(state, 107, 'APPROVED', 2);
  }
  return state;
}
function addImport(state, label) {
  const id = state.nextImport++;
  const item = { importBatchId: id, ...scopeOf, sourceDate: '2026-10-30', sourceLabel: label, acceptedAt: generatedAt, sourceFingerprint: 'f'.repeat(64), source: 'CSV', counts, snapshotStatus: 'ACCEPTED_IMMUTABLE' };
  state.imports.unshift(item);
  return item;
}
function addSystemImport(state, label = 'System students') {
  const id = state.nextImport++;
  const item = { importBatchId: id, ...scopeOf, sourceDate: '2026-11-02', sourceLabel: label, acceptedAt: generatedAt, sourceFingerprint: SYSTEM_FINGERPRINT, source: 'SYSTEM', counts: systemCounts, snapshotStatus: 'ACCEPTED_IMMUTABLE' };
  state.imports.unshift(item);
  return item;
}
function systemSnapshot(state, headers, body) {
  if (!headers['idempotency-key']) return failure(400, 'INVALID_REQUEST', 'Idempotency-Key is required by this fixture.');
  if (state.systemEmpty) return failure(422, 'SYSTEM_SNAPSHOT_EMPTY', 'No students in the system match this programme and learning centre, so there is nothing to snapshot. Upload a CSV instead.');
  const existing = state.imports.find(item => item.sourceFingerprint === SYSTEM_FINGERPRINT);
  const item = existing ?? addSystemImport(state, body.sourceLabel);
  return ok({ ...item, validationReport: systemReport(item) }, existing ? 200 : 201);
}
const systemReport = (item) => reportOf({ counts: systemCounts, source: 'SYSTEM', coverage, issues: [{ severity: 'WARNING', code: 'HISTORY_UNKNOWN', row: null, field: null, message: '3 students have no academic records in the system, so their history is unknown.', correctiveAction: 'Eligibility for these students stays uncertain until they enter their academic records.' }], acceptedSnapshot: { importBatchId: item.importBatchId, acceptedAt: item.acceptedAt, sourceFingerprint: item.sourceFingerprint } });
const roster = (item) => Array.from({ length: 55 }, (_, index) => ({
  source: item?.source === 'SYSTEM' || (item?.source === 'COMBINED' && index < 40) ? 'SYSTEM' : 'CSV',
  importedStudentId: index + 1, externalReference: `ST${String(index + 1).padStart(4, '0')}`,
  studentName: index === 0 ? 'Aisyah <b>binti</b> Ahmad' : index === 2 ? null : `Fictional Student ${index + 1}`,
  curriculumVersion: '2023', cohortStatus: index % 11 === 0 ? 'DEFERRED' : 'ACTIVE', historyCompleteness: index % 9 === 0 ? 'PARTIAL' : 'COMPLETE',
}));

function section(id, number, students, rule, status = 'PENDING') {
  return { proposedSectionId: id, sectionNumber: number, expectedStudents: students, capacityRuleId: 1, minimumEnrollment: rule.min, breakEvenTarget: rule.optimal, normalMaximum: rule.normal, exceptionMaximum: null, reviewStatus: status, justification: null, reviewedBy: null, reviewedAt: null, flags: [] };
}
function subject(id, code, name, classType, supported, uncertain, reasons, near, sections, extra = {}) {
  return {
    subjectId: id, subjectCode: code, subjectName: name, creditHours: 3, classType, hasScheduledClass: true, excluded: false, exclusionReason: null, semesterTypeExcluded: false, semesterTypeExclusionReason: null, supportedEligibleCount: supported, forecastCount: supported,
    uncertainStudentCount: uncertain, uncertaintyReasons: reasons.map(r => r[0]), uncertaintyReasonCounts: reasons.map(([reason, count]) => ({ reason, count })), nearGraduationCount: near,
    qualityStatus: uncertain > 0 ? 'PRELIMINARY' : 'SUPPORTED', configurationStatus: 'CONFIGURED', configurationIssue: null, configurationMessage: null, breakdown: supported > 0 || sections.length > 0 ? { inCurriculum: supported + uncertain + 5, alreadyPassed: 3, notOfferedInSemesterType: 1, prerequisiteNotMet: 1, supported, uncertain, retakeResolvedAsPassed: 1 } : null, decisionStatus: 'PENDING', allocatedStudents: supported, sections, ...extra,
  };
}
/** Roster behind a subject, consistent with its counts: supported (first `nearGraduationCount` of them near graduation), uncertain (reasons spread over the reason counts) and a few not counted. */
function subjectStudents(state, run, subjectRow) {
  const students = [];
  // Students 001-050 come from a CSV (matric reference); later ones entered their records in the portal (PORTAL-<id>): 051 has a matric number, 052-053 only a sign-in email, 054 neither.
  const make = (index, patch) => { const k = students.length + 1, n = String(k).padStart(3, '0'), portal = k > 50; students.push({ externalReference: portal ? `PORTAL-${k}` : `A22EC${n}`, matricNo: portal && k === 51 ? `A22EC9${n}` : null, email: portal && k !== 54 ? `student${n}@graduate.utm.my` : null, studentName: `${subjectRow.subjectCode} Student ${n}`, outcome: 'SUPPORTED', uncertaintyReasons: [], nearGraduation: false, remainingCredits: 60, passedByRetake: false, ...patch }); void index; };
  for (let i = 0; i < subjectRow.supportedEligibleCount; i++) make(i, i < subjectRow.nearGraduationCount ? { nearGraduation: true, remainingCredits: 12 + i } : {});
  const reasonList = subjectRow.uncertaintyReasonCounts;
  const reasons = Array.from({ length: subjectRow.uncertainStudentCount }, () => []);
  let cursor = 0;
  for (const { reason, count } of reasonList) for (let k = 0; k < count; k++) { reasons[cursor % reasons.length].push(reason); cursor++; }
  reasons.forEach(list => make(0, { outcome: 'UNCERTAIN', uncertaintyReasons: [...new Set(list)].sort(), remainingCredits: null }));
  if (subjectRow.sections.length > 0 || subjectRow.supportedEligibleCount > 0) {
    for (let i = 0; i < 3; i++) make(i, { outcome: 'PASSED', remainingCredits: 40, passedByRetake: i === 0 });
    make(0, { outcome: 'PREREQUISITE_NOT_MET', remainingCredits: 90 });
    make(0, { outcome: 'NOT_OFFERED', remainingCredits: 90 });
  }
  const count = (kind) => students.filter(student => student.outcome === kind).length;
  const breakdown = { inCurriculum: students.length, alreadyPassed: count('PASSED'), notOfferedInSemesterType: count('NOT_OFFERED'), prerequisiteNotMet: count('PREREQUISITE_NOT_MET'), supported: count('SUPPORTED'), uncertain: count('UNCERTAIN'), retakeResolvedAsPassed: students.filter(student => student.passedByRetake).length };
  return ok({
    forecastRunId: run.forecastRunId, subjectId: subjectRow.subjectId, subjectCode: subjectRow.subjectCode, subjectName: subjectRow.subjectName, catalogueMatchesRun: !state.catalogueChanged, emailsAvailable: !state.emailsUnavailable,
    summary: { inCurriculum: students.length, counted: breakdown.supported, uncertain: breakdown.uncertain, nearGraduation: subjectRow.nearGraduationCount, notCounted: breakdown.alreadyPassed + breakdown.prerequisiteNotMet + breakdown.notOfferedInSemesterType, breakdown, uncertaintyReasonCounts: reasonList },
    students: state.emailsUnavailable ? students.map(student => ({ ...student, email: null })) : students,
  });
}
function addRun(state, importBatchId) {
  const run = makeRun(state, state.nextRun++, importBatchId);
  state.runs.set(run.forecastRunId, run);
  return run;
}
/** The fixture forecast subjects (stored runs and the live forecast use the same ones). */
function makeRun(state, id, importBatchId) {
  const lab = capacity.LAB, lec = capacity.LECTURE;
  const run = {
    forecastRunId: id, importBatchId, dataSource: state.imports.find(item => item.importBatchId === importBatchId)?.source ?? 'CSV', ...scopeOf, versionNumber: id, parentForecastRunId: null, status: 'DRAFT', demandAssumption: 'SUPPORTED_ELIGIBLE_POOL', engineVersion: 'uc20-engine-1.1.0',
    generatedBy: 'user_test', generatedAt, finalizedBy: null, finalizedAt: null, assumptionNote: 'Potential demand is the supported eligible pool; it is not student registration.',
    subjects: [
      subject(101, 'SECJ1013', 'Programming Technique I', 'LAB', 46, 3, [['HISTORY_PARTIAL', 2], ['PREREQUISITE_EVIDENCE_MISSING', 1]], 4, [section(1, 1, 23, lab), section(2, 2, 23, lab)], { subjectCategory: 'Core' }),
      subject(102, 'SECJ1023', 'Programming Technique II', 'LAB', 14, 0, [], 0, [section(3, 1, 14, lab)], { subjectCategory: 'Core' }),
      subject(103, 'SCSJ1013', 'Discrete Structure', 'LECTURE', 71, 5, [['COHORT_STATUS_UNMAPPED', 5]], 12, [section(4, 1, 24, lec), section(5, 2, 24, lec), section(6, 3, 23, lec)], { subjectCategory: 'Core' }),
      subject(104, 'SECD2523', 'Database', null, 30, 0, [], 2, [], { subjectCategory: 'Elective E1', configurationStatus: 'CONFIGURATION_REQUIRED', configurationIssue: 'CLASS_TYPE_MISSING', configurationMessage: 'The subject has no class type.', decisionStatus: 'NONE', forecastCount: 30, qualityStatus: 'SUPPORTED' }),
      { ...subject(105, 'SECJ4118', 'Final Year Project I', null, 0, 0, [], 0, [], { subjectCategory: 'Core' }), excluded: true, exclusionReason: 'Final year project is not offered through the forecast.', configurationStatus: 'EXCLUDED', forecastCount: null, decisionStatus: 'NONE' },
      { ...subject(106, 'SECD3761', 'Seminar Keusahawanan Teknologi Maklumat', null, 0, 0, [], 0, [], { creditHours: 1, subjectCategory: 'University Compulsory' }), semesterTypeExcluded: true, semesterTypeExclusionReason: 'Runs only in Short semesters', configurationStatus: 'EXCLUDED', forecastCount: null, decisionStatus: 'NONE' },
    ],
    audit: [], nextSection: 7,
  };
  // `noClassSubject`: includes a no-weekend-class Project I subject (`hasScheduledClass: false`, S4-P004-028).
  if (state.noClassSubject) run.subjects.push(subject(108, 'SECJ3032', 'Software Engineering Project I', 'LECTURE', 22, 0, [], 6, [section(8, 1, 22, lec)], { subjectCategory: 'Core', hasScheduledClass: false }));
  // `manySubjects`: 21 reviewed filler subjects listed before the real ones, so the subjects table has two pages and the pending subjects sit on page 2.
  if (state.smartExample) run.subjects.push(subject(107, 'SECJ2203', 'Software Engineering', 'LECTURE', 20, 0, [], 0, [], { subjectCategory: 'Elective E1' }));
  if (state.smartExample) for (let i = 0; i < 31; i++) {
    const [code, name, , , subjectCategory, hasScheduledClass] = decisionCatalogue.get(300+i);
    // Keep pending filler subjects below the offer threshold so only three subjects are recommended.
    run.subjects.push(subject(300+i, code, name, 'LECTURE', i < 12 ? 20 : 10, 0, [], 0, [], { subjectCategory, hasScheduledClass }));
  }
  if (state.manySubjects) { run.subjects.unshift(...Array.from({ length: 21 }, (_, i) => subject(200 + i, `FILL${String(1001 + i)}`, `Advanced filler ${String(i + 1).padStart(2, '0')}`, 'LECTURE', 20, 0, [], 0, [section(100 + i, 1, 20, lec, 'APPROVED')]))); run.nextSection = 300; }
  return run;
}
/** Live forecast (S3-P004-032): built from the fixture subjects on every read, never stored. `liveEmpty`: no students in the scope. */
function liveRun(state) { return state.liveTemplate ??= makeRun(state, 0, null); }
const LIVE_KEYS = ['subjectId', 'subjectCode', 'subjectName', 'creditHours', 'classType', 'subjectCategory', 'hasScheduledClass', 'excluded', 'semesterTypeExcluded', 'supportedEligibleCount', 'uncertainStudentCount', 'nearGraduationCount', 'breakdown'];
function liveForecast(state) {
  state.liveReads = (state.liveReads ?? 0) + 1;
  const subjects = state.liveEmpty ? [] : liveRun(state).subjects.filter(row => !(state.liveMissing ?? []).includes(row.subjectId)).map(row => Object.fromEntries(LIVE_KEYS.map(key => [key, row[key]])));
  // `liveTargetShift`: the admin moved the current semester after the page loaded, so the server forecasts another semester.
  return ok({ programmeId: scopeOf.programmeId, learningCentreId: scopeOf.learningCentreId, targetSemesterId: state.liveTargetShift ? 4 : scopeOf.targetSemesterId, calculatedAt: generatedAt, studentsInScope: state.liveEmpty ? 0 : 55, subjects });
}
function liveSubjectStudents(state, subjectId) {
  const row = state.liveEmpty ? null : liveRun(state).subjects.find(item => item.subjectId === subjectId);
  if (!row) return failure(404, 'RUN_SUBJECT_NOT_FOUND', 'The subject is not part of this forecast.');
  // `liveDrift`: a record changed between the page load and opening the dialog, so one more student is counted.
  const reply = subjectStudents(state, { forecastRunId: 0 }, state.liveDrift ? { ...row, supportedEligibleCount: row.supportedEligibleCount + 1 } : row);
  const { forecastRunId, catalogueMatchesRun, ...data } = reply.payload.data; void forecastRunId; void catalogueMatchesRun;
  return ok(data);
}
const revisionOf = (run) => `fr${run.forecastRunId}.${run.status}.${run.audit.length}`;
function view(state, run) {
  for (const s of run.subjects) {
    s.sections.forEach(section => {
      section.flags = [];
      if (section.expectedStudents < section.minimumEnrollment) section.flags.push('BELOW_MINIMUM');
      if (section.expectedStudents < section.breakEvenTarget) section.flags.push('BELOW_OPTIMAL');
      if (section.expectedStudents > section.normalMaximum) section.flags.push('ABOVE_NORMAL_MAXIMUM');
    });
    const statuses = s.sections.map(x => x.reviewStatus);
    s.decisionStatus = !statuses.length ? 'NONE' : statuses.includes('PENDING') ? 'PENDING' : statuses.every(x => x === statuses[0]) ? statuses[0] : 'MIXED';
    s.allocatedStudents = s.sections.reduce((sum, x) => sum + x.expectedStudents, 0);
  }
  const forecast = run.subjects.filter(s => !s.excluded && !s.semesterTypeExcluded), sections = run.subjects.flatMap(s => s.sections);
  const summary = { subjects: run.subjects.length, excludedSubjects: run.subjects.filter(s => s.excluded).length, notOfferedInSemesterTypeSubjects: run.subjects.filter(s => s.semesterTypeExcluded).length, configurationRequiredSubjects: run.subjects.filter(s => s.configurationStatus === 'CONFIGURATION_REQUIRED').length, totalSupportedDemand: forecast.reduce((sum, s) => sum + s.supportedEligibleCount, 0), totalUncertain: forecast.reduce((sum, s) => sum + s.uncertainStudentCount, 0), totalSections: sections.length, pendingSections: sections.filter(x => x.reviewStatus === 'PENDING').length, sectionsBelowMinimum: sections.filter(x => x.flags.includes('BELOW_MINIMUM')).length, sectionsBelowOptimal: sections.filter(x => x.flags.includes('BELOW_OPTIMAL')).length, pendingSubjects: run.subjects.filter(s => s.sections.some(x => x.reviewStatus === 'PENDING')).length, subjectsBelowMinimum: run.subjects.filter(s => s.sections.some(x => x.flags.includes('BELOW_MINIMUM'))).length };
  const { audit, nextSection, ...header } = run; void audit; void nextSection;
  return { ...header, revision: revisionOf(run), summary, newerForecastAvailable: null, auditTruncated: false, audit: [], ruleSnapshot: {}, originalRecommendations: [] };
}
const unquote = (value) => value ? value.trim().replace(/^W\//, '').replace(/^"(.*)"$/, '$1') : null;
const receipt = (run, status = 200) => ok({ resourceId: run.forecastRunId, ...scopeOf, acceptedAt: new Date().toISOString(), revision: revisionOf(run) }, status, { ETag: `"${revisionOf(run)}"` });

function scopeFromQuery(url) {
  const get = (key) => Number(url.searchParams.get(key));
  return { programmeId: get('programmeId'), learningCentreId: get('learningCentreId'), targetSemesterId: get('targetSemesterId') };
}
const inScope = (scope) => assignedScopes.some(pair => pair.programmeId === scope.programmeId && pair.learningCentreId === scope.learningCentreId);
const paginate = (items, url) => {
  const limit = Number(url.searchParams.get('limit') ?? 50), start = Number(url.searchParams.get('cursor') ?? 0);
  const slice = items.slice(start, start + limit);
  return { items: slice, ...(start + limit < items.length ? { nextCursor: String(start + limit) } : {}) };
};

/** `request` = { method, url (URL), headers (lowercase), body (text) }. Returns { status, headers?, payload?, text? } or null for unknown routes. */
export function handle(state, request) {
  const { method, url, headers, body } = request;
  state.requests.push({ path: url.pathname, search: url.search, method });
  if (url.pathname === '/api/me') return ok(fixtureResponse(url, state));
  if (state.failNext && url.pathname.startsWith('/api/coordinator')) { const next = state.failNext; state.failNext = null; return failure(next.status, next.code, next.message, next.details); }
  // Curriculum & Subjects (S3-P004-041): the coordinator's in-scope curricula; DEMO101 is shared with an out-of-scope programme.
  if (url.pathname.startsWith('/api/p001-sprint2/')) {
    const rev = 'b'.repeat(32);
    const snapshot = { revision: rev, data: { curriculumId: 5, programme: 'DEMO — Fictional programme', version: 'V1', totalCredits: 120, links: [], requirements: [{ type: 'ELECTIVE_E1', credits: 6, subjects: null }], subjects: [
      { mappingId: 51, subjectId: 1, code: 'DEMO101', name: 'Fictional shared subject', credits: 3, category: 'CORE', compulsory: true, hasScheduledClass: true, semesterTypes: ['NORMAL'], sharedWith: [{ programmeId: 9, programmeCode: 'OTHER' }], lockedBy: ['OTHER'] },
      { mappingId: 52, subjectId: 2, code: 'DEMO102', name: 'Fictional own subject', credits: 3, category: 'CORE', compulsory: true, hasScheduledClass: true, semesterTypes: ['NORMAL'], sharedWith: [], lockedBy: [] }] } };
    if (url.pathname === '/api/p001-sprint2/curricula' && method === 'GET') return ok({ curricula: state.noAssignments ? [] : [{ curriculumId: 5, programme: 'DEMO — Fictional programme', version: 'V1' }], subjects: [] });
    if (url.pathname === '/api/p001-sprint2/curricula/5' && method === 'GET') return ok(snapshot);
    if (/^\/api\/p001-sprint2\/curricula\/5\/subjects\/\d+$/.test(url.pathname) && method === 'PUT') { (state.curriculumBodies ??= []).push(safeJson(body)); return ok(snapshot); }
    return failure(404, 'NOT_FOUND', 'Not found.');
  }
  const route = url.pathname.replace('/api/coordinator/', '');
  if (!url.pathname.startsWith('/api/coordinator/')) return null;
  if (method !== 'GET') state.bodies.push({ method, path: url.pathname, headers, body: headers['content-type']?.startsWith('multipart') ? '[multipart]' : safeJson(body) });
  if (route === 'forecast-context') {
    // `noAssignments` / `noCurrentSemester` mirror the live DB-backed context (S2-P004-011): no scopes, and no semesters when none is marked current.
    if (state.noAssignments) return ok({ programmes: [], learningCentres: [], targetSemesters: state.noCurrentSemester ? [] : [target], assignedScopes: [], currentSemesterId: state.noCurrentSemester ? null : 1, targetSemesterId: state.noCurrentSemester ? null : 2, curricula: [], subjects: [] });
    if (state.noCurrentSemester) return ok({ programmes, learningCentres, targetSemesters: [], assignedScopes, currentSemesterId: null, targetSemesterId: null, curricula: [], subjects: [] });
    // `noTargetSemester`: a current semester exists but no next Normal semester is configured.
    if (state.noTargetSemester) return ok({ programmes, learningCentres, targetSemesters: [], assignedScopes, currentSemesterId: 1, targetSemesterId: null, curricula: [], subjects: [] });
    return ok({ programmes, learningCentres, targetSemesters: [target], semesters: [{ semesterId: 1, academicYear: '2026/2027', semesterNumber: 1, ...(state.history ? { selectionOpensAt: daysFromNow(-100), selectionClosesAt: daysFromNow(-60) } : {}) }, ...(state.history ? [{ semesterId: 4, academicYear: '2025/2026', semesterNumber: 3, selectionOpensAt: daysFromNow(-260), selectionClosesAt: daysFromNow(-220) }] : []), { ...target, ...selectionWindow(state) }, { semesterId: 3, academicYear: '2026/2027', semesterNumber: 3 }], assignedScopes, currentSemesterId: 1, targetSemesterId: 2, curricula: [], subjects: [] });
  }
  if (route === 'forecast-import-template' && url.searchParams.get('format') === 'coordinator') return { status: 200, headers: { 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': 'attachment; filename="uc20-import-template-coordinator.csv"' }, text: ['courseCode,subjCode,centerName,stuname,stuMetricNo,eMail,SemesterMohon,grade,status', 'SECJH,SECJ1013,KUALA LUMPUR,ALI BIN ABU,SX230001ECJHF04,ali@example.com,2023/2024 1,B+,A', 'SECJH,SECJ1013,KUALA LUMPUR,ALI BIN ABU,SX230001ECJHF04,,,EX,A', ''].join('\n') };
  if (route === 'forecast-import-template') return { status: 200, headers: { 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': 'attachment; filename="uc20-import-template.csv"' }, text: 'external_reference,curriculum_version,cohort_status,history_completeness,subject_code,subject_status,record_semester_id,recognized_credits,is_synthetic,student_name\n' };
  if (route === 'forecast-imports/system-snapshots' && method === 'POST') return systemSnapshot(state, headers, safeJson(body));
  if (route === 'forecast-imports/combined-snapshots' && method === 'POST') return upload(state, headers, body, true);
  if (route === 'forecast-imports' && method === 'POST') return upload(state, headers, body);
  const subset = /^forecast-imports\/([^/]+)\/subset-acceptances$/.exec(route);
  if (subset && method === 'POST') return acceptSubset(state, headers, safeJson(body));
  if (route === 'forecast-imports') {
    const scope = scopeFromQuery(url);
    if (!inScope(scope)) return failure(403, 'SCOPE_NOT_ASSIGNED', 'You are not assigned to this programme and learning centre.');
    return ok(paginate(state.imports.filter(item => item.programmeId === scope.programmeId && item.learningCentreId === scope.learningCentreId), url));
  }
  const importMatch = /^forecast-imports\/(\d+)(\/students)?$/.exec(route);
  if (importMatch) {
    const item = state.imports.find(entry => entry.importBatchId === Number(importMatch[1]));
    if (!item) return failure(404, 'IMPORT_NOT_FOUND', 'The import was not found.');
    if (method === 'DELETE' && !importMatch[2]) { state.imports = state.imports.filter(entry => entry !== item); state.removed = [...(state.removed ?? []), item.importBatchId]; return ok({ importBatchId: item.importBatchId, removed: true }); }
    if (importMatch[2]) return ok(paginate(roster(item), url));
    if (item.source === 'SYSTEM') return ok({ ...item, validationReport: systemReport(item) });
    if (item.source === 'COMBINED') return ok({ ...item, validationReport: combinedReport(item) });
    return ok({ ...item, validationReport: reportOf({ status: 'VALID', acceptedSnapshot: { importBatchId: item.importBatchId, acceptedAt: item.acceptedAt, sourceFingerprint: item.sourceFingerprint } }) });
  }
  const decisionResult = handleDecisions(state, route, method, url, headers, body);
  if (decisionResult) return decisionResult;
  // Coordinator rule advice: GET only; `state.advice` overrides the default answer; hits are counted.
  if (route === 'forecast-live/advice') {
    if (method !== 'GET') return failure(405, 'METHOD_NOT_ALLOWED', 'Use GET.');
    state.adviceHits = (state.adviceHits ?? 0) + 1;
    const advice = state.advice ?? adviceOf(state);
    return ok(url.searchParams.get('includeGroups') === '1' ? { ...advice, groups: groupFixture(state, null, [], advice) } : advice);
  }
  const liveMatch = /^forecast-live(?:\/subjects\/(\d+)\/students)?$/.exec(route);
  if (liveMatch) {
    if (method !== 'GET') return failure(405, 'METHOD_NOT_ALLOWED', 'Use GET.');
    if (!inScope({ programmeId: Number(url.searchParams.get('programmeId')), learningCentreId: Number(url.searchParams.get('learningCentreId')) })) return failure(403, 'SCOPE_NOT_ASSIGNED', 'You are not assigned to this programme and learning centre.');
    return liveMatch[1] ? liveSubjectStudents(state, Number(liveMatch[1])) : liveForecast(state);
  }
  const runMatch = /^forecast-runs(?:\/(\d+)(?:\/subjects\/(\d+)\/students)?)?$/.exec(route);
  if (!runMatch) return null;
  if (!runMatch[1]) return method === 'POST' ? generate(state, safeJson(body)) : null;
  const run = state.runs.get(Number(runMatch[1]));
  if (!run) return failure(404, 'RUN_NOT_FOUND', 'The forecast was not found.');
  if (runMatch[2]) {
    const row = run.subjects.find(item => item.subjectId === Number(runMatch[2]));
    return row ? subjectStudents(state, run, row) : failure(404, 'RUN_SUBJECT_NOT_FOUND', 'The subject is not part of this forecast.');
  }
  return ok(view(state, run), 200, { ETag: `"${revisionOf(run)}"` });
}
/** Fictional curriculum. Use the real rule engine for the advice response. */
export function adviceOf(state) {
  const subjects = liveRun(state).subjects.map(s => ({ ...s }));
  const rules = ['LAB', 'LECTURE'].map((classType, index) => ({
    capacityRuleId: index + 1, classType, isActive: true, minimumEnrollment: 15,
    breakEvenTarget: 20, normalMaximum: 40, exceptionMaximum: 45,
  }));
  if (state.exception) Object.assign(subjects[0], { supportedEligibleCount: 6, nearGraduationCount: 2, uncertainStudentCount: 0 });
  return { ...scopeOf, targetType: 'NORMAL', calculatedAt: generatedAt, ...state.rankAdvice(subjects, rules, 1, 'NORMAL') };
}
function safeJson(text) { try { return text ? JSON.parse(text) : {}; } catch { return {}; } }

const coordinatorExport = { rowsRead: 11204, skippedOtherProgramme: 8120, skippedOtherCentre: 2450, skippedInactive: 31, skippedInactiveStudents: 12, unknownStatusRows: 0, unknownStatusValues: [], skippedInProgress: 212, olderAttemptsDropped: 164, skippedSubjectNotInCurriculum: 187, subjectsNotInCurriculum: [{ code: 'ULRS1022', count: 120 }, { code: 'ULRF2XX2', count: 67 }] };
const coordinatorWarning = { severity: 'WARNING', code: 'COORDINATOR_SUBJECTS_SKIPPED', row: null, field: 'subjCode', message: '187 row(s) were skipped because the subject is not in the curriculum: ULRS1022 (120), ULRF2XX2 (67).', correctiveAction: 'No action needed unless a listed subject should be in the curriculum; those rows were not used.' };
const COMBINED_FINGERPRINT = 'c'.repeat(64);
const combinedCoverage = { csv: { rows: 12, students: 9, rejectedRows: 0 }, students: 59, csvSkippedAlreadyInSystem: ['A100234', 'A100777'], possibleDuplicates: [{ csvReference: 'EXT-0042', systemReferences: ['PORTAL-17'] }] };
const combinedCounts = { studentRows: 64, uniqueStudents: 59, validAttempts: 312, rejectedRows: 0, partialStudents: 0, unknownHistoryStudents: 3 };
const combinedIssues = [
  { severity: 'WARNING', code: 'CSV_STUDENTS_ALREADY_IN_SYSTEM', row: null, field: 'external_reference', message: '2 CSV students were skipped because the student is already in the system (the system record is used): A100234, A100777.', correctiveAction: 'No action needed; the system record is used for these students.' },
  { severity: 'WARNING', code: 'POSSIBLE_DUPLICATE_STUDENT', row: null, field: 'student_name', message: 'CSV student EXT-0042 has the same name as PORTAL-17 in the system but a different reference. Both are included.', correctiveAction: 'Check whether this is the same person as the system student; if so, remove the CSV row and create the snapshot again.' },
];
const combinedReport = (item, extra = {}) => reportOf({ counts: combinedCounts, source: 'COMBINED', coverage, combined: combinedCoverage, issues: combinedIssues, acceptedSnapshot: { importBatchId: item.importBatchId, acceptedAt: item.acceptedAt, sourceFingerprint: item.sourceFingerprint }, ...extra });
function addCombinedImport(state, label) {
  const item = { importBatchId: state.nextImport++, ...scopeOf, sourceDate: '2026-10-30', sourceLabel: label, acceptedAt: generatedAt, sourceFingerprint: COMBINED_FINGERPRINT, source: 'COMBINED', counts: combinedCounts, snapshotStatus: 'ACCEPTED_IMMUTABLE' };
  state.imports.unshift(item);
  return item;
}
function upload(state, headers, body, combined = false) {
  if (state.pendingValidation) state.pendingValidation = null;
  const label = /name="sourceLabel"\r?\n\r?\n([^\r\n]*)/.exec(body)?.[1] ?? 'Upload';
  if (body.includes('REJECTME')) return { status: 422, payload: { error: { code: 'IMPORT_FILE_REJECTED', message: 'The file could not be read. Correct it and upload again.', report: reportOf({ status: 'FILE_REJECTED', counts: { ...counts, uniqueStudents: 0, rejectedRows: 0 }, issues: [{ severity: 'ERROR', code: 'CSV_HEADER_INVALID', row: 1, field: null, message: 'The header row does not match the template.', correctiveAction: 'Download the template and copy your data into it.' }] }) } } };
  if (body.includes('COORDEXPORT')) {
    state.pendingValidation = { label, combined };
    const extra = combined ? { source: 'COMBINED', coverage, combined: { ...combinedCoverage, csv: { rows: 12, students: 9, rejectedRows: 2 } } } : {};
    return { status: 422, headers: { ETag: '"sha256:rev1"' }, payload: { error: { code: 'IMPORT_CORRECTION_REQUIRED', message: 'Correct the rejected rows, or explicitly acknowledge them to accept the remaining valid rows.', report: reportOf({ status: 'CORRECTION_REQUIRED', counts: { ...(combined ? combinedCounts : counts), rejectedRows: 2 }, issues: [...errorIssues, coordinatorWarning], subsetAcknowledgementRequired: true, format: 'COORDINATOR', coordinatorExport, ...extra }) } } };
  }
  if (body.includes('BADROWS')) {
    state.pendingValidation = { label, combined };
    const extra = combined ? { source: 'COMBINED', coverage, combined: { ...combinedCoverage, csv: { rows: 12, students: 9, rejectedRows: 2 } } } : {};
    return { status: 422, headers: { ETag: '"sha256:rev1"' }, payload: { error: { code: 'IMPORT_CORRECTION_REQUIRED', message: 'Correct the rejected rows, or explicitly acknowledge them to accept the remaining valid rows.', report: reportOf({ status: 'CORRECTION_REQUIRED', counts: { ...(combined ? combinedCounts : counts), rejectedRows: 2 }, issues: combined ? [...errorIssues, ...combinedIssues] : errorIssues, subsetAcknowledgementRequired: true, ...extra }) } } };
  }
  if (combined) {
    const existing = state.imports.find(entry => entry.sourceFingerprint === COMBINED_FINGERPRINT);
    const made = existing ?? addCombinedImport(state, label);
    return ok({ ...made, validationReport: combinedReport(made) }, existing ? 200 : 201);
  }
  const item = addImport(state, label);
  return ok({ ...item, validationReport: reportOf({ acceptedSnapshot: { importBatchId: item.importBatchId, acceptedAt: item.acceptedAt, sourceFingerprint: item.sourceFingerprint } }) }, 201);
}
function acceptSubset(state, headers, body) {
  if (!state.pendingValidation) return failure(404, 'IMPORT_NOT_FOUND', 'The import was not found.');
  if (unquote(headers['if-match']) !== 'sha256:rev1' || body.validationRevision !== 'sha256:rev1') return failure(412, 'IMPORT_REVISION_MISMATCH', 'The validation changed or does not match the revision you acknowledged. Review the report again.');
  if (body.acknowledgeRejectedRows !== true) return failure(400, 'INVALID_REQUEST', 'acknowledgeRejectedRows must be true.');
  if (state.pendingValidation.combined) {
    const made = addCombinedImport(state, state.pendingValidation.label);
    state.pendingValidation = null;
    return ok({ ...made, counts: { ...combinedCounts, rejectedRows: 2 }, validationReport: combinedReport(made, { status: 'CORRECTION_REQUIRED' }) }, 201);
  }
  const item = addImport(state, state.pendingValidation.label);
  state.pendingValidation = null;
  return ok({ ...item, counts: { ...counts, rejectedRows: 2 }, validationReport: reportOf({ status: 'CORRECTION_REQUIRED' }) }, 201);
}
function generate(state, body) {
  const existing = [...state.runs.values()].find(run => run.importBatchId === body.importBatchId);
  if (existing) return receipt(existing, 200);
  if (!state.imports.some(item => item.importBatchId === body.importBatchId)) return failure(404, 'IMPORT_NOT_FOUND', 'The import was not found.');
  return receipt(addRun(state, body.importBatchId), 201);
}
const dayMs = 24 * 60 * 60 * 1000;
const daysFromNow = (days) => new Date(Date.now() + days * dayMs).toISOString();

// ---- Offering decisions (simplified flow): mirrors apps/api/src/modules/forecasting/decisions-routes.ts ----
const decisionCatalogue = new Map([
  [101, ['SECJ1013', 'Programming Technique I', 3, 'LAB', 'Core', true]], [102, ['SECJ1023', 'Programming Technique II', 3, 'LAB', 'Core', true]], [103, ['SCSJ1013', 'Discrete Structure', 3, 'LECTURE', 'Core', true]],
  [104, ['SECD2523', 'Database', 3, null, 'Elective E1', true]], [105, ['SECJ4118', 'Final Year Project I', 3, null, 'Core', false]], [106, ['SECD3761', 'Seminar Keusahawanan Teknologi Maklumat', 1, null, 'University Compulsory', true]],
  [107, ['SECJ2203', 'Software Engineering', 3, 'LECTURE', 'Elective E1', true]], [108, ['SECJ3032', 'Software Engineering Project I', 3, 'LECTURE', 'Core', false]],
]);
/** Selection window of the next semester for the fixture phase: planning (not scheduled, or `scheduled` opens in 10 days), open, or closed. */
function selectionWindow(state) {
  const at = (days) => new Date(Date.now() + days * dayMs).toISOString();
  if (state.phase === 'open') return { selectionOpensAt: at(-2), selectionClosesAt: at(10) };
  if (state.phase === 'closed') return { selectionOpensAt: at(-12), selectionClosesAt: at(-2) };
  return { selectionOpensAt: state.scheduled ? at(10) : null, selectionClosesAt: null };
}
function decisionRow(state, subjectId) {
  const stored = state.decisions.get(subjectId), [subjectCode, subjectName, creditHours, classType, subjectCategory, hasScheduledClass = true] = decisionCatalogue.get(subjectId);
  return { subjectId, subjectCode, subjectName, creditHours, classType, subjectCategory, hasScheduledClass, outsideNormalScope: stored.outsideNormalScope, status: stored.status, group: stored.status === 'APPROVED' ? (stored.group ?? null) : null, decidedBy: 'user_test', decidedAt: stored.decidedAt };
}
function countClashes(state, subjectId, targetGroup) {
  if (typeof targetGroup !== 'number' || targetGroup < 1) return 0;
  const picked = state.picks.get(subjectId) ?? [];
  if (!picked.length) return 0;
  const others = [...state.decisions.entries()].filter(([id, row]) => id !== subjectId && row.status === 'APPROVED' && row.group === targetGroup).map(([id]) => id);
  if (!others.length) return 0;
  return picked.filter(student => others.some(otherId => (state.picks.get(otherId) ?? []).some(p => p.studentId === student.studentId))).length;
}
function decideSubject(state, subjectId, status, group = null, importBatchId = 1, byAdmin = false) {
  const existing = state.decisions.get(subjectId);
  const before = existing?.status ?? 'PENDING';
  const beforeGroup = before === 'APPROVED' ? (existing?.group ?? null) : null;
  const afterGroup = status === 'APPROVED' ? (group ?? null) : null;
  if (before === status && beforeGroup === afterGroup) return { before, after: status, beforeGroup, afterGroup, affectedPicks: 0, clashingStudents: 0 };
  let affectedPicks = 0;
  if (before === 'APPROVED' && status !== 'APPROVED') { affectedPicks = (state.picks.get(subjectId) ?? []).length; state.picks.delete(subjectId); }
  const stamp = new Date(Date.parse(generatedAt) + state.nextDecisionAudit * 60000).toISOString();
  if (status === 'PENDING') state.decisions.delete(subjectId); else state.decisions.set(subjectId, { status, group: afterGroup, decidedAt: stamp });
  const clashingStudents = status === 'APPROVED' ? countClashes(state, subjectId, afterGroup) : 0;
  const [subjectCode, subjectName] = decisionCatalogue.get(subjectId);
  state.decisionAudit.unshift({
    auditId: state.nextDecisionAudit++, scope: scopeOf, subjectId, subjectCode, subjectName,
    beforeStatus: before, afterStatus: status, beforeGroup, afterGroup,
    importBatchId, affectedPicks, recordedBy: 'user_test', ...(byAdmin ? { recordedByAdmin: true } : {}), recordedAt: stamp,
  });
  return { before, after: status, beforeGroup, afterGroup, affectedPicks, clashingStudents };
}
// Student Picks (S4-P004-015): 12 fictional students; three have no picks and DEMO Chen Lia is over the (lowered) limits.
const pickRoster = [
  ['Alya Rahim', [101, 107]], ['Ben Osei', []], ['Chen Lia', [101, 102, 103, 104, 105, 107]], ['Devi Nair', [103, 104]], ['Ethan Vale', [101]],
  ['Farah Idris', []], ['Gabriel Tan', [102, 107]], ['Hana Sato', [104, 105, 106]], ['Imran Yusof', [101, 103]], ['Jia Wen Lo', [107]], ['Kofi Mensah', []], ['Lina Park', [105, 106]],
].map(([studentName, picks], index) => ({ studentId: 41 + index, studentName: 'DEMO ' + studentName, matricNo: 'DEMO' + String(index + 1).padStart(4, '0'), email: `demo${index + 1}@student.example`, picks }));
function studentPicks(state) {
  const roster = state.pickRoster ?? pickRoster;
  const groupFor = (id) => {
    const row = state.decisions.get(id);
    if (!row || row.status !== 'APPROVED') return undefined;
    return row.group ?? null;
  };
  return {
    scope: scopeOf, semester: { ...target, ...selectionWindow(state) }, phase: state.phase.toUpperCase(), asOf: generatedAt,
    limits: state.noLimits ? null : { maxSubjects: 5, maxCredits: 15 }, emailsAvailable: !state.emailsUnavailable,
    students: roster.map(student => ({ studentId: student.studentId, studentName: student.studentName, matricNo: student.matricNo, email: state.emailsUnavailable ? null : student.email,
      picks: student.picks.map(id => {
        const [subjectCode, subjectName, creditHours] = decisionCatalogue.get(id);
        const group = groupFor(id);
        return { subjectId: id, subjectCode, subjectName, creditHours, ...(group !== undefined ? { group } : {}) };
      }) })),
  };
}
function groupFixture(state, selected, pins, advice) {
  const rows = liveRun(state).subjects.filter(s => !s.excluded && !s.semesterTypeExcluded && s.hasScheduledClass !== false).map(s => {
    const d = state.decisions.get(s.subjectId);
    return { ...s, isCore: s.subjectCategory === 'Core', status: d?.status ?? 'PENDING', effectiveGroup: d?.group ?? null };
  });
  const choices = rows.filter(r => !r.effectiveGroup && r.status !== 'REMOVED' && r.hasScheduledClass !== false)
    .map(r => ({ ...r, decision: advice.subjects.find(s => s.subjectId === r.subjectId)?.decision ?? 'DO_NOT_OFFER', eligible: r.supportedEligibleCount }));
  const allowed = choices.filter(c => c.decision !== 'DO_NOT_OFFER');
  const subjectIds = selected ?? allowed.filter(c => c.decision === 'OFFER').map(c => c.subjectId);
  return { rows, choices: allowed, maxGroups: 3, hasOverlapData: true, revision: 'preview', locked: rows
    .filter(r => typeof r.effectiveGroup === 'number' || (r.status === 'APPROVED' && !r.effectiveGroup && !allowed.some(c => c.subjectId === r.subjectId)))
    .map(r => ({ subjectCode: r.subjectCode, reason: r.effectiveGroup ? 'Group ' + r.effectiveGroup : 'Manual review' })),
    changes: subjectIds.map((id, i) => ({ subjectId: id, group: pins.find(p => p.subjectId === id)?.group ?? i % 3 + 1,
      expectedStatus: state.decisions.get(id)?.status ?? 'PENDING', extraOverlap: 0, singleReason: true, explanation: pins.some(p => p.subjectId === id) ? 'You pinned this group.' : '12 students are eligible for both subjects. This group keeps them apart.' })) };
}
function handleDecisions(state, route, method, url, headers, text) {
  if (route.startsWith('offering-decisions/group-')) {
    state.groupHits = (state.groupHits ?? 0) + 1;
    const { subjectIds, pins, changes } = safeJson(text);
    if (route.endsWith('apply')) {
      if (state.smartStale) { state.smartStale = false; state.smartRefreshError = true; return failure(409, 'DECISION_STALE', 'Refresh preview'); }
      for (const c of changes) decideSubject(state, c.subjectId, 'APPROVED', c.group);
      return ok({ applied: changes.length });
    }
    if (state.smartRefreshError) { state.smartRefreshError = false; return failure(503, 'UNAVAILABLE', 'Try again'); }
    return ok(groupFixture(state, subjectIds, pins, adviceOf(state)));
  }
  const match = /^offering-decisions(?:\/(audit|students|requests)|\/(\d+)\/(pickers|requests|request-eligibility|request-reply|move-impact))?$/.exec(route);
  if (!match) return null;
  const phase = state.phase.toUpperCase();
  // Subject requests (S4-P004-004): `subjectRequests` maps a subject to its requests; `requestReplies` holds declines.
  const requestsOf = (id) => (state.subjectRequests?.get(id) ?? []);
  state.requestReplies ??= new Map();
  if (match[3] === 'request-eligibility') {
    const scope = scopeFromQuery(url), subjectId = Number(match[2]);
    if (!inScope(scope)) return failure(403, 'SCOPE_NOT_ASSIGNED', 'No access.');
    const source = liveSubjectStudents(state, subjectId);
    if (source.status !== 200) return source;
    const references = new Set(requestsOf(subjectId).map(request => 'PORTAL-' + request.studentId));
    const students = source.payload.data.students.filter(row => references.has(row.externalReference))
      .map(({ externalReference, outcome, nearGraduation, remainingCredits }) => ({ externalReference, outcome, nearGraduation, remainingCredits }));
    return ok({ scope, subjectId, students });
  }
  if (match[3] === 'move-impact') {
    if (method !== 'GET') return failure(405, 'METHOD_NOT_ALLOWED', 'This method is not allowed.');
    const scope = scopeFromQuery(url);
    if (!inScope(scope)) return failure(403, 'SCOPE_NOT_ASSIGNED', 'You are not assigned to this programme and learning centre.');
    const subjectId = Number(match[2]);
    const rawGroup = url.searchParams.get('group');
    const group = rawGroup === 'NONE' ? 'NONE' : Number(rawGroup);
    const [subjectCode, , , , , scheduled = true] = decisionCatalogue.get(subjectId);
    if (scheduled === (group === 'NONE')) return failure(400, 'INVALID_REQUEST', 'Invalid group for this subject.');
    const pickedCount = (state.picks.get(subjectId) ?? []).length;
    return ok({ scope, subjectId, subjectCode, group, pickedCount, clashingStudents: countClashes(state, subjectId, group) });
  }
  if (match[3] === 'request-reply') {
    if (method !== 'PUT' && method !== 'DELETE') return failure(405, 'METHOD_NOT_ALLOWED', 'This method is not allowed.');
    const subjectId = Number(match[2]);
    const body = method === 'PUT' ? safeJson(text) : {};
    const scope = method === 'PUT' ? body.scope ?? {} : scopeFromQuery(url);
    if (!inScope(scope)) return failure(403, 'SCOPE_NOT_ASSIGNED', 'You are not assigned to this programme and learning centre.');
    if (phase === 'CLOSED') return failure(409, 'SELECTION_CLOSED', 'Selection for this semester has closed; decisions are locked.');
    if (method === 'PUT' && state.decisions.get(subjectId)?.status === 'APPROVED') return failure(409, 'REQUEST_SUBJECT_APPROVED', 'This subject is approved, so its requests are already accepted.');
    if (method === 'DELETE') state.requestReplies.delete(subjectId);
    else state.requestReplies.set(subjectId, { remark: String(body.remark).trim(), repliedBy: 'user_test', repliedAt: generatedAt });
    return ok({ subjectId, reply: state.requestReplies.get(subjectId) ?? null });
  }
  if (match[3] === 'requests') {
    if (method !== 'GET') return failure(405, 'METHOD_NOT_ALLOWED', 'This method is not allowed.');
    if (!inScope(scopeFromQuery(url))) return failure(403, 'SCOPE_NOT_ASSIGNED', 'You are not assigned to this programme and learning centre.');
    const subjectId = Number(match[2]); const [subjectCode, subjectName] = decisionCatalogue.get(subjectId);
    const rank = { GRADUATION: 0, REPEATING: 1 };
    const requests = [...requestsOf(subjectId)].sort((a, b) => (rank[a.reason] ?? 2) - (rank[b.reason] ?? 2) || a.createdAt.localeCompare(b.createdAt));
    return ok({ scope: scopeOf, subjectId, subjectCode, subjectName, requests, reply: state.requestReplies.get(subjectId) ?? null });
  }
  if (method === 'GET') {
    const scope = scopeFromQuery(url);
    if (!inScope(scope)) return failure(403, 'SCOPE_NOT_ASSIGNED', 'You are not assigned to this programme and learning centre.');
    if (match[1] === 'requests') {
      const subjects = [...(state.subjectRequests ?? new Map())].flatMap(([subjectId, requests]) => {
        const [subjectCode, subjectName, creditHours, , , scheduled = true] = decisionCatalogue.get(subjectId);
        if (!requests.length || !scheduled) return [];
        return [{ subjectId, subjectCode, subjectName, creditHours, requests,
          decision: state.decisions.get(subjectId)?.status ?? 'PENDING', reply: state.requestReplies.get(subjectId) ?? null }];
      });
      return ok({ scope, semester: { ...target, ...selectionWindow(state) }, phase, asOf: new Date().toISOString(),
        editable: scope.targetSemesterId === 2 && phase !== 'CLOSED', subjects });
    }
    if (match[1] === 'students') return ok(studentPicks(state));
    if (state.history && scope.targetSemesterId !== 2) return historyDecisions(state, scope, match[2] ? Number(match[2]) : null, match[1] === 'audit');
    if (match[1]) return ok(paginate(state.decisionAudit, url));
    if (match[2]) {
      const subjectId = Number(match[2]);
      if (!state.decisions.has(subjectId)) return failure(404, 'OFFERING_DECISION_NOT_FOUND', 'This subject has no decision in the scope.');
      const stored = state.decisions.get(subjectId);
      const group = stored?.status === 'APPROVED' ? (stored.group ?? null) : null;
      const sameGroupOtherIds = typeof group === 'number' && group >= 1
        ? [...state.decisions.entries()].filter(([id, d]) => id !== subjectId && d.status === 'APPROVED' && d.group === group).map(([id]) => id)
        : [];
      const pickers = (state.picks.get(subjectId) ?? []).map(item => ({
        studentId: item.studentId, studentName: item.studentName, matricNo: item.matricNo, email: state.emailsUnavailable ? null : item.email,
        clash: item.clash ?? sameGroupOtherIds.some(otherId => (state.picks.get(otherId) ?? []).some(p => p.studentId === item.studentId)),
      }));
      const row = decisionRow(state, subjectId);
      return ok({ scope: scopeOf, subjectId, subjectCode: row.subjectCode, subjectName: row.subjectName, pickCount: pickers.length, emailsAvailable: !state.emailsUnavailable, pickers });
    }
    const decisions = [...state.decisions.keys()].map(id => decisionRow(state, id)).sort((a, b) => a.subjectCode.localeCompare(b.subjectCode));
    return ok({
      scope: scopeOf, semester: { ...target, ...selectionWindow(state) }, phase, asOf: new Date().toISOString(), editable: scope.targetSemesterId === 2 && phase !== 'CLOSED', decisions,
      pickCounts: [...state.picks.entries()].filter(([id, list]) => state.decisions.get(id)?.status === 'APPROVED' && list.length > 0).map(([subjectId, list]) => ({ subjectId, pickCount: list.length })),
      requestCounts: [...(state.subjectRequests ?? new Map()).entries()].filter(([, list]) => list.length > 0).map(([subjectId, list]) => {
        const [subjectCode, subjectName, creditHours, classType, subjectCategory, hasScheduledClass = true] = decisionCatalogue.get(subjectId);
        return { subjectId, subjectCode, subjectName, creditHours, classType, subjectCategory, hasScheduledClass, requestCount: list.length };
      }),
    });
  }
  if (method !== 'POST' || match[1] || match[2]) return failure(405, 'METHOD_NOT_ALLOWED', 'This method is not allowed.');
  if (!headers['idempotency-key']) return failure(400, 'INVALID_REQUEST', 'Idempotency-Key is required by this fixture.');
  const body = safeJson(text);
  if (!inScope(body.scope ?? {})) return failure(403, 'SCOPE_NOT_ASSIGNED', 'You are not assigned to this programme and learning centre.');
  if (body.scope.targetSemesterId !== 2) return failure(409, 'SEMESTER_READ_ONLY', 'Only the next semester can be planned.');
  if (phase === 'CLOSED') return failure(409, 'SELECTION_CLOSED', 'Selection for this semester has closed; decisions are locked.');
  if (!decisionCatalogue.has(body.subjectId)) return failure(422, 'DECISION_SUBJECT_NOT_FOUND', 'The subject is not in the programme catalogue.');
  if (body.subjectId === 105 && body.status === 'APPROVED') return failure(422, 'SUBJECT_EXCLUDED', 'Subjects excluded from the offering forecast cannot be approved.');
  const [, , , , , subjectHasClass = true] = decisionCatalogue.get(body.subjectId);
  if (body.status === 'APPROVED' && subjectHasClass === (body.group === 'NONE')) return failure(400, 'INVALID_REQUEST', 'Invalid group for this subject.');
  if (state.staleDecision) { state.staleDecision = false; decideSubject(state, body.subjectId, state.decisions.has(body.subjectId) ? 'PENDING' : 'REMOVED', null); }
  const existing = state.decisions.get(body.subjectId);
  const current = existing?.status ?? 'PENDING';
  const currentGroup = current === 'APPROVED' ? (existing?.group ?? null) : null;
  const targetGroup = body.status === 'APPROVED' ? (body.group ?? null) : null;
  const expectedGroup = body.expectedStatus === 'APPROVED' ? (body.expectedGroup ?? null) : null;
  if (body.status === body.expectedStatus && targetGroup === expectedGroup) {
    return ok({ subjectId: body.subjectId, beforeStatus: current, afterStatus: current, beforeGroup: currentGroup, afterGroup: currentGroup, affectedPicks: 0, clashingStudents: 0, phase });
  }
  if (current !== body.expectedStatus || currentGroup !== expectedGroup) return failure(409, 'DECISION_STALE', 'This subject was changed by someone else. Reload to see the current decision.');
  // View as Coordinator (S3-P004-033): the API marks a decision recorded by a System Admin.
  const result = decideSubject(state, body.subjectId, body.status, targetGroup, body.importBatchId ?? null, Boolean(headers['x-view-as']));
  return ok({ subjectId: body.subjectId, beforeStatus: result.before, afterStatus: result.after, beforeGroup: result.beforeGroup, afterGroup: result.afterGroup, affectedPicks: result.affectedPicks, clashingStudents: result.clashingStudents, phase });
}

// ---- Offering History (past semesters, read only): `history: true` closes semesters 1 and 4. Decisions are fictional and differ per scope; semester 4 has none. ----
const historyData = {
  '5|1|1': {
    decisions: [[107, 'APPROVED', 'NONE'], [101, 'APPROVED', 1], [102, 'REMOVED', null]],
    picks: { 101: [31, 32, 33] },
    audit: [
      { auditId: 502, scope: { programmeId: 5, learningCentreId: 1, targetSemesterId: 1 }, subjectId: 101, subjectCode: 'SECJ1013', subjectName: 'Programming Technique I', beforeStatus: 'APPROVED', afterStatus: 'APPROVED', beforeGroup: 2, afterGroup: 1, importBatchId: null, affectedPicks: 0, recordedBy: 'user_test', recordedAt: generatedAt },
      { auditId: 501, scope: { programmeId: 5, learningCentreId: 1, targetSemesterId: 1 }, subjectId: 101, subjectCode: 'SECJ1013', subjectName: 'Programming Technique I', beforeStatus: 'PENDING', afterStatus: 'APPROVED', beforeGroup: null, afterGroup: 2, importBatchId: null, affectedPicks: 0, recordedBy: 'user_test', recordedAt: generatedAt },
    ],
  },
  '5|2|1': { decisions: [[103, 'APPROVED', 1]], picks: { 103: [31] }, audit: [] },
};
const historyStudents = [
  { studentId: 31, studentName: 'Aisyah binti Ahmad', matricNo: 'A22EC0051', email: 'aisyah@graduate.utm.my' },
  { studentId: 32, studentName: 'Bakri bin Hassan', matricNo: 'A22EC0052', email: 'bakri@graduate.utm.my' },
  { studentId: 33, studentName: 'Chong Wei', matricNo: 'A22EC0053', email: 'chong@graduate.utm.my' },
];
function historyDecisions(state, scope, pickersFor, isAudit = false) {
  const entry = historyData[[scope.programmeId, scope.learningCentreId, scope.targetSemesterId].join('|')] ?? { decisions: [], picks: {}, audit: [] };
  if (isAudit) return ok({ items: entry.audit ?? [] });
  const row = ([subjectId, status, group]) => { const [subjectCode, subjectName, creditHours, classType, subjectCategory, hasScheduledClass = true] = decisionCatalogue.get(subjectId); return { subjectId, subjectCode, subjectName, creditHours, classType, subjectCategory, hasScheduledClass, status, group: status === 'APPROVED' ? (group ?? null) : null, decidedBy: 'user_test', decidedAt: generatedAt }; };
  if (pickersFor !== null) {
    const found = entry.decisions.find(([id]) => id === pickersFor);
    if (!found) return failure(404, 'OFFERING_DECISION_NOT_FOUND', 'This subject has no decision in the scope.');
    const pickers = (entry.picks[pickersFor] ?? []).map(id => historyStudents.find(item => item.studentId === id));
    return ok({ scope, subjectId: pickersFor, subjectCode: row(found).subjectCode, subjectName: row(found).subjectName, pickCount: pickers.length, emailsAvailable: true, pickers });
  }
  const semester = [{ semesterId: 1, academicYear: '2026/2027', semesterNumber: 1, maxSubjects: 3, maxCredits: 10, selectionOpensAt: daysFromNow(-100), selectionClosesAt: daysFromNow(-60) }, { semesterId: 4, academicYear: '2025/2026', semesterNumber: 3, maxSubjects: 3, maxCredits: 6, selectionOpensAt: daysFromNow(-260), selectionClosesAt: daysFromNow(-220) }].find(item => item.semesterId === scope.targetSemesterId);
  return ok({ scope, semester, phase: 'CLOSED', asOf: new Date().toISOString(), editable: false, decisions: entry.decisions.map(row), pickCounts: Object.entries(entry.picks).map(([subjectId, list]) => ({ subjectId: Number(subjectId), pickCount: list.length })), requestCounts: [] });
}
