import { isValidElement, cloneElement, Children, useEffect, useId, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { ClearFilters, SearchField, TableToolbar } from '../../components/table-toolbar/TableToolbar';
import { AdminApiError } from './client';
import { tableCountText } from './table-count';
import { errorText } from './AdminUserManagement';
import { ADMIN_REASON_MAX_LENGTH, normaliseReason, type AdminValidation } from '../../../../../packages/shared/src/admin/admin';
import { DialogHead } from '../../components/dialog/DialogHead';

export type Values = Record<string, string>;
export type Field = { key: string; label: string; type?: string; maxLength?: number; optional?: boolean; options?: { value: string; label: string }[]; min?: string };
/** `datetime-local` values are local wall-clock time without a zone. */
/** Date and time in the same style as the rest of the admin pages, for example "28 Oct 2026, 18:00" (S3-P004-025). */
export function formatDateTime(iso: string): string { return new Date(iso).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' }); }
/** A calendar date stored as YYYY-MM-DD, read as a local date so it never shifts a day, for example "1 Sep 2027". */
export function formatDate(day: string): string {
  const [year, month, date] = day.split('-').map(Number);
  return year && month && date ? new Date(year, month - 1, date).toLocaleDateString(undefined, { dateStyle: 'medium' }) : day;
}
export function toLocalInput(iso: string): string {
  const date = new Date(iso), pad = (value: number) => String(value).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}
export function localToIso(local: string): string | null {
  if (!local) return null;
  const date = new Date(local);
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}
export function checked<T>(result: AdminValidation<T>): T { if (!result.ok) throw new AdminApiError(400, 'INVALID_REQUEST', result.error); return result.value; }
export function useSetupRead<T>(load: (signal: AbortSignal) => Promise<T>, key = '') {
  const latest = useRef(load); latest.current = load;
  const [attempt, setAttempt] = useState(0), [state, setState] = useState<{ key: string; data?: T; error?: string }>({ key: '' });
  useEffect(() => {
    const controller = new AbortController(); setState({ key });
    latest.current(controller.signal).then(data => { if (!controller.signal.aborted) setState({ key, data }); }, error => { if (!controller.signal.aborted) setState({ key, error: errorText(error) }); });
    return () => controller.abort();
  }, [key, attempt]);
  return { data: state.key === key ? state.data : undefined, error: state.key === key ? state.error : undefined, refresh: () => setAttempt(v => v + 1) };
}
/** Setup page: the page heading (title, one-line description, main action) sits above the card, as on every staff page. */
export function SetupCard({ title, description, data, error, refresh, children, action, success }: { title: string; description: string; data: unknown; error?: string; refresh: () => void; children: ReactNode; action?: ReactNode; success: string }) {
  return <><header className="admin-page-heading"><div><h1>{title}</h1><p>{description}</p></div>{action}</header><section className="admin-card">
    <div id="admin-action-status" className="admin-status-region" role="status" tabIndex={-1}>{success && <p className="admin-success">{success}</p>}</div>
    {error ? <div><p role="alert" className="admin-form-error">{error}</p><button onClick={refresh}>Retry</button></div> : !data ? <p role="status">Loading academic setup…</p> : children}
  </section></>;
}
/**
 * Optional field hooks (S4-P004-008): `fieldLimits` sets a picker's min/max, `fieldProblems` shows blocking problems under their
 * field (and keeps Save off), `fieldNote` adds a small note after a field, and `onFieldChange` may fill other fields.
 */
export interface SetupFormHooks {
  fieldLimits?: (v: Values) => Record<string, { min?: string; max?: string }>;
  fieldProblems?: (v: Values) => Record<string, string[]>;
  fieldNote?: (key: string, v: Values) => ReactNode;
  onFieldChange?: (key: string, v: Values) => Values;
}
export function SetupForm({ title, fields, initial, onSave, onClose, children, canSave, fieldLimits, fieldProblems, fieldNote, onFieldChange }: SetupFormHooks & { title: string; fields: Field[]; initial: Values; onSave: (v: Values, reason: string) => Promise<void>; onClose: () => void; canSave?: (v: Values) => boolean; children?: (v: Values, set: (key: string, value: string) => void) => ReactNode }) {
  const [values, setValues] = useState(initial), [reason, setReason] = useState(''), [busy, setBusy] = useState(false), [error, setError] = useState('');
  const dialog = useRef<HTMLDialogElement>(null), alive = useRef(true), flight = useRef(false), id = useId();
  useLayoutEffect(() => {
    const opener = document.activeElement as HTMLElement | null; alive.current = true; dialog.current?.showModal(); dialog.current?.querySelector<HTMLElement>('input,select,textarea')?.focus();
    return () => { alive.current = false; dialog.current?.close(); if (opener?.isConnected) opener.focus(); else document.getElementById('admin-action-status')?.focus(); };
  }, []);
  // onFieldChange runs once per edit, outside the state updater (updaters may run twice in development).
  const set = (key: string, value: string) => { if (!onFieldChange) { setValues(old => ({ ...old, [key]: value })); return; } setValues(onFieldChange(key, { ...values, [key]: value })); };
  const limits = fieldLimits?.(values) ?? {}, problems = fieldProblems?.(values) ?? {};
  const blocked = Object.values(problems).some(list => list.length > 0);
  return <dialog ref={dialog} className="admin-reason-dialog" aria-modal="true" aria-labelledby={id} onCancel={e => { e.preventDefault(); if (!flight.current) onClose(); }}><form onSubmit={async event => {
    event.preventDefault(); if (flight.current) return; const clean = normaliseReason(reason); if (!clean) { setError('A reason is required.'); return; }
    flight.current = true; setBusy(true); setError('');
    try { await onSave(values, clean); } catch (failure) { if (alive.current) setError(errorText(failure)); } finally { flight.current = false; if (alive.current) setBusy(false); }
  }}><DialogHead onClose={onClose} disabled={busy}><h2 id={id}>{title}</h2></DialogHead><fieldset disabled={busy} className="admin-setup-fields">
    {fields.map(f => { const issues = problems[f.key] ?? [], errorId = id + f.key + '-error'; const invalid = issues.length > 0 ? true : undefined; const described = invalid ? errorId : undefined;
      return <div className={'admin-field' + (invalid ? ' admin-field-invalid' : '')} key={f.key}><label htmlFor={id + f.key}>{f.label}</label>{f.options ? <select id={id + f.key} required={!f.optional} aria-invalid={invalid} aria-describedby={described} value={values[f.key] ?? ''} onChange={e => set(f.key, e.target.value)}><option value="">{f.optional ? 'None' : 'Choose…'}</option>{f.options.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}</select> : <input id={id + f.key} type={f.type ?? 'text'} required={!f.optional} aria-invalid={invalid} aria-describedby={described} maxLength={f.maxLength} min={f.type === 'number' ? 0 : limits[f.key]?.min ?? f.min} max={f.type === 'number' ? 32767 : limits[f.key]?.max} step={f.type === 'number' ? 1 : undefined} value={values[f.key] ?? ''} onChange={e => set(f.key, e.target.value)}/>}
        {fieldNote?.(f.key, values)}
        {invalid && <div id={errorId} className="admin-field-error">{issues.map(issue => <p key={issue}>{issue}</p>)}</div>}</div>; })}
    {children?.(values, set)}
    <div className="admin-field"><label htmlFor={id + 'reason'}>Reason (recorded in the audit log)</label><textarea id={id + 'reason'} required maxLength={ADMIN_REASON_MAX_LENGTH} value={reason} onChange={e => setReason(e.target.value)}/><small>{reason.trim().length} / {ADMIN_REASON_MAX_LENGTH} characters · required</small></div></fieldset>
    {error && <p role="alert" className="admin-form-error">{error}</p>}<div className="admin-dialog-actions"><button type="button" disabled={busy} onClick={onClose}>Cancel</button><button type="submit" className="admin-primary" disabled={busy || blocked || !normaliseReason(reason) || (canSave ? !canSave(values) : false)} aria-busy={busy}>{busy ? 'Working…' : 'Save'}</button></div></form></dialog>;
}
/** On phones each row stacks with a visible label per value (S3-P004-025), so every cell gets its column heading as data-label. */
/** Stacked rows use display: block on phones, which makes some browsers drop table semantics; explicit roles keep rows and cells announced (S3-P004-026). */
export function keepTableRoles(table: HTMLTableElement | null) {
  if (!table) return;
  table.setAttribute('role', 'table');
  table.querySelectorAll('thead, tbody').forEach(group => group.setAttribute('role', 'rowgroup'));
  table.querySelectorAll('tr').forEach(row => row.setAttribute('role', 'row'));
  table.querySelectorAll('th').forEach(cell => cell.setAttribute('role', cell.closest('tbody') && cell.getAttribute('scope') !== 'col' ? 'rowheader' : 'columnheader'));
  table.querySelectorAll('td').forEach(cell => cell.setAttribute('role', 'cell'));
}
/** On phones each row stacks with a visible label per value (S3-P004-025), so every cell gets its column heading as data-label. */
/** `numbered` adds a first "No." column counting the rows shown (S3-P004-045). */
/** `count` adds a DataTables-style line under the table: "Showing 1 to 2 of 2 curricula" (S3-P004-049). */
export function SetupTable({ headings: columns, children, label = 'Academic setup records', numbered = false, count }: { headings: string[]; children: ReactNode; label?: string; numbered?: boolean; count?: { total: number; one: string; many: string } }) {
  const table = useRef<HTMLTableElement>(null);
  const headings = numbered ? ['No.', ...columns] : columns;
  const rows = numbered ? Children.toArray(children).map((row, index) => isValidElement<{ children?: ReactNode }>(row)
    ? cloneElement(row, undefined, <td className="admin-number" key="__no">{index + 1}</td>, ...Children.toArray(row.props.children)) : row) : children;
  useLayoutEffect(() => {
    table.current?.querySelectorAll('tbody tr').forEach(row => [...row.children].forEach((cell, index) => { (cell as HTMLElement).dataset.label = headings[index] ?? ''; }));
    keepTableRoles(table.current);
  });
  return <><div className="admin-table-scroll admin-stack" role="region" aria-label={label} tabIndex={0}><table ref={table} className={numbered ? 'admin-table admin-table-numbered' : 'admin-table'}><thead><tr>{headings.map(h => <th scope="col" key={h}>{h}</th>)}</tr></thead><tbody>{rows}</tbody></table></div>{count && <p className="admin-table-count" role="status">{tableCountText(Children.toArray(children).length, count.total, count.one, count.many)}</p>}</>;
}
/** Case-insensitive match of a search against any of the given fields (S3-P004-045). */
export function searchMatch(query: string, ...fields: (string | number | null | undefined)[]): boolean {
  const q = query.trim().toLowerCase();
  return !q || fields.some(field => field !== null && field !== undefined && String(field).toLowerCase().includes(q));
}
/** Shared-toolbar search above a setup table, with "N of M items" while searching (S3-P004-045). */
/** The count itself is shown under the table (SetupTable `count`, S3-P004-049); `total` and `one` are kept for callers. */
export function SetupSearch({ value, onChange, shown, many }: { value: string; onChange: (value: string) => void; shown: number; total?: number; one?: string; many: string }) {
  return <><TableToolbar label={'Search ' + many}><SearchField label="Search" value={value} onChange={onChange} placeholder="Search by code or name" maxLength={100}/>{value && <ClearFilters onClear={() => onChange('')}/>}</TableToolbar>
    {value.trim() && !shown && <p className="admin-muted">No {many} match the search.</p>}</>;
}
export function StatusPill({ active }: { active: boolean }) { return <span className={`admin-pill ${active ? 'admin-status-active' : 'admin-status-inactive'}`}>{active ? 'Active' : 'Inactive'}</span>; }