// Local CPU profile. No database, network or student files. Run with node tools/coordinator/profile-forecast.mjs.
import { build } from 'esbuild';
import assert from 'node:assert/strict';
import { performance } from 'node:perf_hooks';

const bundle = await build({ stdin: { contents: `
  export {engineStudentsOf, liveSubjectsOf} from './apps/api/src/modules/forecasting/live-input';
  export {buildSystemSnapshot} from './apps/api/src/modules/forecasting/system-snapshot';
  export {subjectStudentOutcomes} from './packages/shared/src/forecasting/engine';
  export {rank} from './packages/shared/src/forecasting/rule-advice/engine';
  export {groupEvidence} from './packages/shared/src/forecasting/group-evidence';
  export {assignGroups, sharedEligibility} from './packages/shared/src/forecasting/smart-groups';
`, resolveDir: process.cwd(), loader: 'ts' }, bundle: true, write: false, platform: 'node', format: 'esm' });
const { engineStudentsOf, liveSubjectsOf, buildSystemSnapshot, subjectStudentOutcomes, rank, groupEvidence, assignGroups, sharedEligibility } =
  await import('data:text/javascript;base64,' + Buffer.from(bundle.outputFiles[0].contents).toString('base64'));

const scope = { programmeId: 5, learningCentreId: 1, targetSemesterId: 2 };
const target = { semesterId: 2, semesterType: 'NORMAL', maxSubjects: 3, maxCredits: 12, academicYear: '2026/2027', semesterNumber: 2 };
const limits = [{ semesterId: 2, academicYear: target.academicYear, semesterNo: 2, maxSubjects: 3, maxCredits: 12 }];
const capacityRules = [{ capacityRuleId: 1, classType: 'LECTURE', minimumEnrollment: 15, breakEvenTarget: 25, normalMaximum: 35, exceptionMaximum: null, isActive: true }];
const subjects = Array.from({ length: 36 }, (_, i) => ({
  curriculumSubjectId: i + 1, subjectId: i + 1, curriculumId: 1, subjectCode: 'DEMO' + (101 + i),
  subjectName: 'Example ' + i, creditHours: 3, classType: 'LECTURE', subjectCategory: 'Core', isCompulsory: true,
  includeInOfferingForecast: true, exclusionReason: null, hasScheduledClass: true,
  prerequisiteLinks: i >= 12 && i % 3 === 0 ? [{ requiredCurriculumSubjectId: i - 11, requirementType: 'MANDATORY' }] : [],
  conditionalPrerequisites: { status: 'UNAVAILABLE', reason: 'fixture' },
}));
const curricula = [{ curriculumId: 1, curriculumVersion: 'fixture', subjects, subjectSemesterRules: [], requirements: [], totalCreditsRequired: 108 }];
const ids = new Set(subjects.map(s => s.subjectId));
const draft = subjects.map(s => ({ id: s.subjectId, code: s.subjectCode, demand: 20, core: true, incomplete: false }));

// Use batches to handle coarse CPU timer resolution. Medians exclude the warmup and the cost of compiling TypeScript.
async function measure(run) {
  await run(); await run();
  const results = [];
  for (let trial = 0; trial < 5; trial++) {
    const start = performance.now(), initial = process.cpuUsage();
    let n = 0;
    do { await run(); n++; } while (performance.now() - start < 90);
    const elapsed = process.cpuUsage(initial);
    results.push((elapsed.user + elapsed.system) / (n * 1000));
  }
  return Number(results.sort((a, b) => a - b)[2].toFixed(2));
}

for (const count of [100, 300]) {
  const students = Array.from({ length: count }, (_, i) => ({ studentId: i + 1, eligible: true, curriculumId: 1, studentName: null }));
  const records = students.flatMap(({ studentId }) => Array.from({ length: 4 + studentId % 31 }, (_, i) => ({
    studentId, subjectId: (i + studentId * 7) % subjects.length + 1, status: 'COMPLETED', recognizedCredits: 3, semesterId: null,
  })));
  const assemble = async () => engineStudentsOf(await buildSystemSnapshot({ students, records, otherProgrammeStudents: 0 },
    { programmeId: 5, curricula }, 1, async keys => new Map(keys.map(id => [id, 1])), { fingerprint: false }));
  const input = { scope, target, capacityRules, curricula, snapshot: { students: await assemble(), rejectedRowsByStudent: {} } };
  assert.equal(input.snapshot.students.length, count);
  const forecast = liveSubjectsOf(input);
  assert.equal(forecast.length, subjects.length);
  const evidence = () => groupEvidence(input, ids, target, new Map(), limits);
  const example = evidence();
  const steps = {
    assemble, forecast: () => liveSubjectsOf(input), subjectDetail: () => subjectStudentOutcomes(input, 25),
    rank: () => rank(forecast, capacityRules, 1, 'NORMAL', curricula),
    eligibilityOnly: () => sharedEligibility(input, ids, 3, 12), groupEvidence: evidence,
    assignGroups: () => assignGroups(draft, example.eligible, 3, example),
  };
  const timings = {};
  for (const [name, run] of Object.entries(steps)) timings[name] = await measure(run);
  console.log(JSON.stringify({ students: count, records: records.length, subjects: ids.size, medianProcessCpuMs: timings }));
}
