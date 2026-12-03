import { useEffect, useId, useRef, useState, type FormEvent } from 'react';
import { AppLink, navigateApp } from '../../app/navigation';
import { ClearFilters, FilterMenu, SearchField, SegmentedFilter, TableToolbar } from '../../components/table-toolbar/TableToolbar';
import { CoordinatorApiError, type CoordinatorClient, type UploadOutcome } from './client';
import {
  ActionDialog, ActionIcon, CellLabel, LoadMore, PageHeading, Panel, RadioGroup, ScopeFields, StatusRegion, chooseScope, errorText, readScope, scopeHref, usePagedList, useRead, when,
  type ChosenScope, type Notice,
} from './coordinator-ui';
import { IMPORT_LIMITS, type AcceptedImport, type ForecastContext, type CombinedSnapshotCoverage, type ImportSource, type ImportSummary, type ImportValidationReport, type SystemSnapshotCoverage, type ValidationIssue } from '../../../../../packages/shared/src/forecasting/contracts';

const today = () => { const now = new Date(); return new Date(now.getTime() - now.getTimezoneOffset() * 60000).toISOString().slice(0, 10); };
const countLabels: Array<[keyof ImportValidationReport['counts'], string]> = [
  ['studentRows', 'Student rows'], ['uniqueStudents', 'Unique students'], ['validAttempts', 'Valid attempts'], ['rejectedRows', 'Rejected rows'],
  ['partialStudents', 'Partial history'], ['unknownHistoryStudents', 'Unknown history'],
];

function Counts({ counts, label }: { counts: ImportValidationReport['counts']; label: string }) {
  return <dl className="coordinator-counts" aria-label={label}>{countLabels.map(([key, text]) => <div key={key}><dt>{text}</dt><dd>{counts[key]}</dd></div>)}</dl>;
}

const SOURCE_LABELS: Record<ImportSource, string> = { SYSTEM: 'System students', CSV: 'CSV upload', COMBINED: 'Combined' };
function SourceBadge({ source }: { source: ImportSource }) {
  return <span className={'admin-pill ' + (source === 'CSV' ? 'coordinator-pill-neutral' : 'admin-status-active')}>{SOURCE_LABELS[source]}</span>;
}

function CoverageSummary({ coverage }: { coverage: SystemSnapshotCoverage }) {
  const rows: Array<[string, number]> = [
    ['Students found', coverage.studentsFound], ['With academic records', coverage.studentsWithRecords], ['No records (unknown history)', coverage.studentsWithoutRecords],
    ['Records used', coverage.recordsMapped], ['Records skipped', coverage.recordsUnmapped], ['Withdrawn, counted as failed', coverage.withdrawnStoredAsFailed],
  ];
  const { excluded } = coverage;
  return <>
    <dl className="coordinator-counts" aria-label="Snapshot coverage">{rows.map(([text, value]) => <div key={text}><dt>{text}</dt><dd>{value}</dd></div>)}</dl>
    <p className="admin-muted">Not included: {excluded.otherProgramme} in other programmes, {excluded.otherCentre} at other learning centres, {excluded.inactiveAccess} without active student access.</p>
    {coverage.studentsWithoutRecords > 0 && <p className="admin-muted">Students without any academic record have unknown history, so they are not counted in the forecast.</p>}
    <p className="admin-muted">{coverage.centreNote}</p>
  </>;
}

/**
 * CSV import and "Both" are hidden for now: snapshots come only from the students in the system (S3-P004-020).
 * They return in a later phase by setting this to true; all CSV code and API routes stay in place.
 * UI tests turn them on per page with `window.__SA_COORDINATOR_CSV_IMPORT__ = true`.
 */
const CSV_IMPORT_ENABLED = false;
export const csvImportEnabled = () => CSV_IMPORT_ENABLED || (globalThis as { __SA_COORDINATOR_CSV_IMPORT__?: boolean }).__SA_COORDINATOR_CSV_IMPORT__ === true;

export type DataMode = 'system' | 'csv' | 'both';
const MODES: Array<{ value: DataMode; label: string; hint: string }> = [
  { value: 'system', label: 'Students in the system', hint: 'Student-entered records' },
  { value: 'csv', label: 'CSV import', hint: 'Upload a file' },
  { value: 'both', label: 'Both', hint: 'System + CSV, one snapshot' },
];
const modeExtra = (mode: DataMode): Record<string, string> => mode === 'system' ? {} : { source: mode };
export const readMode = (value: string | null): DataMode => csvImportEnabled() && (value === 'csv' || value === 'both') ? value : 'system';

/** Per-forecast data source choice; kept in the URL next to the scope. A real radio group, so arrow keys and labels work natively. */
function DataSourceToggle({ mode, scope }: { mode: DataMode; scope: ChosenScope }) {
  return <RadioGroup legend="Data source" value={mode} options={MODES}
    onChange={next => navigateApp(scopeHref('/coordinator/imports', scope, next === 'system' ? {} : { source: next }), { replace: true, skipUnsaved: true })}/>;
}

