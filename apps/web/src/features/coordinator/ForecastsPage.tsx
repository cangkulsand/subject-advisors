import { useGroupSuggestions } from './useGroupSuggestions';
import { SmartGroupsDialog } from './SmartGroupsDialog';
import type { GroupRow } from '../../../../../packages/shared/src/forecasting/smart-groups';
import { AdvicePanel } from './AdvicePanel';
import { ClearFilters, FilterMenu, SearchField, SegmentedFilter, TableToolbar } from '../../components/table-toolbar/TableToolbar';
import { useEffect, useId, useLayoutEffect, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { ToastStack } from '../../components/feedback/ToastStack';
import { useToastNotifications } from '../../components/feedback/useToastNotifications';
import { CoordinatorApiError, type CoordinatorClient } from './client';
import {
  ActionDialog, CellLabel, LoadMore, PageHeading, Panel, ScopeFields, chooseScope, errorText, readScope, scopeHref, usePagedList, useRead, when,
  type ChosenScope,
} from './coordinator-ui';
import { SubjectPickersDialog, type PickerListCache } from './SubjectPickersDialog';
import { SubjectRequestsDialog, type RequestListCache } from './SubjectRequestsDialog';
import { SUBJECT_REQUESTS_COORDINATOR_VISIBLE } from '../subject-requests/visibility';
import { SubjectStudentsDialog, type StudentListCache } from './SubjectStudentsDialog';
import { HELP, Help } from './coordinator-help';
import type { ClassType, ForecastContext, ForecastScope } from '../../../../../packages/shared/src/forecasting/contracts';
import { inDemandForecast, type LiveForecast, type LiveSubject } from '../../../../../packages/shared/src/forecasting/live';
import type { MoveImpact, OfferingDecision, OfferingDecisionAuditEntry, OfferingDecisionSet, OfferingDecisionStatus } from '../../../../../packages/shared/src/forecasting/offering-decisions';
import {
  approvedOfferingLabel, effectiveOfferingGroup, formatDecisionAuditChange, isCoreSubjectCategory, MAX_OFFERING_GROUP, offeringGroupLabel, summarizeOfferingGroups,
  type OfferingGroup,
} from '../../../../../packages/shared/src/offerings/groups';
import { IconButton, PagerButtons } from '../../components/icon-button/IconButton';

const statusLabels: Record<OfferingDecisionStatus, string> = { PENDING: 'Pending', APPROVED: 'Approved', REMOVED: 'Not offered' };
const statusClass: Record<OfferingDecisionStatus, string> = { PENDING: 'coordinator-pill-warning', APPROVED: 'coordinator-pill-success', REMOVED: 'coordinator-pill-muted' };
const plural = (count: number, one: string, many = one + 's') => `${count} ${count === 1 ? one : many}`;
const DEFAULT_MAX_GROUPS = 3;

/** One row of the decisions table: a live forecast subject merged with its stored decision (no decision = Pending). Subjects decided earlier but absent from the live forecast have no counts. */
export interface SubjectRow {
  subjectId: number; subjectCode: string; subjectName: string; creditHours: number; classType: ClassType;
  status: OfferingDecisionStatus; group: OfferingGroup; effectiveGroup: OfferingGroup;
  subjectCategory: string | null; isCore: boolean; hasScheduledClass: boolean;
  inForecast: boolean; run: LiveSubject | null;
  /** Students whose curriculum has the subject and who have not passed it; null without a breakdown or outside the forecast. */
  notTaken: number | null;
  /** Supported eligible students; null when the subject is not in the live forecast. */
  eligible: number | null;
}
export function buildRows(
  forecast: LiveForecast,
  decisions: OfferingDecision[],
  requestCounts: OfferingDecisionSet['requestCounts'] = [],
  maxSubjects = DEFAULT_MAX_GROUPS,
): SubjectRow[] {
  const decided = new Map(decisions.map(decision => [decision.subjectId, decision]));
  const rows: SubjectRow[] = forecast.subjects.filter(inDemandForecast).map(subject => {
    const decision = decided.get(subject.subjectId);
    const status = decision?.status ?? 'PENDING';
    const group: OfferingGroup = status === 'APPROVED' ? (decision?.group ?? null) : null;
    const subjectCategory = subject.subjectCategory ?? decision?.subjectCategory ?? null;
    const hasScheduledClass = (subject.hasScheduledClass ?? decision?.hasScheduledClass) !== false;
    return {
      subjectId: subject.subjectId, subjectCode: subject.subjectCode, subjectName: subject.subjectName, creditHours: subject.creditHours, classType: subject.classType,
      status, group, effectiveGroup: status === 'APPROVED' ? effectiveOfferingGroup(group, maxSubjects) : null,
      subjectCategory, isCore: isCoreSubjectCategory(subjectCategory), hasScheduledClass,
      inForecast: true, run: subject,
      notTaken: subject.breakdown ? subject.breakdown.inCurriculum - subject.breakdown.alreadyPassed : null, eligible: subject.supportedEligibleCount,
    };
  });
  const listed = new Set(rows.map(row => row.subjectId));
  for (const decision of decisions) if (!decision.outsideNormalScope && !listed.has(decision.subjectId)) {
    const group: OfferingGroup = decision.status === 'APPROVED' ? (decision.group ?? null) : null;
    const subjectCategory = decision.subjectCategory ?? null;
    rows.push({
      subjectId: decision.subjectId, subjectCode: decision.subjectCode, subjectName: decision.subjectName, creditHours: decision.creditHours, classType: decision.classType,
      status: decision.status, group, effectiveGroup: decision.status === 'APPROVED' ? effectiveOfferingGroup(group, maxSubjects) : null,
      subjectCategory, isCore: isCoreSubjectCategory(subjectCategory), hasScheduledClass: decision.hasScheduledClass !== false,
      inForecast: false, run: null, notTaken: null, eligible: null,
    });
  }
  // A requested subject missing from the forecast still gets a row, so its requests are visible (S4-P004-004).
  for (const requested of requestCounts) if (!requested.outsideNormalScope && !rows.some(row => row.subjectId === requested.subjectId)) {
    const subjectCategory = requested.subjectCategory ?? null;
    rows.push({
      subjectId: requested.subjectId, subjectCode: requested.subjectCode, subjectName: requested.subjectName, creditHours: requested.creditHours, classType: requested.classType,
      status: 'PENDING', group: null, effectiveGroup: null,
      subjectCategory, isCore: isCoreSubjectCategory(subjectCategory), hasScheduledClass: requested.hasScheduledClass !== false,
      inForecast: false, run: null, notTaken: null, eligible: null,
    });
  }
  // A saved decision or an old request must not reintroduce projects or Short-only subjects.
  const hidden = new Set(forecast.subjects.filter(s => s.semesterTypeExcluded || s.hasScheduledClass === false).map(s => s.subjectId));
  return rows.filter(row => row.hasScheduledClass && !hidden.has(row.subjectId));
}

const studentsIcon = <svg className="coordinator-count-icon" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false"><path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/></svg>;
const SORT_LABELS = { eligible: 'Eligible to take', group: 'Group', name: 'Subject name', code: 'Subject code' } as const;
type SubjectSort = keyof typeof SORT_LABELS;
interface SubjectFilters { q: string; type: string; status: string; sort: SubjectSort }
const NO_FILTERS: SubjectFilters = { q: '', type: '', status: '', sort: 'eligible' };
const isNotOffered = (row: Pick<SubjectRow, 'status'>, closed: boolean) => row.status === 'REMOVED' || (closed && row.status === 'PENDING');
function matchesFilters(row: SubjectRow, { q, type, status }: SubjectFilters, closed: boolean) {
  const term = q.trim().toLowerCase();
  if (term && !row.subjectCode.toLowerCase().includes(term) && !row.subjectName.toLowerCase().includes(term)) return false;
  if (type && (row.classType ?? 'NONE') !== type) return false;
  if (status === 'REMOVED') return isNotOffered(row, closed);
  if (status === 'PENDING') return !closed && row.status === 'PENDING';
  if (status && row.status !== status) return false;
  return true;
}
const byName = (left: SubjectRow, right: SubjectRow) => left.subjectName.localeCompare(right.subjectName, undefined, { sensitivity: 'base' }) || left.subjectCode.localeCompare(right.subjectCode);
const groupSortRank = (row: SubjectRow): number => {
  if (row.status !== 'APPROVED') return 99;
  if (typeof row.effectiveGroup === 'number') return row.effectiveGroup;
  if (row.effectiveGroup === 'NONE') return 20;
  return 30; // Not set
};
/** Default order: active subjects first, Not offered always at the bottom (S4-P004-028); within each section, chosen sort applies. */
function sortRows(list: SubjectRow[], sort: SubjectSort, closed: boolean) {
  return [...list].sort((left, right) => {
    const bucket = (isNotOffered(left, closed) ? 1 : 0) - (isNotOffered(right, closed) ? 1 : 0);
    if (bucket !== 0) return bucket;
    return sort === 'code' ? left.subjectCode.localeCompare(right.subjectCode)
      : sort === 'name' ? byName(left, right)
      : sort === 'group' ? (groupSortRank(left) - groupSortRank(right)) || byName(left, right)
      : ((right.eligible ?? -1) - (left.eligible ?? -1)) || byName(left, right);
  });
}
const SUBJECT_PAGE_SIZE = 20;
const classTypeLabel = (classType: ClassType) => classType === 'LAB' ? 'Lab' : classType === 'LECTURE' ? 'Lecture' : 'Class type not set';
const checkIcon = <svg className="coordinator-check-icon" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false"><path d="m5 12 4.5 4.5L19 7"/></svg>;
const chevronIcon = <svg className="coordinator-chevron-icon" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false"><path d="m6 9 6 6 6-6"/></svg>;

/** Scheduled classes use the group menu. Subjects without a class can be offered directly. */
function DecisionToggle({ row, maxSubjects, saving, onDecide, approveOnly = false }: {
  approveOnly?: boolean;
  row: SubjectRow; maxSubjects: number; saving: boolean;
  onDecide: (row: SubjectRow, status: OfferingDecisionStatus, group?: OfferingGroup) => void;
}) {
  const [open, setOpen] = useState(false);
  const [coords, setCoords] = useState<{ top: number; left: number; width: number } | null>(null);
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);
  const menuId = useId();
  const groupCount = Math.max(0, Math.min(Math.floor(maxSubjects), MAX_OFFERING_GROUP));
  const groups = row.hasScheduledClass ? Array.from({ length: groupCount }, (_, index) => index + 1) : [];

  const closeMenu = (restoreFocus = false) => {
    setOpen(false);
    if (restoreFocus) triggerRef.current?.focus({ preventScroll: true });
  };

  const computeCoords = () => {
    const el = triggerRef.current;
    if (!el) return null;
    const rect = el.getBoundingClientRect();
    if (rect.width === 0 && rect.height === 0) return null;
    const menuWidth = Math.max(210, Math.round(rect.width));
    const estimatedHeight = (groups.length + (row.status === 'APPROVED' && !approveOnly ? 1 : 0)) * 42 + 24;
    const spaceBelow = window.innerHeight - rect.bottom;
    const openUp = spaceBelow < estimatedHeight && rect.top > estimatedHeight;
    const top = openUp ? Math.max(12, rect.top - estimatedHeight - 6) : Math.min(window.innerHeight - 60, rect.bottom + 6);
    const left = Math.max(16, Math.min(rect.left, window.innerWidth - menuWidth - 16));
    return { top, left, width: menuWidth };
  };

  useLayoutEffect(() => {
    if (!open) { setCoords(null); return; }
    setCoords(computeCoords());
  }, [open, groupCount, row.status, row.hasScheduledClass]);

  const mounted = open && coords !== null;
  useEffect(() => {
    if (!mounted) return;
    const first = menuRef.current?.querySelector<HTMLButtonElement>('button[aria-checked="true"], button');
    first?.focus({ preventScroll: true });
  }, [mounted]);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: MouseEvent) => {
      const target = event.target as Node | null;
      if (!target) return;
      if (triggerRef.current?.contains(target) || menuRef.current?.contains(target)) return;
      setOpen(false);
    };
    const onViewportChange = (event: Event) => {
      if (event.target instanceof Node && menuRef.current?.contains(event.target)) return;
      const next = computeCoords();
      if (!next) { setOpen(false); return; }
      setCoords(prev => (prev && prev.top === next.top && prev.left === next.left && prev.width === next.width ? prev : next));
    };
    document.addEventListener('mousedown', onPointerDown);
    window.addEventListener('resize', onViewportChange);
    window.addEventListener('scroll', onViewportChange, true);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      window.removeEventListener('resize', onViewportChange);
      window.removeEventListener('scroll', onViewportChange, true);
    };
  }, [open, groupCount, row.status, row.hasScheduledClass]);

  function onMenuKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    if (event.key === 'Escape') {
      event.preventDefault();
      closeMenu(true);
      return;
    }
    if (event.key === 'Tab') {
      setOpen(false);
      return;
    }
    const items = [...(menuRef.current?.querySelectorAll<HTMLButtonElement>('button') ?? [])];
    if (!items.length) return;
    const index = items.indexOf(document.activeElement as HTMLButtonElement);
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      items[(index + 1 + items.length) % items.length]?.focus();
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      items[(index - 1 + items.length) % items.length]?.focus();
    } else if (event.key === 'Home') {
      event.preventDefault();
      items[0]?.focus();
    } else if (event.key === 'End') {
      event.preventDefault();
      items[items.length - 1]?.focus();
    }
  }

  const isApproved = row.status === 'APPROVED';
  const offered = isApproved && row.effectiveGroup === 'NONE' && !row.hasScheduledClass;
  const isNotSet = isApproved && (row.hasScheduledClass ? typeof row.effectiveGroup !== 'number' : !offered);
  const approveLabel = !row.hasScheduledClass ? (offered ? 'Offered' : 'Offer')
    : !isApproved ? 'Approve' : isNotSet ? 'Set group' : offeringGroupLabel(row.effectiveGroup, 'coordinator');
  const approveClass = 'coordinator-decision-option is-approved' + (isNotSet ? ' is-not-set' : '');
  const portalTarget = typeof document !== 'undefined' ? (triggerRef.current?.closest('dialog') ?? document.querySelector('.admin-shell') ?? document.body) : null;

  return <div className="coordinator-decision" role="group" aria-label={`Decision for ${row.subjectCode}`}>
    <button
      ref={triggerRef}
      type="button"
      aria-label={approveOnly ? approveLabel + ' ' + row.subjectCode : undefined}
      className={approveClass}
      data-offering-group={isApproved ? row.effectiveGroup ?? undefined : undefined}
      data-approved={isApproved && !isNotSet ? 'true' : undefined}
      aria-haspopup={row.hasScheduledClass ? 'menu' : undefined}
      aria-expanded={row.hasScheduledClass ? open : undefined}
      aria-pressed={row.hasScheduledClass ? undefined : offered}
      title={offered ? 'Back to pending' : undefined}
      aria-controls={open ? menuId : undefined}
      aria-disabled={saving || undefined}
      onClick={() => {
        if (saving) return;
        if (row.hasScheduledClass) setOpen(value => !value);
        else if (offered) onDecide(row, 'PENDING', null);
        else onDecide(row, 'APPROVED', 'NONE');
      }}
    >
      {isApproved && !isNotSet && checkIcon}
      <span>{approveLabel}</span>
      {row.hasScheduledClass && chevronIcon}
    </button>
    {!approveOnly && <button
      type="button"
      className="coordinator-decision-option is-removed"
      aria-pressed={row.status === 'REMOVED'}
      aria-disabled={saving || undefined}
      onClick={() => { if (!saving) { setOpen(false); onDecide(row, row.status === 'REMOVED' ? 'PENDING' : 'REMOVED', null); } }}
    >
      {statusLabels.REMOVED}
    </button>}
    {open && coords && portalTarget && createPortal(
      <div
        ref={menuRef}
        id={menuId}
        role="menu"
        aria-label={`Choose group for ${row.subjectCode}`}
        className="coordinator-group-menu"
        style={{ top: `${coords.top}px`, left: `${coords.left}px`, minWidth: `${coords.width}px` }}
        onKeyDown={onMenuKeyDown}
      >
        {groups.map(groupNo => {
          const checked = isApproved && row.effectiveGroup === groupNo;
          return <button
            key={groupNo}
            type="button"
            role="menuitemradio"
            aria-checked={checked}
            className="coordinator-group-menu-item"
            data-offering-group={groupNo}
            onClick={() => { closeMenu(true); onDecide(row, 'APPROVED', groupNo); }}
          >
            <span className="coordinator-group-menu-check" aria-hidden="true">{checked ? checkIcon : null}</span>
            <span>Group {groupNo}</span>
          </button>;
        })}
        {isApproved && !approveOnly && <>
          <hr className="coordinator-group-menu-sep"/>
          <button
            type="button"
            role="menuitem"
            className="coordinator-group-menu-item is-pending"
            onClick={() => { closeMenu(true); onDecide(row, 'PENDING', null); }}
          >
            <span className="coordinator-group-menu-check" aria-hidden="true"/>
            <span>Back to pending</span>
          </button>
        </>}
      </div>,
      portalTarget,
    )}
  </div>;
}

