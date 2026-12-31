import { useRef, useState } from 'react';
import type { SubjectOption } from '../../../../api/src/modules/profile/contracts';
import { InfoTip } from '../../components/info-tip/InfoTip';
import { estimate, money, sharedCosts, toSen } from './budget';
import { Amount, Remove, Reset, SubjectName, SubjectPicker, Summary, type Catalogue } from './Inputs';

type Estimate = ReturnType<typeof estimate>;
type Charge = { id: number; name: string; amount: string };

function CostsPanel({ id, subjects, change, catalogue, result, rate, comparing, commonError }: {
  id: string; subjects: SubjectOption[]; change: (next: SubjectOption[]) => void; catalogue: Catalogue;
  result: Estimate; rate?: number; comparing: boolean; commonError?: string;
}) {
  return <section className="calc-card" aria-label={'Option ' + id}>
    <div className="calc-heading"><h2>{comparing ? 'Option ' + id : 'Selected subjects'}</h2>
      <span className="calc-count">{subjects.length} {subjects.length === 1 ? 'subject' : 'subjects'}</span>
    </div>
    <SubjectPicker label={'option ' + id} catalogue={catalogue} selected={subjects} onAdd={added => change([...subjects, ...added])} />
    {!subjects.length ? <p className="calc-empty">Add subjects to see their cost.</p> :
      <ul className="calc-list">
        {subjects.map(subject => <li key={subject.subjectId}>
          <SubjectName subject={subject} />
          <strong>{rate !== undefined && subject.creditHours > 0 ? money(rate * subject.creditHours) : '—'}</strong>
          <Remove label={subject.subjectCode + ' from ' + id} remove={() => change(subjects.filter(s => s.subjectId !== subject.subjectId))} />
        </li>)}
      </ul>}
    {result.total !== undefined ? <>
      <div className="calc-pair"><span>Tuition · {result.credits} credits</span><span>{money(result.total - result.fixed)}</span></div>
      <div className="calc-pair"><span>Fixed charges</span><span>{money(result.fixed)}</span></div>
      <div className="calc-pair calc-total"><strong>Estimated cost</strong><strong>{money(result.total)}</strong></div>
      <p className={result.balance < 0 ? 'calc-negative' : 'calc-positive'}>
        {result.balance === 0 ? 'Exactly on budget' : result.balance < 0
          ? money(-result.balance) + ' over budget' : money(result.balance) + ' left in your budget'}
      </p>
    </> : !!subjects.length && !commonError && <p className="calc-error" role="status">{result.error}</p>}
  </section>;
}

function amountError(raw: string, required: boolean) {
  if (!raw.trim()) return required ? 'Enter an amount.' : undefined;
  if (toSen(raw) === undefined) return 'Use RM 0 or more, with up to 2 decimals.';
}

export function Budget({ catalogue }: { catalogue: Catalogue }) {
  const [budget, setBudget] = useState('');
  const [rate, setRate] = useState('');
  const [charges, setCharges] = useState<Charge[]>([]);
  const nextId = useRef(0);
  const [a, setA] = useState<SubjectOption[]>([]);
  const [b, setB] = useState<SubjectOption[]>();
  const [comparing, setComparing] = useState(false);
  const costs = { budget, rate, charges };
  const common = sharedCosts(costs);
  const first = estimate(a, costs);
  const second = b && estimate(b, costs);
  const difference = first.total !== undefined && second?.total !== undefined ? second.total - first.total : undefined;
  const dirty = !!(budget || rate || charges.length || a.length || b);
  const required = !!(a.length || (comparing && b?.length));
  const balance = first.balance;
  const over = balance !== undefined && balance < 0;
  const budgetAmount = toSen(budget);
  const used = first.total !== undefined && budgetAmount ? Math.round(first.total / budgetAmount * 100) : undefined;
  const show = (value?: number) => value === undefined ? '—' : money(value);
  function updateCharge(id: number, patch: Partial<Charge>) {
    setCharges(charges.map(line => line.id === id ? { ...line, ...patch } : line));
  }
  return <>
    <Summary values={comparing ? [
      { label: 'Option A', value: show(first.total) },
      { label: 'Option B', value: show(second?.total) },
      { label: difference === undefined || difference === 0 ? 'Difference' : difference > 0 ? 'B costs more' : 'B costs less',
        value: show(difference === undefined ? undefined : Math.abs(difference)) },
    ] : [
      { label: 'Estimated cost', value: show(first.total) },
      { label: 'Budget', value: show(budgetAmount) },
      { label: over ? 'Over budget' : 'Remaining', value: show(balance === undefined ? undefined : Math.abs(balance)),
        tone: balance === undefined ? undefined : over ? 'bad' : 'good' },
    ]}>
      {!comparing && used !== undefined && <div className="calc-meter">
        <span><i className={over ? 'over' : ''} style={{ width: Math.min(100, used) + '%' }} /></span>
        {used}% used
      </div>}
    </Summary>
    <div className="calc-tools">
      <button className="calc-quiet" aria-expanded={comparing} disabled={!a.length && !b}
        onClick={() => { if (!b) setB([...a]); setComparing(!comparing); }}>
        {comparing ? 'Hide comparison' : b ? 'Show comparison' : 'Compare options'}
      </button>
      <Reset name="budget" dirty={dirty} clear={() => {
        setBudget(''); setRate(''); setCharges([]); setA([]); setB(undefined); setComparing(false);
      }} />
    </div>
    <div className={comparing ? 'calc-stack' : 'calc-columns'}>
      <section className="calc-card">
        <div className="calc-title"><h2>Semester costs</h2>
          <InfoTip title="Semester costs">Use your fee schedule. Both options share the same budget, rate and fixed charges. These estimates do not affect payments or registration.</InfoTip>
        </div>
        <div className="calc-fields">
          <Amount label="Budget (RM)" hint="e.g. 1200" value={budget} error={amountError(budget, required)} onChange={setBudget} />
          <Amount label="Rate per credit (RM)" hint="e.g. 150" value={rate} error={amountError(rate, required)} onChange={setRate} />
        </div>
        {charges.map((charge, i) => <div className="calc-charge" key={charge.id}>
          <label>Charge {i + 1}<input value={charge.name} placeholder="e.g. Services" maxLength={80} autoFocus
            aria-invalid={!!charge.amount && !charge.name.trim() || undefined}
            onChange={e => updateCharge(charge.id, { name: e.target.value })} /></label>
          <Amount label={'Amount ' + (i + 1) + ' (RM)'} value={charge.amount} hint="0.00"
            error={amountError(charge.amount, false)} onChange={amount => updateCharge(charge.id, { amount })} />
          <Remove label={'charge ' + (i + 1)} remove={() => setCharges(charges.filter(line => line.id !== charge.id))} />
        </div>)}
        <button className="calc-add" onClick={() => setCharges([...charges, { id: nextId.current++, name: '', amount: '' }])}>+ Add fixed charge</button>
        {charges.some(c => !c.name.trim() || !c.amount.trim()) && <p className="calc-note" role="status">Enter a name and amount for each charge.</p>}
      </section>
      <div className={comparing ? 'calc-options' : 'calc-stack'}>
        <CostsPanel catalogue={catalogue} id="A" result={first} rate={toSen(rate)} subjects={a} change={setA} comparing={comparing} commonError={common.error} />
        {comparing && b && second && <CostsPanel catalogue={catalogue} id="B" result={second} rate={toSen(rate)} subjects={b} change={setB} comparing commonError={common.error} />}
      </div>
    </div>
  </>;
}
