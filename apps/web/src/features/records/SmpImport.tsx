import { useEffect, useRef, useState, type FormEvent } from 'react';
import {
  SMP_IMPORT_ROOT, type ImportPreview, type ImportResult, type ImportRowState, type ImportSelection,
} from '../../../../../packages/shared/src/profile/smp-import';
import { errorMessage, type AcademicClient } from '../profile/client';
import { DialogHead } from '../../components/dialog/DialogHead';

const MAX_PDF_BYTES = 2 * 1024 * 1024;

const rowMessages: Record<ImportRowState, string> = {
  READY: 'Ready',
  ALREADY_SAVED: 'Already saved',
  SUBJECT_NOT_FOUND: 'Not in your programme',
  SEMESTER_NOT_FOUND: 'Semester not set up yet. Ask the admin.',
  CREDIT_MISMATCH: "Credits don't match our subject list",
  GRADE_UNRECOGNIZED: 'Pick a grade to import',
  UNDATED_CONFLICT: 'Already added by hand without a semester',
  SAVED_CONFLICT: 'A different result is saved for this semester',
  PDF_CONFLICT: 'Listed twice in the PDF with different results',
  SUPERSEDED: 'Older attempt. The latest result is used.',
};
const issueMessages: Record<ImportPreview['issues'][number]['code'], string> = {
  UNRECOGNIZED_ROW: "Couldn't read a row",
  MISSING_SEMESTER: 'Row with no semester',
  DUPLICATE_ROW: 'Duplicate row skipped',
  CONFLICTING_ATTEMPT: 'Same subject and semester listed twice',
};

function pillClass(state: ImportRowState, fixed: boolean): string {
  if (state === 'READY' || fixed) return 'subject-records-table__status--completed';
  if (state === 'ALREADY_SAVED' || state === 'SUPERSEDED') return 'subject-records-table__status--not_recorded';
  return 'subject-records-table__status--withdrawn';
}

