import { ClearFilters, FilterMenu, SearchField, SegmentedFilter, TableToolbar } from '../../components/table-toolbar/TableToolbar';
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { keepTableRoles } from './academic-ui';
import { AppLink } from '../../app/navigation';
import { AdminApiError, type AdminClient } from './client';
import { AddUserDialog, ReasonDialog, roleLabels as labels } from './AdminUserManagement';
import { StudentProgrammeCard } from './StudentProgrammeCard';
import { CreateDummyUserDialog, ResetDummyPasswordDialog } from './DummyUserDialog';
import type { AcademicSetupClient } from './academic-client';
import { isDummyEmail } from '../../../../../packages/shared/src/admin/dummy';
import { ADMIN_ROLES, SYSTEM_ADMIN_EMAIL_RULE } from '../../../../../packages/shared/src/admin/admin';
import type { AdminAccount, AdminAccountDetail, AdminAuditQuery, AdminInvitation, AdminInvitationStatus, AdminPage, AdminRole, AdminUsersQuery, AdminWaitingUser } from '../../../../../packages/shared/src/admin/admin';
import { IconButton, PagerButtons } from '../../components/icon-button/IconButton';

const invitationLabels: Record<AdminInvitationStatus, string> = { PENDING: 'Pending', ACCEPTED: 'Accepted', REVOKED: 'Revoked', EXPIRED: 'Expired' };
// Audit values are database codes; show them in words. Unknown codes still show as they are (S3-P004-025).
const auditValueLabels: Record<string, string> = { ROLE_DOMAIN: 'Role eligibility policy', OWNER_STUDENT_COORDINATOR: 'Protected owner exception', ACTIVE: 'Active', SUSPENDED: 'Suspended' };
const auditValue = (value: string | null | undefined) => value ? auditValueLabels[value] ?? value : '—';
function day(value: string) { return new Date(value).toLocaleDateString(undefined, { dateStyle: 'medium' }); }
function when(value: string) { return new Date(value).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' }); }
function useRead<T>(load: (signal: AbortSignal) => Promise<T>, key: string) {
  const latest = useRef(load); latest.current = load;
  const [attempt, setAttempt] = useState(0);
  const [state, setState] = useState<{ key: string; data?: T; error?: string }>({ key: '' });
  useEffect(() => {
    const controller = new AbortController(); setState({ key });
    latest.current(controller.signal).then(data => { if (!controller.signal.aborted) setState({ key, data }); }, error => {
      if (!controller.signal.aborted) setState({ key, error: error instanceof AdminApiError ? error.message : 'Administration data could not be loaded. Please retry.' });
    });
    return () => controller.abort();
  }, [key, attempt]);
  return { data: state.key === key ? state.data : undefined, error: state.key === key ? state.error : undefined, retry: () => setAttempt(value => value + 1) };
}
function Panel({ error, retry, children }: { error?: string; retry: () => void; children?: ReactNode }) {
  if (error) return <section className="admin-card admin-error"><p role="alert">{error}</p><button type="button" onClick={retry}>Retry</button></section>;
  if (!children) return <section className="admin-card admin-loading" role="status">Loading administration data…</section>;
  return <>{children}</>;
}
export function PageHeading({ title, text, refresh, action }: { title: string; text: string; refresh?: () => void; action?: ReactNode }) {
  return <header className="admin-page-heading"><div><h1>{title}</h1><p>{text}</p></div>{(refresh || action) && <div className="admin-page-actions">{refresh && <IconButton icon="refresh" label="Refresh data" onClick={refresh}/>}{action}</div>}</header>;
}
export function RolePills({ roles }: { roles: AdminRole[] }) { return <span className="admin-pills">{roles.length ? roles.map(role => <span className={`admin-pill admin-role-${role.toLowerCase()}`} key={role}>{labels[role]}</span>) : <span className="admin-pill">No memberships</span>}</span>; }
function AccessPill({ status }: { status: AdminAccount['accessStatus'] }) { return <span className={`admin-pill admin-status-${status.toLowerCase()}`}>{status === 'ACTIVE' ? 'Active' : 'Suspended'}</span>; }
/** Dummy users (S3-P004-029) are recognised by their +clerk_test sign-in email. */
function DummyPill({ account }: { account: AdminAccount }) { return isDummyEmail(account.identity.email) ? <span className="admin-pill admin-dummy-pill">Dummy</span> : null; }
function Identity({ account }: { account: AdminAccount }) {
  const value = account.identity;
  return <div className="admin-identity"><strong>{value.state === 'available' ? value.name ?? value.email ?? 'Unnamed account' : value.state === 'not_found' ? 'Clerk identity not found' : 'Identity unavailable'}</strong>
    {value.email && <span>{value.email}</span>}<code>{account.clerkUserId}</code></div>;
}
function Pager({ result, onPage }: { result: AdminPage<unknown>; onPage: (page: number) => void }) {
  const pages = Math.max(1, Math.ceil(result.total / result.pageSize));
  return <div className="admin-pagination"><span>{result.total} {result.total === 1 ? 'result' : 'results'} · Page {result.page} of {pages}</span><PagerButtons page={result.page} pages={pages} onPage={onPage}/></div>;
}
function eventLabel(event: { action: string; role: AdminRole | null; kind: string }) {
  const action = ({ GRANT: 'Role granted', REVOKE: 'Role revoked', POLICY_CHANGE: 'Role policy changed', PROTECT_OWNER: 'Owner protected', ACCESS_STATUS_CHANGE: 'Access status changed', ROLE_CHANGE: 'Legacy role changed' } as Record<string, string>)[event.action] ?? event.action.replaceAll('_', ' ').toLowerCase();
  return event.role ? `${action} · ${labels[event.role]}` : action;
}
export function AdminOverviewPage({ client }: { client: AdminClient }) {
  const result = useRead(signal => client.overview(signal), 'overview');
  const data = result.data;
  return <><PageHeading title="Overview" text="Account access, role distribution and academic setup at a glance." refresh={result.retry}/>
    <Panel error={result.error} retry={result.retry}>{data && <>
      <p className="admin-snapshot">Snapshot calculated {when(data.generatedAt)}</p>
      <div className="admin-metrics">{[{ label: 'Total accounts', value: data.accounts.total, href: '/admin/users', link: 'View all accounts' }, { label: 'Active accounts', value: data.accounts.active, href: '/admin/users?status=ACTIVE', link: 'View active accounts' }, { label: 'Suspended accounts', value: data.accounts.suspended, href: '/admin/users?status=SUSPENDED', link: 'View suspended accounts' }].map(item => <AppLink className="admin-card admin-metric" href={item.href} key={item.label}><span>{item.label}</span><strong>{item.value}</strong><small>{item.link} <span aria-hidden="true">→</span></small></AppLink>)}</div>
      <div className="admin-two-columns">
        <section className="admin-card"><h2>Assigned roles</h2><p className="admin-muted">An account can have more than one role.</p><div className="admin-role-counts">{Object.entries(data.roles).map(([role, count]) => <AppLink href={'/admin/users?role=' + role} key={role}><RolePills roles={[role as AdminRole]}/><strong>{count}</strong><span aria-hidden="true">→</span></AppLink>)}</div></section>
        <section className="admin-card"><h2>Academic setup</h2><p className="admin-muted">Configured reference data available to academic features.</p><dl className="admin-readiness">{Object.entries(data.configuration).map(([name, count]) => <div key={name}><dt>{name.charAt(0).toUpperCase() + name.slice(1)}</dt><dd><strong>{count}</strong><span className={`admin-pill ${count ? 'admin-ready' : 'admin-missing'}`}>{count ? 'Configured' : 'Setup needed'}</span></dd></div>)}</dl></section>
      </div>
      <section className="admin-card"><div className="admin-card-title"><div><h2>Recent access activity</h2><p className="admin-muted">Role and access events, without account details.</p></div><AppLink href="/admin/audit">View audit log →</AppLink></div>
        {!data.recentEvents.length ? <p className="admin-empty">No access changes recorded.</p> : <ul className="admin-activity">{data.recentEvents.map(event => <li key={event.eventId}><span className="admin-activity-dot" aria-hidden="true"/><span>{eventLabel(event)}</span><time dateTime={event.occurredAt}>{when(event.occurredAt)}</time></li>)}</ul>}
      </section>
    </>}</Panel></>;
}
function InviteIcon() { return <svg className="admin-btn-icon" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false"><path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M19 8v6M22 11h-6"/></svg>; }
export function AdminUsersPage({ client, academic, search }: { client: AdminClient; academic?: AcademicSetupClient; search: string }) {
  const usersTable = useRef<HTMLTableElement>(null);
  useLayoutEffect(() => keepTableRoles(usersTable.current));
  const parameters = new URLSearchParams(search);
  const [filters, setFilters] = useState<AdminUsersQuery>({ page: 1, q: '', role: ['STUDENT', 'COORDINATOR', 'SYSTEM_ADMIN'].includes(parameters.get('role') ?? '') ? parameters.get('role') as AdminRole : '', status: ['ACTIVE', 'SUSPENDED'].includes(parameters.get('status') ?? '') ? parameters.get('status') as 'ACTIVE' | 'SUSPENDED' : '' });
  const [invited, setInvited] = useState(false), [invitationFilter, setInvitationFilter] = useState<{ page: number; status: AdminInvitationStatus | '' }>({ page: 1, status: 'PENDING' });
  const [term, setTerm] = useState('');
  const [changes, setChanges] = useState(0), [notice, setNotice] = useState<{ text: string; accountId?: number }>(), [adding, setAdding] = useState<boolean | AdminWaitingUser>(false), [dummy, setDummy] = useState(false), [target, setTarget] = useState<AdminInvitation>();
  const showInvitations = invited || !filters.status, invitationQuery = invited ? invitationFilter : { page: 1, status: 'PENDING' as const };
  const accounts = useRead(signal => invited ? Promise.resolve(null) : client.users(filters, signal), 'users:' + changes + ':' + invited + ':' + JSON.stringify(filters));
  const invitations = useRead(signal => showInvitations ? client.listInvitations(invitationQuery, signal) : Promise.resolve(null), 'invitations:' + changes + ':' + showInvitations + ':' + JSON.stringify(invitationQuery));
  // Staff who signed up without an invitation (S3-P004-036); shown in the All view like pending invitations.
  const showWaiting = !invited && !filters.status;
  const waiting = useRead(signal => showWaiting ? client.waitingUsers(signal) : Promise.resolve(null), 'waiting:' + changes + ':' + showWaiting);
  const retry = () => { accounts.retry(); invitations.retry(); waiting.retry(); };
  const needle = filters.q.toLowerCase();
  const invitationRows = (invitations.data?.items ?? []).filter(item => (!needle || item.email.toLowerCase().includes(needle)) && (!filters.role || item.roles.includes(filters.role)));
  const waitingRows = (waiting.data?.items ?? []).filter(item => (!needle || item.email.includes(needle) || (item.name ?? '').toLowerCase().includes(needle)) && (!filters.role || item.role === filters.role));
  const accountRows = accounts.data?.items ?? [], loaded = accounts.data !== undefined && invitations.data !== undefined && (waiting.data !== undefined || waiting.error !== undefined);
  const reset = () => { setTerm(''); setInvited(false); setInvitationFilter({ page: 1, status: 'PENDING' }); setFilters({ page: 1, q: '', role: '', status: '' }); retry(); };
  return <><PageHeading title="Users & Access" text="Find application accounts, add users, and manage invitations. Invitations are valid for 7 days." refresh={retry}
      action={<div className="admin-heading-actions">{/* Batch correction is hidden from this header (owner, 2026-11-30); the page stays at /admin/users/batch. */}{academic && <button type="button" className="admin-icon-button" aria-haspopup="dialog" onClick={() => setDummy(true)}>Create dummy user</button>}<button type="button" className="admin-primary admin-icon-button" aria-haspopup="dialog" onClick={() => setAdding(true)}><InviteIcon/>Add user</button></div>}/>
    <div id="admin-action-status" tabIndex={-1} className="admin-status-region">{notice && <p className="admin-success" role="status">{notice.text} {notice.accountId && <AppLink href={'/admin/users/' + notice.accountId}>View account →</AppLink>}</p>}</div>
    <section className="admin-card admin-users-card" aria-label="Users and invitations">
      <TableToolbar label="Search and filter users" onSubmit={() => { setFilters(old => ({ ...old, page: 1, q: term.trim() })); setInvitationFilter(old => ({ ...old, page: 1 })); }}>
        <SegmentedFilter label="Access" value={invited ? 'INVITED' : filters.status} onChange={value => { setInvited(value === 'INVITED'); setFilters(old => ({ ...old, status: value === 'INVITED' ? '' : value as AdminUsersQuery['status'], page: 1 })); setInvitationFilter({ page: 1, status: 'PENDING' }); }}
          options={[{ value: '', label: 'All' }, { value: 'ACTIVE', label: 'Active' }, { value: 'SUSPENDED', label: 'Suspended' }, { value: 'INVITED', label: 'Invited' }]}/>
        <FilterMenu groups={[
          { id: 'role', heading: 'Role', allLabel: 'All roles', value: filters.role, onChange: role => { setFilters(old => ({ ...old, role: role as AdminUsersQuery['role'], page: 1 })); setInvitationFilter(old => ({ ...old, page: 1 })); }, options: Object.entries(labels).map(([value, label]) => ({ value, label })) },
          ...(invited ? [{ id: 'invitation', heading: 'Invitation status', allLabel: 'All statuses', value: invitationFilter.status, onChange: (status: string) => setInvitationFilter({ page: 1, status: status as AdminInvitationStatus | '' }), options: Object.entries(invitationLabels).map(([value, label]) => ({ value, label })) }] : []),
        ]}/>
        <SearchField label="Search users" maxLength={100} value={term} onChange={setTerm} placeholder="Search name, email or account ID"/>
        {(term !== '' || filters.q !== '' || filters.role !== '' || filters.status !== '' || invited) && <ClearFilters onClear={reset}/>}
      </TableToolbar>
      <Panel error={accounts.error ?? invitations.error} retry={retry}>{loaded && <>
        {accountRows.some(item => item.identity.state !== 'available') && <p className="admin-notice" role="status">Some Clerk identity details are unavailable. Application roles and access status are shown below.</p>}
        {waiting.error && <p className="admin-notice" role="status">Staff waiting for a role could not be listed: {waiting.error}</p>}
        {waiting.data?.truncated && <p className="admin-notice" role="status">Only the newest 500 sign-ins were checked for staff waiting for a role.</p>}
        {!invitationRows.length && !accountRows.length && !waitingRows.length ? <div className="admin-empty"><h2>No accounts found</h2><p>Try a different search or reset your filters.</p><button type="button" onClick={reset}>Reset filters</button></div> : <div className="admin-table-scroll admin-stack" role="region" aria-label="Users and invitations table" tabIndex={0}><table ref={usersTable}><thead><tr><th>Account</th><th>Roles</th><th>Status</th><th>Updated</th><th><span className="admin-sr-only">Actions</span></th></tr></thead>
          {!!waitingRows.length && <tbody><tr className="admin-group-row"><th colSpan={5} scope="colgroup">Waiting for a role ({waitingRows.length})</th></tr>{waitingRows.map(item => <tr key={item.clerkUserId}>
            <td className="admin-wrap" data-label="Account"><div className="admin-identity"><strong>{item.name ?? item.email}</strong>{item.name && <span>{item.email}</span>}<span className="admin-pill admin-waiting-tag">Signed up, no role</span></div></td><td data-label="Roles"><span className="admin-muted">None yet</span></td><td data-label="Status"><span className="admin-pill admin-invite-pending">Waiting</span></td>
            <td data-label="Updated"><span>Signed up <time dateTime={item.signedUpAt} title={when(item.signedUpAt)}>{day(item.signedUpAt)}</time></span></td>
            <td data-label=""><button type="button" className="admin-row-action" aria-haspopup="dialog" onClick={() => setAdding(item)}>Assign role<span className="admin-sr-only"> to {item.email}</span></button></td>
          </tr>)}</tbody>}
          {!!invitationRows.length && <tbody><tr className="admin-group-row"><th colSpan={5} scope="colgroup">Invitations ({invitationRows.length})</th></tr>{invitationRows.map(item => <tr key={item.id}>
            <td className="admin-wrap" data-label="Account"><div className="admin-identity"><strong>{item.email}</strong><span className="admin-pill admin-invite-tag">Invitation</span></div></td><td data-label="Roles"><RolePills roles={item.roles}/></td><td data-label="Status"><span className={`admin-pill admin-invite-${item.status.toLowerCase()}`}>{invitationLabels[item.status]}</span></td>
            <td className="admin-invite-dates" data-label="Updated"><span>Invited <time dateTime={item.createdAt} title={when(item.createdAt)}>{day(item.createdAt)}</time></span><span>Expires <time dateTime={item.expiresAt}>{when(item.expiresAt)}</time></span></td>
            <td data-label="">{item.status === 'PENDING' && <button type="button" className="admin-row-action" onClick={() => setTarget(item)}>Revoke<span className="admin-sr-only"> invitation for {item.email}</span></button>}</td>
          </tr>)}</tbody>}
          {!!accountRows.length && <tbody><tr className="admin-group-row"><th colSpan={5} scope="colgroup">Accounts ({accounts.data?.total ?? accountRows.length})</th></tr>{accountRows.map(account => <tr key={account.accountId}>
            <td data-label="Account"><Identity account={account}/><DummyPill account={account}/>{account.protectedOwner && <span className="admin-pill admin-owner">Protected owner</span>}</td><td data-label="Roles"><RolePills roles={account.roles}/></td><td data-label="Status"><AccessPill status={account.accessStatus}/></td><td data-label="Updated"><time dateTime={account.updatedAt}>{when(account.updatedAt)}</time></td><td data-label=""><AppLink className="admin-detail-link" href={'/admin/users/' + account.accountId}>View details<span className="admin-sr-only"> for {account.identity.name ?? account.clerkUserId}</span> →</AppLink></td>
          </tr>)}</tbody>}
        </table></div>}
        {invited && invitations.data && invitations.data.total > invitations.data.pageSize && <Pager result={invitations.data} onPage={page => setInvitationFilter(old => ({ ...old, page }))}/>}
        {accounts.data && <><Pager result={accounts.data} onPage={page => setFilters(old => ({ ...old, page }))}/><p className="admin-snapshot">Retrieved {when(accounts.data.generatedAt)}</p></>}
      </>}</Panel>
    </section>
    {dummy && academic && <CreateDummyUserDialog client={client} academic={academic} onClose={() => setDummy(false)} onCreated={done => { setDummy(false); setNotice(done); setChanges(value => value + 1); }}/>}
    {adding && <AddUserDialog client={client} initial={adding === true ? undefined : { email: adding.email, roles: [adding.role] }} onClose={() => setAdding(false)} onAdded={done => { setAdding(false); setNotice(done); setChanges(value => value + 1); }}/>}
    {target && <ReasonDialog title="Revoke invitation" confirmLabel="Revoke invitation" danger onCancel={() => setTarget(undefined)}
      description={<p>The invitation for <strong>{target.email}</strong> will stop working. You can send a new invitation later.</p>}
      onSubmit={async reason => { await client.revokeInvitation(target.id, { reason }); setTarget(undefined); setNotice({ text: `Invitation for ${target.email} revoked.` }); setChanges(value => value + 1); }}/>}
  </>;
}
export function AdminAuditView({ client, accountId }: { client: AdminClient; accountId?: number }) {
  const auditTable = useRef<HTMLTableElement>(null);
  useLayoutEffect(() => keepTableRoles(auditTable.current));
  const [filters, setFilters] = useState<AdminAuditQuery>({ page: 1, accountId, kind: 'ALL' });
  const [from, setFrom] = useState(''), [to, setTo] = useState('');
  const result = useRead(signal => client.audit(filters, signal), 'audit:' + JSON.stringify(filters));
  return <section className="admin-card">
    <h2>{accountId ? 'Account access history' : 'Access change history'}</h2>
    <p className="admin-muted">Date filters use UTC. Event times are shown in your local time.</p>
    <TableToolbar label="Filter access history" onSubmit={() => setFilters(old => ({ ...old, from: from || undefined, to: to || undefined, page: 1 }))}>
      <SegmentedFilter label="Event type" value={filters.kind} onChange={kind => setFilters(old => ({ ...old, kind: kind as AdminAuditQuery['kind'], page: 1 }))} options={[{ value: 'ALL', label: 'All changes' }, { value: 'ROLE', label: 'Role changes' }, { value: 'ACCESS', label: 'Account access' }]}/>
      <label className="tt-date">From<input type="date" value={from} onChange={event => setFrom(event.target.value)}/></label><label className="tt-date">To<input type="date" min={from || undefined} value={to} onChange={event => setTo(event.target.value)}/></label><button type="submit" className="admin-primary">Apply filters</button>
    </TableToolbar>
    <Panel error={result.error} retry={result.retry}>{result.data && <>
      {!result.data.items.length ? <p className="admin-empty">No access changes match these filters.</p> : <div className="admin-table-scroll admin-stack" role="region" aria-label="Access audit table" tabIndex={0}><table ref={auditTable}><thead><tr><th>When</th><th>Change</th>{!accountId && <th>Account</th>}<th>Administrator / actor</th><th>Previous → New</th><th>Reason</th></tr></thead><tbody>{result.data.items.map(event => <tr key={event.eventId}>
        <td data-label="When"><time dateTime={event.occurredAt}>{when(event.occurredAt)}</time></td><td data-label="Change">{eventLabel(event)}</td>{!accountId && <td data-label="Account"><AppLink href={'/admin/users/' + event.accountId}>Account #{event.accountId}</AppLink><code className="admin-audit-id">{event.target}</code></td>}<td className="admin-actor" data-label="Administrator / actor">{event.actor === '__MIGRATION_0004__' ? 'System migration' : event.actor}</td><td data-label="Previous → New">{auditValue(event.before)} → {auditValue(event.after)}</td><td className="admin-reason" data-label="Reason">{event.reason ?? '—'}</td>
      </tr>)}</tbody></table></div>}
      <Pager result={result.data} onPage={page => setFilters(old => ({ ...old, page }))}/>
    </>}</Panel>
  </section>;
}
type PendingAction = { kind: 'revoke'; role: AdminRole } | { kind: 'grant'; role: AdminRole } | { kind: 'access'; status: 'ACTIVE' | 'SUSPENDED' };
function dialogCopy(pending: PendingAction) {
  if (pending.kind === 'revoke') return { title: `Remove ${labels[pending.role]} role`, confirm: 'Remove role', danger: true, text: `This account loses the ${labels[pending.role]} role immediately. An account must keep at least one role.` };
  if (pending.kind === 'grant') return { title: `Add ${labels[pending.role]} role`, confirm: 'Add role', danger: false, text: pending.role === 'SYSTEM_ADMIN' ? 'The role is added only if the verified email address of the account is eligible for it. ' + SYSTEM_ADMIN_EMAIL_RULE + '.' : 'The role is added only if the verified email address of the account is eligible for it.' };
  return pending.status === 'SUSPENDED'
    ? { title: 'Suspend account', confirm: 'Suspend account', danger: true, text: 'The account holder is signed out and cannot sign in until access is reactivated. Roles are kept.' }
    : { title: 'Reactivate account', confirm: 'Reactivate account', danger: false, text: 'The account holder can sign in and use the application again with their existing roles.' };
}
export function AdminAccountPage({ client, accountId, viewerClerkUserId }: { client: AdminClient; accountId: number; viewerClerkUserId?: string | null }) {
  const result = useRead(signal => client.account(accountId, signal), 'account:' + accountId);
  const [updated, setUpdated] = useState<AdminAccountDetail>();
  const [pending, setPending] = useState<PendingAction>();
  const [notice, setNotice] = useState(''), [auditVersion, setAuditVersion] = useState(0), [grant, setGrant] = useState(''), [programmeVersion, setProgrammeVersion] = useState(0), [resetting, setResetting] = useState(false);
  const account = updated ?? result.data;
  const self = !!account && !!viewerClerkUserId && account.clerkUserId === viewerClerkUserId;
  const missing = account ? ADMIN_ROLES.filter(role => !account.roles.includes(role)) : [];
  const copy = pending ? dialogCopy(pending) : undefined;
  async function confirm(reason: string) {
    if (!pending) return;
    const done = (detail: AdminAccountDetail, text: string) => { setUpdated(detail); setPending(undefined); setNotice(text); setAuditVersion(value => value + 1); setGrant(''); };
    if (pending.kind === 'revoke') done(await client.revokeRole(accountId, pending.role, { reason }), `${labels[pending.role]} role removed.`);
    else if (pending.kind === 'grant') done(await client.grantRole(accountId, { role: pending.role, reason }), `${labels[pending.role]} role added.`);
    else done(await client.setAccess(accountId, { status: pending.status, reason }), pending.status === 'SUSPENDED' ? 'Account suspended.' : 'Account reactivated.');
  }
  return <><AppLink className="admin-back" href="/admin/users">← All accounts</AppLink><PageHeading title="Account details" text="Identity, assigned memberships and recorded access changes." refresh={() => { setUpdated(undefined); result.retry(); }}/>
    <div id="admin-action-status" tabIndex={-1} className="admin-status-region">{notice && <p className="admin-success" role="status">{notice}</p>}</div>
    <Panel error={result.error} retry={result.retry}>{account && <>
      <section className="admin-card"><div className="admin-account-heading"><span className="admin-account-avatar" aria-hidden="true">{(account.identity.name ?? 'A').slice(0, 1).toUpperCase()}</span><Identity account={account}/><AccessPill status={account.accessStatus}/><DummyPill account={account}/>{account.protectedOwner && <span className="admin-pill admin-owner">Protected owner</span>}</div>
        <dl className="admin-account-facts"><div><dt>Primary email</dt><dd>{account.identity.email ?? 'Unavailable'}</dd></div><div><dt>Email verification</dt><dd>{account.identity.state !== 'available' ? 'Unavailable' : account.identity.emailVerified ? 'Verified' : 'Not verified'}</dd></div><div><dt>Application account created</dt><dd>{when(account.createdAt)}</dd></div><div><dt>Last access update</dt><dd>{when(account.updatedAt)}</dd></div></dl>
      </section>
      <section className="admin-card"><h2>Role memberships</h2>{!account.memberships.length ? <p>No explicit memberships are assigned.</p> : <div className="admin-memberships">{account.memberships.map(membership => <article key={membership.role}><RolePills roles={[membership.role]}/><dl><div><dt>Assigned</dt><dd>{when(membership.grantedAt)}</dd></div><div><dt>Source</dt><dd>{({ MIGRATION_COMPAT: 'Legacy role migration', LEGACY_INIT: 'Student registration', OPERATOR: 'Trusted operator' } as Record<string, string>)[membership.source] ?? membership.source}</dd></div><div><dt>Email policy</dt><dd>{membership.emailPolicy === 'OWNER_STUDENT_COORDINATOR' ? 'Protected owner exception' : 'Role eligibility policy'}</dd></div><div><dt>Reason</dt><dd>{membership.reason}</dd></div></dl>{membership.protectedOwner && <span className="admin-pill admin-owner">Protected owner</span>}{membership.usable === false && <span className="admin-pill admin-dummy-pill" title="This account's verified email cannot hold this role (one email domain per role).">Not usable: email domain</span>}
          {membership.protectedOwner ? <p className="admin-locked">Locked. The protected owner role cannot be changed.</p> : self && membership.role === 'SYSTEM_ADMIN' ? <p className="admin-locked">You cannot remove your own System Admin role.</p> : <button type="button" className="admin-row-action admin-danger-outline" onClick={() => setPending({ kind: 'revoke', role: membership.role })}>Remove role<span className="admin-sr-only"> {labels[membership.role]}</span></button>}
        </article>)}</div>}
        {missing.length ? <form className="admin-add-role" onSubmit={event => { event.preventDefault(); if (grant) setPending({ kind: 'grant', role: grant as AdminRole }); }}>
          <label>Role to add<select aria-label="Role to add" value={grant} onChange={event => setGrant(event.target.value)}><option value="">Choose a role</option>{missing.map(role => <option value={role} key={role}>{labels[role]}</option>)}</select></label>
          <button type="submit" disabled={!grant}>Add role</button></form> : <p className="admin-muted">This account already holds every role.</p>}
      </section>
      <section className="admin-card admin-access-card"><h2>Account access</h2>
        <p className="admin-muted">Suspending blocks the application without deleting the account or its roles. Accounts are never deleted.</p>
        {account.protectedOwner ? <p className="admin-locked">Locked. The protected owner account cannot be suspended.</p>
          : account.accessStatus === 'SUSPENDED' ? <button type="button" className="admin-primary" onClick={() => setPending({ kind: 'access', status: 'ACTIVE' })}>Reactivate account</button>
          : self ? <p className="admin-locked">You cannot suspend your own account.</p>
          : <button type="button" className="admin-danger-outline" onClick={() => setPending({ kind: 'access', status: 'SUSPENDED' })}>Suspend account</button>}
      </section>
      {isDummyEmail(account.identity.email) && <section className="admin-card"><h2>Dummy account</h2><p className="admin-muted">A test login. Generate a new password if the old one was lost; it is shown once.</p>
        <button type="button" className="admin-row-action" onClick={() => setResetting(true)}>Reset password</button></section>}
      <StudentProgrammeCard client={client} accountId={accountId} version={programmeVersion} onChanged={text => { setNotice(text); setProgrammeVersion(value => value + 1); }}/>
      <AdminAuditView key={auditVersion} client={client} accountId={accountId}/>
    </>}</Panel>
    {resetting && account && <ResetDummyPasswordDialog client={client} accountId={accountId} email={account.identity.email ?? ''} onClose={() => setResetting(false)}/>}
    {pending && copy && <ReasonDialog title={copy.title} confirmLabel={copy.confirm} danger={copy.danger} description={<p>{copy.text}</p>} onCancel={() => setPending(undefined)} onSubmit={confirm}/>}
  </>;
}
export function AdminAuditPage({ client }: { client: AdminClient }) { return <><PageHeading title="Audit Log" text="Read-only history of application role and access changes."/><AdminAuditView client={client}/></>; }
