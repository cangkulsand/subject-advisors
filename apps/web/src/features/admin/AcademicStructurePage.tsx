import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import type { AcademicSetupClient } from './academic-client';
import type * as C from '../../../../../packages/shared/src/admin/academic-setup';
import { AppLink, navigateApp } from '../../app/navigation';
import { SetupSearch, searchMatch, SetupCard, SetupTable, StatusPill, useSetupRead } from './academic-ui';
import { curriculumIntakeLines } from './intake-labels';
import {
  countLabel, curriculumCount, departmentCount, orphanProgrammes, parseStructurePath, programmeCount, resolveStructure, structurePath,
  type ResolvedStructure, type StructureAddress, type StructureData,
} from './academic-structure';
import { StructureDialogs, type StructureDialog } from './StructureDialogs';

const ROOT: StructureAddress = { level: 'faculties' };
type Sibling = { label: string; href: string; current: boolean };
type Crumb = { label: string; href: string; noun?: string; siblings?: Sibling[] };

/** Pill breadcrumb (S3-P004-046): faculties and departments by name, programmes by code; each level can jump to its siblings. */
function crumbsFor(resolved: ResolvedStructure, data: StructureData): Crumb[] {
  const crumbs: Crumb[] = [];
  if (resolved.level === 'faculties' || resolved.level === 'missing') return crumbs;
  const { faculty } = resolved;
  const facultyHref = (id: number) => structurePath({ level: 'faculty', facultyId: id });
  crumbs.push({ label: faculty.facultyName, href: facultyHref(faculty.facultyId), noun: 'faculties',
    siblings: data.faculties.map(f => ({ label: f.facultyName, href: facultyHref(f.facultyId), current: f.facultyId === faculty.facultyId })) });
  if (resolved.level === 'faculty') return crumbs;
  const { department } = resolved;
  const departmentHref = (id: number) => structurePath({ level: 'department', facultyId: faculty.facultyId, departmentId: id });
  crumbs.push({ label: department.departmentName, href: departmentHref(department.departmentId), noun: 'departments',
    siblings: data.departments.filter(d => d.facultyId === faculty.facultyId).map(d => ({ label: d.departmentName, href: departmentHref(d.departmentId), current: d.departmentId === department.departmentId })) });
  if (resolved.level === 'department') return crumbs;
  const programmeHref = (id: number) => structurePath({ level: 'programme', facultyId: faculty.facultyId, departmentId: department.departmentId, programmeId: id });
  crumbs.push({ label: resolved.programme.programmeCode, href: programmeHref(resolved.programme.programmeId), noun: 'programmes',
    siblings: data.programmes.filter(p => p.departmentId === department.departmentId).map(p => ({ label: p.programmeCode + ' · ' + p.programmeName, href: programmeHref(p.programmeId), current: p.programmeId === resolved.programme.programmeId })) });
  return crumbs;
}

/** One crumb's sibling menu: opens on click or keyboard, closes on Escape or a click outside. */
function SiblingMenu({ crumb }: { crumb: Crumb }) {
  const [open, setOpen] = useState(false), menuId = useId(), box = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    if (!open) return;
    const outside = (event: MouseEvent) => { if (box.current && !box.current.contains(event.target as Node)) setOpen(false); };
    const escape = (event: KeyboardEvent) => { if (event.key === 'Escape') setOpen(false); };
    document.addEventListener('mousedown', outside); document.addEventListener('keydown', escape);
    return () => { document.removeEventListener('mousedown', outside); document.removeEventListener('keydown', escape); };
  }, [open]);
  if (!crumb.siblings || crumb.siblings.length < 2) return null;
  return <span className="admin-crumb-menu" ref={box}>
    <button type="button" className="admin-crumb-toggle" aria-expanded={open} aria-controls={menuId} aria-label={'Other ' + crumb.noun} onClick={() => setOpen(value => !value)}>▾</button>
    {open && <ul id={menuId} className="admin-crumb-list" aria-label={'Other ' + crumb.noun}>{crumb.siblings.map(sibling => <li key={sibling.href}>
      {sibling.current ? <span aria-current="page">{sibling.label}</span> : <AppLink href={sibling.href} onClick={() => setOpen(false)}>{sibling.label}</AppLink>}</li>)}</ul>}
  </span>;
}

