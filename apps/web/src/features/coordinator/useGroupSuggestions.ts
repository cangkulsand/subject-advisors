import { useEffect, useRef, useState } from 'react';
import type { GroupChange, GroupPreview, Placement } from '../../../../../packages/shared/src/forecasting/smart-groups';
import type { Recommendation } from '../../../../../packages/shared/src/forecasting/rule-advice/catalogue';
import type { ForecastScope } from '../../../../../packages/shared/src/forecasting/contracts';
import { CoordinatorApiError, type CoordinatorClient } from './client';
import { errorText } from './coordinator-ui';

export interface GroupSelection {
  data: GroupPreview; ids: number[]; pins: Placement[]; dirty: boolean;
  // A partial approval preserves the displayed placements, but invalidates the old batch revision.
  partial?: boolean;
}
interface Approval {
  label: string;
  changes: (GroupChange & Pick<Recommendation, 'decision' | 'subjectCode'>)[];
}
function initial(data: GroupPreview): GroupSelection {
  return { data, ids: data.changes.map(c => c.subjectId), pins: [], dirty: false };
}

/** The advice table owns the draft until the dialog takes a copy for explicit confirmation. */
export function useGroupSuggestions(client: CoordinatorClient, scope: ForecastScope) {
  const [selection, setSelection] = useState<GroupSelection>();
  // Cancelling a draft must not undo our view of decisions already saved by another coordinator.
  const [decisionRows, setDecisionRows] = useState<GroupPreview['rows']>();
  const [open, setOpen] = useState(false);
  const [approval, setApproval] = useState<Approval>();
  const advice = useRef<AbortController | null>(null);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  const [stale, setStale] = useState(false);
  const active = useRef<AbortController | null>(null);
  const original = useRef<GroupPreview | undefined>(undefined);
  useEffect(() => () => { active.current?.abort(); advice.current?.abort(); }, []);

  function beginAdvice(controller: AbortController) {
    advice.current = controller;
  }
  function endAdvice(controller: AbortController) {
    if (advice.current === controller) advice.current = null;
  }

  function reset(data?: GroupPreview, rows = data?.rows) {
    advice.current?.abort();
    advice.current = null;
    active.current?.abort();
    active.current = null;
    original.current = data;
    setApproval(undefined);
    setDecisionRows(rows);
    setSelection(data && initial(data));
    setPending(false); setStale(false); setError('');
  }
  function edit(id: number, action: 'include' | 'remove' | 'unpin' | number) {
    if (!selection || pending || stale) return;
    const ids = action === 'include' ? [...selection.ids, id]
      : action === 'remove' ? selection.ids.filter(i => i !== id) : selection.ids;
    const pins = selection.pins.filter(p => p.subjectId !== id);
    if (typeof action === 'number') pins.push({ subjectId: id, group: action });
    setSelection({ data: selection.data, ids, pins, dirty: true });
    setError('');
  }
  async function calculate() {
    if (!selection || active.current || stale) return;
    const controller = new AbortController();
    active.current = controller;
    setPending(true); setError('');
    try {
      const data = await client.previewGroups({ scope, subjectIds: selection.ids, pins: selection.pins }, controller.signal);
      if (!controller.signal.aborted) {
        setDecisionRows(data.rows);
        setSelection({ ...selection, data, dirty: false, partial: false });
      }
    } catch (reason) {
      if (controller.signal.aborted) return;
      if (reason instanceof CoordinatorApiError && reason.code === 'DECISION_STALE') {
        setStale(true); setOpen(true);
      } else setError(errorText(reason));
    } finally {
      if (active.current === controller) { active.current = null; setPending(false); }
    }
  }
  async function confirmApproval() {
    if (!selection || !approval?.changes.length || selection.dirty || active.current || stale) return false;
    const controller = new AbortController();
    active.current = controller;
    const { changes } = approval;
    const ids = new Set(changes.map(c => c.subjectId));
    const subset = selection.partial || ids.size !== selection.ids.length;
    // The server revision covers the entire requested batch. Pin the visible positions when
    // previewing a subset so the optimiser cannot move them into a different group.
    const request = { scope, subjectIds: subset ? [...ids] : selection.ids,
      pins: subset ? changes.map(({ subjectId, group }) => ({ subjectId, group })) : selection.pins };
    try {
      const preview = subset ? await client.previewGroups(request, controller.signal) : selection.data;
      if (controller.signal.aborted) return false;
      const expected = new Map(changes.map(c => [c.subjectId, c]));
      // A previous partial save or recalculation can refresh choices before the advice
      // is rerun. Check against the category the coordinator actually saw.
      const valid = preview.maxGroups === selection.data.maxGroups && preview.changes.length === ids.size && preview.changes.every(c => {
        const prior = expected.get(c.subjectId);
        const choice = preview.choices.find(item => item.subjectId === c.subjectId);
        expected.delete(c.subjectId);
        return prior && prior.group === c.group && prior.expectedStatus === c.expectedStatus
          && choice?.decision === prior.decision && choice.subjectCode === prior.subjectCode && choice.status === prior.expectedStatus;
      });
      if (!valid || expected.size) throw new CoordinatorApiError(409, 'DECISION_STALE', 'Offerings changed. Get fresh advice.');
      await client.applyGroups({ ...request, revision: preview.revision,
        changes: preview.changes.map(({ subjectId, group, expectedStatus }) => ({ subjectId, group, expectedStatus })) });
      if (controller.signal.aborted) return false;
      const saved = new Map(changes.map(c => [c.subjectId, c.group]));
      const rows = preview.rows.map(row => saved.has(row.subjectId)
        ? { ...row, status: 'APPROVED' as const, effectiveGroup: saved.get(row.subjectId)! } : row);
      const choices = preview.choices.filter(c => !ids.has(c.subjectId));
      const available = new Set(choices.map(c => c.subjectId));
      const remaining = selection.ids.filter(id => available.has(id));
      original.current = undefined;
      setDecisionRows(rows);
      setSelection(choices.length ? {
        ids: remaining, pins: selection.pins.filter(p => available.has(p.subjectId)), dirty: false, partial: true,
        data: { ...selection.data, rows, choices, locked: preview.locked, revision: '', changes: selection.data.changes.filter(c => available.has(c.subjectId)) },
      } : undefined);
      return true;
    } finally {
      if (active.current === controller) active.current = null;
    }
  }
  function cancel(invalid = false, latest?: GroupPreview) {
    setOpen(false);
    const base = original.current;
    // A newer preview can include someone else's changes. Never restore an obsolete batch on Cancel.
    const sameDecisions = base && latest && base.maxGroups === latest.maxGroups
      && JSON.stringify(base.rows) === JSON.stringify(latest.rows);
    reset(!invalid && !stale && sameDecisions ? base : undefined, latest?.rows);
  }
  return {
    selection, pending, error, open, stale, edit, calculate, reset, beginAdvice, endAdvice,
    decisionRows, discard: () => reset(undefined, decisionRows),
    approval, setApproval, confirmApproval,
    review: () => setOpen(true),
    cancel,
  };
}
export type GroupSuggestions = ReturnType<typeof useGroupSuggestions>;
