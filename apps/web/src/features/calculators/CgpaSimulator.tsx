import { useState } from 'react';
import type { AcademicRecord } from '../../../../api/src/modules/records/contracts';
import { InfoTip } from '../../components/info-tip/InfoTip';
import { Amount, Remove, Reset, SubjectName, SubjectPicker, Summary, type Catalogue } from './Inputs';
import { baselineFor, exampleScale, grades, newPrediction, project, subjectGroups, type Baseline, type Grade, type Prediction } from './cgpa';

const initial: Baseline = { firstTerm: false, cgpa: '', hours: '', qualityPoints: '' };

function Retake({ row, history, update }: {
  row: Prediction; history: AcademicRecord[]; update: (patch: Partial<Prediction>) => void;
}) {
  const code = row.subject.subjectCode;
  return <div className="calc-retake">
    {history.length > 0 && <small>Saved attempts: {history.map(item =>
      [item.academicYear, item.semesterNo && 'S' + item.semesterNo, item.grade || item.status].filter(Boolean).join(' ')).join(' · ')}</small>}
    <label>Previous attempt for {code}
      <select value={row.repeat ? row.treatment : 'new'} onChange={e => {
        const value = e.target.value;
        update({ repeat: value !== 'new', treatment: value === 'count' || value === 'replace' ? value : '' });
      }}>
        <option value="new">No earlier attempt in my GPA</option>
        <option value="">Retake rule unknown</option>
        <option value="count">Count both attempts</option>
        <option value="replace">Replace an earlier attempt</option>
      </select>
    </label>
    {row.repeat && row.treatment === 'replace' && <>
      <p>Use the attempt included in your starting totals. A failed attempt can have GPA hours even with zero earned credits.</p>
      <div className="calc-fields">
        <Amount label={'Old GPA hours for ' + code} whole value={row.priorHours} onChange={priorHours => update({ priorHours })} />
        <Amount label={'Old quality points for ' + code} value={row.priorPoints} onChange={priorPoints => update({ priorPoints })} />
      </div>
    </>}
  </div>;
}

