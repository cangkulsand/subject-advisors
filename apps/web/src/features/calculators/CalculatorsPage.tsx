import { useEffect, useState } from 'react';
import type { ProfileOptions } from '../../../../api/src/modules/profile/contracts';
import type { AcademicRecord } from '../../../../api/src/modules/records/contracts';
import type { AcademicClient } from '../profile/client';
import { readPageData } from '../offerings/response';
import { Budget } from './BudgetCalculator';
import { Cgpa } from './CgpaSimulator';
import type { Catalogue } from './Inputs';
import './calculators.css';

async function loadCatalogue(api: AcademicClient, signal: AbortSignal): Promise<Catalogue> {
  const [options, records, offerings] = await Promise.all([
    api<ProfileOptions>('/api/profile/options', { signal }),
    api<AcademicRecord[]>('/api/academic-records', { signal }),
    api<unknown>('/api/semester-offerings', { signal }).then(readPageData).catch(() => null),
  ]);
  const subjects = options.subjects;
  const saved = offerings?.selection?.curriculumSubjectIds ?? [];
  const selected = offerings?.subjects.filter(item => saved.includes(item.curriculumSubjectId)) ?? [];
  const picks = subjects.filter(s => selected.some(item =>
    item.subjectId ? item.subjectId === String(s.subjectId) : item.code === s.subjectCode));
  const pickNotice = !offerings ? 'Saved picks unavailable. Choose subjects from your curriculum.'
    : saved.length !== picks.length ? 'Some saved picks could not be matched. Check your subjects.'
    : !saved.length ? 'No saved picks for this semester.' : '';
  return { subjects, records, picks, pickNotice };
}

export function CalculatorsPage({ api }: { api: AcademicClient }) {
  const [catalogue, setCatalogue] = useState<Catalogue>();
  const [retry, setRetry] = useState(0);
  const [failed, setFailed] = useState(false);
  const [mode, setMode] = useState<'fees' | 'cgpa'>('fees');
  useEffect(() => {
    const controller = new AbortController();
    setCatalogue(undefined);
    setFailed(false);
    void loadCatalogue(api, controller.signal).then(data => {
      if (!controller.signal.aborted) setCatalogue(data);
    }).catch(() => { if (!controller.signal.aborted) setFailed(true); });
    return () => controller.abort();
  }, [api, retry]);

  return <section className="s4-calc">
    <header>
      <h1>Student calculators</h1>
      <p>Explore your semester costs and grades. Estimates clear when you leave this page.</p>
    </header>
    {failed ? <div role="alert">Unable to load your subjects and records. <button onClick={() => setRetry(n => n + 1)}>Try again</button></div>
      : !catalogue ? <p role="status">Loading your curriculum…</p>
      : !catalogue.subjects.length ? <p role="status">Your curriculum has no subjects yet. Check your programme with the administrator.</p>
      : <>
        <div className="calc-switch" role="group" aria-label="Calculator">
          <button aria-pressed={mode === 'fees'} onClick={() => setMode('fees')}>Semester budget</button>
          <button aria-pressed={mode === 'cgpa'} onClick={() => setMode('cgpa')}>CGPA impact</button>
        </div>
        <div hidden={mode !== 'fees'}><Budget catalogue={catalogue} /></div>
        <div hidden={mode !== 'cgpa'}><Cgpa catalogue={catalogue} /></div>
      </>}
  </section>;
}