/** Read-only status: once selection has closed, a subject still Pending was never offered, so it shows as Not offered. */
function StatusPill({ status, group, closed }: { status: OfferingDecisionStatus; group: OfferingGroup; closed: boolean }) {
  const shown = closed && status === 'PENDING' ? 'REMOVED' : status;
  if (shown === 'APPROVED') {
    const label = approvedOfferingLabel(group);
    return <span data-offering-group={group ?? undefined} className={'admin-pill ' + (group === null ? 'coordinator-pill-warning' : statusClass.APPROVED)}>{label}</span>;
  }
  return <span className={'admin-pill ' + statusClass[shown]}>{statusLabels[shown]}</span>;
}

/**
 * Row motion (owner, S4-P004-010): while a subject saves as Not offered (or is added back) its row fades and slides out;
 * after the reload it flashes as it arrives in the other list. CSS turns the motion off for reduced-motion users.
 */
interface Motion { leaving: number | null; arriving: number | null }
const motionClass = (motion: Motion, row: SubjectRow) => row.subjectId === motion.leaving ? 'is-leaving' : row.subjectId === motion.arriving ? 'is-arriving' : '';

function SubjectCounter({ label, total, core, before }: { before?: number; label: string; total: number; core: number }) {
  return <>
    <div className="coordinator-group-tile-heading">
      <strong className="coordinator-group-tile-title">{label}</strong>
      <span className="coordinator-group-total">{before !== undefined && before !== total && before + " → "}{total}<span className="admin-sr-only"> {total === 1 ? 'subject' : 'subjects'}</span></span>
    </div>
    {total > 0 && <span className="coordinator-group-tile-counts">
      Core {core} · Elective {total - core}
    </span>}
  </>;
}