function CombinedCoverageSummary({ combined }: { combined: CombinedSnapshotCoverage }) {
  const rows: Array<[string, number]> = [
    ['Students in the snapshot', combined.students], ['CSV rows', combined.csv.rows], ['CSV students', combined.csv.students], ['Rejected CSV rows', combined.csv.rejectedRows],
    ['CSV skipped, already in system', combined.csvSkippedAlreadyInSystem.length], ['Possible duplicates', combined.possibleDuplicates.length],
  ];
  return <section className="coordinator-combined" aria-label="Combined coverage">
    <h3 className="coordinator-subheading">Combined coverage</h3>
    <dl className="coordinator-counts" aria-label="Combined coverage counts">{rows.map(([text, value]) => <div key={text}><dt>{text}</dt><dd>{value}</dd></div>)}</dl>
    {combined.csvSkippedAlreadyInSystem.length > 0 && <p className="admin-muted">Skipped because the student is already in the system (the system record is used): <span className="admin-wrap">{combined.csvSkippedAlreadyInSystem.join(', ')}</span>.</p>}
    {combined.possibleDuplicates.length > 0 && <p className="admin-muted">Possible duplicates by name (different references, both included): {combined.possibleDuplicates.map(item => `${item.csvReference} ~ ${item.systemReferences.join(', ')}`).join('; ')}.</p>}
  </section>;
}

/** Plain-English summary of what the coordinator export reader did with the file (S2-P004-010). */
function CoordinatorExportSummaryList({ report }: { report: Pick<ImportValidationReport, 'format' | 'coordinatorExport'> }) {
  const summary = report.coordinatorExport;
  if (report.format !== 'COORDINATOR' || !summary) return null;
  const rows: Array<[string, number]> = [
    ['Rows read', summary.rowsRead], ['Skipped: other programme', summary.skippedOtherProgramme], ['Skipped: other learning centre', summary.skippedOtherCentre],
    ['Skipped: inactive students (status N)', summary.skippedInactiveStudents], ['Skipped: rows of inactive students', summary.skippedInactive], ['Skipped: in progress, not used yet', summary.skippedInProgress],
    ['Older attempts dropped', summary.olderAttemptsDropped], ['Skipped: subject not in curriculum', summary.skippedSubjectNotInCurriculum],
  ];
  return <section className="coordinator-combined" aria-label="Coordinator export">
    <h3 className="coordinator-subheading">Coordinator export</h3>
    <p className="admin-muted">Detected format: coordinator export. Only the latest attempt of each subject is used. The e-mail column is ignored.</p>
    <dl className="coordinator-counts" aria-label="Coordinator export counts">{rows.map(([text, value]) => <div key={text}><dt>{text}</dt><dd>{value}</dd></div>)}</dl>
    {summary.subjectsNotInCurriculum.length > 0 && <p className="admin-muted">Subjects not in the curriculum (rows skipped): <span className="admin-wrap">{summary.subjectsNotInCurriculum.map(item => `${item.code} (${item.count})`).join(', ')}</span>.</p>}
  </section>;
}

type SnapshotResultData ={ replay: boolean; data: AcceptedImport };
function SystemCard({ client, scope, onCreated }: { client: CoordinatorClient; scope: ChosenScope; onCreated: (result: SnapshotResultData) => void }) {
  const [busy, setBusy] = useState(false), [failure, setFailure] = useState('');
  async function create() {
    if (busy) return;
    setBusy(true); setFailure('');
    try { onCreated(await client.createSystemSnapshot({ programmeId: scope.programmeId, learningCentreId: scope.learningCentreId, targetSemesterId: scope.targetSemesterId })); }
    catch (error) { setFailure(errorText(error, 'The snapshot could not be created. Please retry.')); }
    finally { setBusy(false); }
  }
  return <section className="coordinator-setup-section" id="coordinator-system-section" aria-label="Students in the system" tabIndex={-1}>
    {failure && <p className="admin-form-error" role="alert">{failure}</p>}
    <div className="coordinator-action-bar is-first"><p>The snapshot is frozen: later changes to student records do not change it.</p>
      <button type="button" className="admin-primary" disabled={busy} aria-busy={busy} onClick={() => void create()}>{busy ? 'Creating snapshot…' : 'Create snapshot'}</button></div>
  </section>;
}

function SnapshotResult({ result, scope, mode, onGenerate, onDismiss }: { result: SnapshotResultData; scope: ChosenScope; mode: DataMode; onGenerate: (item: ImportSummary) => void; onDismiss: () => void }) {
  const { data } = result, coverage = data.validationReport.coverage, heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => { heading.current?.focus(); }, [data.importBatchId]);
  return <section className="admin-card" aria-labelledby="coordinator-snapshot-heading">
    <div className="admin-card-title"><div><h2 id="coordinator-snapshot-heading" tabIndex={-1} ref={heading}>Snapshot created</h2>
      <p className="admin-muted">{result.replay ? (data.source === 'COMBINED' ? 'The system students and the CSV have not changed since this snapshot, so it is shown again.' : 'The students and records have not changed since this snapshot, so it is shown again.') : (data.source === 'COMBINED' ? 'A new frozen combined snapshot (students in the system + CSV) was saved.' : 'A new frozen snapshot of the students in the system was saved.')} {when(data.acceptedAt)}</p></div>
      <SourceBadge source={data.source}/></div>
    {coverage ? <CoverageSummary coverage={coverage}/> : <Counts counts={data.counts} label="Snapshot summary"/>}
    {data.validationReport.combined && <CombinedCoverageSummary combined={data.validationReport.combined}/>}
    <CoordinatorExportSummaryList report={data.validationReport}/>
    <div className="admin-dialog-actions coordinator-report-actions">
      <button type="button" onClick={onDismiss}>Dismiss</button>
      <AppLink className="coordinator-link-button" href={scopeHref('/coordinator/imports', scope, { ...modeExtra(mode), import: data.importBatchId })}>View roster</AppLink>
      <button type="button" className="admin-primary" onClick={() => onGenerate(data)}>Generate forecast</button></div>
  </section>;
}

