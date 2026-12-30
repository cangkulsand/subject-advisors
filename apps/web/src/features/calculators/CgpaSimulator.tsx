import { useState } from 'react';
import { Amount, SubjectName, SubjectPicker, type Catalogue } from './Inputs';
import { baselineFor, exampleScale, grades, newPrediction, project, type Baseline, type Grade, type Prediction } from './cgpa';

const initial: Baseline = { firstTerm: false, cgpa: '', hours: '', qualityPoints: '' };

function Retake({ row, history, update }: {
  row: Prediction; history: Catalogue['records']; update: (patch: Partial<Prediction>) => void;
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

export function Cgpa({ catalogue }: { catalogue: Catalogue }) {
  const [base, setBase] = useState(initial);
  const [scale, setScale] = useState(exampleScale);
  const [rows, setRows] = useState<Prediction[]>([]);
  const [focusId, setFocusId] = useState<number>();
  const selected = rows.find(row => row.subject.subjectId === focusId) ?? rows[0];
  const baseline = baselineFor(base, scale);
  const semester = project(base, scale, rows);

  function update(id: number, patch: Partial<Prediction>) {
    setRows(rows.map(row => row.subject.subjectId === id ? { ...row, ...patch } : row));
  }
  function resetGrades() {
    setRows(rows.map(row => ({ ...row, grade: '' })));
  }
  return <>
    <div className="calc-heading"><h2>CGPA impact simulator</h2>
      <button onClick={() => { setBase(initial); setRows([]); setScale(exampleScale); setFocusId(undefined); }}>Reset simulator</button>
    </div>
    <section className="calc-card">
      <h3>Current results</h3>
      <p>Use your statement’s CGPA and GPA hours. Earned credits can exclude failed attempts that still affect your CGPA.</p>
      <label className="calc-check"><input type="checkbox" checked={base.firstTerm}
        onChange={e => setBase({ ...base, firstTerm: e.target.checked })} />First semester with no previous GPA hours</label>
      {!base.firstTerm && <div className="calc-fields">
        <Amount label="Current CGPA" hint="e.g. 3.20" value={base.cgpa} onChange={cgpa => setBase({ ...base, cgpa })} />
        <Amount label="GPA credit hours" hint="e.g. 60" whole value={base.hours} onChange={hours => setBase({ ...base, hours })} />
        <Amount label="Quality points (optional)" hint="CGPA × GPA hours" value={base.qualityPoints} onChange={qualityPoints => setBase({ ...base, qualityPoints })} />
      </div>}
      <details className="calc-rules">
        <summary>Grade points · {grades.map(g => g + ' ' + scale[g]).join(' / ')}</summary>
        <p>These starting values illustrate a 4-point scale. Check your programme’s rules and change them here if needed.</p>
        <div className="calc-fields">{grades.map(g => <Amount key={g} label={g + ' points'} value={scale[g]} onChange={point => setScale({ ...scale, [g]: point })} />)}</div>
      </details>
      <small>Estimates use the example scale unless edited. Enter up to two decimal places. Use whole GPA hours.</small>
      {'error' in baseline && <p className="calc-note" role="status">{baseline.error}</p>}
    </section>
    <div className="calc-columns">
      <section className="calc-card">
        <h3>Semester grades</h3>
        <SubjectPicker catalogue={catalogue} selected={rows.map(row => row.subject)} label="CGPA simulation"
          onAdd={subjects => {
            const added = subjects.map(s => newPrediction(s, catalogue.records.some(r => s.subjectId === r.subjectId)));
            setRows([...rows, ...added]);
            setFocusId(added[0]?.subject.subjectId);
          }} />
        <ul className="calc-list">
          {rows.map(row => {
            const { subject } = row;
            const history = catalogue.records.filter(r => r.subjectId === subject.subjectId);
            return <li key={subject.subjectId}>
              <SubjectName subject={subject} />
              <label>Grade<select aria-label={'Grade for ' + subject.subjectCode} value={row.grade}
                onChange={e => update(subject.subjectId, { grade: e.target.value as Grade | '' })}>
                <option value="">Select</option>
                {grades.map(g => <option key={g}>{g}</option>)}
              </select></label>
              <button aria-label={'Remove ' + subject.subjectCode} onClick={() => {
                setRows(rows.filter(r => r !== row));
                if (selected === row) setFocusId(undefined);
              }}>Remove</button>
              {(history.length > 0 || row.repeat) ?
                <Retake row={row} history={history} update={patch => update(subject.subjectId, patch)} />
                : <button className="calc-link" onClick={() => update(subject.subjectId, { repeat: true })}>Taking this again?</button>}
            </li>;
          })}
        </ul>
        {rows.length > 0 && <>
          <div aria-live="polite">
            {semester.cgpa === undefined ? <p className="calc-note">{semester.error}</p> :
              <>
                <div className="calc-pair"><span>Semester GPA · {semester.semesterHours} hours</span><strong>{semester.semester}</strong></div>
                <div className="calc-total"><span>Projected CGPA</span><strong>{semester.cgpa}{!base.firstTerm && ' (' + semester.change + ')'}</strong></div>
              </>}
          </div>
          <button onClick={resetGrades}>Clear predicted grades</button>
        </>}
      </section>
      <section className="calc-card calc-impact">
        <h3>What if I get…?</h3>
        {!selected ? <p>Add a subject to compare its five possible outcomes.</p> : <>
          <label>Compare one subject<select value={selected.subject.subjectId} onChange={e => setFocusId(Number(e.target.value))}>
            {rows.map(({ subject }) => <option key={subject.subjectId} value={subject.subjectId}>{subject.subjectName} · {subject.subjectCode} · {subject.creditHours} cr</option>)}
          </select></label>
          <p>Only this subject affects the five estimates below.</p>
          {'error' in baseline ? <p className="calc-note">{baseline.error}</p> :
            <>
              <div className="calc-total"><span>Current CGPA</span><strong>{base.firstTerm ? 'First term' : base.cgpa}</strong></div>
              {!base.firstTerm && !base.qualityPoints.trim() && <small>Approximate starting points from your rounded CGPA.</small>}
              <GradeComparison row={selected} base={base} scale={scale} />
            </>}
        </>}
      </section>
    </div>
  </>;
}

function GradeComparison({ row, base, scale }: { row: Prediction; base: Baseline; scale: typeof exampleScale }) {
  const outcomes = grades.map(grade => ({ grade, value: project(base, scale, [{ ...row, grade }]) }));
  const problem = outcomes.find(o => o.value.error);
  if (problem) return <p role="status" className="calc-note">{problem.value.error}</p>;
  return <table aria-label="Grade impact" className="calc-table">
    <thead><tr><th scope="col">Grade</th><th scope="col">Points</th><th scope="col">CGPA</th>{!base.firstTerm && <th scope="col">Change</th>}</tr></thead>
    <tbody>{outcomes.map(({ grade, value }) => <tr key={grade} className={row.grade === grade ? 'calc-chosen' : ''}>
      <th scope="row">{grade}</th><td>{Number(scale[grade]).toFixed(2)}</td><td><strong>{value.cgpa}</strong></td>
      {!base.firstTerm && <td className={value.change?.startsWith('−') ? 'calc-negative' : value.change?.startsWith('+') ? 'calc-positive' : ''}>{value.change}</td>}
    </tr>)}</tbody>
  </table>;
}