function GroupSummaryBar({ rows, maxSubjects, closed, before }: { rows: GroupRow[]; before?: GroupRow[]; maxSubjects: number; closed: boolean }) {
  const summary = summarizeOfferingGroups(
    rows.map(row => ({ status: row.status, group: row.effectiveGroup, subjectCategory: row.subjectCategory })),
    maxSubjects,
  );
  const notOffered = rows.filter(row => isNotOffered(row, closed));
  return <div className="coordinator-group-summary-wrap">
    {summary.notSetCount > 0 && <p className="coordinator-warning coordinator-not-set-banner" role="status">
      {closed ? plural(summary.notSetCount, 'approved subject', 'approved subjects') + ' without a group.'
        : summary.notSetCount === 1 ? "1 subject needs a group. Students can't pick it yet." : `${summary.notSetCount} subjects need a group. Students can't pick them yet.`}
    </p>}
    <div className="coordinator-group-summary" role="region" aria-label="Group summary">
      {summary.tiles.map(tile => <div
        key={tile.groupNo}
        data-group-tile={tile.groupNo} data-offering-group={tile.groupNo}
        className={'coordinator-group-tile' + (tile.muted ? ' is-muted' : tile.warning ? ' is-warning' : ' is-ok')}
      >
        <SubjectCounter label={offeringGroupLabel(tile.groupNo)} total={tile.total} core={tile.coreCount} {...(before ? { before: before.filter(r => r.effectiveGroup === tile.groupNo).length } : {})}/>
        {before && tile.total > 0 && <span className="sg-codes">{rows.filter(r => r.effectiveGroup === tile.groupNo).map(r => r.subjectCode).join(" · ")}</span>}
        {tile.warningText && <span className="coordinator-group-tile-warning">{tile.warningText}</span>}
      </div>)}
      <div className="coordinator-group-tile is-not-offered" data-group-tile="REMOVED">
        <SubjectCounter label="Not offered" total={notOffered.length} core={notOffered.filter(row => row.isCore).length}/>
      </div>
    </div>
  </div>;
}