/** A CSV column as plain words: subject_code → "Subject code" (S4-P004-010). */
const fieldLabel = (field: string) => { const words = field.replace(/([a-z])([A-Z])/g, '$1 $2').replace(/_/g, ' ').trim().toLowerCase(); return words.charAt(0).toUpperCase() + words.slice(1); };
/** An upper-case status as plain words: DEFERRED → "Deferred". */
const plainWord = (value: string) => value.charAt(0) + value.slice(1).toLowerCase().replace(/_/g, ' ');

function Findings({ issues, severity }: { issues: ValidationIssue[]; severity: ValidationIssue['severity'] }) {
  const rows = issues.filter(issue => issue.severity === severity), id = useId();
  if (!rows.length) return null;
  const title = severity === 'ERROR' ? 'Errors' : 'Warnings';
  return <section aria-labelledby={id} className="coordinator-findings">
    <h3 id={id}><span className={'admin-pill ' + (severity === 'ERROR' ? 'coordinator-pill-danger' : 'coordinator-pill-warning')}>{title}</span> {rows.length} {rows.length === 1 ? 'finding' : 'findings'}</h3>
    <div className="admin-table-scroll coordinator-table" role="region" aria-label={title + ' table'} tabIndex={0}>
      <table><thead><tr><th scope="col">Row</th><th scope="col">Field</th><th scope="col">Message</th><th scope="col">Fix</th></tr></thead>
        <tbody>{rows.map((issue, index) => <tr key={index}><td>{issue.row ?? '—'}</td><td>{issue.field ? fieldLabel(issue.field) : '—'}</td>
          <td className="admin-wrap">{issue.message}</td><td className="admin-wrap">{issue.correctiveAction}</td></tr>)}</tbody></table>
    </div>
  </section>;
}

function ReportCard({ outcome, onAccept, onDismiss }: { outcome: Exclude<UploadOutcome, { kind: 'ACCEPTED' }>; onAccept: () => void; onDismiss: () => void }) {
  const { report } = outcome, heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => { heading.current?.focus(); }, []);
  const rejected = outcome.kind === 'FILE_REJECTED';
  return <section className="admin-card" aria-labelledby="coordinator-report-heading">
    <div className="admin-card-title"><div><h2 id="coordinator-report-heading" tabIndex={-1} ref={heading}>Validation report</h2>
      <p className="admin-muted">{rejected ? 'The file was rejected and nothing was stored. Correct the file and upload it again.' : 'Some rows need correction. Nothing is used for forecasting until you correct the file or accept the valid subset.'}</p></div>
      <span className={'admin-pill ' + (rejected ? 'coordinator-pill-danger' : 'coordinator-pill-warning')}>{rejected ? 'File rejected' : 'Correction required'}</span></div>
    <Counts counts={report.counts} label="Validation summary"/>
    {report.combined && <CombinedCoverageSummary combined={report.combined}/>}
    <CoordinatorExportSummaryList report={report}/>
    {report.completenessChanges.length > 0 && <p className="admin-muted">{report.completenessChanges.length} {report.completenessChanges.length === 1 ? 'student has' : 'students have'} incomplete history because of rejected rows.</p>}
    <Findings issues={report.issues} severity="ERROR"/>
    <Findings issues={report.issues} severity="WARNING"/>
    <div className="admin-dialog-actions coordinator-report-actions">
      <button type="button" onClick={onDismiss}>Dismiss report</button>
      {!rejected && report.subsetAcknowledgementRequired && <button type="button" className="admin-primary" onClick={onAccept}>Accept valid subset</button>}
    </div>
  </section>;
}

const downloadIcon = <ActionIcon><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><path d="m7 10 5 5 5-5"/><path d="M12 15V3"/></ActionIcon>;
const uploadIcon = <ActionIcon><path d="M4 14.9A7 7 0 1 1 15.7 8h1.8a4.5 4.5 0 0 1 2.5 8.24"/><path d="M12 12v9"/><path d="m16 16-4-4-4 4"/></ActionIcon>;
const fileIcon = <ActionIcon><path d="M15 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7Z"/><path d="M14 2v4a2 2 0 0 0 2 2h4"/><path d="M8 13h8"/><path d="M8 17h8"/></ActionIcon>;
const fileSize = (bytes: number) => bytes < 1024 ? bytes + ' B' : bytes < 1024 * 1024 ? (bytes / 1024).toFixed(1) + ' KB' : (bytes / (1024 * 1024)).toFixed(2) + ' MB';