function Breadcrumb({ crumbs }: { crumbs: Crumb[] }) {
  return <nav className="admin-breadcrumb" aria-label="Academic structure path"><ol>
    <li className="admin-crumb"><AppLink className="admin-crumb-home" href={structurePath(ROOT)} aria-label="Faculties"><svg aria-hidden="true" viewBox="0 0 20 20"><path d="M3 9.5 10 3l7 6.5M5 8v9h4v-5h2v5h4V8"/></svg></AppLink></li>
    {crumbs.map((crumb, index) => <li key={crumb.href} className="admin-crumb">
      {index === crumbs.length - 1 ? <span className="admin-crumb-pill" aria-current="page">{crumb.label}</span> : <AppLink className="admin-crumb-pill" href={crumb.href}>{crumb.label}</AppLink>}
      <SiblingMenu crumb={crumb}/>
    </li>)}
  </ol></nav>;
}

/** A row that opens its level: click anywhere on the row except its buttons, or use the › link at the end. */
function OpenRow({ href, label, children }: { href: string; label: string; children: ReactNode }) {
  return <tr className="admin-open-row" onClick={event => { if (!(event.target as HTMLElement).closest('button, a, input, select, textarea')) navigateApp(href); }}>
    {children}<td className="admin-open-cell"><AppLink href={href} aria-label={'Open ' + label}>›</AppLink></td></tr>;
}

/** The open record: name (and code for programmes) and status with its own Edit and Deactivate/Reactivate. */
function Summary({ code, name, active, onEdit, onToggle, children }: { code?: string; name: string; active: boolean; onEdit: () => void; onToggle: () => void; children?: ReactNode }) {
  return <div className="admin-structure-summary-row"><dl className="admin-structure-summary">{code !== undefined && <div><dt>Code</dt><dd>{code}</dd></div>}<div><dt>Name</dt><dd>{name}</dd></div><div><dt>Status</dt><dd><StatusPill active={active}/></dd></div></dl>
    <RowActions code={code ?? name} active={active} onEdit={onEdit} onToggle={onToggle}>{children}</RowActions></div>;
}

function RowActions({ code, active, onEdit, onToggle, children }: { code: string; active: boolean; onEdit: () => void; onToggle: () => void; children?: ReactNode }) {
  return <div className="admin-setup-actions"><button aria-label={'Edit ' + code} onClick={onEdit}>Edit</button>{children}<button aria-label={(active ? 'Deactivate ' : 'Reactivate ') + code} onClick={onToggle}>{active ? 'Deactivate' : 'Reactivate'}</button></div>;
}

const descriptions = {
  faculties: () => 'Faculties own departments; departments own programmes; programmes own curricula.',
  faculty: (r: Extract<ResolvedStructure, { level: 'faculty' }>) => 'Departments in ' + r.faculty.facultyName + '.',
  department: (r: Extract<ResolvedStructure, { level: 'department' }>) => 'Programmes in ' + r.department.departmentName + '.',
  programme: (r: Extract<ResolvedStructure, { level: 'programme' }>) => 'Curricula of ' + r.programme.programmeName + '.',
};

