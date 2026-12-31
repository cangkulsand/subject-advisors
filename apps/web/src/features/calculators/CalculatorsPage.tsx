import { useEffect, useState } from 'react';
import type { ProfileOptions } from '../../../../api/src/modules/profile/contracts';
import type { AcademicRecord } from '../../../../api/src/modules/records/contracts';
import type { AcademicClient } from '../profile/client';
import { readPageData } from '../offerings/response';
import { Budget } from './BudgetCalculator';
import { Cgpa } from './CgpaSimulator';
import type { Catalogue } from './Inputs';
import './calculators.css';

// The budget only needs the curriculum. An unavailable record service must not discard a draft.
function useCalculatorData<T>(api: AcademicClient, path: string, read: (value: unknown) => T) {
  const [data, setData] = useState<T>();
  const [attempt, retry] = useState(0);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    setFailed(false);
    setData(undefined);
    void api<unknown>(path, { signal }).then(read).then(result => {
      if (!signal.aborted) setData(result);
    }).catch(() => { if (!signal.aborted) setFailed(true); });
    return () => controller.abort();
  }, [api, path, read, attempt]);
  return { data, failed, retry: () => retry(n => n + 1) };
}

function readSubjects(value: unknown) {
  const subjects = (value as ProfileOptions).subjects;
  if (!Array.isArray(subjects)) throw new Error('Missing curriculum');
  return subjects;
}

function readRecords(value: unknown) {
  if (!Array.isArray(value)) throw new Error('Missing records');
  return value as AcademicRecord[];
}

function createCatalogue(subjects: ProfileOptions['subjects'], offerings: ReturnType<typeof readPageData> | undefined, retryPicks?: () => void): Catalogue {
  const saved = offerings?.selection?.curriculumSubjectIds ?? [];
  const selected = offerings?.subjects.filter(item => saved.includes(item.curriculumSubjectId)) ?? [];
  const picks = subjects.filter(s => selected.some(item =>
    item.subjectId ? item.subjectId === String(s.subjectId) : item.code === s.subjectCode));
  const pickNotice = retryPicks ? 'Saved offerings unavailable. Add subjects manually.'
    : !offerings ? 'Loading saved offerings…'
    : saved.length !== picks.length ? 'Some saved offerings could not be matched. Check your subjects.'
    : !saved.length ? 'No saved offerings for this semester.' : '';
  return { subjects, picks, pickNotice, retryPicks };
}

export function CalculatorsPage({ api }: { api: AcademicClient }) {
  const [mode, setMode] = useState<'fees' | 'cgpa'>('fees');
  const subjects = useCalculatorData(api, '/api/profile/options', readSubjects);
  const offerings = useCalculatorData(api, '/api/semester-offerings', readPageData);
  const records = useCalculatorData(api, '/api/academic-records', readRecords);
  const catalogue = createCatalogue(subjects.data ?? [], offerings.data, offerings.failed ? offerings.retry : undefined);
  return <section className="s4-calc">
    <header className="calc-heading">
      <h1>Calculators</h1>
      <small>Estimates clear on exit.</small>
    </header>
    {subjects.failed ? <p role="alert">Unable to load your curriculum. <button onClick={subjects.retry}>Try again</button></p>
      : !subjects.data ? <p role="status">Loading your curriculum…</p>
      : !subjects.data.length ? <p role="status">Your curriculum has no subjects yet. Check your programme with the administrator.</p>
      : <>
        <div className="calc-switch" role="group" aria-label="Calculator">
          <button aria-pressed={mode === 'fees'} onClick={() => setMode('fees')}>Semester budget</button>
          <button aria-pressed={mode === 'cgpa'} onClick={() => setMode('cgpa')}>CGPA impact</button>
        </div>
        <div hidden={mode !== 'fees'}><Budget catalogue={catalogue} /></div>
        <div hidden={mode !== 'cgpa'}>
          {records.failed ? <p role="alert">Unable to check previous attempts. <button onClick={records.retry}>Try again</button></p>
            : !records.data ? <p role="status">Checking previous attempts…</p>
            : <Cgpa catalogue={catalogue} records={records.data} />}
        </div>
      </>}
  </section>;
}