export function Cgpa({ catalogue, records }: { catalogue: Catalogue; records: AcademicRecord[] }) {
  const [base, setBase] = useState(initial);
  const [scale, setScale] = useState(exampleScale);
  const [rows, setRows] = useState<Prediction[]>([]);
  const [advanced, setAdvanced] = useState(false);
  const [focusId, setFocusId] = useState<number>();
  const { isNew, isRepeat } = subjectGroups(records);
  const newSubjects = catalogue.subjects.filter(isNew);
  const repeats = catalogue.subjects.filter(isRepeat);
  const selectedSubjects = rows.map(row => row.subject);
  const saved = catalogue.picks.filter(isNew);

  function addSubjects(subjects: Catalogue['subjects']) {
    const added = subjects.map(subject => newPrediction(subject, isRepeat(subject)));
    setRows([...rows, ...added]);
    setFocusId(added[0]?.subject.subjectId);
  }

  const selected = rows.find(row => row.subject.subjectId === focusId) ?? rows[0];
  const baseline = baselineFor(base, scale);
  const semester = project(base, scale, rows);

  function update(id: number, patch: Partial<Prediction>) {
    if (patch.grade !== undefined) setFocusId(id);
    setRows(rows.map(row => row.subject.subjectId === id ? { ...row, ...patch } : row));
  }
  function resetGrades() {
    setRows(rows.map(row => ({ ...row, grade: '' })));
  }
  const dirty = !!(base.firstTerm || base.cgpa || base.hours || base.qualityPoints || rows.length || scale !== exampleScale);
  const invalidBase = 'error' in baseline;
  const change = semester.change;
  const baselineError = invalidBase && dirty ? baseline.error : undefined;
  return <>
    <Summary values={[
      { label: base.firstTerm ? 'First term' : 'Current CGPA', value: invalidBase || base.firstTerm ? '—' : base.cgpa },
      { label: 'Projected CGPA', value: semester.cgpa ?? '—' },
      { label: base.firstTerm ? 'Semester GPA' : 'Change', value: (base.firstTerm ? semester.semester : change) ?? '—',
        tone: change?.startsWith('−') ? 'bad' : change?.startsWith('+') ? 'good' : undefined },
    ]} />
    <div className="calc-tools">
      <span className="calc-title">{scale === exampleScale ? 'Example 4-point scale' : 'Custom grade points'}
        <InfoTip title="Grade points">Check your programme’s scale before using an estimate. You can adjust grade points under Advanced settings.</InfoTip>
      </span>
      <Reset name="simulator" dirty={dirty} clear={() => {
        setBase(initial); setRows([]); setScale(exampleScale); setFocusId(undefined); setAdvanced(false);
      }} />
    </div>
    <div className="calc-columns calc-cgpa">
      <div className="calc-stack">
      <section className="calc-card">
        <div className="calc-title"><h2>Current results</h2>
          <InfoTip title="GPA credit hours">Use GPA hours from your results statement. Earned credits may exclude failed attempts that still affect your CGPA.</InfoTip>
        </div>
        <label className="calc-check"><input type="checkbox" checked={base.firstTerm}
          onChange={e => setBase({ ...base, firstTerm: e.target.checked })} />First semester with no previous GPA hours</label>
        {!base.firstTerm && <div className="calc-fields">
          <Amount label="Current CGPA" hint="e.g. 3.20" value={base.cgpa} onChange={cgpa => setBase({ ...base, cgpa })} />
          <Amount label="GPA credit hours" hint="e.g. 60" whole value={base.hours} onChange={hours => setBase({ ...base, hours })} />
        </div>}
        <details className="calc-rules" open={advanced} onToggle={event => setAdvanced(event.currentTarget.open)}>
          <summary>Advanced settings</summary>
          {!base.firstTerm && <Amount label="Quality points (optional)" hint="CGPA × GPA hours" value={base.qualityPoints} onChange={qualityPoints => setBase({ ...base, qualityPoints })} />}
          <small>Grade points from 0 to 4, up to two decimal places.</small>
          <div className="calc-fields">{grades.map(g => <Amount key={g} label={g + ' points'} value={scale[g]} onChange={point => setScale({ ...scale, [g]: point })} />)}</div>
        </details>
        {baselineError && <p className="calc-error" role="status">{baselineError}</p>}
        {!base.firstTerm && !invalidBase && !base.qualityPoints.trim() && <small>Estimated from your rounded CGPA.</small>}
      </section>
      <section className="calc-card">
        <div className="calc-heading"><h2>Semester grades</h2>
          {rows.some(r => r.grade) && <button className="calc-quiet" onClick={resetGrades}>Clear predicted grades</button>}
        </div>
        <SubjectPicker catalogue={{ ...catalogue, subjects: newSubjects, picks: saved }}
          action={newSubjects.length === 0 ? 'No new subjects available' : undefined}
          selected={selectedSubjects} label="CGPA simulation" onAdd={addSubjects} />
        {saved.length < catalogue.picks.length && <small>Saved offerings skip previously graded and exempted subjects.</small>}
        {repeats.length > 0 && <>
          <SubjectPicker catalogue={{ subjects: repeats, picks: [], pickNotice: '' }}
            selected={selectedSubjects} label="CGPA simulation" action="Retake / Retarget" onAdd={addSubjects} />
          <small>Choose a failed subject to retake or a completed subject to target a higher grade.</small>
        </>}
        <ul className="calc-list">
          {rows.map(row => {
            const { subject } = row;
            const history = records.filter(r => r.subjectId === subject.subjectId);
            return <li key={subject.subjectId}>
              <SubjectName subject={subject} />
              <label>Grade<select aria-label={'Grade for ' + subject.subjectCode} value={row.grade}
                onChange={e => update(subject.subjectId, { grade: e.target.value as Grade | '' })}>
                <option value="">Select</option>
                {grades.map(g => <option key={g}>{g}</option>)}
              </select></label>
              <Remove label={subject.subjectCode} remove={() => {
                setRows(rows.filter(r => r !== row));
                if (selected === row) setFocusId(undefined);
              }} />
              {(history.length > 0 || row.repeat) ?
                <Retake row={row} history={history} update={patch => update(subject.subjectId, patch)} />
                : <button className="calc-link" aria-label={'Taking this again? ' + subject.subjectCode} onClick={() => update(subject.subjectId, { repeat: true })}>Taking this again?</button>}
            </li>;
          })}
        </ul>
        {!rows.length && <p className="calc-empty">Add subjects and choose your predicted grades.</p>}
        {!invalidBase && rows.length > 0 && <div aria-live="polite">
          {semester.cgpa === undefined ? <p className="calc-note">{semester.error}</p> :
            <div className="calc-pair calc-total"><span>Semester GPA · {semester.semesterHours} hours</span><strong>{semester.semester}</strong></div>}
        </div>}
      </section>
      </div>
      <section className="calc-card calc-impact">
        <h2>What if I get…?</h2>
        {!selected ? <p className="calc-empty">Add a subject to compare all {grades.length} grades.</p> : <>
          <label>Compare one subject<select value={selected.subject.subjectId} onChange={e => setFocusId(Number(e.target.value))}>
            {rows.map(({ subject }) => <option key={subject.subjectId} value={subject.subjectId}>{subject.subjectCode} · {subject.subjectName}</option>)}
          </select></label>
          <small>Only {selected.subject.subjectCode} affects these estimates.</small>
          {!invalidBase &&
            <GradeComparison row={selected} base={base} scale={scale} hideError={semester.error} />}
        </>}
      </section>
    </div>
  </>;
}

function GradeComparison({ row, base, scale, hideError }: { row: Prediction; base: Baseline; scale: typeof exampleScale; hideError?: string }) {
  const outcomes = grades.map(grade => ({ grade, value: project(base, scale, [{ ...row, grade }]) }));
  const problem = outcomes.find(o => o.value.error);
  if (problem && problem.value.error === hideError) return null;
  if (problem) return <p role="status" className="calc-note">{problem.value.error}</p>;
  return <table aria-label="Grade impact" className="calc-table">
    <thead><tr><th scope="col">Grade</th><th scope="col">Points</th><th scope="col">CGPA</th>{!base.firstTerm && <th scope="col">Change</th>}</tr></thead>
    <tbody>{outcomes.map(({ grade, value }) => <tr key={grade} className={row.grade === grade ? 'calc-chosen' : ''}>
      <th scope="row">{grade}</th><td>{Number(scale[grade]).toFixed(2)}</td><td><strong>{value.cgpa}</strong></td>
      {!base.firstTerm && <td className={value.change?.startsWith('−') ? 'calc-negative' : value.change?.startsWith('+') ? 'calc-positive' : ''}>{value.change}</td>}
    </tr>)}</tbody>
  </table>;
}