export function SmpImport({ api, disabled, subjectNames, onSaved }: {
  api: AcademicClient;
  disabled: boolean;
  /** Subject code (upper case) to display name, for showing names next to codes. */
  subjectNames?: ReadonlyMap<string, string>;
  onSaved: (result: ImportResult) => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const opener = useRef<HTMLButtonElement>(null);
  const uploadInput = useRef<HTMLInputElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const alert = useRef<HTMLParagraphElement>(null);
  const [available, setAvailable] = useState(false);
  const [file, setFile] = useState<File>();
  const [preview, setPreview] = useState<ImportPreview>();
  const [selected, setSelected] = useState(new Set<number>());
  const [grades, setGrades] = useState<Record<number, string>>({});
  const [ownCurriculumResults, setOwnCurriculumResults] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    const controller = new AbortController();
    void api<{ enabled: boolean }>(SMP_IMPORT_ROOT + '/status', { signal: controller.signal })
      .then(result => { if (!controller.signal.aborted) setAvailable(result.enabled); })
      .catch(() => { if (!controller.signal.aborted) setAvailable(false); });
    return () => controller.abort();
  }, [api]);

  // Keep keyboard focus inside the dialog when a step changes or fails.
  useEffect(() => { if (preview) heading.current?.focus(); }, [preview]);
  useEffect(() => { if (error) alert.current?.focus(); }, [error]);

  function reset() {
    if (uploadInput.current) uploadInput.current.value = '';
    setPreview(undefined);
    setFile(undefined);
    setGrades({});
    setOwnCurriculumResults(false);
    setSelected(new Set());
    setError('');
  }

  function chooseFile(next: File | undefined) {
    setError('');
    if (next && next.size > MAX_PDF_BYTES) {
      setFile(undefined);
      setError('This PDF is over 2 MB.');
      return;
    }
    setFile(next);
  }

  async function readPdf(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!file || busy || disabled) return;
    setBusy(true);
    setError('');
    try {
      const form = new FormData();
      form.set('file', file);
      const result = await api<ImportPreview>(SMP_IMPORT_ROOT + '/preview', { method: 'POST', body: form });
      setPreview(result);
      setSelected(new Set(result.requiresOwnershipConfirmation
        ? [] : result.rows.filter(row => row.state === 'READY').map(row => row.id)));
    } catch (reason) { setError(errorMessage(reason)); }
    finally { setBusy(false); }
  }

  function choose(id: number, checked: boolean) {
    setSelected(current => {
      const next = new Set(current);
      if (checked) next.add(id);
      else next.delete(id);
      return next;
    });
  }

  async function confirm(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!preview || !selected.size || busy || disabled ||
        (preview.requiresOwnershipConfirmation && !ownCurriculumResults)) return;
    const rows: ImportSelection[] = [...selected].map(id => ({ id, ...(grades[id] ? { grade: grades[id] } : {}) }));
    setBusy(true);
    setError('');
    try {
      const result = await api<ImportResult>(SMP_IMPORT_ROOT + '/confirm', {
        method: 'POST',
        body: { token: preview.token, rows, ...(preview.requiresOwnershipConfirmation ? { ownCurriculumResults } : {}) },
      });
      dialog.current?.close();
      onSaved(result);
    } catch (reason) { setError(errorMessage(reason)); }
    finally { setBusy(false); }
  }

  if (!available) return null;
  const selectable = preview?.rows.some(row => row.state === 'READY' || row.state === 'GRADE_UNRECOGNIZED') ?? false;
  const count = selected.size;
  const needsOwnership = preview?.requiresOwnershipConfirmation === true;
  const submitLabel = preview
    ? (busy ? 'Importing…' : 'Import ' + count + ' result' + (count === 1 ? '' : 's'))
    : (busy ? 'Reading PDF…' : 'Upload');
  return <>
    <div className="p001-actions uc26-open">
      <button ref={opener} className="p001-primary" type="button" disabled={disabled}
        title={disabled ? 'Finish your current changes first' : undefined}
        onClick={() => { reset(); dialog.current?.showModal(); }}>Import results</button>
    </div>
    <dialog ref={dialog} className="p001-records-dialog uc26-dialog" aria-labelledby="uc26-heading"
      onCancel={event => { if (busy) event.preventDefault(); }}
      onClose={() => { reset(); opener.current?.focus(); }}>
      <form className="p001-records-dialog__content"
        onSubmit={event => { void (preview ? confirm(event) : readPdf(event)); }} aria-busy={busy}>
        <DialogHead onClose={() => dialog.current?.close()} disabled={busy}>
          <h2 id="uc26-heading" ref={heading} tabIndex={-1}>{preview ? 'Check your results' : 'Import results'}</h2>
          <p className="uc26-ai"><svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M12 3l1.8 4.7L18.5 9.5l-4.7 1.8L12 16l-1.8-4.7L5.5 9.5l4.7-1.8zM19 15l.9 2.1L22 18l-2.1.9L19 21l-.9-2.1L16 18l2.1-.9z"/></svg>Powered by Cloudflare AI</p>
        </DialogHead>
        {error && <p className="p001-alert" role="alert" tabIndex={-1} ref={alert}>{error}</p>}
        <fieldset disabled={busy || disabled}>
          <legend className="p001-sr-only">{preview ? 'Results found in your PDF' : 'Choose your PDF'}</legend>
          {preview ? <>
            {preview.rows.length === 0
              ? <p role="status">No results found in this PDF. Try another file.</p>
              : <>
                <p>{selectable
                  ? (needsOwnership ? 'Select your results and check each grade.' : "Untick anything you don't want. Fix a grade if it's wrong.")
                  : 'Nothing new to import.'}</p>
                {needsOwnership && <p className="p001-help">
                  This curriculum PDF has no verified student identity or attempt dates. Selected results will be saved without a semester.
                </p>}
                {needsOwnership && selectable && <label className="uc26-ownership">
                  <input type="checkbox" checked={ownCurriculumResults}
                    onChange={event => setOwnCurriculumResults(event.currentTarget.checked)} />
                  I confirm these are my own results.
                </label>}
                <p className="p001-help" role="status">{count} of {preview.rows.length} selected</p>
                <div className="subject-records-table uc26-review-table">
                  <div className="subject-records-table__scroll" tabIndex={0} role="region" aria-label="Results found in your PDF">
                    <table>
                      <caption className="p001-sr-only">Results found in your PDF</caption>
                      <thead><tr>
                        <th scope="col" className="subject-records-table__choice-heading">Import</th>
                        <th scope="col">Subject</th><th scope="col">Semester</th>
                        <th scope="col" className="subject-records-table__credits">Credits</th><th scope="col">Grade</th>
                      </tr></thead>
                      <tbody>{preview.rows.map(row => {
                        const editable = row.state === 'READY' || row.state === 'GRADE_UNRECOGNIZED';
                        const grade = grades[row.id] ?? row.gradeOnPdf;
                        const allowed = preview.allowedGrades.includes(grade);
                        const fixed = row.state === 'GRADE_UNRECOGNIZED' && allowed;
                        const label = row.academicYear === null || row.semesterNo === null
                          ? row.subjectCode : row.subjectCode + ' ' + row.academicYear + ' Semester ' + row.semesterNo;
                        const name = subjectNames?.get(row.subjectCode.toUpperCase());
                        const note = (fixed ? 'Grade fixed' : rowMessages[row.state]);
                        return <tr key={row.id}>
                          <td className="subject-records-table__choice-cell">
                            <label className="subject-records-table__choice">
                              <input type="checkbox" checked={selected.has(row.id)} disabled={!editable || !allowed}
                                aria-describedby={'uc26-note-' + row.id}
                                onChange={event => choose(row.id, event.currentTarget.checked)} />
                              <span className="p001-sr-only">Import {label}</span>
                            </label>
                          </td>
                          <th scope="row">
                            {name ? <>{name}<span className="uc26-code">{row.subjectCode}</span></> : row.subjectCode}
                            <small id={'uc26-note-' + row.id} className="subject-records-table__notice uc26-note">
                              <span className={'subject-records-table__status ' + pillClass(row.state, fixed)}>{note}</span>
                              {row.source.page !== null && <span className="uc26-page"> · page {row.source.page}</span>}
                            </small>
                          </th>
                          <td className="uc26-nowrap">{row.academicYear === null || row.semesterNo === null
                            ? 'Undated' : row.academicYear + ' Sem ' + row.semesterNo}</td>
                          <td className="subject-records-table__credits">{row.creditsOnPdf}</td>
                          <td>{editable ? <select aria-label={'Grade for ' + label} value={grade} onChange={event => {
                            const corrected = event.currentTarget.value;
                            setGrades(current => ({ ...current, [row.id]: corrected }));
                            if (!preview.allowedGrades.includes(corrected)) choose(row.id, false);
                          }}>
                            {!preview.allowedGrades.includes(row.gradeOnPdf) && <option value={row.gradeOnPdf}>{row.gradeOnPdf} (not valid)</option>}
                            {preview.allowedGrades.map(option => <option key={option} value={option}>{option}</option>)}
                          </select> : grade}</td>
                        </tr>;
                      })}</tbody>
                    </table>
                  </div>
                </div>
              </>}
            {preview.issues.length > 0 && <div className="uc26-issues">
              <h3 id="uc26-issues">Rows we couldn't read</h3>
              <p className="p001-help">Add these by hand if needed.</p>
              <ul aria-labelledby="uc26-issues">{preview.issues.map((issue, index) =>
                <li key={index}>{needsOwnership && issue.code === 'CONFLICTING_ATTEMPT'
                  ? 'Conflicting results listed for one subject' : issueMessages[issue.code]}
                {issue.source.page === null ? '' : ' (page ' + issue.source.page + ')'}</li>,
              )}</ul>
            </div>}
          </> : <>
            <p>Upload your Keputusan Keseluruhan or curriculum PDF from SMP. Max 2 MB.</p>
            <label>PDF file<input ref={uploadInput} type="file" accept=".pdf,application/pdf"
              onChange={event => chooseFile(event.currentTarget.files?.[0])} /></label>
          </>}
        </fieldset>
        <p className="p001-help uc26-busy" role="status">{busy ? (preview ? 'Importing…' : 'Reading your PDF. This can take a few seconds.') : ''}</p>
        <div className="p001-actions uc26-actions">
          <button className="p001-cancel" type="button" disabled={busy} onClick={() => dialog.current?.close()}>Cancel</button>
          {preview && <button className="p001-action" type="button" disabled={busy} onClick={() => { reset(); heading.current?.focus(); }}>Choose another file</button>}
          <button className="p001-primary" type="submit"
            disabled={disabled || busy || (preview ? !count || (needsOwnership && !ownCurriculumResults) : !file)}>{submitLabel}</button>
        </div>
      </form>
    </dialog>
  </>;
}
