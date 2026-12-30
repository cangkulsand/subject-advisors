import { useEffect, useRef, useState, type ReactNode } from 'react';
import { LogoutButton } from '../features/auth';
import { AppLink } from './navigation';
import type { StudentArea } from './StudentRoutes';
import './typography.css';
import './student-shell.css';
import { RoleSwitcher } from '../features/auth/RoleSwitcher';
import { ViewAsBanner } from '../features/auth/ViewAsBanner';
import { SUBJECT_REQUESTS_STUDENT_VISIBLE } from '../features/subject-requests/visibility';
// Academic progress and Recommendations are hidden from the menu (S3-P004-023); their routes still work.
// Short labels, ordered by task (student batch 1).
const allLinks = [
  { area: 'records', href: '/student/records', label: 'Records', icon: 'records' },
  { area: 'offerings', href: '/student/offerings', label: 'Offerings', icon: 'calendar' },
  { area: 'requests', href: '/student/subject-requests', label: 'Subject requests', icon: 'request' },
  { area: 'plan', href: '/student/plan', label: 'Plan', icon: 'plan' },
  { area: 'pathway', href: '/student/pathway', label: 'Pathway', icon: 'pathway' },
  { area: 'calculators', href: '/student/calculators', label: 'Calculators', icon: 'calculator' },
  { area: 'graduation', href: '/student/graduation', label: 'Graduation', icon: 'graduation' },
  { area: 'profile', href: '/student/profile', label: 'Profile', icon: 'user' },
] as const;
// Subject requests are shown to students again (S4-P004-020).
const links = allLinks.filter(link => SUBJECT_REQUESTS_STUDENT_VISIBLE || link.area !== 'requests');
function Icon({ name }: { name: string }) {
  const paths: Record<string, ReactNode> = {
    user: <><circle cx="12" cy="8" r="3.5"/><path d="M5 20c.5-3.5 3-5.5 7-5.5s6.5 2 7 5.5"/></>,
    records: <><path d="M6 3.75h9l3 3V20H6z"/><path d="M14.5 4v4h4M9 12h6M9 16h6"/></>,
    progress: <><path d="M4 20V4"/><path d="M4 20h16"/><path d="M8 16v-4m4 4V8m4 8v-6"/></>,
    calendar: <><rect x="4" y="5" width="16" height="15" rx="2"/><path d="M8 3v4m8-4v4M4 10h16M8 14h3m2 3h3"/></>,
    plan: <><path d="M4 6h10M4 12h7M4 18h12"/><path d="m16 9 4 3-4 3"/></>,
    recommend: <><path d="m12 3 2.6 5.3 5.9.9-4.3 4.1 1 5.8-5.2-2.7-5.2 2.7 1-5.8-4.3-4.1 5.9-.9z"/></>,
    calculator: <><rect x="4" y="2" width="16" height="20" rx="2"/><path d="M8 7h8M8 12h.5m3.5 0h.5m3.5 0h.5M8 17h.5m3.5 0h.5m3.5 0h.5"/></>,
    graduation: <><path d="m3 9 9-4.5L21 9l-9 4.5z"/><path d="M7 11v4.5c1.5 1.3 3.2 2 5 2s3.5-.7 5-2V11M21 9v5"/></>,
    request: <><path d="M5 4h14v12H9l-4 4z"/><path d="M12 7v6M9 10h6"/></>,
    pathway: <><rect x="9" y="3" width="6" height="5" rx="1"/><rect x="3" y="16" width="6" height="5" rx="1"/><rect x="15" y="16" width="6" height="5" rx="1"/><path d="M12 8v4M6 16v-4h12v4"/></>,
    menu: <path d="M4 6h16M4 12h9M4 18h16"/>, close: <path d="m6 6 12 12M6 18 18 6"/>,
    chevron: <path d="m6 9 6 6 6-6"/>, moon: <path d="M20 13a8 8 0 0 1-9-9 8.5 8.5 0 1 0 9 9Z"/>,
    sun: <><circle cx="12" cy="12" r="4"/><path d="M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1 1m12 12 1 1M5 19l1-1M18 6l1-1"/></>,
  };
  return <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{paths[name]}</svg>;
}
function Brand() { return <><span className="student-brand-mark" aria-hidden="true">SA</span><span className="student-brand-name">Subject Advisors</span></>; }
export function StudentShell({ area, title, children }: { area: StudentArea; title: string; children: ReactNode }) {
  const [mobile, setMobile] = useState(() => window.matchMedia('(max-width: 1279px)').matches);
  const [open, setOpen] = useState(false);
  const [expanded, setExpanded] = useState(true);
  const [accountOpen, setAccountOpen] = useState(false);
  // A stored choice wins; otherwise follow the device setting (student batch 1).
  const [dark, setDark] = useState(() => { try { const stored = localStorage.getItem('subject-advisors-theme'); if (stored) return stored === 'dark'; } catch { /* Preference storage is optional. */ } return window.matchMedia?.('(prefers-color-scheme: dark)').matches ?? false; });
  const headerRef = useRef<HTMLElement>(null);
  const sidebarRef = useRef<HTMLElement>(null);
  const toggleRef = useRef<HTMLButtonElement>(null);
  // Hover no longer expands the compact sidebar: it reflowed the page (student batch 1); links keep their title.
  const wide = mobile || expanded;
  useEffect(() => {
    const media = window.matchMedia('(max-width: 1279px)');
    const resize = () => { setMobile(media.matches); setOpen(false); };
    media.addEventListener('change', resize);
    return () => media.removeEventListener('change', resize);
  }, []);
  useEffect(() => {
    const keydown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') { setOpen(false); setAccountOpen(false); }
    };
    const outside = (event: PointerEvent) => { if (!headerRef.current?.contains(event.target as Node)) setAccountOpen(false); };
    document.addEventListener('keydown', keydown); document.addEventListener('pointerdown', outside);
    return () => { document.removeEventListener('keydown', keydown); document.removeEventListener('pointerdown', outside); };
  }, []);
  useEffect(() => {
    if (!mobile || !open) return;
    const before = document.body.style.overflow;
    document.body.style.overflow = 'hidden'; sidebarRef.current?.querySelector<HTMLButtonElement>('button')?.focus();
    const trap = (event: KeyboardEvent) => {
      if (event.key !== 'Tab') return;
      const items = sidebarRef.current?.querySelectorAll<HTMLElement>('a, button');
      const first = items?.[0], last = items?.[items.length - 1];
      if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last?.focus(); }
      else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first?.focus(); }
    };
    document.addEventListener('keydown', trap);
    return () => { document.body.style.overflow = before; document.removeEventListener('keydown', trap); toggleRef.current?.focus(); };
  }, [mobile, open]);
  function closeNavigation() { setOpen(false); setAccountOpen(false); }
  function toggleTheme() { setDark(value => { try { localStorage.setItem('subject-advisors-theme', value ? 'light' : 'dark'); } catch { /* Preference storage is optional. */ } return !value; }); }
  return <div className={`student-shell${dark ? ' student-dark' : ''}${wide ? '' : ' student-compact'}${open ? ' student-menu-open' : ''}`}>
    <aside id="student-sidebar" ref={sidebarRef} className="student-sidebar" aria-label="Student workspace" inert={mobile && !open}>
      <button className="student-icon-button student-sidebar-close" type="button" aria-label="Close navigation" onClick={() => setOpen(false)}><Icon name="close"/></button>
      <AppLink href="/student" className="student-shell-brand" aria-label="Subject Advisors home" onClick={closeNavigation}><Brand/></AppLink>
      <nav aria-label="Student navigation">{links.map(link => <AppLink key={link.area} href={link.href} aria-label={link.label} title={!wide ? link.label : undefined} className="student-nav-link" aria-current={area === link.area || area === 'setup' && link.area === 'profile' ? 'page' : undefined} onClick={closeNavigation}><Icon name={link.icon}/><span>{link.label}</span></AppLink>)}</nav>
    </aside>
    {mobile && open && <button className="student-sidebar-backdrop" type="button" tabIndex={-1} aria-label="Dismiss navigation" onClick={() => setOpen(false)}/>}
    <div className="student-main-column">
      <ViewAsBanner/>
      <header ref={headerRef} className="student-topbar">
        <div className="student-header-row">
          <button ref={toggleRef} className="student-icon-button student-menu-toggle" type="button" aria-label={mobile ? open ? 'Close navigation' : 'Open navigation' : 'Toggle sidebar'} aria-controls="student-sidebar" aria-expanded={mobile ? open : expanded} onClick={() => mobile ? setOpen(!open) : setExpanded(!expanded)}><Icon name={open ? 'close' : 'menu'}/></button>
          <AppLink href="/student" className="student-mobile-brand"><Brand/></AppLink>
          {/* Theme and account stay in the header on phones; no page search (student batch 1). */}
          <div className="student-header-actions">
            {!mobile && <RoleSwitcher />}
            <button className="student-icon-button student-theme-toggle" type="button" aria-label={dark ? 'Switch to light mode' : 'Switch to dark mode'} onClick={toggleTheme}><Icon name={dark ? 'sun' : 'moon'}/></button>
            <div className="student-account">
              <button className="student-account-toggle" type="button" aria-label="Student account" aria-expanded={accountOpen} aria-controls="student-account-menu" onClick={() => setAccountOpen(!accountOpen)}><span className="student-avatar"><Icon name="user"/></span><span>Student</span><Icon name="chevron"/></button>
              {accountOpen && <div id="student-account-menu" className="student-dropdown student-account-menu"><strong>Student account</strong><p>Subject Advisors</p>{mobile && <RoleSwitcher />}<AppLink href="/student/profile" onClick={closeNavigation}><Icon name="user"/>Profile</AppLink><div className="student-shell-logout"><LogoutButton/></div></div>}
            </div>
          </div>
        </div>
      </header>
      <main className="student-content" aria-label={title}>{children}</main>
    </div>
  </div>;
}
