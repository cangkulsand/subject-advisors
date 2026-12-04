import { useMemo, useState } from 'react';
import type { GraduationPlan, PlanningInput } from '../../../../../packages/shared/src/planning/contracts';
import { TalentTree } from '../pathway/TalentTree';
import { planDependencies } from './dependencies';

const STATUS_LABEL: Record<string, string> = {
  COMPLETED: 'Completed', EXEMPTED: 'Exempted', IN_PROGRESS: 'In progress', ELIGIBLE: 'Eligible',
  LOCKED: 'Locked', RECOMMENDED: 'Recommended', REMAINING: 'Remaining', UNKNOWN: 'Not calculated',
};

export function PlanDependencies({ input, plan, baseline }: { input: PlanningInput; plan: GraduationPlan; baseline: GraduationPlan | null }) {
  const { graph, annotations } = useMemo(() => planDependencies(input, plan, baseline), [input, plan, baseline]);
  const [tableOpen, setTableOpen] = useState(false);
  const byId = useMemo(() => new Map(input.subjects.map(s => [String(s.curriculumSubjectId), s])), [input]);
  const labelOf = (id: number) => byId.get(String(id))?.subjectCode ?? String(id);
  // The Plan view toggle already names this view; no heading or lead (student batch 1).
  const moved = Object.values(annotations).some(note => note?.changed);
  return <section className="planning-card planning-dependencies" aria-label="Subject dependencies">
    <div className="planning-deps-canvas"><TalentTree graph={graph} annotations={annotations} /></div>
    {moved && <p className="planning-deps-legend"><span className="planning-deps-sample" aria-hidden="true" />Dashed = moved</p>}
    <button type="button" className="planning-button" aria-expanded={tableOpen} onClick={() => setTableOpen(open => !open)}>Table</button>
    {tableOpen && <div className="planning-table-scroll" role="region" aria-label="Subject dependencies" tabIndex={0}>
      <table className="planning-table">
        <thead><tr><th scope="col">Subject</th><th scope="col">Status</th><th scope="col">Needs</th><th scope="col">With</th><th scope="col">Semester</th><th scope="col">Was</th></tr></thead>
        <tbody>{input.subjects.map(s => {
          const id = String(s.curriculumSubjectId);
          const note = annotations[id]!;
          return <tr key={id} data-subject={s.subjectCode}>
            <th scope="row"><span className="planning-subject-name">{s.subjectName}</span><span className="planning-subject-code">{s.subjectCode}</span></th>
            <td>{STATUS_LABEL[graph.nodes.find(n => n.id === id)!.status]}</td>
            <td>{s.prerequisites.map(labelOf).join(', ') || '—'}</td>
            <td>{(s.corequisites ?? []).map(labelOf).join(', ') || '—'}</td>
            <td>{note.semester}</td>
            <td>{note.baselineSemester ?? '—'}</td>
          </tr>;
        })}</tbody>
      </table>
    </div>}
  </section>;
}