/** CSV form: narrow source date + wide label, a drop zone around a real (visually hidden, still focusable) file input, and an action bar. */
function UploadCard({ client, scope, combined, onOutcome, onTemplateError }: { client: CoordinatorClient; scope: ChosenScope; combined: boolean; onOutcome: (outcome: UploadOutcome) => void; onTemplateError: (text: string) => void }) {
  const [date, setDate] = useState(today), [label, setLabel] = useState(''), [file, setFile] = useState<File | null>(null), [fileKey, setFileKey] = useState(0);
  const [errors, setErrors] = useState<Record<string, string>>({}), [busy, setBusy] = useState(false), [failure, setFailure] = useState(''), [dragging, setDragging] = useState(false);
  const ids = { date: useId(), label: useId(), file: useId(), help: useId() };
  const first = useRef<Record<string, HTMLElement | null>>({});
  function pick(candidate: File | undefined) {
    setFailure(''); setErrors(current => ({ ...current, file: '' }));
    if (!candidate) { setFile(null); return; }
    if (!candidate.name.toLocaleLowerCase().endsWith('.csv')) { setFile(null); setFileKey(key => key + 1); setErrors(current => ({ ...current, file: 'Choose a file with a .csv extension.' })); }
    else if (candidate.size > IMPORT_LIMITS.maxBytes) { setFile(null); setFileKey(key => key + 1); setErrors(current => ({ ...current, file: 'Choose a CSV file no larger than 5 MiB.' })); }
    else setFile(candidate);
  }
  function remove() { setFile(null); setFileKey(key => key + 1); setErrors(current => ({ ...current, file: '' })); setTimeout(() => first.current.file?.focus(), 0); }
  async function submit(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    const next: Record<string, string> = {};
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) next.date = 'Enter the date the data was extracted.'; else if (date > today()) next.date = 'The source date cannot be in the future.';
    if (!label.trim()) next.label = 'Enter a short label for this data source.'; else if (label.trim().length > IMPORT_LIMITS.maxSourceLabelLength) next.label = 'Use at most 255 characters.';
    if (!file) next.file = errors.file || 'Choose a CSV file to upload.';
    setErrors(next);
    const firstKey = (['date', 'label', 'file'] as const).find(key => next[key]);
    if (firstKey) { first.current[firstKey]?.focus(); return; }
    setBusy(true); setFailure('');
    try {
      const outcome = await (combined ? client.uploadCombined : client.uploadImport)({ programmeId: scope.programmeId, learningCentreId: scope.learningCentreId, targetSemesterId: scope.targetSemesterId, sourceDate: date, sourceLabel: label.trim(), file: file! });
      setFile(null); setFileKey(key => key + 1);
      onOutcome(outcome);
    } catch (error) { setFailure(errorText(error, 'The upload failed. Please retry.')); }
    finally { setBusy(false); }
  }
  async function template() {
    try {
      const { filename, text } = await client.template('coordinator');
      const url = URL.createObjectURL(new Blob([text], { type: 'text/csv' }));
      const link = document.createElement('a'); link.href = url; link.download = filename; document.body.append(link); link.click(); link.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (error) { onTemplateError(errorText(error, 'The template could not be downloaded.')); }
  }
  const message = (key: string) => errors[key] ? <small id={ids[key as 'date'] + '-error'} className="coordinator-field-error">{errors[key]}</small> : null;
  const browse = () => first.current.file?.click();
  return <section className="coordinator-setup-section" id="coordinator-upload-section" aria-label={combined ? 'Students in the system + CSV import' : 'CSV import'} tabIndex={-1}>
    {combined && <p className="admin-muted coordinator-combined-note">Combines system students with non-duplicate CSV records. Matches on matric number, keeps system data, and flags name conflicts for review.</p>}
    <form className="coordinator-upload-form" onSubmit={submit} noValidate>
      <div className="coordinator-upload-meta">
        <div className="admin-field"><label htmlFor={ids.date}>Source date</label>
          <input id={ids.date} ref={element => { first.current.date = element; }} type="date" value={date} max={today()} aria-invalid={!!errors.date || undefined} aria-describedby={errors.date ? ids.date + '-error' : undefined} onChange={event => setDate(event.target.value)}/>{message('date')}</div>
        <div className="admin-field"><label htmlFor={ids.label}>Source label</label>
          <input id={ids.label} ref={element => { first.current.label = element; }} type="text" value={label} maxLength={IMPORT_LIMITS.maxSourceLabelLength} placeholder="Example: September cohort export" aria-invalid={!!errors.label || undefined} aria-describedby={errors.label ? ids.label + '-error' : undefined} onChange={event => setLabel(event.target.value)}/>{message('label')}</div>
        <div className="coordinator-template-cell"><span className="coordinator-label-spacer" aria-hidden="true">&nbsp;</span>
          <button type="button" className="coordinator-outline-button" onClick={() => void template()}>{downloadIcon}Download template</button></div>
      </div>
      <div className="admin-field coordinator-upload-file"><label htmlFor={ids.file}>CSV file</label>
        <div className={'coordinator-dropzone' + (dragging ? ' is-dragging' : '') + (file ? ' has-file' : '') + (errors.file ? ' is-invalid' : '')}
          onDragOver={event => { event.preventDefault(); if (!dragging) setDragging(true); }} onDragLeave={() => setDragging(false)}
          onDrop={event => { event.preventDefault(); setDragging(false); pick(event.dataTransfer.files?.[0]); }}>
          <input key={fileKey} id={ids.file} className="coordinator-file-input" ref={element => { first.current.file = element; }} type="file" accept=".csv,text/csv" aria-invalid={!!errors.file || undefined} aria-describedby={ids.help + (errors.file ? ' ' + ids.file + '-error' : '')} onChange={event => pick(event.currentTarget.files?.[0])}/>
          {file
            ? <div className="coordinator-file-chosen">
                <span className="coordinator-file-icon" aria-hidden="true">{fileIcon}</span>
                <span className="coordinator-file-text"><strong>{file.name}</strong><span>{fileSize(file.size)} · Ready to validate</span></span>
                <span className="coordinator-file-actions"><button type="button" onClick={browse}>Replace</button><button type="button" onClick={remove}>Remove</button></span>
              </div>
            : <div className="coordinator-dropzone-empty" onClick={browse} aria-hidden="true">
                <span className="coordinator-dropzone-icon">{uploadIcon}</span>
                <span className="coordinator-dropzone-text">Drag and drop your CSV file here, or <span className="coordinator-dropzone-browse">choose a file</span></span>
              </div>}
          <small id={ids.help} className="admin-counter">CSV up to 5 MiB (maximum {IMPORT_LIMITS.maxCoordinatorDataRows.toLocaleString()} rows).</small>
        </div>{message('file')}</div>
      {failure && <p className="admin-form-error coordinator-upload-error" role="alert">{failure}</p>}
      <div className="coordinator-action-bar"><p>Validation checks for missing fields, duplicate rows and subject codes that are not in the curriculum before anything is saved.</p>
        <button type="submit" className="admin-primary" disabled={busy} aria-busy={busy}>{busy ? 'Validating…' : combined ? 'Create combined snapshot' : 'Upload and validate'}</button></div>
    </form>
  </section>;
}

