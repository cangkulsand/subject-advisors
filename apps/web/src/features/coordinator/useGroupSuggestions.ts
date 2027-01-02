import { useEffect, useRef, useState } from 'react';
import type { GroupPreview, Placement } from '../../../../../packages/shared/src/forecasting/smart-groups';
import type { ForecastScope } from '../../../../../packages/shared/src/forecasting/contracts';
import { CoordinatorApiError, type CoordinatorClient } from './client';
import { errorText } from './coordinator-ui';

export interface GroupSelection {
  data: GroupPreview; ids: number[]; pins: Placement[]; dirty: boolean;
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
  const [advising, setAdvising] = useState(false);
  const advice = useRef<AbortController | null>(null);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  const [stale, setStale] = useState(false);
  const active = useRef<AbortController | null>(null);
  const original = useRef<GroupPreview | undefined>(undefined);
  useEffect(() => () => { active.current?.abort(); advice.current?.abort(); }, []);

  function beginAdvice(controller: AbortController) {
    advice.current = controller;
    setAdvising(true);
  }
  function endAdvice(controller: AbortController) {
    if (advice.current === controller) { advice.current = null; setAdvising(false); }
  }

  function reset(data?: GroupPreview, rows = data?.rows) {
    advice.current?.abort();
    advice.current = null;
    setAdvising(false);
    active.current?.abort();
    active.current = null;
    original.current = data;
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
        setSelection({ ...selection, data, dirty: false });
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
  function cancel(invalid = false, latest?: GroupPreview) {
    setOpen(false);
    const base = original.current;
    // A newer preview can include someone else's changes. Never restore an obsolete batch on Cancel.
    const sameDecisions = base && latest && base.maxGroups === latest.maxGroups
      && JSON.stringify(base.rows) === JSON.stringify(latest.rows);
    reset(!invalid && !stale && sameDecisions ? base : undefined, latest?.rows);
  }
  return {
    selection, pending, error, open, stale, edit, calculate, reset, beginAdvice, endAdvice, advising,
    decisionRows, discard: () => reset(undefined, decisionRows),
    review: () => setOpen(true),
    cancel,
  };
}
export type GroupSuggestions = ReturnType<typeof useGroupSuggestions>;
