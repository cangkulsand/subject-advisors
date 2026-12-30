import { useState } from 'react';
import type { SubjectOption } from '../../../../api/src/modules/profile/contracts';
import { estimate, money, sharedCosts, toSen, type Costs } from './budget';
import { Amount, SubjectName, SubjectPicker, type Catalogue } from './Inputs';

function CostsPanel({ id, costs, subjects, change, catalogue }: {
  id: string; costs: Costs; subjects: SubjectOption[]; change: (next: SubjectOption[]) => void; catalogue: Catalogue;
}) {
  const result = estimate(subjects, costs);
  const rate = toSen(costs.rate);
  return <section className="calc-card" aria-label={'Option ' + id}>
    <h3>Option {id}</h3>
    <SubjectPicker label={'option ' + id} catalogue={catalogue} selected={subjects} onAdd={added => change([...subjects, ...added])} />
    <ul className="calc-list">
      {subjects.map(subject => <li key={subject.subjectId}>
        <SubjectName subject={subject} />
        <strong>{rate !== undefined && subject.creditHours > 0 ? money(rate * subject.creditHours) : '—'}</strong>
        <button aria-label={'Remove ' + subject.subjectCode + ' from ' + id}
          onClick={() => change(subjects.filter(s => s.subjectId !== subject.subjectId))}>Remove</button>
      </li>)}
    </ul>
    <div aria-live="polite">
      {result.total === undefined ? <p className="calc-note">{!subjects.length ? 'Add your subjects to see a cost breakdown.' : result.error}</p>
        : <>
          <div className="calc-pair"><span>Tuition · {result.credits} credits</span><span>{money(result.total - result.fixed)}</span></div>
          <div className="calc-pair"><span>Fixed charges</span><span>{money(result.fixed)}</span></div>
          <div className="calc-total"><span>Estimated cost</span><strong>{money(result.total)}</strong></div>
          <p className={result.balance < 0 ? 'calc-negative' : 'calc-positive'}>
            {result.balance === 0 ? 'Exactly on budget' : result.balance < 0
              ? money(-result.balance) + ' over budget' : money(result.balance) + ' left in your budget'}
          </p>
        </>}
    </div>
  </section>;
}

const empty: Costs = { budget: '', rate: '', charges: [] };

export function Budget({ catalogue }: { catalogue: Catalogue }) {
  const [costs, setCosts] = useState(empty);
  const [a, setA] = useState<SubjectOption[]>([]);
  const [b, setB] = useState<SubjectOption[]>();
  const { error } = sharedCosts(costs);
  const first = estimate(a, costs);
  const second = b && estimate(b, costs);
  const difference = first.total !== undefined && second?.total !== undefined ? second.total - first.total : undefined;
  function updateCharge(index: number, patch: Partial<Costs['charges'][number]>) {
    setCosts({ ...costs, charges: costs.charges.map((line, i) => i === index ? { ...line, ...patch } : line) });
  }
  return <>
    <div className="calc-heading"><h2>Semester fee and budget calculator</h2>
      <button onClick={() => { setCosts(empty); setA([]); setB(undefined); }}>Reset budget</button>
    </div>
    <section className="calc-card">
      <h3>Semester costs</h3>
      <p>Use your own fee schedule. Both options use the same estimates in Malaysian ringgit.</p>
      <div className="calc-fields">
        <Amount label="Budget (RM)" hint="1200" value={costs.budget}
          invalid={!!costs.budget && toSen(costs.budget) === undefined} onChange={budget => setCosts({ ...costs, budget })} />
        <Amount label="Rate per credit (RM)" hint="150" value={costs.rate}
          invalid={!!costs.rate && toSen(costs.rate) === undefined} onChange={rate => setCosts({ ...costs, rate })} />
      </div>
      {costs.charges.map((charge, i) => <div className="calc-actions" key={i}>
        <label>Charge {i + 1}<input value={charge.name} placeholder="e.g. Student services" maxLength={80}
          onChange={e => updateCharge(i, { name: e.target.value })} /></label>
        <Amount label={'Amount ' + (i + 1) + ' (RM)'} value={charge.amount} hint="0.00"
          invalid={toSen(charge.amount) === undefined} onChange={amount => updateCharge(i, { amount })} />
        <button aria-label={'Remove charge ' + (i + 1)} onClick={() => setCosts({ ...costs, charges: costs.charges.filter((_, k) => k !== i) })}>Remove</button>
      </div>)}
      <button className="calc-add" onClick={() => setCosts({ ...costs, charges: [...costs.charges, { name: '', amount: '' }] })}>+ Add fixed charge</button>
      {error && a.length === 0 && !b?.length && (costs.charges.length > 0 || costs.budget || costs.rate) &&
        <p className="calc-error" role="status">{error}</p>}
    </section>
    <div className="calc-heading">
      <h3>{b ? 'Compare subject lists' : 'Your subject list'}</h3>
      {b ? <button onClick={() => setB(undefined)}>Close comparison</button>
        : <button className="calc-primary" disabled={!a.length} onClick={() => setB([...a])}>Copy A to compare</button>}
    </div>
    {difference !== undefined && <p className="calc-banner" role="status">{difference === 0 ? 'Both options cost the same.'
      : 'Option B costs ' + money(Math.abs(difference)) + (difference > 0 ? ' more' : ' less') + ' than option A.'}</p>}
    <div className={b ? 'calc-columns' : ''}>
      <CostsPanel catalogue={catalogue} id="A" costs={costs} subjects={a} change={setA} />
      {b && <CostsPanel catalogue={catalogue} id="B" costs={costs} subjects={b} change={setB} />}
    </div>
  </>;
}
