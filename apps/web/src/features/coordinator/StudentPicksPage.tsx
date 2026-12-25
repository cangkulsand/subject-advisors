import { Fragment, useState, type ReactNode } from 'react';
import type { ForecastContext } from '../../../../../packages/shared/src/forecasting/contracts';
import { hasGroupClash, overLimit, pickTotals, type StudentPicksList, type StudentPicksRow } from '../../../../../packages/shared/src/forecasting/student-picks';
import { clashingGroups, offeringGroupLabel, type OfferingGroup } from '../../../../../packages/shared/src/offerings/groups';
import type { CoordinatorClient } from './client';
import { CellLabel, PageHeading, Panel, ScopeFields, chooseScope, readScope, useRead, when, type ChosenScope } from './coordinator-ui';
import { phaseText } from './ForecastsPage';
import { ClearFilters, FilterMenu, SearchField, SegmentedFilter, TableToolbar } from '../../components/table-toolbar/TableToolbar';
import { IconButton, PagerButtons } from '../../components/icon-button/IconButton';

const PAGE_SIZE = 25;
const SORTS = [{ value: 'name', label: 'Name' }, { value: 'credits', label: 'Credits' }, { value: 'subjects', label: 'Subjects' }];

function compare(sort: string) {
  return (left: StudentPicksRow, right: StudentPicksRow) => {
    const a = pickTotals(left), b = pickTotals(right);
    const byName = left.studentName.localeCompare(right.studentName) || left.studentId - right.studentId;
    if (sort === 'credits') return b.credits - a.credits || byName;
    if (sort === 'subjects') return b.subjects - a.subjects || byName;
    return byName;
  };
}

function shortGroupTag(group: OfferingGroup | undefined): string | null {
  if (group === undefined) return null;
  if (typeof group === 'number') return `G${group}`;
  if (group === 'NONE') return 'No class';
  return 'Not set';
}

/** "n / max", red and labelled when over the limit (limits can be lowered after students picked). */
function Count({ value, max, unit }: { value: number; max: number | undefined; unit: string }) {
  const over = max !== undefined && value > max;
  return <span className={'coordinator-picks-count' + (over ? ' is-over' : '')}>
    <strong>{value}</strong>{max !== undefined && <span className="coordinator-picks-max"> / {max}</span>}
    {over && <span className="admin-sr-only"> {unit}, over limit</span>}
  </span>;
}

function StateRow({ list }: { list: StudentPicksList }) {
  return <div className="coordinator-state-row">
    <div className="coordinator-state" role="status">
      <span className={'coordinator-state-badge is-' + list.phase.toLowerCase()}><span className="coordinator-state-dot" aria-hidden="true"/>{phaseText(list)}</span>
      {list.limits && <ul className="coordinator-state-chips" aria-label="Limits">
        <li>Max {list.limits.maxSubjects} subjects</li><li>Max {list.limits.maxCredits} credits</li>
      </ul>}
    </div>
    <span className="coordinator-updated">Updated {when(list.asOf)}</span>
  </div>;
}

