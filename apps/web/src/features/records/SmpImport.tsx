import { useEffect, useRef, useState, type FormEvent } from 'react';
import {
  SMP_IMPORT_ROOT, type ImportPreview, type ImportResult, type ImportRowState, type ImportSelection,
} from '../../../../../packages/shared/src/profile/smp-import';
import { errorMessage, type AcademicClient } from '../profile/client';

const rowMessages: Record<ImportRowState, string> = {
  READY: 'Ready to import',
  ALREADY_SAVED: 'Already saved',
  SUBJECT_NOT_FOUND: 'Subject outside the assigned curriculum',
  SEMESTER_NOT_FOUND: 'Semester unavailable in AAS',
  CREDIT_MISMATCH: 'Printed credits differ from the subject catalogue',
  GRADE_UNRECOGNIZED: 'Choose an approved grade or exclude this row',
  UNDATED_CONFLICT: 'An undated manual record requires reconciliation',
  SAVED_CONFLICT: 'A different record exists for this semester',
  PDF_CONFLICT: 'Conflicting values for this attempt in the PDF',
};
const issueMessages: Record<ImportPreview['issues'][number]['code'], string> = {
  UNRECOGNIZED_ROW: 'Unrecognized result row',
  MISSING_SEMESTER: 'Row has no readable semester',
  DUPLICATE_ROW: 'Repeated row omitted',
  CONFLICTING_ATTEMPT: 'Conflicting rows for the same attempt',
};

export function SmpImport({ api, disabled, onSaved }: {
  api: AcademicClient;
  disabled: boolean;
  onSaved: (result: ImportResult) => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const opener = useRef<HTMLButtonElement>(null);
  const uploadInput = useRef<HTMLInputElement>(null);
  const [available, setAvailable] = useState(false);
  const [file, setFile] = useState<File>();
  const [preview, setPreview] = useState<ImportPreview>();
  const [selected, setSelected] = useState(new Set<number>());
  const [grades, setGrades] = useState<Record<number, string>>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    const controller = new AbortController();
    void api<{ enabled: boolean }>(SMP_IMPORT_ROOT + '/status', { signal: controller.signal })
      .then(result => { if (!controller.signal.aborted) setAvailable(result.enabled); })
      .catch(() => { if (!controller.signal.aborted) setAvailable(false); });
    return () => controller.abort();
  }, [api]);

  function reset() {
    if (uploadInput.current) uploadInput.current.value = '';
    setPreview(undefined);
    setFile(undefined);
    setGrades({});
    setSelected(new Set());
    setError('');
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
      setSelected(new Set(result.rows.filter(row => row.state === 'READY').map(row => row.id)));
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
    if (!preview || !selected.size || busy || disabled) return;
    const rows: ImportSelection[] = [...selected].map(id => ({ id, ...(grades[id] ? { grade: grades[id] } : {}) }));
    setBusy(true);
    setError('');
    try {
      const result = await api<ImportResult>(SMP_IMPORT_ROOT + '/confirm', { method: 'POST', body: { token: preview.token, rows } });
      dialog.current?.close();
      onSaved(result);
    } catch (reason) { setError(errorMessage(reason)); }
    finally { setBusy(false); }
  }

  if (!available) return null;
  return <>
    <div className="p001-actions">
      <button ref={opener} className="p001-primary" type="button" disabled={disabled}
        onClick={() => { reset(); dialog.current?.showModal(); }}>Import Academic Results</button>
    </div>
    <dialog ref={dialog} className="p001-records-dialog" aria-labelledby="uc26-heading"
      onCancel={event => { if (busy) event.preventDefault(); }}
      onClose={() => { reset(); opener.current?.focus(); }}>
      <form className="p001-records-dialog__content"
        onSubmit={event => { void (preview ? confirm(event) : readPdf(event)); }} aria-busy={busy}>
        <h2 id="uc26-heading">Import Academic Results</h2>
        {error && <p className="p001-alert" role="alert">{error}</p>}
        <fieldset disabled={busy || disabled}>
          <legend>{preview ? 'Review extracted results' : 'SMP result PDF'}</legend>
          {preview ? <>
            <p>Compare each selected row with the original PDF. You can correct a grade or clear its selection before confirming.</p>
            <div className="uc26-review-table">
              <table className="subject-records-table">
                <caption className="p001-sr-only">Extracted SMP academic results</caption>
                <thead><tr><th scope="col">Import</th><th scope="col">Subject</th><th scope="col">Semester</th><th scope="col">Credits</th><th scope="col">Grade</th><th scope="col">Review</th></tr></thead>
                <tbody>{preview.rows.map(row => {
                  const editable = row.state === 'READY' || row.state === 'GRADE_UNRECOGNIZED';
                  const grade = grades[row.id] ?? row.gradeOnPdf;
                  const allowed = preview.allowedGrades.includes(grade);
                  const label = row.subjectCode + ' ' + row.academicYear + ' Semester ' + row.semesterNo;
                  return <tr key={row.id}>
                    <td><input type="checkbox" checked={selected.has(row.id)} disabled={!editable || !allowed}
                      onChange={event => choose(row.id, event.currentTarget.checked)} aria-label={'Import ' + label} /></td>
                    <th scope="row">{row.subjectCode}</th>
                    <td>{row.academicYear} S{row.semesterNo}</td>
                    <td>{row.creditsOnPdf}</td>
                    <td>{editable ? <select aria-label={'Grade for ' + label} value={grade} onChange={event => {
                      const corrected = event.currentTarget.value;
                      setGrades(current => ({ ...current, [row.id]: corrected }));
                      if (!preview.allowedGrades.includes(corrected)) choose(row.id, false);
                    }}>
                      {!preview.allowedGrades.includes(row.gradeOnPdf) && <option value={row.gradeOnPdf}>{row.gradeOnPdf} (unrecognized)</option>}
                      {preview.allowedGrades.map(option => <option key={option} value={option}>{option}</option>)}
                    </select> : grade}</td>
                    <td>{row.state === 'GRADE_UNRECOGNIZED' && allowed ? 'Grade corrected' : rowMessages[row.state]}
                      {row.source.page !== null && <div>Page {row.source.page}</div>}</td>
                  </tr>;
                })}</tbody>
              </table>
            </div>
            {preview.issues.length > 0 && <ul aria-label="Other rows to check">{preview.issues.map((issue, index) =>
              <li key={index}>{issueMessages[issue.code]}{issue.source.page === null ? '' : ' on page ' + issue.source.page} (converted line {issue.source.line})</li>,
            )}</ul>}
          </> : <>
            <p>Choose the digital Keputusan Keseluruhan PDF downloaded from SMP. Maximum size 2 MiB.</p>
            <label>Result PDF<input ref={uploadInput} type="file" accept=".pdf,application/pdf"
              onChange={event => setFile(event.currentTarget.files?.[0])} /></label>
            {file && <p>Selected file: {file.name}</p>}
          </>}
        </fieldset>
        <div className="p001-actions">
          <button className="p001-cancel" type="button" disabled={busy} onClick={() => dialog.current?.close()}>Cancel import</button>
          <button className="p001-primary" type="submit" disabled={disabled || busy || (preview ? !selected.size : !file)}>
            {busy ? 'Working…' : preview ? 'Confirm selected results (' + selected.size + ')' : 'Read PDF'}
          </button>
        </div>
      </form>
    </dialog>
  </>;
}
