import { useState } from 'react';
import { ClearFilters, SearchField, TableToolbar } from '../../components/table-toolbar/TableToolbar';
import type { ForecastScope } from '../../../../../packages/shared/src/forecasting/contracts';
import type { DecisionPickers } from '../../../../../packages/shared/src/forecasting/offering-decisions';
import type { CoordinatorClient } from './client';
import { Panel, ReadOnlyDialog, useRead } from './coordinator-ui';
import { PagerButtons } from '../../components/icon-button/IconButton';

const PAGE_SIZE = 20;

/**
 * Picker lists already loaded on the open forecast page, keyed by `subjectId` (the page shows one scope and one semester).
 * Memory only: the lists hold personal data, so they are never written to browser storage (docs/cachingguide.md rule 9).
 * The page clears the cache on Refresh and when it is left.
 */
export type PickerListCache = Map<string, DecisionPickers>;

function Pickers({ data, project }: { data: DecisionPickers; project?: boolean }) {
  const [exporting, setExporting] = useState(false);
  const [exportError, setExportError] = useState(false);
  const [search, setSearch] = useState(''), [requested, setPage] = useState(1);
  const term = search.trim().toLowerCase(), filtering = term !== '';
  const matching = data.pickers.filter(picker => !term || [picker.studentName, picker.matricNo ?? '', picker.email ?? ''].some(value => value.toLowerCase().includes(term)));
  const pages = Math.max(1, Math.ceil(matching.length / PAGE_SIZE)), page = Math.min(requested, pages);
  const clear = () => { setSearch(''); setPage(1); };
  async function download() {
    setExporting(true);
    setExportError(false);
    try {
      const { downloadRoster } = await import('./roster-export');
      downloadRoster(data, matching);
    } catch { setExportError(true); }
    finally { setExporting(false); }
  }
  if (data.pickers.length === 0) return <div className="admin-empty" role="status"><p>No student registered this subject.</p></div>;
  return <>
    {!data.emailsAvailable && <p className="coordinator-warning" role="status">Sign-in emails could not be loaded.</p>}
    <TableToolbar label="Filter registered students">
      <SearchField label="Search students" value={search} placeholder="Search name, matric or email" onChange={value => { setSearch(value); setPage(1); }}/>
      {filtering && <ClearFilters onClear={clear}/>}
      {project && <button type="button" className="admin-primary" disabled={!matching.length || exporting} onClick={() => void download()}>
        {exporting ? 'Preparing…' : 'Export to Excel'}
      </button>}
    </TableToolbar>
    {exportError && <p role="alert">Export failed. Please try again.</p>}
    {matching.length === 0
      ? <div className="admin-empty" role="status"><p>No students match this search.</p><button type="button" onClick={clear}>Clear filters</button></div>
      : <><div className="admin-table-scroll coordinator-table" role="region" aria-label="Registered students table" tabIndex={0}>
        <table><thead><tr><th scope="col">Student</th></tr></thead>
          <tbody>{matching.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE).map(picker => <tr key={picker.studentId} data-student={picker.studentId}>
            <th scope="row">
              <span className="coordinator-clash-inline">
                <strong>{picker.studentName}</strong>
                {picker.clash && <span className="admin-pill coordinator-pill-danger">Clash</span>}
              </span>
              {project ? <>
                {picker.matricNo && <span className="coordinator-subject-code">{picker.matricNo}</span>}
                {picker.email && <span className="coordinator-subject-code project-email">{picker.email}</span>}
              </> : (picker.matricNo ?? picker.email) && <span className="coordinator-subject-code">{picker.matricNo ?? picker.email}</span>}
            </th>
          </tr>)}</tbody></table></div>
        {pages > 1 && <div className="admin-pagination"><span>{filtering ? `${matching.length} of ${data.pickers.length}` : matching.length} students · Page {page} of {pages}</span>
          <PagerButtons page={page} pages={pages} onPage={setPage}/></div>}</>}
  </>;
}

function LoadPickers({ client, scope, subjectId, cache, onCount }: { client: CoordinatorClient; scope: ForecastScope; subjectId: number; cache?: PickerListCache; onCount?: (n: number) => void }) {
  const read = useRead(async signal => {
    const data = await client.getPickers(scope, subjectId, signal);
    if (!signal.aborted) {
      cache?.set(String(subjectId), data);
      onCount?.(data.pickCount);
    }
    return data;
  }, 'pickers|' + subjectId);
  return <Panel error={read.error} retry={read.retry} label="pickers">{read.data && <Pickers data={read.data} project={!!onCount}/>}</Panel>;
}

/** Project rosters refresh on every open, including while students can still edit their selections. */
export function SubjectPickersDialog({ client, scope, subjectId, subjectCode, cache, onCount, onClose }: { client: CoordinatorClient; scope: ForecastScope; subjectId: number; subjectCode: string; cache?: PickerListCache; onCount?: (n: number) => void; onClose: () => void }) {
  const cached = cache?.get(String(subjectId));
  return <ReadOnlyDialog title={`Registered · ${subjectCode}`} onClose={onClose}>
    {cached ? <Pickers data={cached}/> : <LoadPickers client={client} scope={scope} subjectId={subjectId} cache={cache} onCount={onCount}/>}
  </ReadOnlyDialog>;
}
