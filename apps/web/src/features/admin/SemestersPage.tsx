import { malaysiaToday, semesterDateProblems, semesterPastProblems, semesterWarnings } from '../../../../../packages/shared/src/admin/semester-rules';
import { useState } from 'react';
import type { AcademicSetupClient } from './academic-client';
import { ReasonDialog } from './AdminUserManagement';
import * as C from '../../../../../packages/shared/src/admin/academic-setup';
import { nextSemesterAfter } from '../../../../../packages/shared/src/offerings/confirmed-offerings';
import { SetupSearch, searchMatch, checked, formatDate, formatDateTime, localToIso, SetupCard, SetupForm, SetupTable, toLocalInput, useSetupRead, type Field, type Values } from './academic-ui';
import { AdminApiError } from './client';

const stamp = (iso: string | null) => iso ? formatDateTime(iso) : null;
const typeLabels: Record<string, string> = { NORMAL: 'Regular', SHORT: 'Short' };
const dates = (s: Pick<C.AcademicSemester, 'startDate' | 'endDate'>) => !s.startDate && !s.endDate ? 'Not set' : (s.startDate ? formatDate(s.startDate) : 'No start date') + ' to ' + (s.endDate ? formatDate(s.endDate) : 'no end date');
const selection = (s: Pick<C.AcademicSemester, 'selectionOpensAt' | 'selectionClosesAt'>) => s.selectionOpensAt ? stamp(s.selectionOpensAt) + ' to ' + (stamp(s.selectionClosesAt) ?? 'no closing time') : 'Not scheduled';
const label = (s: Pick<C.AcademicSemester, 'academicYear' | 'semesterNo'>) => s.academicYear + ' · Semester ' + s.semesterNo;
/** The form values as semester fields (shared by save and the live warnings). */
function semesterFromValues(v: Values) {
  return { academicYear: v.academicYear ?? '', semesterNo: Number(v.semesterNo) as 1 | 2 | 3, semesterType: (v.semesterNo === '3' ? 'SHORT' : 'NORMAL') as C.SemesterType,
    maxSubjects: Number(v.maxSubjects), maxCredits: Number(v.maxCredits), startDate: v.startDate || null, endDate: v.endDate || null,
    selectionOpensAt: localToIso(v.selectionOpensAt ?? ''), selectionClosesAt: localToIso(v.selectionClosesAt ?? '') };
}
/** Unusual length or limits (S3-P004-051): shown while typing; saving is still allowed. */
function SemesterWarningList({ values }: { values: Values }) {
  if (!values.semesterNo) return null;
  const warnings = semesterWarnings(semesterFromValues(values));
  return warnings.length ? <div role="note" className="admin-notice">{warnings.map(w => <p key={w}>{w}</p>)}<p>You can still save.</p></div> : null;
}