function SubjectTable({ client, scope, rows, maxSubjects, studentCache, pickerCache, requestCache, editable, closed, pickCounts, requestCounts, onDecide, search, saving, motion }: {
  motion: Motion; saving: string | null; search?: { q: string; seq: number } | null;
  client: CoordinatorClient; scope: ForecastScope; rows: SubjectRow[]; maxSubjects: number;
  studentCache: StudentListCache; pickerCache: PickerListCache; requestCache: RequestListCache;
  editable: boolean; closed: boolean; pickCounts: Map<number, number>; requestCounts: Map<number, number>;
  onDecide: (row: SubjectRow, status: OfferingDecisionStatus, group?: OfferingGroup) => void;
}) {
  const [studentsFor, setStudentsFor] = useState<SubjectRow | null>(null), [pickersFor, setPickersFor] = useState<SubjectRow | null>(null), [requestsFor, setRequestsFor] = useState<SubjectRow | null>(null);
  const requestCell = (row: SubjectRow) => {
    const count = requestCounts.get(row.subjectId) ?? 0;
    return count > 0
      ? <button type="button" className="coordinator-count-button" aria-haspopup="dialog" aria-label={`View requests for ${row.subjectCode}`} onClick={() => setRequestsFor(row)}><span className="coordinator-number">{count}</span></button>
      : <span className="coordinator-requests-none">—</span>;
  };
  // All subjects (including Not offered) stay in the main full-width table, with Not offered sorted at the bottom (S4-P004-028).
  const [filters, setFilters] = useState(NO_FILTERS), [requested, setPage] = useState(1), filtering = filters.q !== '' || filters.type !== '' || filters.status !== '';
  const matching = sortRows(rows.filter(row => matchesFilters(row, filters, closed)), filters.sort, closed);
  const pages = Math.max(1, Math.ceil(matching.length / SUBJECT_PAGE_SIZE)), page = Math.min(requested, pages);
  const change = (patch: Partial<SubjectFilters>) => { setFilters(current => ({ ...current, ...patch })); setPage(1); };
  const clear = () => { setFilters(current => ({ ...NO_FILTERS, sort: current.sort })); setPage(1); };
  // A subject picked in the AI advice (S4-P004-001) becomes the table search, whatever page or filter was showing.
  useEffect(() => {
    if (!search) return;
    setFilters(current => ({ ...NO_FILTERS, sort: current.sort, q: search.q })); setPage(1);
    document.getElementById('coordinator-subjects-heading')?.scrollIntoView({ block: 'start' });
  }, [search]); // runs once per pick
  const summaryBar = <GroupSummaryBar rows={rows} maxSubjects={maxSubjects} closed={closed}/>;
  const toolbar = <TableToolbar label="Filter and sort subjects">
    <SegmentedFilter label="Status" value={filters.status} onChange={status => change({ status })} options={[
      { value: '', label: 'All' },
      ...(closed ? [] : [{ value: 'PENDING', label: 'Pending' }]),
      { value: 'APPROVED', label: 'Approved' },
      { value: 'REMOVED', label: 'Not offered' },
    ]}/>
    <FilterMenu groups={[
      { id: 'type', heading: 'Class type', value: filters.type, onChange: type => change({ type }), options: [{ value: 'LECTURE', label: 'Lecture' }, { value: 'LAB', label: 'Lab' }, { value: 'NONE', label: 'Not set' }] },
    ]}/>
    <FilterMenu label="Sort" icon="sort" showValue groups={[{ id: 'sort', heading: 'Sort by', noAll: true, value: filters.sort, onChange: sort => change({ sort: sort as SubjectSort }), options: Object.entries(SORT_LABELS).map(([value, label]) => ({ value, label })) }]}/>
    <SearchField label="Search subjects" value={filters.q} placeholder="Search subject code or name" onChange={q => change({ q })}/>
    {filtering && <ClearFilters onClear={clear}/>}
  </TableToolbar>;
  const requestsDialog = requestsFor && <SubjectRequestsDialog client={client} scope={scope} subjectId={requestsFor.subjectId} subjectCode={requestsFor.subjectCode} editable={editable} approved={requestsFor.status === 'APPROVED'} cache={requestCache} onClose={() => setRequestsFor(null)}/>;
  const pickersDialog = pickersFor && <SubjectPickersDialog client={client} scope={scope} subjectId={pickersFor.subjectId} subjectCode={pickersFor.subjectCode} cache={pickerCache} onClose={() => setPickersFor(null)}/>;
  const studentsDialog = studentsFor && <SubjectStudentsDialog load={signal => client.getLiveSubjectStudents(scope, studentsFor.subjectId, signal)} cacheKey={String(studentsFor.subjectId)} subjectCode={studentsFor.subjectCode} expectedCounted={studentsFor.eligible ?? 0} cache={studentCache} onClose={() => setStudentsFor(null)}/>;
  if (matching.length === 0) return <div className="coordinator-subjects-layout"><div className="coordinator-subjects-main">{summaryBar}{toolbar}<div className="admin-empty" role="status"><p>No subjects match these filters.</p>{filtering && <button type="button" onClick={clear}>Clear filters</button>}</div></div>{studentsDialog}{pickersDialog}{requestsDialog}</div>;
  return <div className="coordinator-subjects-layout"><div className="coordinator-subjects-main">{summaryBar}{toolbar}<div className="admin-table-scroll coordinator-table coordinator-subjects coordinator-decisions" role="region" aria-label="Subjects table" aria-busy={saving !== null} tabIndex={0}>
    <table><thead><tr><th scope="col">Subject</th><th scope="col"><Help label="Not taken yet" text={HELP.notTakenYet}/></th><th scope="col"><Help label="Eligible to take" text={HELP.eligible}/></th><th scope="col"><Help label="Decision" text={HELP.action}/></th>{SUBJECT_REQUESTS_COORDINATOR_VISIBLE && <th scope="col">Requests</th>}{closed && <th scope="col"><Help label="Registered" text={HELP.picked}/></th>}</tr></thead>
      <tbody>{matching.slice((page - 1) * SUBJECT_PAGE_SIZE, page * SUBJECT_PAGE_SIZE).map(row => <tr key={row.subjectId} data-subject={row.subjectCode} data-offering-group={row.status === 'APPROVED' ? row.effectiveGroup ?? undefined : undefined} className={[isNotOffered(row, closed) ? 'is-not-offered' : '', motionClass(motion, row)].filter(Boolean).join(' ') || undefined}>
        <th scope="row"><strong>{row.subjectName}</strong>
          <div className="coordinator-subject-meta">
            <span className="coordinator-subject-code">{row.subjectCode}</span>
            <span className={'admin-pill ' + (row.isCore ? 'coordinator-pill-info' : 'coordinator-pill-muted')}>{row.isCore ? 'Core' : 'Elective'}</span>
            <span className="admin-audit-id">{classTypeLabel(row.classType)} · {plural(row.creditHours, 'credit')}</span>
            {!row.inForecast && <span className="admin-pill coordinator-pill-muted">not in the forecast</span>}
          </div></th>
        <td><CellLabel>Not taken yet</CellLabel><strong className="coordinator-number">{row.notTaken ?? '—'}</strong></td>
        <td><CellLabel>Eligible</CellLabel>{row.run
          ? <button type="button" className="coordinator-count-button" aria-haspopup="dialog" aria-label={`View students for ${row.subjectCode}`} title="View students" onClick={() => setStudentsFor(row)}>
            <span className="coordinator-number">{row.eligible ?? 0}</span>{studentsIcon}</button>
          : <strong className="coordinator-number">{row.eligible ?? '—'}</strong>}</td>
        <td className="coordinator-decision-cell">{editable ? <DecisionToggle row={row} maxSubjects={maxSubjects} saving={saving !== null} onDecide={onDecide}/> : <StatusPill status={row.status} group={row.effectiveGroup} closed={closed}/>}</td>
        {SUBJECT_REQUESTS_COORDINATOR_VISIBLE && <td className="coordinator-requests-cell">{requestCell(row)}</td>}
        {closed && <td className="coordinator-picked-cell"><CellLabel>Registered</CellLabel>{row.status === 'APPROVED'
          ? <><strong className="coordinator-number">{pickCounts.get(row.subjectId) ?? 0}</strong>
            <button type="button" className="coordinator-expander coordinator-students-button" aria-haspopup="dialog" aria-label={`View registered students for ${row.subjectCode}`} onClick={() => setPickersFor(row)}>View students</button></>
          : <strong className="coordinator-number">—</strong>}</td>}
      </tr>)}</tbody></table>
  </div>
  {pages > 1 && <div className="admin-pagination"><span>{filtering ? `${matching.length} of ${rows.length}` : matching.length} subjects · Page {page} of {pages}</span><PagerButtons page={page} pages={pages} onPage={setPage}/></div>}</div>{studentsDialog}{pickersDialog}{requestsDialog}</div>;
}

