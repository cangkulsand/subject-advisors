import { useEffect, useRef, useState, type ReactNode } from 'react';
import { AppLink } from '../../app/navigation';
import { LogoutButton } from '../auth';
import { RoleSwitcher } from '../auth/RoleSwitcher';
import { ViewAsBanner } from '../auth/ViewAsBanner';
import '../../app/typography.css';
import './admin.css';

export type StaffNavigationLink = { href: string; label: string; icon: string };
export type StaffNavigationGroup = { label: string; links: StaffNavigationLink[] };
const paths: Record<string, ReactNode> = {
  overview: <><path d="M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h7v7h-7z"/></>,
  users: <><circle cx="9" cy="8" r="3"/><path d="M2 21v-2a7 7 0 0 1 14 0v2m0-16a3 3 0 0 1 0 6m3 3a6 6 0 0 1 3 5v2"/></>,
  centre: <><path d="M4 21V9l8-5 8 5v12M3 21h18M9 21v-6h6v6M10 10h4"/></>,
  faculty: <><path d="M3 9h18L12 4 3 9Zm2 0v9m4.7-9v9m4.6-9v9M19 9v9M3 21h18"/></>,
  department: <><path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7Z"/></>,
  programme: <><path d="M2 9l10-5 10 5-10 5L2 9Zm4 2v5c0 1.7 2.7 3 6 3s6-1.3 6-3v-5m4-2v6"/></>,
  calendar: <><rect x="3" y="5" width="18" height="16" rx="2"/><path d="M7 2v6m10-6v6M3 11h18"/></>,
  curriculum: <><path d="M4 3h13a3 3 0 0 1 3 3v15H7a3 3 0 0 1-3-3V3Zm0 14h16M8 7h8m-8 4h6"/></>,
  audit: <><path d="M6 3h12v18H6zM9 8h6m-6 4h6m-6 4h4"/></>,
  data: <><ellipse cx="12" cy="5" rx="8" ry="3"/><path d="M4 5v7c0 1.7 3.6 3 8 3s8-1.3 8-3V5m-16 7v7c0 1.7 3.6 3 8 3s8-1.3 8-3v-7"/></>,
  quality: <><path d="M12 3 3 20h18L12 3Zm0 6v5m0 3h.01"/></>,
  rules: <><path d="M9 6h11M9 12h11M9 18h11M4 6l1 1 2-2M4 12l1 1 2-2M4 18l1 1 2-2"/></>,
  forecast: <><path d="M3 20V4m0 16h18M6 16l4-5 4 2 6-8"/></>,
  history: <><path d="M3 12a9 9 0 1 0 3-6.7M3 4v5h5M12 7v5l3 2"/></>,
  picks: <><circle cx="9" cy="8" r="3.5"/><path d="M3 20c.4-3.3 2.7-5.5 6-5.5 1.6 0 3 .5 4 1.4M15 17l2 2 4-4"/></>,
  menu: <path d="M4 6h16M4 12h9M4 18h16"/>,
  user: <><circle cx="12" cy="8" r="3.5"/><path d="M5 20c.5-3.5 3-5.5 7-5.5s6.5 2 7 5.5"/></>,
  chevron: <path d="m6 9 6 6 6-6"/>,
};
/** Phones use the drawer; wider screens keep the sidebar (the staff breakpoint, as in admin.css). */
const PHONE = '(max-width: 760px)';
function Icon({ name }: { name: string }) { return <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">{paths[name] ?? paths.data}</svg>; }

function isActivePath(path: string, href: string) {
  href = href.split('?')[0] ?? href;
  return path === href || (href !== '/admin' && href !== '/coordinator' && path.startsWith(`${href}/`));
}

function StaffNavigation({ groups, path, label, onNavigate, compact = false }: { groups: StaffNavigationGroup[]; path: string; label: string; onNavigate: () => void; compact?: boolean }) {
  const detailsRefs = useRef<Array<HTMLDetailsElement | null>>([]);
  useEffect(() => {
    const activeIndex = groups.findIndex(group => group.links.some(link => isActivePath(path, link.href)));
    if (activeIndex >= 0 && detailsRefs.current[activeIndex]) detailsRefs.current[activeIndex]!.open = true;
  }, [path, groups, compact]);
  // Icons only: every link in one list, named by aria-label and shown on hover by title (S4-P004-019, as the student sidebar).
  if (compact) return <nav aria-label={label}>{groups.flatMap(group => group.links).map(link =>
    <AppLink key={link.href} href={link.href} className="admin-nav-link" aria-label={link.label} title={link.label} aria-current={isActivePath(path, link.href) ? 'page' : undefined} onClick={onNavigate}><Icon name={link.icon}/><span>{link.label}</span></AppLink>)}</nav>;
  return <nav aria-label={label}>
    {groups.map((group, index) => {
      const onlyLink = group.links.length === 1 ? group.links[0] : undefined;
      return <section className="staff-nav-group" key={group.label}>
      {onlyLink ? <AppLink href={onlyLink.href} className="admin-nav-link" aria-current={isActivePath(path, onlyLink.href) ? 'page' : undefined} onClick={onNavigate}><Icon name={onlyLink.icon}/><span>{onlyLink.label}</span></AppLink> :
        <details ref={element => { detailsRefs.current[index] = element; }} open>
          <summary>{group.label}<span aria-hidden="true">⌄</span></summary>
          <div className="staff-nav-group-links">{group.links.map(link => <AppLink key={link.href} href={link.href} className="admin-nav-link" aria-current={isActivePath(path, link.href) ? 'page' : undefined} onClick={onNavigate}><Icon name={link.icon}/><span>{link.label}</span></AppLink>)}</div>
        </details>}
    </section>;
    })}
  </nav>;
}

/**
 * Staff shell. The top bar matches the student bar (S4-P004-019): a menu button (sidebar to icons on desktop, the drawer on
 * phones), the brand on phones, the workspace switch, and an account button with the avatar and role whose menu holds Sign out.
 * No theme button: staff pages have no dark colours yet.
 */
export function StaffNavigationShell({ path, title, workspace, accountLabel, home, navLabel, groups, children, variant = 'admin', actions }: {
  path: string; title: string; workspace: string; accountLabel: string; home: string; navLabel: string;
  groups: StaffNavigationGroup[]; children: ReactNode; variant?: 'admin' | 'coordinator'; actions?: ReactNode;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const opener = useRef<HTMLButtonElement>(null);
  const headerRef = useRef<HTMLElement>(null);
  const [mobile, setMobile] = useState(() => window.matchMedia(PHONE).matches);
  const [expanded, setExpanded] = useState(true);
  const [accountOpen, setAccountOpen] = useState(false);
  const compact = !mobile && !expanded;
  useEffect(() => { dialog.current?.close(); setAccountOpen(false); }, [path]);
  useEffect(() => {
    const media = window.matchMedia(PHONE);
    const resize = () => { setMobile(media.matches); setAccountOpen(false); dialog.current?.close(); };
    media.addEventListener('change', resize);
    return () => media.removeEventListener('change', resize);
  }, []);
  useEffect(() => {
    const keydown = (event: KeyboardEvent) => { if (event.key === 'Escape') setAccountOpen(false); };
    const outside = (event: PointerEvent) => { if (!headerRef.current?.contains(event.target as Node)) setAccountOpen(false); };
    document.addEventListener('keydown', keydown); document.addEventListener('pointerdown', outside);
    return () => { document.removeEventListener('keydown', keydown); document.removeEventListener('pointerdown', outside); };
  }, []);
  const close = () => dialog.current?.close();
  const brand = <AppLink href={home} className="admin-brand" aria-label={compact ? 'Subject Advisors home' : undefined} onClick={close}><span className="admin-brand-mark" aria-hidden="true">SA</span><span>Subject Advisors<small>{workspace.toUpperCase()}</small></span></AppLink>;
  return <div className={`admin-shell admin-shell-${variant}${compact ? ' staff-compact' : ''}`}>
    <a href="#staff-content" className="admin-skip">Skip to content</a>
    <aside id="staff-sidebar" className="admin-sidebar" aria-label={`${workspace} workspace`}>{brand}<StaffNavigation groups={groups} path={path} label={navLabel} onNavigate={close} compact={compact}/><p className="admin-sidebar-foot">Academic advisory system</p></aside>
    <dialog ref={dialog} id="staff-mobile-menu" className="admin-drawer" aria-label={`${workspace} menu`} onClose={() => opener.current?.focus()} onKeyDown={event => {
      if (event.key !== 'Tab') return;
      const controls = [...event.currentTarget.querySelectorAll<HTMLElement>('button:not([disabled]), a[href], summary')].filter(control => control.getClientRects().length > 0);
      const first = controls[0], last = controls[controls.length - 1];
      if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last?.focus(); }
      else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first?.focus(); }
    }} onClick={event => {
      const bounds = event.currentTarget.getBoundingClientRect();
      if (event.target === event.currentTarget && (event.clientX > bounds.right || event.clientY > bounds.bottom || event.clientX < bounds.left || event.clientY < bounds.top)) close();
    }}>
      <button className="admin-drawer-close" type="button" onClick={close} aria-label="Close navigation"><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true" focusable="false"><path d="M6 6l12 12M18 6 6 18"/></svg></button>{brand}<StaffNavigation groups={groups} path={path} label={navLabel} onNavigate={close}/>
      {actions && <div className="admin-drawer-actions">{actions}</div>}
    </dialog>
    <div className="admin-main">
      <ViewAsBanner/>
      <header ref={headerRef} className="admin-topbar">
        {mobile
          ? <button ref={opener} type="button" className="staff-icon-button admin-menu-button" aria-label="Open navigation" aria-haspopup="dialog" aria-controls="staff-mobile-menu" onClick={() => dialog.current?.showModal()}><Icon name="menu"/></button>
          : <button type="button" className="staff-icon-button admin-menu-button" aria-label="Toggle sidebar" aria-controls="staff-sidebar" aria-expanded={expanded} onClick={() => setExpanded(value => !value)}><Icon name="menu"/></button>}
        {mobile && <AppLink href={home} className="staff-mobile-brand"><span className="admin-brand-mark" aria-hidden="true">SA</span><span className="staff-brand-name">Subject Advisors</span></AppLink>}
        <div className="admin-topbar-actions">{actions && <span className="admin-topbar-extra">{actions}</span>}
          {!mobile && <RoleSwitcher/>}
          <div className="staff-account">
            <button type="button" className="staff-account-toggle" aria-label={`${accountLabel} account`} aria-expanded={accountOpen} aria-controls="staff-account-menu" onClick={() => setAccountOpen(value => !value)}>
              <span className="staff-avatar"><Icon name="user"/></span><span className="staff-account-name">{accountLabel}</span><Icon name="chevron"/></button>
            {accountOpen && <div id="staff-account-menu" className="staff-account-menu"><strong>{accountLabel} account</strong><p>Subject Advisors</p>{mobile && <RoleSwitcher/>}<div className="staff-account-logout"><LogoutButton/></div></div>}
          </div>
        </div>
      </header>
      <main id="staff-content" tabIndex={-1} className="admin-content" aria-label={title}>{children}</main>
    </div>
  </div>;
}

export function StaffPlannedPage({ title, description }: { title: string; description: string }) {
  return <section className="admin-card admin-planned-page">
    <div className="admin-page-heading"><div><h1>{title}</h1><p>{description}</p></div><span className="admin-pill">Coming soon</span></div>
    <p className="admin-planned-note">This workspace is planned. No academic data or decisions are being shown here.</p>
  </section>;
}