/** Academic Structure (S3-P004-038): Faculty → Department → Programme → Curriculum; each level lists only the open parent's children. */
export function AcademicStructurePage({ client, pathname }: { client: AcademicSetupClient; pathname: string }) {
  const address = parseStructurePath(pathname) ?? ROOT;
  const state = useSetupRead<StructureData>(async signal => {
    const [faculties, departments, programmes, curricula] = await Promise.all([client.faculties(signal), client.departments(signal), client.programmes(signal), client.curricula(signal)]);
    return { faculties, departments, programmes, curricula };
  }, 'academic-structure');
  const [query, setQuery] = useState('');
  const [dialog, setDialog] = useState<StructureDialog | null>(null), [success, setSuccess] = useState('');
  const data = state.data, resolved = data ? resolveStructure(address, data) : null;
  const onSaved = ({ message, next }: { message?: string; next?: string }) => {
    setDialog(null);
    if (next) { navigateApp(next, { replace: true }); return; }
    setSuccess(message ?? 'Academic setup saved.'); state.refresh();
  };

  let description = descriptions.faculties(), action: ReactNode = null, body: ReactNode = null;
  const search = (shown: number, total: number, one: string, many: string) => <SetupSearch value={query} onChange={setQuery} shown={shown} total={total} one={one} many={many}/>;
  if (data && resolved) {
    const addButton = (label: string, open: StructureDialog, parentActive = true) => <button className="admin-primary" disabled={!parentActive} onClick={() => setDialog(open)}>{label}</button>;
    const inactiveNote = (parent: string, children: string, active: boolean) => active ? null : <p role="note" className="admin-muted">Reactivate this {parent} to add {children}.</p>;
    switch (resolved.level) {
      case 'missing':
        description = 'Academic setup by faculty.';
        body = <div><p role="alert" className="admin-form-error">This record is not here any more.</p><AppLink href={structurePath(ROOT)}>Back to Faculties</AppLink></div>;
        break;
      case 'faculties':
        action = addButton('Add faculty', { kind: 'add-faculty' });
        body = <><Orphans programmes={orphanProgrammes(data)} open={setDialog}/>{!data.faculties.length ? <p>No faculties configured.</p> : <>{search(data.faculties.filter(row => searchMatch(query, row.facultyCode, row.facultyName)).length, data.faculties.length, 'faculty', 'faculties')}<SetupTable numbered count={{ total: data.faculties.length, one: 'faculty', many: 'faculties' }} label="Faculties" headings={['Name', 'Departments', 'Status', 'Actions', '']}>{data.faculties.filter(row => searchMatch(query, row.facultyCode, row.facultyName)).map(row => <OpenRow key={row.facultyId} href={structurePath({ level: 'faculty', facultyId: row.facultyId })} label={row.facultyName}>
          <td>{row.facultyName}</td><td>{countLabel(departmentCount(row.facultyId, data), 'department', 'departments')}</td><td><StatusPill active={row.isActive}/></td>
          <td><RowActions code={row.facultyName} active={row.isActive} onEdit={() => setDialog({ kind: 'edit-faculty', row })} onToggle={() => setDialog({ kind: 'toggle-faculty', row })}/></td></OpenRow>)}</SetupTable></>}</>;
        break;
      case 'faculty': {
        const { faculty, departments } = resolved;
        description = descriptions.faculty(resolved);
        action = addButton('Add department', { kind: 'add-department', facultyId: faculty.facultyId }, faculty.isActive);
        body = <>
          <Summary name={faculty.facultyName} active={faculty.isActive} onEdit={() => setDialog({ kind: 'edit-faculty', row: faculty })} onToggle={() => setDialog({ kind: 'toggle-faculty', row: faculty })}/>
          {inactiveNote('faculty', 'departments', faculty.isActive)}
          {!departments.length ? <p>No departments in this faculty yet.</p> : <>{search(departments.filter(row => searchMatch(query, row.departmentCode, row.departmentName)).length, departments.length, 'department', 'departments')}<SetupTable numbered count={{ total: departments.length, one: 'department', many: 'departments' }} label="Departments" headings={['Name', 'Programmes', 'Status', 'Actions', '']}>{departments.filter(row => searchMatch(query, row.departmentCode, row.departmentName)).map(row => <OpenRow key={row.departmentId} href={structurePath({ level: 'department', facultyId: faculty.facultyId, departmentId: row.departmentId })} label={row.departmentName}>
            <td>{row.departmentName}</td><td>{countLabel(programmeCount(row.departmentId, data), 'programme', 'programmes')}</td><td><StatusPill active={row.isActive}/></td>
            <td><RowActions code={row.departmentName} active={row.isActive} onEdit={() => setDialog({ kind: 'edit-department', row })} onToggle={() => setDialog({ kind: 'toggle-department', row })}/></td></OpenRow>)}</SetupTable></>}
        </>;
        break;
      }
      case 'department': {
        const { faculty, department, programmes } = resolved;
        description = descriptions.department(resolved);
        // The database refuses a programme whose faculty is inactive, so both parents must be active.
        action = addButton('Add programme', { kind: 'add-programme', departmentId: department.departmentId }, department.isActive && faculty.isActive);
        body = <>
          <Summary name={department.departmentName} active={department.isActive} onEdit={() => setDialog({ kind: 'edit-department', row: department })} onToggle={() => setDialog({ kind: 'toggle-department', row: department })}/>
          {inactiveNote('department', 'programmes', department.isActive)}
          {department.isActive && !faculty.isActive && <p role="note" className="admin-muted">Reactivate {faculty.facultyName} to add programmes.</p>}
          {!programmes.length ? <p>No programmes in this department yet.</p> : <>{search(programmes.filter(row => searchMatch(query, row.programmeCode, row.programmeName)).length, programmes.length, 'programme', 'programmes')}<SetupTable numbered count={{ total: programmes.length, one: 'programme', many: 'programmes' }} label="Programmes" headings={['Code', 'Name', 'Curricula', 'Status', 'Actions', '']}>{programmes.filter(row => searchMatch(query, row.programmeCode, row.programmeName)).map(row => <OpenRow key={row.programmeId} href={structurePath({ level: 'programme', facultyId: faculty.facultyId, departmentId: department.departmentId, programmeId: row.programmeId })} label={row.programmeCode + ' ' + row.programmeName}>
            <td>{row.programmeCode}</td><td>{row.programmeName}</td><td>{countLabel(curriculumCount(row.programmeId, data), 'curriculum', 'curricula')}</td><td><StatusPill active={row.isActive}/></td>
            <td><RowActions code={row.programmeCode} active={row.isActive} onEdit={() => setDialog({ kind: 'edit-programme', row })} onToggle={() => setDialog({ kind: 'toggle-programme', row })}><MoveButton code={row.programmeCode} onClick={() => setDialog({ kind: 'move-programme', row })}/></RowActions></td></OpenRow>)}</SetupTable></>}
        </>;
        break;
      }
      case 'programme': {
        const { programme, curricula } = resolved;
        description = descriptions.programme(resolved);
        action = addButton('Add curriculum', { kind: 'add-curriculum', programmeId: programme.programmeId }, programme.isActive);
        body = <>
          <Summary code={programme.programmeCode} name={programme.programmeName} active={programme.isActive} onEdit={() => setDialog({ kind: 'edit-programme', row: programme })} onToggle={() => setDialog({ kind: 'toggle-programme', row: programme })}><MoveButton code={programme.programmeCode} onClick={() => setDialog({ kind: 'move-programme', row: programme })}/></Summary>
          {inactiveNote('programme', 'curricula', programme.isActive)}
          {!curricula.length ? <p>No curricula for this programme yet.</p> : <>{search(curricula.filter(row => searchMatch(query, row.curriculumVersion, row.effectiveYear)).length, curricula.length, 'curriculum', 'curricula')}<CurriculaTable code={programme.programmeCode} total={curricula.length} curricula={curricula.filter(row => searchMatch(query, row.curriculumVersion, row.effectiveYear))} open={setDialog}/></>}
        </>;
        break;
      }
    }
  } else action = <button className="admin-primary" disabled>{address.level === 'faculties' ? 'Add faculty' : address.level === 'faculty' ? 'Add department' : address.level === 'department' ? 'Add programme' : 'Add curriculum'}</button>;

  return <SetupCard title="Faculties & Programmes" description={description} data={data} error={state.error} refresh={state.refresh} success={success} action={action}>
    {resolved && data && <Breadcrumb crumbs={crumbsFor(resolved, data)}/>}
    {body}
    {dialog && data && <StructureDialogs dialog={dialog} client={client} data={data} address={address} onClose={() => setDialog(null)} onSaved={onSaved}/>}
  </SetupCard>;
}