/** Audit history, collapsed until opened (S4-P004-013, S4-P004-027). Shared by Subjects Offered and Offering History. */
export function AuditTable({ audit }: { audit: ReturnType<typeof usePagedList<OfferingDecisionAuditEntry>> }) {
  const [open, setOpen] = useState(false);
  const headingId = useId(), bodyId = useId();
  return <section className={'admin-card coordinator-audit' + (open ? ' is-open' : '')} aria-labelledby={headingId}>
    <h2 id={headingId} className="coordinator-audit-heading"><button type="button" aria-expanded={open} aria-controls={open ? bodyId : undefined} onClick={() => setOpen(value => !value)}>
      Audit history<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false"><path d="m6 9 6 6 6-6"/></svg></button></h2>
    {open && <div id={bodyId}><Panel error={audit.error} retry={audit.retry} label="audit history">{audit.data && (audit.items.length === 0 ? <p className="admin-empty">No decisions recorded yet.</p> :
      <><div className="admin-table-scroll coordinator-table" role="region" aria-label="Audit history table" tabIndex={0}>
        <table><thead><tr><th scope="col">When</th><th scope="col">Change</th><th scope="col">Subject</th><th scope="col">By</th></tr></thead>
          <tbody>{audit.items.map(entry => <tr key={entry.auditId}><td>{when(entry.recordedAt)}</td><td>{formatDecisionAuditChange(entry)}</td>
            <th scope="row"><strong>{entry.subjectName}</strong><span className="coordinator-subject-code">{entry.subjectCode}</span></th><td className="admin-actor">{entry.recordedBy}{entry.recordedByAdmin ? ' · Admin' : ''}</td></tr>)}</tbody></table></div>
        {audit.loadMoreError && <p className="admin-form-error" role="alert">{audit.loadMoreError}</p>}
        <LoadMore cursor={audit.cursor} busy={audit.loadingMore} onMore={() => void audit.more()} label="Load older entries"/></>)}
    </Panel></div>}
  </section>;
}