const rosterIcon = <ActionIcon><path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/></ActionIcon>;
const forecastIcon = <ActionIcon><path d="M3 3v18h18"/><path d="m19 9-5 5-4-4-3 3"/></ActionIcon>;
const deleteIcon = <ActionIcon><path d="M3 6h18"/><path d="M8 6V4h8v2"/><path d="M19 6l-1 14H6L5 6"/><path d="M10 11v6M14 11v6"/></ActionIcon>;

function importRow(item: ImportSummary, scope: ChosenScope, mode: DataMode, onGenerate: (item: ImportSummary) => void, onRemove: (item: ImportSummary) => void) {
  // Snapshots often share a name ("System students"): the accepted time tells them apart (S4-P004-010 review).
  const named = `${item.sourceLabel}, ${when(item.acceptedAt)}`;
  return <tr key={item.importBatchId}>
    <th scope="row"><strong>{item.sourceLabel}</strong><span className="admin-audit-id">{when(item.acceptedAt)}</span></th><td><CellLabel>Source</CellLabel><SourceBadge source={item.source}/></td>
    <td><CellLabel>Data date</CellLabel>{item.sourceDate}</td><td><CellLabel>Accepted</CellLabel>{when(item.acceptedAt)}</td><td><CellLabel>Students</CellLabel>{item.counts.uniqueStudents}</td><td><CellLabel>Skipped</CellLabel>{item.counts.rejectedRows}</td>
    <td className="coordinator-card-actions"><div className="coordinator-row-actions">
      <AppLink className="coordinator-icon-button" href={scopeHref('/coordinator/imports', scope, { ...modeExtra(mode), import: item.importBatchId })} aria-label={`View roster for ${named}`} title="View roster">{rosterIcon}<span className="coordinator-action-text" aria-hidden="true">Roster</span></AppLink>
      <button type="button" className="coordinator-icon-button coordinator-icon-button-primary" onClick={() => onGenerate(item)} aria-label={`Generate forecast from ${named}`} title="Generate forecast">{forecastIcon}<span className="coordinator-action-text" aria-hidden="true">Forecast</span></button>
      <button type="button" className="coordinator-icon-button coordinator-icon-button-danger" aria-haspopup="dialog" onClick={() => onRemove(item)} aria-label={`Delete snapshot ${named}`} title="Delete snapshot">{deleteIcon}<span className="coordinator-action-text" aria-hidden="true">Delete</span></button></div></td>
  </tr>;
}

const SOURCE_FILTERS = [{ value: '', label: 'All' }, { value: 'SYSTEM', label: 'System' }, { value: 'CSV', label: 'CSV' }, { value: 'COMBINED', label: 'Combined' }];
type SnapshotSort = 'newest' | 'oldest' | 'name' | 'students';
const SNAPSHOT_SORTS: Array<{ value: SnapshotSort; label: string }> = [{ value: 'newest', label: 'Newest first' }, { value: 'oldest', label: 'Oldest first' }, { value: 'name', label: 'Name A–Z' }, { value: 'students', label: 'Most students' }];
const snapshotOrder: Record<SnapshotSort, (a: ImportSummary, b: ImportSummary) => number> = {
  newest: (a, b) => b.acceptedAt.localeCompare(a.acceptedAt) || b.importBatchId - a.importBatchId,
  oldest: (a, b) => a.acceptedAt.localeCompare(b.acceptedAt) || a.importBatchId - b.importBatchId,
  name: (a, b) => a.sourceLabel.localeCompare(b.sourceLabel) || b.importBatchId - a.importBatchId,
  students: (a, b) => b.counts.uniqueStudents - a.counts.uniqueStudents || b.importBatchId - a.importBatchId,
};

