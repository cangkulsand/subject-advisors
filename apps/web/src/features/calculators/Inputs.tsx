import type { SubjectOption } from '../../../../api/src/modules/profile/contracts';
import type { AcademicRecord } from '../../../../api/src/modules/records/contracts';
export interface Catalogue {
  subjects: SubjectOption[];
  records: AcademicRecord[];
  picks: SubjectOption[];
  pickNotice: string;
}

export function SubjectPicker({ catalogue, selected, onAdd, label }: {
  catalogue: Catalogue; selected: SubjectOption[]; onAdd: (subjects: SubjectOption[]) => void; label: string;
}) {
  const available = catalogue.subjects.filter(s => !selected.some(item => item.subjectId === s.subjectId));
  const picks = catalogue.picks.filter(s => available.includes(s));
  return <>
    <div className="calc-actions">
      <label>Add subject
        <select value="" aria-label={'Add subject to ' + label} disabled={!available.length} onChange={e => {
          const subject = available.find(s => s.subjectId === Number(e.target.value));
          if (subject) onAdd([subject]);
        }}>
          <option value="">{available.length ? 'Choose from curriculum' : 'All subjects added'}</option>
          {available.map(s => <option value={s.subjectId} key={s.subjectId}>{s.subjectName} · {s.subjectCode} · {s.creditHours} cr</option>)}
        </select>
      </label>
      {catalogue.picks.length > 0 && <button disabled={!picks.length} onClick={() => onAdd(picks)}>Add saved picks</button>}
    </div>
    {catalogue.pickNotice && <small>{catalogue.pickNotice}</small>}
  </>;
}

export function SubjectName({ subject }: { subject: SubjectOption }) {
  return <div><strong className="calc-subject">{subject.subjectName}</strong>
    <small className="calc-code">{subject.subjectCode} · {subject.creditHours} credits</small></div>;
}

export function Amount({ label, value, onChange, hint, whole, invalid }: {
  label: string; value: string; onChange: (s: string) => void; hint?: string; whole?: boolean; invalid?: boolean;
}) {
  return <label>{label}<input inputMode={whole ? 'numeric' : 'decimal'} value={value} autoComplete="off"
    placeholder={hint} aria-invalid={invalid || undefined} onChange={e => onChange(e.target.value)} /></label>;
}