export function SemestersPage({ client }: { client: AcademicSetupClient }) {
  const state = useSetupRead(async signal => ({ semesters: await client.semesters(signal), current: await client.currentSemester(signal) }));
  const [edit, setEdit] = useState<C.AcademicSemester | 'new' | null>(null), [current, setCurrent] = useState<C.AcademicSemester | null>(null), [success, setSuccess] = useState(''), [query, setQuery] = useState('');
  const done = () => { setEdit(null); setCurrent(null); setSuccess('Semester configuration saved.'); state.refresh(); };
  const next = state.data?.current ? nextSemesterAfter(String(state.data.current.semesterId), state.data.semesters.map(s => ({ ...s, semesterId: String(s.semesterId) }))) : null;
  const initial: Values = edit === null || edit === 'new' ? {} : Object.fromEntries(Object.entries(edit).map(([k, v]) => [k, v === null ? '' : k === 'selectionOpensAt' || k === 'selectionClosesAt' ? toLocalInput(String(v)) : String(v)]));
  const baseFields: Field[] = [{ key: 'academicYear', label: 'Academic year (YYYY/YYYY)', maxLength: 9 }, { key: 'semesterNo', label: 'Semester number', options: [1, 2, 3].map(n => ({ value: String(n), label: String(n) })) }, { key: 'maxSubjects', label: 'Maximum subjects', type: 'number' }, { key: 'maxCredits', label: 'Maximum credits', type: 'number' }, { key: 'startDate', label: 'Start date', type: 'date', optional: true }, { key: 'endDate', label: 'End date', type: 'date', optional: true }, { key: 'selectionOpensAt', label: 'Selection opens', type: 'datetime-local', optional: true }, { key: 'selectionClosesAt', label: 'Selection closes', type: 'datetime-local', optional: true }];
  // Pickers start at today; a saved earlier date stays selectable so an unchanged semester still saves.
  const today = malaysiaToday(new Date());
  const fields = baseFields.map(f => f.type === 'date' || f.type === 'datetime-local' ? { ...f, min: [f.type === 'date' ? today : today + 'T00:00', initial[f.key]].filter(Boolean).sort()[0] } : f);
  const shownSemesters = (state.data?.semesters ?? []).filter(row => searchMatch(query, label(row), row.academicYear, row.semesterType, typeLabels[row.semesterType]));
  return <SetupCard title="Semesters" description="Set the current semester, subject and credit limits, dates and the selection window." {...state} success={success} action={<button className="admin-primary admin-semesters-add" disabled={!state.data} onClick={() => setEdit('new')}><svg aria-hidden="true" viewBox="0 0 20 20"><path d="M10 3v14M3 10h14" /></svg><span>Add semester</span></button>}>
    <div className="admin-semesters">
    <div className="admin-semesters-overview" aria-label="Current and next semesters">
      <div className="admin-semesters-summary"><div role="group" aria-label="Current semester"><span className="admin-semesters-kicker">Current semester</span><strong>{state.data?.current ? label(state.data.current) : 'Not configured'}</strong></div><div role="group" aria-label="Next semester"><span className="admin-semesters-kicker">Next semester</span><strong>{next ? label(next) : 'Not configured'}</strong></div></div>
      {next && <button className="admin-semesters-advance" onClick={() => setCurrent(state.data!.semesters.find(s => String(s.semesterId) === next.semesterId)!)}>Advance to next semester</button>}
    </div>
    {!state.data?.semesters.length ? <p>No semesters configured.</p> : <><SetupSearch value={query} onChange={setQuery} shown={shownSemesters.length} total={state.data.semesters.length} one="semester" many="semesters"/><SetupTable numbered count={{ total: state.data.semesters.length, one: 'semester', many: 'semesters' }} label="Academic semesters" headings={['Semester', 'Type', 'Limits', 'Dates', 'Selection', 'Current', 'Actions']}>{shownSemesters.map(row => <tr key={row.semesterId} className={row.isCurrent ? 'admin-semester-current-row' : undefined}><td>{label(row)}</td><td>{typeLabels[row.semesterType] ?? row.semesterType}</td><td>{row.maxSubjects} subjects / {row.maxCredits} credits</td><td>{dates(row)}</td><td>{selection(row)}</td><td>{row.isCurrent ? <span className="admin-semester-current-badge">Current</span> : '—'}</td><td><div className="admin-semester-actions"><button aria-label={'Edit ' + label(row)} onClick={() => setEdit(row)}>Edit</button>{!row.isCurrent && <button aria-label={'Set current ' + label(row)} onClick={() => setCurrent(row)}>Set current</button>}</div></td></tr>)}</SetupTable></>}
    </div>
    {edit && <SetupForm title={edit === 'new' ? 'Add semester' : 'Edit semester'} fields={fields} initial={initial} onClose={() => setEdit(null)} onSave={async (v, reason) => {
      const input = checked(C.validateCreateSemesterRequest({ ...semesterFromValues(v), reason }));
      // Date rules block saving (S3-P004-051); the server checks them again.
      const candidate = { ...input, ...(edit === 'new' ? {} : { semesterId: edit.semesterId }) };
      const problems = [...semesterDateProblems(candidate, state.data?.semesters ?? []), ...semesterPastProblems(candidate, edit === 'new' ? undefined : edit, new Date())];
      if (problems.length) throw new AdminApiError(400, 'INVALID_REQUEST', problems.join(' '));
      if (edit === 'new') await client.createSemester(input); else await client.updateSemester(edit.semesterId, input); done();
    }}>{v => <><SemesterWarningList values={v}/><p>Semesters 1 and 2 are regular semesters; semester 3 is a short semester.</p><p>Students can pick from the opening time until the closing time. Coordinator decisions lock at the closing time.</p></>}</SetupForm>}
    {current && <ReasonDialog title="Set current semester" description={<>Set {label(current)} as the system current semester. Offerings will target the next configured semester after it.</>} confirmLabel="Set current" onCancel={() => setCurrent(null)} onSubmit={async reason => { await client.setCurrentSemester({ semesterId: current.semesterId, reason }); done(); }}/>} 
  </SetupCard>;
}