function ImportList({ client, scope, mode, version, onGenerate, onRemove }: { client: CoordinatorClient; scope: ChosenScope; mode: DataMode; version: number; onGenerate: (item: ImportSummary) => void; onRemove: (item: ImportSummary) => void }) {
  // Snapshots per scope are few, so a page of 100 normally holds the whole list and the filters apply to all of it.
  const list = usePagedList(signal => client.listImports(scope, { limit: 100 }, signal), cursor => client.listImports(scope, { limit: 100, cursor }), [scope.programmeId, scope.learningCentreId, version].join('|'));
  const [source, setSource] = useState(''), [query, setQuery] = useState(''), [sort, setSort] = useState<SnapshotSort>('newest');
  const needle = query.trim().toLowerCase(), filtering = source !== '' || needle !== '';
  const rows = list.items.filter(item => (!source || item.source === source) && (!needle || item.sourceLabel.toLowerCase().includes(needle) || String(item.importBatchId).includes(needle.replace(/^#/, '')))).sort(snapshotOrder[sort]);
  return <section className="admin-card" aria-labelledby="coordinator-imports-heading">
    <div className="admin-card-title"><div><h2 id="coordinator-imports-heading">Student data snapshots</h2><p className="admin-muted">{csvImportEnabled() ? 'Each snapshot is frozen, taken from the students in the system, a CSV, or both. Generate a forecast from one of them.' : 'Each snapshot is frozen, taken from the students in the system. Generate a forecast from one of them.'}</p></div></div>
    <Panel error={list.error} retry={list.retry} label="snapshots">{list.data && (list.items.length === 0
      ? <div className="admin-empty"><h3>No snapshots yet</h3><p>{csvImportEnabled() ? 'Create a snapshot of the students in the system above, or upload a CSV. Valid data is accepted straight away.' : 'Create a snapshot of the students in the system above.'}</p></div>
      : <><TableToolbar label="Filter and sort snapshots">
          {csvImportEnabled() && <SegmentedFilter label="Source" options={SOURCE_FILTERS} value={source} onChange={setSource}/>}
          <FilterMenu label="Sort" icon="sort" showValue groups={[{ id: 'sort', heading: 'Sort by', value: sort, noAll: true, options: SNAPSHOT_SORTS, onChange: value => setSort(value as SnapshotSort) }]}/>
          <SearchField label="Search snapshots" value={query} placeholder="Search name" maxLength={120} onChange={setQuery}/>
          {filtering && <ClearFilters onClear={() => { setSource(''); setQuery(''); }}/>}
        </TableToolbar>
        {rows.length === 0
          ? <div className="admin-empty"><h3>No snapshots match</h3><p>Change the source or the search to see more snapshots.</p></div>
          : <div className="admin-table-scroll coordinator-table coordinator-cards" role="region" aria-label="Student data snapshots table" tabIndex={0}>
            <table><thead><tr><th scope="col">Snapshot</th><th scope="col">Source</th><th scope="col">Data date</th><th scope="col">Accepted</th><th scope="col">Students</th><th scope="col">Skipped</th><th scope="col">Actions</th></tr></thead>
              <tbody>{rows.map(item => importRow(item, scope, mode, onGenerate, onRemove))}</tbody></table></div>}
        {filtering && list.cursor && <p className="admin-muted">Filters apply to the snapshots loaded so far. Load more to include older ones.</p>}
        {list.loadMoreError && <p className="admin-form-error" role="alert">{list.loadMoreError}</p>}
        <LoadMore cursor={list.cursor} busy={list.loadingMore} onMore={() => void list.more()} label="Load more snapshots"/></>)}
    </Panel>
  </section>;
}

function ImportDetail({ client, scope, mode, importId, onGenerate }: { client: CoordinatorClient; scope: ChosenScope; mode: DataMode; importId: number; onGenerate: (item: ImportSummary) => void }) {
  const detail = useRead(signal => client.getImport(importId, signal), 'import|' + importId);
  const roster = usePagedList(signal => client.listStudents(importId, { limit: 50 }, signal), cursor => client.listStudents(importId, { limit: 50, cursor }), 'roster|' + importId);
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => { if (detail.data) heading.current?.focus(); }, [detail.data?.importBatchId]);
  const item: AcceptedImport | undefined = detail.data;
  return <section className="admin-card" aria-labelledby="coordinator-import-heading">
    <AppLink className="admin-back" href={scopeHref('/coordinator/imports', scope, modeExtra(mode))}>← Back to snapshots</AppLink>
    <Panel error={detail.error} retry={detail.retry} label="import">{item && <>
      <div className="admin-card-title"><div><h2 id="coordinator-import-heading" tabIndex={-1} ref={heading}>{item.sourceLabel}</h2>
        <p className="admin-muted">Data date {item.sourceDate} · Accepted {when(item.acceptedAt)}</p>
        <p><SourceBadge source={item.source}/>{item.source === 'SYSTEM' && <span className="admin-muted"> Based on student-entered records.</span>}{item.source === 'COMBINED' && <span className="admin-muted"> Combined: student-entered records + CSV import.</span>}</p></div>
        <button type="button" className="admin-primary" onClick={() => onGenerate(item)}>Generate forecast</button></div>
      {item.validationReport.coverage ? <CoverageSummary coverage={item.validationReport.coverage}/> : <Counts counts={item.counts} label="Import summary"/>}
      {item.validationReport.combined && <CombinedCoverageSummary combined={item.validationReport.combined}/>}
      <CoordinatorExportSummaryList report={item.validationReport}/>
      <h3 className="coordinator-subheading">Student roster</h3>
      <p className="admin-muted">Student names are personal data. They are shown only to the coordinators assigned to this scope.</p>
      <Panel error={roster.error} retry={roster.retry} label="roster">{roster.data && (roster.items.length === 0 ? <p className="admin-empty">No students were retained in this import.</p> :
        <><div className="admin-table-scroll coordinator-table" role="region" aria-label="Student roster table" tabIndex={0}>
          <table><thead><tr><th scope="col">Name</th><th scope="col">Reference</th><th scope="col">Curriculum</th><th scope="col">Cohort status</th><th scope="col">History</th><th scope="col">Source</th></tr></thead>
            <tbody>{roster.items.map(student => <tr key={student.importedStudentId}>
              <td className="admin-wrap">{student.studentName ?? <span className="admin-muted">Not provided</span>}</td><td className="admin-wrap">{student.externalReference}</td>
              <td>{student.curriculumVersion}</td><td>{plainWord(student.cohortStatus)}</td><td><span className={'admin-pill ' + (student.historyCompleteness === 'COMPLETE' ? 'admin-status-active' : 'admin-status-suspended')}>{student.historyCompleteness[0] + student.historyCompleteness.slice(1).toLowerCase()}</span></td>
              <td><SourceBadge source={student.source}/></td></tr>)}</tbody></table></div>
          {roster.loadMoreError && <p className="admin-form-error" role="alert">{roster.loadMoreError}</p>}
          <LoadMore cursor={roster.cursor} busy={roster.loadingMore} onMore={() => void roster.more()} label="Load more students"/></>)}
      </Panel></>}</Panel>
  </section>;
}

/** One setup card (scope, data source, action for the chosen source); results, accepted imports and detail stay as cards below. Not keyed by scope, so radio focus survives a scope change. */
function ImportWorkspace({ client, context, scope, programmeId, learningCentreId, importId, mode }: { client: CoordinatorClient; context: ForecastContext; scope: ChosenScope | null; programmeId: number | null; learningCentreId: number | null; importId: number | null; mode: DataMode }) {
  const [notice, setNotice] = useState<Notice>(null), [outcome, setOutcome] = useState<Exclude<UploadOutcome, { kind: 'ACCEPTED' }> | null>(null);
  const [snapshot, setSnapshot] = useState<SnapshotResultData | null>(null);
  const [version, setVersion] = useState(0), [subset, setSubset] = useState(false), [generate, setGenerate] = useState<{ importBatchId: number; label: string } | null>(null);
  const [removing, setRemoving] = useState<{ importBatchId: number; label: string } | null>(null);
  // Reports and results belong to the scope and mode that produced them.
  const resetKey = `${scope?.programmeId}-${scope?.learningCentreId}-${mode}`, [seenKey, setSeenKey] = useState(resetKey);
  if (seenKey !== resetKey) { setSeenKey(resetKey); setOutcome(null); setSnapshot(null); setSubset(false); setNotice(null); setGenerate(null); setRemoving(null); }
  function accepted(text: string) { setOutcome(null); setNotice({ kind: 'success', text }); setVersion(value => value + 1); }
  function onOutcome(result: UploadOutcome) {
    if (result.kind === 'ACCEPTED' && result.data.source === 'COMBINED') {
      setOutcome(null); setNotice(null); setSnapshot({ replay: result.replay, data: result.data }); setVersion(value => value + 1);
      return;
    }
    if (result.kind === 'ACCEPTED') {
      accepted(result.replay ? `This file was already imported. The existing snapshot "${result.data.sourceLabel}" is shown below.` : `Import accepted: ${result.data.counts.uniqueStudents} students from "${result.data.sourceLabel}".`);
      return;
    }
    setNotice(null); setOutcome(result);
  }
  /** Remove = hide (S3-P004-022): the frozen data is kept for existing forecasts and audits. */
  async function removeSnapshot(target: { importBatchId: number; label: string }) {
    await client.removeImport(target.importBatchId);
    setRemoving(null);
    if (snapshot?.data.importBatchId === target.importBatchId) setSnapshot(null);
    setNotice({ kind: 'success', text: `Snapshot "${target.label}" deleted.` });
    setVersion(value => value + 1);
  }
  async function generateRun(importBatchId: number) {
    if (!scope) return;
    await client.generateRun({ programmeId: scope.programmeId, learningCentreId: scope.learningCentreId, targetSemesterId: scope.targetSemesterId, importBatchId, demandAssumption: 'SUPPORTED_ELIGIBLE_POOL' });
    setGenerate(null);
    navigateApp(scopeHref('/coordinator/forecasts', scope, { snapshot: importBatchId }));
  }
  return <>
    <StatusRegion notice={notice}/>
    <section className="admin-card coordinator-setup" aria-label="Forecast data setup">
      <div className="coordinator-setup-section"><ScopeFields context={context} path="/coordinator/imports" programmeId={programmeId} learningCentreId={learningCentreId} keep={mode === 'system' ? undefined : { source: mode }}/></div>
      {scope && importId === null && <>
        {csvImportEnabled() && <div className="coordinator-setup-section"><DataSourceToggle mode={mode} scope={scope}/></div>}
        {mode === 'system'
          ? <SystemCard key={resetKey} client={client} scope={scope} onCreated={result => { setSnapshot(result); setOutcome(null); setNotice(null); setVersion(value => value + 1); }}/>
          : <UploadCard key={resetKey} client={client} scope={scope} combined={mode === 'both'} onOutcome={onOutcome} onTemplateError={text => setNotice({ kind: 'warning', text })}/>}</>}
    </section>
    {scope === null && context.programmes.length > 0 && context.targetSemesterId != null && <section className="admin-card admin-empty"><h2>Choose a scope</h2><p>{csvImportEnabled() ? 'Select a programme and a learning centre to upload data and see accepted imports.' : 'Select a programme and a learning centre to create a snapshot and see earlier snapshots.'}</p></section>}
    {scope && importId === null && snapshot && (snapshot.data.source === 'COMBINED' ? mode === 'both' : mode === 'system') && <SnapshotResult result={snapshot} scope={scope} mode={mode} onGenerate={item => setGenerate({ importBatchId: item.importBatchId, label: item.sourceLabel })} onDismiss={() => { setSnapshot(null); document.getElementById(snapshot.data.source === 'COMBINED' ? 'coordinator-upload-section' : 'coordinator-system-section')?.focus(); }}/>}
    {scope && importId === null && outcome && <ReportCard outcome={outcome} onAccept={() => setSubset(true)} onDismiss={() => { setOutcome(null); document.getElementById('coordinator-upload-section')?.focus(); }}/>}
    {scope && (importId === null
      ? <ImportList client={client} scope={scope} mode={mode} version={version} onGenerate={item => setGenerate({ importBatchId: item.importBatchId, label: item.sourceLabel })}
          onRemove={item => setRemoving({ importBatchId: item.importBatchId, label: item.sourceLabel })}/>
      : <ImportDetail key={importId} client={client} scope={scope} mode={mode} importId={importId} onGenerate={item => setGenerate({ importBatchId: item.importBatchId, label: item.sourceLabel })}/>)}
    {scope && subset && outcome?.kind === 'CORRECTION_REQUIRED' && <ActionDialog title="Accept the valid subset" confirmLabel="Accept valid subset" reasonLabel={null}
      acknowledgement={`I understand that ${outcome.report.counts.rejectedRows} rejected ${outcome.report.counts.rejectedRows === 1 ? 'row is' : 'rows are'} left out and only the valid rows are used for the forecast.`}
      description={<>{outcome.report.combined ? <>The system students and the valid CSV rows ({outcome.report.counts.uniqueStudents} students in total) are stored as one frozen snapshot.</> : <>Only the rows that passed validation ({outcome.report.counts.uniqueStudents} students) are stored as a frozen snapshot.</>} Rejected rows are not stored, and students affected by them are treated as having incomplete history.</>}
      onCancel={() => setSubset(false)}
      onSubmit={async () => {
        try {
          const data = await client.acceptSubset(scope, outcome.report, outcome.revision); setSubset(false);
          if (data.source === 'COMBINED') { setOutcome(null); setNotice({ kind: 'success', text: `Valid subset accepted: ${data.counts.uniqueStudents} students in the combined snapshot "${data.sourceLabel}".` }); setSnapshot({ replay: false, data }); setVersion(value => value + 1); }
          else accepted(`Valid subset accepted: ${data.counts.uniqueStudents} students from "${data.sourceLabel}".`);
        }
        catch (error) { if (error instanceof CoordinatorApiError && error.code === 'IMPORT_REVISION_MISMATCH') { setSubset(false); setOutcome(null); setNotice({ kind: 'warning', text: error.message }); return; } throw error; }
      }}/>}
    {scope && generate && <ActionDialog title="Generate forecast" confirmLabel="Generate forecast" reasonLabel={null}
      description={<>Create the forecast from "{generate.label}" for {scope.programmeLabel} at {scope.centreLabel} and open it in the Class Offering Forecast, where you approve or remove subjects. The result is potential demand for planning, not student registration.</>}
      onCancel={() => setGenerate(null)} onSubmit={() => generateRun(generate.importBatchId)}/>}
    {scope && removing && <ActionDialog title="Delete snapshot" confirmLabel="Delete snapshot" danger reasonLabel={null}
      description={<>Delete "{removing.label}" (import #{removing.importBatchId})? It disappears from Data Imports and from the Class Offering Forecast, and cannot be used for a new forecast. Subject decisions you already made stay as they are. This cannot be undone.</>}
      onCancel={() => setRemoving(null)} onSubmit={() => removeSnapshot(removing)}/>}
  </>;
}

export function ImportsPage({ client, search }: { client: CoordinatorClient; search: string }) {
  const context = useRead(signal => client.context(undefined, signal), 'context');
  const { programmeId, learningCentreId, extra } = readScope(search);
  const mode = readMode(extra.get('source')), importParam = extra.get('import'), importId = importParam && /^[1-9]\d*$/.test(importParam) ? Number(importParam) : null;
  const scope = context.data ? chooseScope(context.data, programmeId, learningCentreId) : null;
  return <>
    <PageHeading title="Data Imports" text={csvImportEnabled() ? "Upload and validate student academic history, and keep accepted snapshots for forecast planning." : "Take a snapshot of the students in the system and keep it for forecast planning."}/>
    <Panel error={context.error} retry={context.retry} label="forecast scope">{context.data && <>
      <ImportWorkspace client={client} context={context.data} scope={scope} programmeId={programmeId} learningCentreId={learningCentreId} importId={importId} mode={mode}/>
    </>}</Panel>
  </>;
}