/** The selection badge (S4-P004-009): "Not scheduled" / "Opens …" / "Open until …" / "Closed …". */
/** Also used by Student Picks (S4-P004-015). */
export function phaseText(set: Pick<OfferingDecisionSet, 'phase' | 'semester'>) {
  const { selectionOpensAt, selectionClosesAt } = set.semester;
  if (set.phase === 'PLANNING') return selectionOpensAt ? `Opens ${when(selectionOpensAt)}` : 'Not scheduled';
  if (set.phase === 'OPEN') return selectionClosesAt ? `Open until ${when(selectionClosesAt)}` : 'Open';
  return `Closed ${when(selectionClosesAt)}`;
}
/** Selection badge, decision counts as chips, and when the numbers were calculated. Once closed, Pending counts as Not offered. */
/** Also used by the Overview cards (S4-P004-011), without the update time. */
export function StateBar({ set, rows, calculatedAt }: { set: OfferingDecisionSet; rows: SubjectRow[]; calculatedAt?: string }) {
  const closed = set.phase === 'CLOSED', count = (status: OfferingDecisionStatus) => rows.filter(row => row.status === status).length;
  const pending = count('PENDING'), approved = count('APPROVED'), notOffered = rows.filter(row => isNotOffered(row, closed)).length;
  const reviewed = approved + notOffered;
  return <div className="coordinator-state-row">
    <div className="coordinator-state" role="status">
      <span className={'coordinator-state-badge is-' + set.phase.toLowerCase()}><span className="coordinator-state-dot" aria-hidden="true"/>{phaseText(set)}</span>
      <ul className="coordinator-state-chips" aria-label="Decisions">
        {!closed && <li className={pending > 0 ? 'is-pending' : undefined}>{pending} pending</li>}
        <li className="is-approved">{approved} approved</li>
        {notOffered > 0 && <li>{notOffered} not offered</li>}
      </ul>
    </div>
    {calculatedAt && <span className="coordinator-updated">Updated {when(calculatedAt)}</span>}
    {calculatedAt && !closed && rows.length > 0 && <div className="coordinator-progress">
      <span>Subjects reviewed</span>
      <strong>{reviewed} / {rows.length}</strong>
      <progress aria-label="Subjects reviewed" value={reviewed} max={rows.length}
        aria-valuetext={`${reviewed} of ${rows.length} subjects reviewed, ${approved} approved, ${notOffered} not offered`}/>
    </div>}
  </div>;
}
function OfferingHeader({ fields, summary, advice }: { fields: ReactNode; summary?: ReactNode; advice?: ReactNode }) {
  return <div className="coordinator-offered-header">
    <div className="coordinator-forecast-scope">{fields}</div>
    {summary && <div className="coordinator-forecast-state">{summary}</div>}
    {advice ?? <AdvicePanel unavailable/>}
  </div>;
}