function MoveButton({ code, onClick }: { code: string; onClick: () => void }) { return <button aria-label={'Move ' + code} onClick={onClick}>Move</button>; }

/** Programmes with no department cannot be reached through the structure, so the Faculties page lists them with a Move action. */
function Orphans({ programmes, open }: { programmes: C.ProgrammeFaculty[]; open: (dialog: StructureDialog) => void }) {
  if (!programmes.length) return null;
  const text = programmes.length === 1 ? '1 programme has no department. Move it into a department so it appears in the structure.'
    : programmes.length + ' programmes have no department. Move each one into a department so it appears in the structure.';
  return <section className="admin-orphans" aria-label="Programmes with no department"><p>{text}</p><ul>{programmes.map(row => <li key={row.programmeId}>
    <span>{row.programmeCode} · {row.programmeName}</span><MoveButton code={row.programmeCode} onClick={() => open({ kind: 'move-programme', row })}/></li>)}</ul></section>;
}

function CurriculaTable({ code, curricula, open, total }: { code: string; curricula: C.Curriculum[]; open: (dialog: StructureDialog) => void; total: number }) {
  return <SetupTable numbered count={{ total, one: 'curriculum', many: 'curricula' }} label="Curriculums" headings={['Version', 'Total credits', 'Effective year', 'Status', 'Subjects', 'Students by intake', 'Actions']}>{curricula.map(row => <tr key={row.curriculumId}>
    <td>{row.curriculumVersion}</td><td>{row.totalCreditRequired}</td><td>{row.effectiveYear ?? ''}</td><td><StatusPill active={row.isActive}/></td>
    <td><a href={'/admin/curriculum?curriculum=' + row.curriculumId}>{row.subjectCount} subjects</a></td>
    <td><ul className="admin-intakes">{curriculumIntakeLines(row.intakes).map(line => <li key={line.label}><span>{line.students === null ? line.label : line.label + ':'}</span>{line.students !== null && <> {line.students}</>}</li>)}</ul></td>
    <td><RowActions code={code + ' ' + row.curriculumVersion} active={row.isActive} onEdit={() => open({ kind: 'edit-curriculum', row })} onToggle={() => open({ kind: 'toggle-curriculum', row })}/></td></tr>)}</SetupTable>;
}
