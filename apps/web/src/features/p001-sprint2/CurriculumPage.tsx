import { useEffect,useLayoutEffect,useRef,useState,type FormEvent,type KeyboardEvent,type ReactNode } from 'react';
import type { Catalogue,CurriculumSnapshot,CurriculumSubject,Dependency,LinkKind,SemesterType } from '../../../../api/src/modules/p001-sprint2/contracts';
import { errorMessage } from '../profile/client';
import type { Sprint2Client } from './client';
import '../../app/typography.css';
import { SetupTable } from '../admin/academic-ui';
import { ADMIN_REASON_MAX_LENGTH, normaliseReason } from '../../../../../packages/shared/src/admin/admin';
import { creditCheck } from '../../../../../packages/shared/src/curriculum/credit-check';
import { ClearFilters, SearchField, TableToolbar } from '../../components/table-toolbar/TableToolbar';
type Removal = CurriculumSnapshot & { removed?: { scenarioRows: number; prerequisiteLinks: number } };
const count = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
const blankSubject={existingSubjectId:'',code:'',name:'',credits:'',category:'',compulsory:false,hasScheduledClass:true,semesterTypes:[] as SemesterType[],confirmSharedChanges:false};
const blankLink={from:'',required:'',kind:'MANDATORY' as LinkKind};
const labels:Record<LinkKind,string>={MANDATORY:'Prerequisite',COREQUISITE:'Co-requisite',RECOMMENDED:'Recommended'};
const dependentKind:Record<LinkKind,string>={MANDATORY:'prerequisite',COREQUISITE:'co-requisite',RECOMMENDED:'recommended subject'};
const ACTIONS=[{id:'subjects'},{id:'create'},{id:'relationships'},{id:'prerequisites'}] as const;
/** S4-P004-010: plain category names; the stored value stays the code. */
const CATEGORIES:Array<[string,string]>=[['CORE','Core'],['ELECTIVE','Elective'],['FYP1','Final year project 1'],['FYP2','Final year project 2'],['INDUSTRIAL_TRAINING','Industrial training']];
/** ELECTIVE_E1 → "Elective E1": first word capitalised, words with digits kept upper case. */
const plainWord=(value:string)=>value.trim().split(/[_\s]+/).filter(Boolean).map((w,i)=>/\d/.test(w)?w.toUpperCase():i===0?w.charAt(0).toUpperCase()+w.slice(1).toLowerCase():w.toLowerCase()).join(' ');
const categoryKey=(value:string)=>value.trim().toUpperCase().replace(/[\s_]+/g,'_');
const categoryLabel=(value:string)=>CATEGORIES.find(([code])=>categoryKey(code)===categoryKey(value))?.[1]??plainWord(value);
const semesterLabel=(type:SemesterType)=>type==='NORMAL'?'Normal':'Short';
/** An in-page modal (no window.confirm): focus moves in, Escape cancels, focus returns to the opener on close. */
function PageDialog({title,onCancel,children}:{title:string;onCancel:()=>void;children:ReactNode}){
  const ref=useRef<HTMLDialogElement>(null),titleId=useRef('s2-dialog-'+Math.random().toString(36).slice(2)).current;
  useLayoutEffect(()=>{const opener=document.activeElement as HTMLElement|null;ref.current?.showModal();ref.current?.querySelector<HTMLElement>('[data-autofocus], textarea, button.admin-primary, button.admin-danger')?.focus();
    // Return focus only to an opener that is still shown (a tab switch or removal may have hidden it).
    return()=>{if(ref.current?.open)ref.current.close();if(opener?.isConnected&&opener.getClientRects().length>0)opener.focus();};},[]);
  return <dialog ref={ref} className="admin-reason-dialog admin-curriculum-dialog" aria-labelledby={titleId} aria-modal="true" onCancel={e=>{e.preventDefault();onCancel();}}><h2 id={titleId}>{title}</h2>{children}</dialog>;
}
type SearchItem={id:number;code:string;name:string;detail?:string};
function SubjectSearch({label,items,selected,onSelect,query,onQuery,note}:{label:string;items:SearchItem[];selected:number|null;onSelect:(id:number|null)=>void;query:string;onQuery:(value:string)=>void;note?:(query:string)=>string|null}){
  const chosen=items.find(item=>item.id===selected),text=query.trim().toLowerCase(),matches=text?items.filter(item=>item.code.toLowerCase().includes(text)||item.name.toLowerCase().includes(text)):[],shown=matches.slice(0,20),message=note?.(query);
  if(chosen)return <div className="admin-field admin-subject-search"><span>{label}</span><ul className="admin-curriculum-picks"><li><div className="admin-identity"><strong>{chosen.name}</strong><code>{chosen.code}</code>{chosen.detail&&<span>{chosen.detail}</span>}</div><button type="button" onClick={()=>{onSelect(null);onQuery('');}}>Change</button></li></ul></div>;
  return <div className="admin-field admin-subject-search"><label>{label}<input value={query} maxLength={100} placeholder="Search by code or name" onChange={event=>onQuery(event.target.value)}/></label>
    {message&&<p className="admin-notice">{message}</p>}{text&&<ul className="admin-curriculum-picks">{shown.map(item=><li key={item.id}><div className="admin-identity"><strong>{item.name}</strong><code>{item.code}</code>{item.detail&&<span>{item.detail}</span>}</div><button type="button" aria-label={'Select '+item.code} onClick={()=>{onSelect(item.id);onQuery('');}}>Select</button></li>)}
      {!shown.length&&<li><p>No subjects match the search.</p></li>}</ul>}{matches.length>20&&<p className="admin-muted">Showing 20 of {matches.length} matches. Type more to narrow.</p>}</div>;
}
type Action=typeof ACTIONS[number]['id'];
/** Harraz's curriculum editor. S3-P004-041: every change needs a reason; Remove subject; coordinators see shared fields locked. */
export function CurriculumPage({api,initialCurriculumId='',role='admin'}:{api:Sprint2Client;initialCurriculumId?:string;role?:'admin'|'coordinator'}) {
  const [catalogue,setCatalogue]=useState<Catalogue>(),[id,setId]=useState(''),[snapshot,setSnapshot]=useState<CurriculumSnapshot>();
  const [attempt,setAttempt]=useState(0),[loading,setLoading]=useState(false),[busy,setBusy]=useState(false),[error,setError]=useState(''),[success,setSuccess]=useState('');
  const [draft,setDraft]=useState({...blankSubject}),[editing,setEditing]=useState<number|null>(null),[link,setLink]=useState({...blankLink}),[linkId,setLinkId]=useState<number|null>(null);
  const [prerequisites,setPrerequisites]=useState<CurriculumSubject[]>([]),[prerequisiteSearch,setPrerequisiteSearch]=useState(''),[catalogueSearch,setCatalogueSearch]=useState('');
  const [linkFromSearch,setLinkFromSearch]=useState(''),[linkRequiredSearch,setLinkRequiredSearch]=useState(''),[relationshipSearch,setRelationshipSearch]=useState('');
  const [highlight,setHighlight]=useState<number|null>(null);
  const [review,setReview]=useState<{title:string;confirm:'Save'|'Remove';summary:string;run:(reason:string)=>Promise<Removal>;done?:string|((result:Removal)=>string);details?:{heading:string;items:string[]};saved?:{creating:boolean;code:string;mappingId:number|null;previous:number[];prerequisiteText:string}}|null>(null),[reason,setReason]=useState('');
  const [discard,setDiscard]=useState<(()=>void)|null>(null);
  const seeded=useRef(false);
  const [action,setAction]=useState<Action>('subjects'),[subjectSearch,setSubjectSearch]=useState('');
  const alert=useRef<HTMLParagraphElement>(null),workspaceHeading=useRef<HTMLHeadingElement>(null),pendingScroll=useRef(false);
  const dirty=JSON.stringify(draft)!==JSON.stringify(blankSubject)||JSON.stringify(link)!==JSON.stringify(blankLink)||editing!==null||linkId!==null||prerequisites.length>0||prerequisiteSearch!==''||catalogueSearch!==''||linkFromSearch!==''||linkRequiredSearch!=='';
  useEffect(()=>{const c=new AbortController();api<Catalogue>('/curricula',{signal:c.signal}).then(v=>{if(!c.signal.aborted){setCatalogue(v);if(initialCurriculumId&&!seeded.current&&v.curricula.some(x=>String(x.curriculumId)===initialCurriculumId)){seeded.current=true;setId(initialCurriculumId);}}}).catch(e=>{if(!c.signal.aborted)setError(errorMessage(e));});return()=>c.abort();},[api,attempt]);
  useEffect(()=>{
    if(!id){setSnapshot(undefined);return;}
    const c=new AbortController();setLoading(true);setSnapshot(undefined);setError('');
    api<CurriculumSnapshot>('/curricula/'+id,{signal:c.signal}).then(v=>{if(!c.signal.aborted)setSnapshot(v);}).catch(e=>{if(!c.signal.aborted)setError(errorMessage(e));}).finally(()=>{if(!c.signal.aborted)setLoading(false);});
    return()=>c.abort();
  },[api,id,attempt]);
  useEffect(()=>{if(error)alert.current?.focus();},[error]);
  useEffect(()=>{if(!pendingScroll.current)return;pendingScroll.current=false;workspaceHeading.current?.scrollIntoView({block:'start',behavior:'auto'});},[action]);
  useEffect(()=>{if(action!=='subjects'||highlight===null)return;requestAnimationFrame(()=>{const row=document.querySelector<HTMLElement>(`[data-subject-mapping="${highlight}"]`);row?.scrollIntoView({block:'center',behavior:'auto'});row?.focus({preventScroll:true});});},[action,highlight,snapshot]);
  useEffect(()=>{if(!dirty)return;const warn=(e:BeforeUnloadEvent)=>{e.preventDefault();e.returnValue='';};window.addEventListener('beforeunload',warn);return()=>window.removeEventListener('beforeunload',warn);},[dirty]);
  function reset(){setDraft({...blankSubject});setEditing(null);setLink({...blankLink});setLinkId(null);setPrerequisites([]);setPrerequisiteSearch('');setCatalogueSearch('');setLinkFromSearch('');setLinkRequiredSearch('');setReview(null);setReason('');}
  /** Runs `proceed` at once, or after "Discard changes?" when the form has unsaved changes (S4-P004-010: no browser popups). */
  function guard(proceed:()=>void){if(dirty)setDiscard(()=>proceed);else proceed();}
  function changeCurriculum(value:string){guard(()=>{reset();setHighlight(null);setRelationshipSearch('');setId(value);setAction('subjects');setSuccess('');setSubjectSearch('');});}
  function selectAction(next:Action){if(next===action||busy||review)return;guard(()=>{reset();setHighlight(null);setAction(next);setError('');setSuccess('');pendingScroll.current=true;});}
  // After the next paint, so a closing Discard dialog no longer makes the page inert (S4-P004-010 review).
  function focusWorkspace(){requestAnimationFrame(()=>{const el=workspaceHeading.current;if(!el)return;el.scrollIntoView({block:'start',behavior:window.matchMedia('(prefers-reduced-motion: reduce)').matches?'auto':'smooth'});el.focus({preventScroll:true});});}
  function editSubject(s:CurriculumSubject){setHighlight(null);guard(()=>openSubject(s));}
  function openSubject(s:CurriculumSubject){reset();setDraft({existingSubjectId:'',code:s.code,name:s.name,credits:String(s.credits),category:s.category,compulsory:s.compulsory,hasScheduledClass:s.hasScheduledClass!==false,semesterTypes:[...s.semesterTypes],confirmSharedChanges:false});setEditing(s.mappingId);setAction('create');setError('');setSuccess('');focusWorkspace();}
  function editLink(l:Dependency){setHighlight(null);guard(()=>{reset();setLink({from:String(l.from),required:String(l.required),kind:l.kind});setLinkId(l.id);setAction('prerequisites');setError('');focusWorkspace();});}
  function tabKeys(e:KeyboardEvent){const ids=ACTIONS.map(a=>'s2-tab-'+a.id);const focused=ids.indexOf((e.currentTarget as HTMLElement).id);if(focused<0)return;let next:number|undefined;
    if(e.key==='ArrowRight')next=(focused+1)%ids.length;else if(e.key==='ArrowLeft')next=(focused+ids.length-1)%ids.length;
    else if(e.key==='Home')next=0;else if(e.key==='End')next=ids.length-1;
    if(next===undefined)return;e.preventDefault();document.getElementById(ids[next]!)?.focus();}
  function saveSubject(e:FormEvent){e.preventDefault();if(!snapshot)return;
    const fail=(message:string)=>{setError(message);return;};
    const creating=editing===null;
    const attached=draft.existingSubjectId?catalogue?.subjects.find(s=>String(s.subjectId)===draft.existingSubjectId):null;
    if(creating&&catalogueSearch.trim()&&!draft.existingSubjectId)return fail('Select a listed catalogue subject or clear the search before reviewing. Typed search text is never saved as a selection.');
    if(draft.existingSubjectId&&!attached)return fail('Choose an existing catalogue subject from the list, or create a new subject.');
    if(creating&&prerequisiteSearch.trim())return fail('Select a listed prerequisite or clear the search before reviewing. Typed search text is never saved as a prerequisite.');
    if(!attached){
      if(!draft.code.trim()||!draft.name.trim())return fail('Subject code and name are required.');
      if(!draft.credits.trim()||!Number.isInteger(Number(draft.credits))||Number(draft.credits)<0)return fail('Credit hours must be a nonnegative whole number.');
      if(creating&&catalogue?.subjects.some(s=>s.code.toLowerCase()===draft.code.trim().toLowerCase()))return fail('That subject code already exists in the catalogue. Attach it with "Existing catalogue subject" or choose a different code.');
    }
    if(!draft.category.trim())return fail('Choose a category.');
    if(!draft.semesterTypes.length)return fail('Choose at least one semester.');
    if(creating&&prerequisites.some(p=>!snapshot.data.subjects.some(s=>s.mappingId===p.mappingId&&s.code===p.code)))return fail('A selected prerequisite is no longer in this curriculum. Remove it and select it again.');
    const { hasScheduledClass, ...draftRest } = draft;
    const body={...draftRest,existingSubjectId:draft.existingSubjectId?Number(draft.existingSubjectId):null,credits:attached?0:Number(draft.credits),revision:snapshot.revision,
      ...(!attached?{hasScheduledClass}:{}),
      ...(creating?{prerequisites:prerequisites.map(s=>({mappingId:s.mappingId,code:s.code}))}:{})};
    const nameLabel=(attached?attached.name:draft.name.trim())||'—';
    const codeLabel=attached?attached.code:draft.code.trim(),creditsValue=attached?attached.credits:Number(draft.credits);
    const scheduleText=!attached&&!hasScheduledClass?', no weekend class':'';
    const prerequisiteText=creating?(prerequisites.length?' Initial mandatory prerequisites: '+prerequisites.map(s=>s.name+' ('+s.code+')').join(', ')+'.':' No initial prerequisites.'):'';
    const after=creating?[...snapshot.data.subjects,{code:codeLabel,credits:creditsValue,category:draft.category,compulsory:draft.compulsory}]:snapshot.data.subjects.map(s=>s.mappingId===editing?{...s,code:codeLabel,credits:creditsValue,category:draft.category,compulsory:draft.compulsory}:s);
    setReview({title:'Save subject',confirm:'Save',summary:`${creating?'Create':'Update'} ${nameLabel} (${codeLabel}): ${creditsValue} credits, ${categoryLabel(draft.category)}, ${draft.compulsory?'compulsory':'elective'}${scheduleText}, ${draft.semesterTypes.map(semesterLabel).join(' and ')} semester, in ${snapshot.data.programme} · ${snapshot.data.version}.${prerequisiteText}${creditPreview(after)}`,
      saved:{creating,code:codeLabel,mappingId:editing,previous:snapshot.data.subjects.map(s=>s.mappingId),prerequisiteText},
      run:reason=>api('/curricula/'+id+'/subjects'+(editing===null?'':'/'+editing),{method:creating?'POST':'PUT',body:{...body,reason}})});setError('');setSuccess('');
  }
  function saveLink(e:FormEvent){e.preventDefault();if(!snapshot)return;
    if(!link.from||!link.required||linkFromSearch.trim()||linkRequiredSearch.trim()){setError('Select both listed subjects or clear unfinished search text before reviewing. Typed search text is never saved as a selection.');return;}
    setReview({title:'Save prerequisite',confirm:'Save',summary:`${labels[link.kind]}: ${name(Number(link.from))} requires ${name(Number(link.required))}.`,run:reason=>api('/curricula/'+id+'/dependencies'+(linkId===null?'':'/'+linkId),{method:linkId===null?'POST':'PUT',body:{revision:snapshot.revision,from:Number(link.from),required:Number(link.required),kind:link.kind,reason}})});setError('');setSuccess('');
  }
  function remove(l:Dependency){if(!snapshot)return;guard(()=>{reset();
    setReview({title:'Remove prerequisite',confirm:'Remove',summary:`${labels[l.kind]}: ${name(l.from)} requires ${name(l.required)}.`,run:reason=>api('/curricula/'+id+'/dependencies/'+l.id,{method:'DELETE',body:{revision:snapshot.revision,reason}})});setError('');setSuccess('');});
  }
  /** Subject removal (S3-P004-041): a true delete from this curriculum; the server refuses it while students picked or planned the subject. */
  function removeSubject(s:CurriculumSubject){if(!snapshot)return;guard(()=>{reset();
    const dependents=snapshot.data.links.filter(l=>l.required===s.mappingId&&l.from!==s.mappingId);
    setHighlight(null);setReview({title:'Remove subject',confirm:'Remove',summary:`Remove ${s.name} (${s.code}) from ${snapshot.data.programme} · ${snapshot.data.version}. Its prerequisite links and semester rules are removed, and students' what-if scenario rows for it are cleared. Students' academic records are kept, and the subject stays in other curricula.${creditPreview(snapshot.data.subjects.filter(item=>item.mappingId!==s.mappingId))}`,
      details:{heading:dependents.length?`${count(dependents.length,'subject depends','subjects depend')} on ${s.code} and will lose that link:`:`No other subject in this curriculum depends on ${s.code}.`,items:dependents.map(l=>`${name(l.from)} will no longer have ${s.code} as a ${dependentKind[l.kind]}.`)},
      done:result=>`Subject removed. ${count(result.removed?.prerequisiteLinks??0,'prerequisite link','prerequisite links')} and ${count(result.removed?.scenarioRows??0,'what-if scenario row','what-if scenario rows')} were cleared.`,
      run:reason=>api<Removal>('/curricula/'+id+'/subjects/'+s.mappingId,{method:'DELETE',body:{revision:snapshot.revision,reason}})});setError('');setSuccess('');});
  }
  async function confirm(){const clean=normaliseReason(reason);if(!review||busy||!clean)return;setBusy(true);setError('');
    try{const done=review.done,saved=review.saved;const result=await review.run(clean);setSnapshot({revision:result.revision,data:result.data});reset();
      if(saved){const mapping=saved.creating?result.data.subjects.find(s=>!saved.previous.includes(s.mappingId))?.mappingId:saved.mappingId;setAction('subjects');setSubjectSearch('');setHighlight(mapping??null);setSuccess(saved.creating?`Subject ${saved.code} created.${saved.prerequisiteText} It is highlighted in the subject list.`:`Subject ${saved.code} updated. It is highlighted in the subject list.`);}
      else setSuccess(typeof done==='function'?done(result):done??'Curriculum change saved.');
      const fresh=await api<Catalogue>('/curricula').catch(()=>null);if(fresh)setCatalogue(fresh);
    }catch(e){setError(errorMessage(e));setReview(null);}finally{setBusy(false);}
  }
  function name(mappingId:number){const s=snapshot?.data.subjects.find(s=>s.mappingId===mappingId);return s?s.name+' ('+s.code+')':String(mappingId);}
  function creditPreview(subjects:{code:string;credits:number;category:string;compulsory:boolean}[]){if(!snapshot)return'';const after=creditCheck(subjects,snapshot.data.requirements??[],snapshot.data.totalCredits);if(after.total===null)return'';return` Credit check after this change: Minimum to graduate ${after.minimum} · ${after.summary}.${after.available<after.total&&after.advice?' Warning: '+after.advice:''}`;}
  const prerequisiteQuery=prerequisiteSearch.trim().toLowerCase();
  const prerequisiteMatches=snapshot&&prerequisiteQuery?snapshot.data.subjects.filter(s=>!prerequisites.some(p=>p.mappingId===s.mappingId)&&(s.name.toLowerCase().includes(prerequisiteQuery)||s.code.toLowerCase().includes(prerequisiteQuery))):[];
  const disabled=busy||review!==null;
  // S3-P004-044: subject search (shared table toolbar) and the warning-only credit check.
  const searchText=subjectSearch.trim().toLowerCase();
  const shownSubjects=snapshot?snapshot.data.subjects.filter(s=>!searchText||s.code.toLowerCase().includes(searchText)||s.name.toLowerCase().includes(searchText)):[];
  const relationshipText=relationshipSearch.trim().toLowerCase(),subjectById=new Map(snapshot?.data.subjects.map(s=>[s.mappingId,s])??[]);
  const shownLinks=snapshot?snapshot.data.links.filter(l=>{const from=subjectById.get(l.from),required=subjectById.get(l.required);return!relationshipText||[from?.code,from?.name,required?.code,required?.name].some(value=>value?.toLowerCase().includes(relationshipText));}):[];
  const check=snapshot?creditCheck(snapshot.data.subjects,snapshot.data.requirements??[],snapshot.data.totalCredits):null;
  const searchItems=(snapshot?.data.subjects??[]).map(s=>({id:s.mappingId,code:s.code,name:s.name,detail:`${s.credits} credits`})),mappedSubjectIds=new Set(snapshot?.data.subjects.map(s=>s.subjectId)??[]);
  const catalogueItems=(catalogue?.subjects??[]).filter(s=>!mappedSubjectIds.has(s.subjectId)).map(s=>({id:s.subjectId,code:s.code,name:s.name,detail:`${s.credits} credits`}));
  const catalogueNote=(query:string)=>{const q=query.trim().toLowerCase();if(!q)return null;const codes=(snapshot?.data.subjects??[]).filter(s=>s.code.toLowerCase().includes(q)||s.name.toLowerCase().includes(q)).slice(0,3).map(s=>s.code);return codes.length?`${codes.join(', ')} ${codes.length===1?'is':'are'} already in this curriculum. Edit ${codes.length===1?'it':'them'} from the Subjects tab.`:null;};
  // Coordinators may not change code, name or credits of a subject other programmes use (owner option 1); the server enforces it too.
  const lockedBy=role==='coordinator'&&editing!==null?(snapshot?.data.subjects.find(x=>x.mappingId===editing)?.lockedBy??[]):[];
  const locked=lockedBy.length>0;
  // Category options (review): the standard ones, the curriculum's requirement groups and every category already in use, once each.
  const categoryOptions:Array<[string,string]>=[...CATEGORIES];
  const addCategory=(value:string|undefined)=>{if(value&&value.trim()&&categoryKey(value)!=='COMPULSORY'&&!categoryOptions.some(([code])=>categoryKey(code)===categoryKey(value)))categoryOptions.push([value,categoryLabel(value)]);};
  snapshot?.data.requirements?.forEach(r=>addCategory(r.type));snapshot?.data.subjects.forEach(s=>addCategory(s.category));addCategory(draft.category);
  const tabLabel=(a:Action)=>a==='subjects'?'Subjects':a==='create'?(editing===null?'Add subject':'Edit subject'):a==='relationships'?'Prerequisites':(linkId===null?'Add prerequisite':'Edit prerequisite');
  return <><header className="admin-page-heading"><div><h1>Curriculum &amp; Subjects</h1><p>Subjects and prerequisites.</p></div></header>
  <section className="admin-card admin-curriculum" aria-label="Curriculum management">
    {error&&<p ref={alert} tabIndex={-1} role="alert" className="admin-form-error">{error}</p>}{success&&<p role="status" className="admin-success">{success}</p>}
    <div className="admin-curriculum-selector"><label className="admin-field">Curriculum<select aria-label="Curriculum" value={id} disabled={disabled} onChange={e=>changeCurriculum(e.target.value)}><option value="">Select an existing curriculum</option>{catalogue?.curricula.map(c=><option key={c.curriculumId} value={c.curriculumId}>{c.programme} · {c.version}</option>)}</select></label>
      <button disabled={disabled} onClick={()=>guard(()=>{reset();setHighlight(null);setRelationshipSearch('');setAttempt(n=>n+1);setSuccess('');})}>Reload</button></div>
    {!catalogue&&!error&&<p role="status" className="admin-loading">Loading curricula…</p>}{catalogue&&!catalogue.curricula.length&&<p className="admin-muted">No curricula are configured. The programme/curriculum foundation must be supplied before managing subjects.</p>}{loading&&<p role="status" className="admin-loading">Loading curriculum…</p>}
    {review&&<PageDialog title={review.title} onCancel={()=>{if(!busy)setReview(null);}}><p className="admin-dialog-text">{review.summary}</p>{review.details&&<div className="admin-dialog-text"><p className={review.details.items.length?'admin-notice':undefined}>{review.details.heading}</p>{review.details.items.length>0&&<ul aria-label="Affected subjects">{review.details.items.map(item=><li key={item}>{item}</li>)}</ul>}</div>}<label className="admin-field">Reason (recorded in the audit log)<textarea required maxLength={ADMIN_REASON_MAX_LENGTH} value={reason} disabled={busy} onChange={e=>setReason(e.target.value)}/></label>
      <div className="admin-dialog-actions"><button type="button" disabled={busy} onClick={()=>setReview(null)}>Back</button><button type="button" className={review.confirm==='Remove'?'admin-danger':'admin-primary'} disabled={busy||!normaliseReason(reason)} onClick={()=>void confirm()}>{busy?'Saving…':review.confirm}</button></div></PageDialog>}
    {discard&&<PageDialog title="Discard changes?" onCancel={()=>setDiscard(null)}><div className="admin-dialog-actions"><button type="button" data-autofocus onClick={()=>setDiscard(null)}>Keep editing</button><button type="button" className="admin-danger" onClick={()=>{const proceed=discard;setDiscard(null);proceed();}}>Discard</button></div></PageDialog>}
    {snapshot&&<>
      <h2 ref={workspaceHeading} tabIndex={-1}>{snapshot.data.programme} · {snapshot.data.version}</h2>
      <div className="admin-curriculum-workspace">
      <div className="admin-curriculum-tabs" role="tablist" aria-label="Curriculum actions" aria-orientation="horizontal">
        {ACTIONS.map(a=><button role="tab" key={a.id} id={'s2-tab-'+a.id} aria-selected={action===a.id} aria-controls={'s2-panel-'+a.id} tabIndex={action===a.id?0:-1} disabled={disabled} onClick={()=>selectAction(a.id)} onKeyDown={tabKeys}>{tabLabel(a.id)}</button>)}
      </div>
      <div className="admin-curriculum-panes">
      <div role="tabpanel" id="s2-panel-subjects" aria-labelledby="s2-tab-subjects" hidden={action!=='subjects'}>
      {check&&<section className="admin-credit-check" aria-label="Credit check"><h2>{check.total===null?'Credit check':`Credit check: required ${check.total} credits`}</h2>
        <dl className="admin-credit-lines"><div><dt>Compulsory subjects</dt><dd>{check.compulsory}</dd></div>{check.groups.filter(g=>!g.unmet).map(g=><div key={g.type}><dt>{g.label}</dt><dd>+{g.extra}</dd></div>)}<div><dt>All subjects in this curriculum</dt><dd>{check.available}</dd></div></dl>
        <p className={check.status==='MATCHES'?'admin-success':'admin-notice'} role="status">{check.status==='NOT_SET'?check.summary:`Minimum to graduate ${check.minimum} · ${check.summary}`}</p>
        {check.advice&&<p className="admin-notice">{check.advice}</p>}
        {check.groups.filter(g=>g.unmet).map(g=><p key={g.type} className="admin-notice">{g.unmet}</p>)}
</section>}
      <section><h2>Curriculum subjects</h2>{snapshot.data.subjects.length?<>
        <TableToolbar label="Search curriculum subjects"><SearchField label="Search subjects" value={subjectSearch} onChange={value=>{setHighlight(null);setSubjectSearch(value);}} placeholder="Search by code or name" maxLength={100}/>{subjectSearch&&<ClearFilters onClear={()=>setSubjectSearch('')}/>}</TableToolbar>
        {!shownSubjects.length?<p className="admin-muted">No subjects match the search.</p>:<SetupTable numbered count={{ total: snapshot.data.subjects.length, one: 'subject', many: 'subjects' }} label="Curriculum subjects" headings={['Code','Name','Credits','Category','Type','Semesters','Actions']}>{shownSubjects.map(s=><tr key={s.mappingId} data-subject-mapping={s.mappingId} tabIndex={-1} className={highlight===s.mappingId?'admin-curriculum-subject-highlight':undefined}><td>{s.code}</td><td><strong>{s.name}</strong>{s.hasScheduledClass===false&&<div className="admin-muted">No weekend class</div>}</td><td className="admin-number">{s.credits}</td><td>{categoryLabel(s.category)}</td><td>{s.compulsory?'Compulsory':'Elective'}</td><td>{s.semesterTypes.map(semesterLabel).join(', ')||'Not set'}</td><td><div className="admin-curriculum-actions"><button disabled={disabled} onClick={()=>editSubject(s)} aria-label={'Edit subject '+s.code}>Edit</button><button disabled={disabled} onClick={()=>removeSubject(s)} aria-label={'Remove subject '+s.code}>Remove</button></div></td></tr>)}</SetupTable>}</>:<p className="admin-muted">No subjects are mapped to this curriculum yet.</p>}</section>
      </div>
      <div role="tabpanel" id="s2-panel-create" aria-labelledby="s2-tab-create" hidden={action!=='create'}>
      <form onSubmit={saveSubject} noValidate className="admin-form"><h2>{editing===null?'Add subject':'Edit subject'}</h2><fieldset disabled={disabled} className="admin-setup-fields"><legend>Subject and classification</legend>
        {editing===null&&<div><SubjectSearch label="Existing catalogue subject (optional)" items={catalogueItems} selected={draft.existingSubjectId?Number(draft.existingSubjectId):null} onSelect={selected=>setDraft(d=>({...d,existingSubjectId:selected===null?'':String(selected)}))} query={catalogueSearch} onQuery={setCatalogueSearch} note={catalogueNote}/>{!draft.existingSubjectId&&<p className="admin-muted">Leave empty to create a new subject below.</p>}</div>}
        <div className="admin-curriculum-grid">
          {!draft.existingSubjectId&&<><label className="admin-field">Subject code<input required maxLength={20} readOnly={locked} aria-describedby={locked?'s2-locked':undefined} value={draft.code} onChange={e=>setDraft(d=>({...d,code:e.target.value}))}/></label><label className="admin-field">Subject name<input required maxLength={255} readOnly={locked} aria-describedby={locked?'s2-locked':undefined} value={draft.name} onChange={e=>setDraft(d=>({...d,name:e.target.value}))}/></label><label className="admin-field">Credit hours<input type="number" min={0} max={2147483647} step={1} required readOnly={locked} aria-describedby={locked?'s2-locked':undefined} value={draft.credits} onChange={e=>setDraft(d=>({...d,credits:e.target.value}))}/></label></>}
          {locked&&<p className="admin-muted" id="s2-locked">Also used by {lockedBy.join(', ')}. Ask its coordinator or the admin.</p>}
          <label className="admin-field">Category<select required aria-label="Category" value={draft.category} onChange={e=>setDraft(d=>({...d,category:e.target.value}))}><option value="">Choose…</option>{categoryOptions.map(([code,label])=><option key={code} value={code}>{label}</option>)}</select></label>
        </div><label className="admin-check"><input type="checkbox" checked={draft.compulsory} onChange={e=>setDraft(d=>({...d,compulsory:e.target.checked}))}/>Compulsory subject in this curriculum</label>
        {!draft.existingSubjectId&&<label className="admin-check"><input type="checkbox" checked={!draft.hasScheduledClass} disabled={locked} aria-describedby={locked?'s2-locked':undefined} onChange={e=>setDraft(d=>({...d,hasScheduledClass:!e.target.checked}))}/>No weekend class (Project / Industrial Training)</label>}
        <fieldset className="admin-checks"><legend>Semesters</legend>{(['NORMAL','SHORT'] as const).map(type=><label className="admin-check" key={type}><input type="checkbox" checked={draft.semesterTypes.includes(type)} onChange={e=>setDraft(d=>({...d,semesterTypes:e.target.checked?[...d.semesterTypes,type]:d.semesterTypes.filter(t=>t!==type)}))}/>{type==='NORMAL'?'Normal (1 or 2)':'Short (3)'}</label>)}</fieldset>
        {editing===null&&<fieldset className="admin-setup-fields"><legend>Initial prerequisites (optional)</legend>
          {snapshot.data.subjects.length?<>
            <label className="admin-field">Search prerequisites<input aria-label="Search prerequisites" value={prerequisiteSearch} onChange={e=>setPrerequisiteSearch(e.target.value)} placeholder="Type a subject name or code"/></label>
            {prerequisiteQuery&&<ul className="admin-curriculum-picks">{prerequisiteMatches.map(s=><li key={s.mappingId}><div className="admin-identity"><strong>{s.name}</strong><code>{s.code}</code></div><button type="button" onClick={()=>{setPrerequisites(list=>[...list,s]);setPrerequisiteSearch('');}}>Add prerequisite</button></li>)}
              {!prerequisiteMatches.length&&<li><p>No subjects in this curriculum match the search. Clear the search to continue.</p></li>}</ul>}
            {prerequisites.length?<ul className="admin-curriculum-picks" aria-label="Selected prerequisites">{prerequisites.map(s=><li key={s.mappingId}><div className="admin-identity"><strong>{s.name}</strong><code>{s.code}</code></div><button type="button" onClick={()=>setPrerequisites(list=>list.filter(item=>item.mappingId!==s.mappingId))} aria-label={'Remove prerequisite '+s.code}>Remove</button></li>)}</ul>
              :<p className="admin-muted">None selected.</p>}
          </>:<p className="admin-muted">This curriculum has no existing subjects, so no initial prerequisites can be selected.</p>}
        </fieldset>}
        {editing!==null&&<label className="admin-check"><input required type="checkbox" checked={draft.confirmSharedChanges} onChange={e=>setDraft(d=>({...d,confirmSharedChanges:e.target.checked}))}/>I understand that code, name and credit changes affect every curriculum using this subject.</label>}
      </fieldset><div className="admin-curriculum-actions"><button className="admin-primary" disabled={disabled} type="submit">Save</button><button disabled={busy} type="button" onClick={reset}>Cancel</button></div></form>
      </div>
      <div role="tabpanel" id="s2-panel-relationships" aria-labelledby="s2-tab-relationships" hidden={action!=='relationships'}>
      <section><h2>Prerequisites</h2>{snapshot.data.links.length?<><TableToolbar label="Search prerequisite list"><SearchField label="Search prerequisite list" value={relationshipSearch} onChange={setRelationshipSearch} placeholder="Search by code or name" maxLength={100}/>{relationshipSearch&&<ClearFilters onClear={()=>setRelationshipSearch('')}/>}</TableToolbar>{shownLinks.length?<SetupTable count={{total:snapshot.data.links.length,one:'prerequisite',many:'prerequisites'}} label="Prerequisites" headings={['Subject','Type','Requires','Actions']}>{shownLinks.map(l=><tr key={l.id}><td><strong>{name(l.from)}</strong></td><td>{labels[l.kind]}</td><td>{name(l.required)}</td><td><div className="admin-curriculum-actions"><button disabled={disabled} onClick={()=>editLink(l)} aria-label={'Edit relationship '+l.id}>Edit</button><button disabled={disabled} onClick={()=>remove(l)} aria-label={'Remove relationship '+l.id}>Remove</button></div></td></tr>)}</SetupTable>:<p className="admin-muted">No prerequisites match the search.</p>}</>:<p className="admin-muted">No prerequisites yet.</p>}</section>
      </div>
      <div role="tabpanel" id="s2-panel-prerequisites" aria-labelledby="s2-tab-prerequisites" hidden={action!=='prerequisites'}>
      <form className="admin-form" onSubmit={saveLink}><h2>{linkId===null?'Add prerequisite':'Edit prerequisite'}</h2><fieldset disabled={disabled} className="admin-setup-fields"><legend>Prerequisite</legend><div className="admin-curriculum-grid">
        <SubjectSearch label="Subject" items={searchItems.filter(item=>item.id!==Number(link.required))} selected={link.from?Number(link.from):null} onSelect={selected=>setLink(d=>({...d,from:selected===null?'':String(selected)}))} query={linkFromSearch} onQuery={setLinkFromSearch}/>
        <SubjectSearch label="Requires" items={searchItems.filter(item=>item.id!==Number(link.from))} selected={link.required?Number(link.required):null} onSelect={selected=>setLink(d=>({...d,required:selected===null?'':String(selected)}))} query={linkRequiredSearch} onQuery={setLinkRequiredSearch}/>
        <label className="admin-field">Type<select aria-label="Type" value={link.kind} onChange={e=>setLink(d=>({...d,kind:e.target.value as LinkKind}))}>{Object.entries(labels).map(([v,label])=><option key={v} value={v}>{label}</option>)}</select></label>
      </div></fieldset><div className="admin-curriculum-actions"><button className="admin-primary" type="submit" disabled={disabled||snapshot.data.subjects.length<2}>Save</button><button type="button" disabled={busy} onClick={reset}>Cancel</button></div></form>
      </div>
      </div>
      </div>
    </>}
  </section></>;
}