/** The live forecast of one scope, with the decision of every subject (S3-P004-032). The semester is always the next Normal one (`targetSemesterId`); there is no snapshot or semester choice. */
function Forecast({ client, scope, scopeFields }: { client: CoordinatorClient; scope: ChosenScope; scopeFields: ReactNode }) {
  const scopeKey = [scope.programmeId, scope.learningCentreId, scope.targetSemesterId].join('|');
  const { toasts, notify, dismissToast, onToastAnimationEnd } = useToastNotifications();
  // Calculated from the students in the system on every read; nothing is stored.
  const forecast = useRead(signal => client.getLiveForecast(scope, signal), 'live|' + scopeKey);
  const decisions = useRead(signal => client.getDecisions(scope, signal), 'decisions|' + scopeKey);
  const audit = usePagedList<OfferingDecisionAuditEntry>(signal => client.listDecisionAudit(scope, { limit: 20 }, signal), cursor => client.listDecisionAudit(scope, { limit: 20, cursor }), 'decision-audit|' + scopeKey);
  const studentCache = useRef<StudentListCache>(new Map()), pickerCache = useRef<PickerListCache>(new Map()), requestCache = useRef<RequestListCache>(new Map()), busy = useRef(false);
  const groups = useGroupSuggestions(client, scope);
  const [adviceSearch, setAdviceSearch] = useState<{ q: string; seq: number } | null>(null);
  const [saving, setSaving] = useState<string | null>(null);
  const [motion, setMotion] = useState<Motion>({ leaving: null, arriving: null }), arrivalTimer = useRef<number | undefined>(undefined);
  useEffect(() => () => window.clearTimeout(arrivalTimer.current), []);
  type Confirm =
    | { kind: 'withdraw'; row: SubjectRow; status: OfferingDecisionStatus; picks: number }
    | { kind: 'move'; row: SubjectRow; targetGroup: number | 'NONE'; impact: MoveImpact };
  const [confirming, setConfirming] = useState<Confirm | null>(null);
  const pickCountOf = (subjectId: number) => decisions.data?.pickCounts.find(item => item.subjectId === subjectId)?.pickCount ?? 0;

  /** Ask before withdrawing a registered subject while open, or before moving an approved subject that students registered. */
  async function request(row: SubjectRow, status: OfferingDecisionStatus, group: OfferingGroup = null) {
    const picks = pickCountOf(row.subjectId);
    if (decisions.data?.phase === 'OPEN' && row.status === 'APPROVED' && status !== 'APPROVED' && picks > 0) {
      setConfirming({ kind: 'withdraw', row, status, picks });
      return;
    }
    if (row.status === 'APPROVED' && status === 'APPROVED' && group !== null) {
      if (row.effectiveGroup === group) return;
      if (picks > 0) {
        if (busy.current) return;
        busy.current = true; setSaving('');
        try {
          const impact = await client.getMoveImpact(scope, row.subjectId, group);
          setConfirming({ kind: 'move', row, targetGroup: group, impact });
        } catch (error) {
          notify(errorText(error), 'danger');
        } finally { busy.current = false; setSaving(null); }
        return;
      }
    }
    void decide(row, status, group);
  }
  const live = forecast.data, set = decisions.data;
  const maxSubjects = set?.semester.maxSubjects ?? DEFAULT_MAX_GROUPS;
  // Student and picker lists hold personal data: memory only, dropped when the scope changes or the page is left (Refresh clears them too).
  useEffect(() => { const students = studentCache.current, pickers = pickerCache.current, requests = requestCache.current; students.clear(); pickers.clear(); requests.clear(); return () => { students.clear(); pickers.clear(); requests.clear(); }; }, [scopeKey]);

  /** Applies one decision or group move; a toast confirms it and a stale or locked answer reloads decisions. */
  async function decide(row: SubjectRow, status: OfferingDecisionStatus, group: OfferingGroup = null) {
    if (busy.current) return;
    busy.current = true; setSaving('');
    // Moving between the table and the Not offered list: animate the row out now and in after the reload.
    const moves = (status === 'REMOVED') !== (row.status === 'REMOVED');
    if (moves) setMotion({ leaving: row.subjectId, arriving: null });
    let arrived = false;
    try {
      const outcome = await save(row, status, group);
      if (outcome) {
        groups.reset();
        await Promise.all([decisions.reload(), audit.refresh()]);
        // Only a saved move animates in; a stale or locked answer shows the other session's state without motion (review).
        if (moves && outcome === 'saved') { arrived = true; setMotion({ leaving: null, arriving: row.subjectId }); window.clearTimeout(arrivalTimer.current); arrivalTimer.current = window.setTimeout(() => setMotion({ leaving: null, arriving: null }), 1600); }
      }
    } finally { busy.current = false; setSaving(null); if (!arrived) setMotion({ leaving: null, arriving: null }); }
  }
  /** One decision; false when it failed in a way that needs no reload. */
  async function save(row: SubjectRow, status: OfferingDecisionStatus, group: OfferingGroup): Promise<'saved' | 'reload' | false> {
    try {
      const result = await client.decide({
        scope, subjectId: row.subjectId, status, expectedStatus: row.status,
        group: status === 'APPROVED' ? group : null,
        expectedGroup: row.status === 'APPROVED' ? row.effectiveGroup : null,
        importBatchId: null,
      });
      // While selection is open, taking an approved subject away withdraws it from the students who registered it.
      if (result.phase === 'OPEN' && result.beforeStatus === 'APPROVED' && result.afterStatus !== 'APPROVED') {
        notify(result.affectedPicks > 0 ? `${row.subjectCode} withdrawn. ${plural(result.affectedPicks, 'student')} who registered it will see a note.` : `${row.subjectCode} withdrawn.`);
      } else if (result.afterStatus === 'APPROVED' && (result.afterGroup ?? group) === 'NONE') {
        notify(row.subjectCode + ' offered.');
      } else if (result.beforeStatus === 'APPROVED' && result.afterStatus === 'APPROVED' && result.beforeGroup !== result.afterGroup) {
        const targetLabel = offeringGroupLabel(result.afterGroup ?? group, 'coordinator');
        const clashes = result.clashingStudents ?? 0;
        if (clashes > 0) {
          notify(
            `${row.subjectCode} moved to ${targetLabel}. ${plural(clashes, 'student')} now ${clashes === 1 ? 'has' : 'have'} a clash.`,
            'warning',
            { label: 'Student Registrations', href: scopeHref('/coordinator/student-picks', scope) },
          );
        } else {
          notify(`${row.subjectCode} moved to ${targetLabel}.`, 'success');
        }
      } else if (result.beforeStatus !== result.afterStatus) {
        notify(result.afterStatus === 'APPROVED' ? `${row.subjectCode} approved (${offeringGroupLabel(result.afterGroup ?? group, 'coordinator')}).`
          : result.afterStatus === 'REMOVED' ? `${row.subjectCode} not offered.`
          : result.beforeStatus === 'REMOVED' ? `${row.subjectCode} added back.` : `${row.subjectCode} set back to pending.`);
      }
    } catch (error) {
      if (error instanceof CoordinatorApiError && error.code === 'DECISION_STALE') notify('This subject was changed by someone else; reloaded.', 'warning');
      else if (error instanceof CoordinatorApiError && ['SEMESTER_READ_ONLY', 'SELECTION_CLOSED'].includes(error.code)) notify(error.message, 'warning');
      else { notify(errorText(error), 'danger'); return false; }
      return 'reload';
    }
    return 'saved';
  }
  const reloadTables = async () => {
    studentCache.current.clear(); pickerCache.current.clear(); requestCache.current.clear();
    await Promise.all([forecast.reload(), decisions.reload(), audit.refresh()]);
  };
  const refresh = () => { groups.reset(); void reloadTables(); };
  const approval = groups.approval;

  // The server forecasts the next Normal semester at the time of the read; decisions use the semester the page opened with.
  const shifted = live !== undefined && live !== null && live.targetSemesterId !== scope.targetSemesterId;
  const rows = live && set && !shifted ? buildRows(live, set.decisions, SUBJECT_REQUESTS_COORDINATOR_VISIBLE ? set.requestCounts : [], maxSubjects) : null;
  return <>
    <section className="admin-card coordinator-forecast-card" aria-labelledby="coordinator-subjects-heading">
      <OfferingHeader fields={scopeFields}
        summary={set && rows && live && <StateBar set={set} rows={rows} calculatedAt={live.calculatedAt}/>}
        advice={set && rows && rows.length > 0 ? <AdvicePanel key={scopeKey} client={client} scope={scope} rows={rows} editable={set.editable} groups={groups} saving={saving !== null}
          onPick={code => {
            setAdviceSearch(current => ({ q: code, seq: (current?.seq ?? 0) + 1 }));
            document.getElementById('coordinator-subjects-heading')?.scrollIntoView({ block: 'center' });
          }}
          decide={(row, status, close) => status === 'APPROVED'
            ? <DecisionToggle row={row} maxSubjects={maxSubjects} saving={saving !== null} approveOnly
                onDecide={(target, next, group) => { close?.(); void request(target, next, group); }}/>
            : <button type="button" className="ra-table" aria-label={"Don't offer " + row.subjectCode} disabled={saving !== null}
                onClick={() => { close?.(); void request(row, 'REMOVED'); }}>Don’t offer</button>}/> : null}/>
      <div className="admin-card-title"><div><h2 id="coordinator-subjects-heading">Demand forecast</h2></div>
        <div className="sg-tools">
          <IconButton icon="refresh" label="Refresh" onClick={refresh}/>
        </div>
      </div>
      {groups.open && set && <SmartGroupsDialog initial={groups.selection} outdated={groups.stale} key={scopeKey} scope={scope} semester={set.semester} client={client}
        onCancel={groups.cancel} onSaved={count => {
          groups.cancel(true); refresh(); notify(plural(count, 'subject') + ' assigned.', 'success');
        }} onUncertain={async () => { await Promise.all([decisions.reload(), audit.refresh(), forecast.reload()]); }}
        summary={(rows, before, max) => <GroupSummaryBar rows={rows} before={before} maxSubjects={max} closed={false}/>}/>}
      {shifted && <p className="admin-form-error" role="alert">The target semester changed since this page was opened. Reload the page to see the new semester.</p>}
      <Panel error={forecast.error ?? decisions.error} retry={() => { forecast.retry(); decisions.retry(); }} label="forecast">{rows && live && set && <>
        {live.studentsInScope === 0 && <p className="admin-empty">No students in this programme and learning centre yet.</p>}
        {rows.length === 0 ? live.studentsInScope > 0 && <p className="admin-empty">No subjects are forecast for this scope.</p>
        : <SubjectTable client={client} scope={scope} rows={rows} maxSubjects={maxSubjects} studentCache={studentCache.current} pickerCache={pickerCache.current} requestCache={requestCache.current} editable={set.editable} closed={set.phase === 'CLOSED'} pickCounts={new Map(set.pickCounts.map(item => [item.subjectId, item.pickCount]))} requestCounts={new Map(set.requestCounts.map(item => [item.subjectId, item.requestCount]))} onDecide={request} saving={saving} search={adviceSearch} motion={motion}/>}</>}
      </Panel>
    </section>
    <AuditTable audit={audit}/>
    {approval && set?.editable && <ActionDialog title={`Approve ${plural(approval.changes.length, 'subject')}?`}
      reasonLabel={null} confirmLabel="Confirm" onCancel={() => groups.setApproval(undefined)}
      description={<>
        <strong>{approval.label}</strong> · {scope.programmeLabel} · {scope.centreLabel}
        <p>{approval.changes.map(c => c.subjectCode).join(', ')}</p>
      </>}
      onSubmit={async () => {
        try {
          if (await groups.confirmApproval()) {
            // Keep the confirmation busy until the counts and audit reflect this batch.
            await reloadTables();
            groups.setApproval(undefined);
            notify(plural(approval.changes.length, 'subject') + ' approved.', 'success');
          }
        } catch (error) {
          await reloadTables();
          groups.reset();
          notify(error instanceof CoordinatorApiError && error.code === 'DECISION_STALE'
            ? 'Offerings changed. Run Advise me again.' : 'Approval could not be confirmed. Check the refreshed offerings.', 'warning');
        }
      }}/>}
    {confirming?.kind === 'withdraw' && <ActionDialog title={`Withdraw ${confirming.row.subjectCode}?`} confirmLabel="Withdraw" danger reasonLabel={null}
      description={`${plural(confirming.picks, 'student')} registered it. They will see a note.`} onCancel={() => setConfirming(null)}
      onSubmit={async () => { const { row, status } = confirming; setConfirming(null); await decide(row, status, null); }}/>}
    {confirming?.kind === 'move' && <ActionDialog title={confirming.targetGroup === 'NONE' ? 'Offer ' + confirming.row.subjectCode + ' without a scheduled class?' : `Move ${confirming.row.subjectCode} to ${offeringGroupLabel(confirming.targetGroup, 'coordinator')}?`} confirmLabel="Move" reasonLabel={null}
      description={`${plural(confirming.impact.pickedCount, 'student')} registered it. ${confirming.impact.clashingStudents > 0 ? `${confirming.impact.clashingStudents} will have a clash.` : 'No student will have a clash.'}`} onCancel={() => setConfirming(null)}
      onSubmit={async () => { const { row, targetGroup } = confirming; setConfirming(null); await decide(row, 'APPROVED', targetGroup); }}/>}
    <ToastStack toasts={toasts} onDismiss={dismissToast} onExitAnimationEnd={onToastAnimationEnd}/>
  </>;
}

export function ForecastsPage({ client, search }: { client: CoordinatorClient; search: string }) {
  const context = useRead(signal => client.context(undefined, signal), 'context');
  const { programmeId, learningCentreId } = readScope(search);
  const scope = context.data ? chooseScope(context.data, programmeId, learningCentreId) : null;
  const fields = (data: ForecastContext) => <ScopeFields context={data} path="/coordinator/forecasts" programmeId={programmeId} learningCentreId={learningCentreId}/>;
  return <>
    <PageHeading title="Subjects Offered" text="Review demand and assign groups for next semester."/>
    <Panel error={context.error} retry={context.retry} label="forecast scope">{context.data && (scope
      ? <Forecast key={`${scope.programmeId}-${scope.learningCentreId}-${scope.targetSemesterId}`} client={client} scope={scope} scopeFields={fields(context.data)}/>
      : <section className="admin-card coordinator-forecast-card" aria-label="Forecast scope">
        <OfferingHeader fields={fields(context.data)}/>
      </section>)}
    </Panel>
  </>;
}