function StudentRow({ row, limits, open, onToggle }: { row: StudentPicksRow; limits: StudentPicksList['limits']; open: boolean; onToggle: () => void }) {
  const totals = pickTotals(row), detailId = 'coordinator-picks-' + row.studentId, over = overLimit(row, limits);
  const clashes = clashingGroups(row.picks), hasClash = clashes.size > 0;
  return <Fragment>
    <tr data-student={row.studentId} className={[over ? 'is-over' : '', hasClash ? 'is-clash' : ''].filter(Boolean).join(' ') || undefined}>
      <th scope="row">
        <span className="coordinator-clash-inline">
          <strong>{row.studentName}</strong>
          {hasClash && <span className="admin-pill coordinator-pill-danger">Clash</span>}
        </span>
        {row.matricNo && <span className="coordinator-subject-code">{row.matricNo}</span>}
      </th>
      <td><CellLabel>Registered</CellLabel>{row.picks.length
        ? <ul className="coordinator-pick-chips" aria-label={'Registered by ' + row.studentName}>{row.picks.map(pick => {
          const tag = shortGroupTag(pick.group);
          const chipClash = typeof pick.group === 'number' && clashes.has(pick.group);
          return <li key={pick.subjectId} className={'coordinator-pick-chip' + (chipClash ? ' is-clash' : '')} title={pick.subjectName}>
            {pick.subjectCode}{tag ? ` · ${tag}` : ''}
          </li>;
        })}</ul>
        : <span className="admin-pill coordinator-pill-muted">Not registered</span>}</td>
      <td><CellLabel>Subjects</CellLabel><Count value={totals.subjects} max={limits?.maxSubjects} unit="subjects"/></td>
      <td><CellLabel>Credits</CellLabel><Count value={totals.credits} max={limits?.maxCredits} unit="credits"/></td>
      <td className="coordinator-picks-toggle">{row.picks.length > 0 && <button type="button" className="coordinator-expand" aria-expanded={open} aria-controls={detailId}
        aria-label={'Show subjects for ' + row.studentName} onClick={onToggle}>
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false"><path d="m6 9 6 6 6-6"/></svg></button>}</td>
    </tr>
    {open && <tr className="coordinator-picks-detail"><td colSpan={5}><div id={detailId}>
      {row.email && <p className="coordinator-picks-email">{row.email}</p>}
      <ul>{row.picks.map(pick => {
        const chipClash = typeof pick.group === 'number' && clashes.has(pick.group);
        return <li key={pick.subjectId}>
          <span><strong>{pick.subjectName}</strong><span className="coordinator-subject-code">{pick.subjectCode}</span></span>
          <span className="coordinator-clash-inline">
            {pick.group !== undefined && <span className="admin-pill coordinator-pill-muted">{offeringGroupLabel(pick.group, 'student')}</span>}
            {chipClash && <span className="admin-pill coordinator-pill-danger">Clash</span>}
            <span>{pick.creditHours} credits</span>
          </span>
        </li>;
      })}</ul>
    </div></td></tr>}
  </Fragment>;
}

/** Every student of one scope with their picks for the target semester (S4-P004-015). Read-only; filtering and sorting are client-side. */
function Picks({ client, scope, scopeFields }: { client: CoordinatorClient; scope: ChosenScope; scopeFields: ReactNode }) {
  const key = [scope.programmeId, scope.learningCentreId, scope.targetSemesterId].join('|');
  const list = useRead(signal => client.getStudentPicks(scope, signal), 'student-picks|' + key);
  const [show, setShow] = useState(''), [clash, setClash] = useState(''), [sort, setSort] = useState('name'), [query, setQuery] = useState(''), [page, setPage] = useState(1);
  const [open, setOpen] = useState<number | null>(null);
  const data = list.data, students = data?.students ?? [];
  const picked = students.filter(row => row.picks.length > 0).length;
  const needle = query.trim().toLowerCase(), filtering = show !== '' || clash !== '' || needle !== '';
  const matching = students.filter(row => (show === '' || (show === 'PICKED') === (row.picks.length > 0))
    && (clash !== 'CLASH' || hasGroupClash(row))
    && (!needle || row.studentName.toLowerCase().includes(needle) || (row.matricNo ?? '').toLowerCase().includes(needle)
      || row.picks.some(pick => pick.subjectCode.toLowerCase().includes(needle) || pick.subjectName.toLowerCase().includes(needle)))).sort(compare(sort));
  const pages = Math.max(1, Math.ceil(matching.length / PAGE_SIZE)), current = Math.min(page, pages);
  const shown = matching.slice((current - 1) * PAGE_SIZE, current * PAGE_SIZE);
  const change = (apply: () => void) => { apply(); setPage(1); };
  return <section className="admin-card coordinator-forecast-card" aria-labelledby="coordinator-picks-heading">
    <div className="coordinator-forecast-scope">{scopeFields}</div>
    {data && <div className="coordinator-forecast-state"><StateRow list={data}/></div>}
    <div className="admin-card-title"><div><h2 id="coordinator-picks-heading">Students</h2></div>
      <IconButton icon="refresh" label="Refresh" onClick={() => void list.reload()}/></div>
    <Panel error={list.error} retry={list.retry} label="student registrations">{data && <>
      {students.length > 0 && <TableToolbar label="Filter student registrations">
        <SegmentedFilter label="Show" value={show} onChange={value => change(() => setShow(value))}
          options={[{ value: '', label: `All ${students.length}` }, { value: 'PICKED', label: `Registered ${picked}` }, { value: 'NOT_PICKED', label: `Not registered ${students.length - picked}` }]}/>
        <FilterMenu groups={[{ id: 'clash', heading: 'Clash', value: clash, onChange: value => change(() => setClash(value)), options: [{ value: 'CLASH', label: 'Has a clash' }] }]}/>
        <FilterMenu label="Sort" icon="sort" showValue align="end" groups={[{ id: 'sort', heading: 'Sort by', noAll: true, value: sort, options: SORTS, onChange: value => change(() => setSort(value)) }]}/>
        <SearchField label="Search students" value={query} placeholder="Search name, matric or subject" maxLength={100} onChange={value => change(() => setQuery(value))}/>
        {filtering && <ClearFilters onClear={() => change(() => { setShow(''); setClash(''); setQuery(''); })}/>}
      </TableToolbar>}
      {students.length === 0 ? <p className="admin-empty" role="status">No students in this programme and learning centre yet.</p>
        : matching.length === 0 ? <p className="admin-empty" role="status">No students match these filters.</p>
        : <div className="admin-table-scroll coordinator-table coordinator-cards coordinator-picks" role="region" aria-label="Student registrations table" tabIndex={0}>
          <table><thead><tr><th scope="col">Student</th><th scope="col">Registered</th><th scope="col">Subjects</th><th scope="col">Credits</th><th scope="col"><span className="admin-sr-only">Details</span></th></tr></thead>
            <tbody>{shown.map(row => <StudentRow key={row.studentId} row={row} limits={data.limits} open={open === row.studentId} onToggle={() => setOpen(value => value === row.studentId ? null : row.studentId)}/>)}</tbody></table></div>}
      {pages > 1 && <div className="admin-pagination"><span>{filtering ? `${matching.length} of ${students.length}` : matching.length} students · Page {current} of {pages}</span><PagerButtons page={current} pages={pages} onPage={setPage} noun="page"/></div>}
    </>}</Panel>
  </section>;
}

export function StudentPicksPage({ client, search }: { client: CoordinatorClient; search: string }) {
  const context = useRead(signal => client.context(undefined, signal), 'context');
  const { programmeId, learningCentreId } = readScope(search);
  const scope = context.data ? chooseScope(context.data, programmeId, learningCentreId) : null;
  const fields = (data: ForecastContext) => <ScopeFields context={data} path="/coordinator/student-picks" programmeId={programmeId} learningCentreId={learningCentreId}/>;
  return <>
    <PageHeading title="Student Registrations" text="Who registered what for next semester."/>
    <Panel error={context.error} retry={context.retry} label="student registrations scope">{context.data && (scope
      ? <Picks key={`${scope.programmeId}-${scope.learningCentreId}`} client={client} scope={scope} scopeFields={fields(context.data)}/>
      : <section className="admin-card coordinator-setup" aria-label="Student registrations scope">
        <div className="coordinator-setup-section">{fields(context.data)}</div>
      </section>)}
    </Panel>
  </>;
}
