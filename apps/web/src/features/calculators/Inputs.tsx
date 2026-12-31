import { useId, useRef, useState, type ReactNode } from 'react';
import type { SubjectOption } from '../../../../api/src/modules/profile/contracts';
import { DialogHead } from '../../components/dialog/DialogHead';

export interface Catalogue {
  subjects: SubjectOption[];
  picks: SubjectOption[];
  pickNotice: string;
  retryPicks?: () => void;
}

export function Summary({ values, children }: {
  values: { label: string; value: string; tone?: 'good' | 'bad' }[];
  children?: ReactNode;
}) {
  return <section className="calc-summary" aria-label="Live estimate" aria-live="polite" aria-atomic="true">
    <dl>{values.map(({ label, value, tone }) => <div key={label}>
      <dt>{label}</dt><dd className={tone}>
        {value.startsWith('RM ') ? <><span className="calc-currency">RM </span>{value.slice(3)}</> : value}
      </dd>
    </div>)}</dl>
    {children}
  </section>;
}

export function Reset({ name, dirty, clear }: { name: string; dirty: boolean; clear: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const id = useId();
  return <>
    <button className="calc-quiet" aria-label={'Reset ' + name} disabled={!dirty} onClick={() => dialog.current?.showModal()}>
      <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
        <path d="M3 11a9 9 0 1 1 2 7M3 4v7h7"/>
      </svg> Reset
    </button>
    <dialog ref={dialog} aria-labelledby={id} className="calc-dialog">
      <DialogHead onClose={() => dialog.current?.close()}><h2 id={id}>Reset {name}?</h2></DialogHead>
      <p>{name === 'budget' ? 'This clears both options, rates and charges.' : 'This clears your inputs and restores the example grade scale.'}</p>
      <div className="calc-buttons"><button onClick={() => dialog.current?.close()}>Cancel</button>
        <button className="calc-danger" onClick={() => { dialog.current?.close(); clear(); }}>Reset</button></div>
    </dialog>
  </>;
}

export function SubjectPicker({ catalogue, selected, onAdd, label, action }: {
  catalogue: Catalogue; selected: SubjectOption[]; onAdd: (subjects: SubjectOption[]) => void; label: string; action?: string;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const id = useId();
  const [query, setQuery] = useState('');
  const available = catalogue.subjects.filter(s => !selected.some(item => item.subjectId === s.subjectId));
  const picks = catalogue.picks.filter(s => available.includes(s));
  const results = available.filter(s => (s.subjectCode + ' ' + s.subjectName).toLowerCase().includes(query.trim().toLowerCase()));
  function add(subject: SubjectOption) {
    dialog.current?.close();
    onAdd([subject]);
  }
  return <>
    <div className="calc-buttons">
      <button aria-label={action ?? 'Add subject to ' + label} className="calc-primary" aria-haspopup="dialog" disabled={!available.length}
        onClick={() => { setQuery(''); dialog.current?.showModal(); input.current?.focus(); }}>
        {action ?? (available.length ? '+ Add subject' : 'All subjects added')}
      </button>
      {catalogue.retryPicks && <button onClick={catalogue.retryPicks}>Retry saved offerings</button>}
      {picks.length > 0 && <button onClick={() => onAdd(picks)}>Use saved offerings</button>}
    </div>
    {catalogue.pickNotice && <small>{catalogue.pickNotice}</small>}
    <dialog ref={dialog} aria-labelledby={id} className="calc-dialog">
      <DialogHead onClose={() => dialog.current?.close()}><h2 id={id}>{action ?? 'Add subject to ' + label}</h2></DialogHead>
      <input type="search" ref={input} aria-label="Search subjects" placeholder="Search by name or code" value={query}
        onChange={event => setQuery(event.currentTarget.value)}
        onKeyDown={event => {
          if (event.key === 'Enter' && results.length === 1 && !event.nativeEvent.isComposing) {
            event.preventDefault();
            add(results[0]!);
          }
          if (event.key === 'ArrowDown') dialog.current?.querySelector<HTMLButtonElement>('.calc-results button')?.focus();
        }} />
      <div className="calc-results">
        {!results.length && <p role="status">No matching subjects. Try another name or code.</p>}
        {results.map(s => <button key={s.subjectId} onClick={() => add(s)}>
          <SubjectName subject={s} /><span aria-hidden="true">+</span>
        </button>)}
      </div>
    </dialog>
  </>;
}

export function SubjectName({ subject }: { subject: SubjectOption }) {
  return <span className="calc-subject"><strong>{subject.subjectName}</strong>
    <small>{subject.subjectCode} · {subject.creditHours} credits</small></span>;
}

export function Remove({ label, remove }: { label: string; remove: () => void }) {
  return <button className="calc-remove" aria-label={'Remove ' + label} title={'Remove ' + label}
    onClick={event => {
      const button = event.currentTarget;
      const card = button.closest('.calc-card');
      const siblings = [...(card?.querySelectorAll<HTMLButtonElement>('.calc-remove') ?? [])];
      const i = siblings.indexOf(button);
      const next = siblings[i + 1] ?? siblings[i - 1] ?? card?.querySelector<HTMLButtonElement>('.calc-add, .calc-primary');
      remove();
      requestAnimationFrame(() => next?.focus());
    }}>
    <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
      <path d="M6 6l12 12M6 18L18 6" />
    </svg>
  </button>;
}

export function Amount({ label, value, onChange, hint, whole, error }: {
  label: string; value: string; onChange: (s: string) => void; hint?: string; whole?: boolean;
  error?: string;
}) {
  const id = useId();
  return <label>{label}<input inputMode={whole ? 'numeric' : 'decimal'} value={value} autoComplete="off"
    aria-label={label} placeholder={hint} aria-invalid={!!error || undefined} aria-describedby={error ? id : undefined}
    onChange={e => onChange(e.target.value)} />
    {error && <span id={id} className="calc-error">{error}</span>}
  </label>;
}
