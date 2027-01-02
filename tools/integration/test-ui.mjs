// Actual shared app, mocked Clerk/API. --installed also exercises pasted owner pages.
import { build } from 'esbuild';
import { chromium } from 'playwright';
import { createServer } from 'node:http';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';
import { assertReadable } from '../ui/readability.mjs';
import { prepareIntegration } from './prepare.mjs';
import { fixtureResponse as adminFixtureResponse } from '../admin/fixtures.mjs';
process.chdir(fileURLToPath(new URL('../../',import.meta.url)));
const features=await prepareIntegration();const installed=process.argv.includes('--installed');
if(installed&&!['p001Api','p001Web','p002Api','p002Web'].every(name=>features[name]))throw new Error('--installed requires both real owner overlays');
const output=await build({entryPoints:['tools/auth/local/main.tsx'],bundle:true,write:false,outdir:'.wrangler/integration-ui',jsx:'automatic',loader:{'.png':'dataurl'},alias:{'@clerk/react':resolve('apps/web/src/features/auth/testing/clerk-mock.tsx')},define:{'process.env.NODE_ENV':'"development"','import.meta.env.VITE_CLERK_PUBLISHABLE_KEY':'"TEST_ONLY_PUBLIC_KEY"'}});
const script=output.outputFiles.find(file=>file.path.endsWith('.js')).text,css=output.outputFiles.find(file=>file.path.endsWith('.css'))?.text??'';
const server=createServer((req,res)=>{if(req.url==='/app.js'){res.setHeader('Content-Type','text/javascript');res.end(script);}else{res.setHeader('Content-Type','text/html');res.end('<!doctype html><html lang="en"><head><meta name="viewport" content="width=device-width,initial-scale=1"><style>'+css+'</style></head><body><div id="root"></div><script type="module" src="/app.js"></script></body></html>');}});
await new Promise(r=>server.listen(0,'127.0.0.1',r));const base='http://127.0.0.1:'+server.address().port;let browser,passed=0;
const profile={studentId:1,studentName:'DEMO NOT OFFICIAL',matricNo:'A22EC0001',learningCentreId:1,learningCentreLocked:false,curriculumId:1,currentSemesterId:1,weeklyWorkingHours:0,availableStudyHours:8,programmeCode:'DEMO',programmeName:'DEMO',curriculumVersion:'DEMO',intakeYear:2022,totalCreditRequired:131,createdAt:'2026-01-01T00:00:00Z',updatedAt:'2026-01-01T00:00:00Z'};
const progressSubjects=[1,2,3].map(id=>({mappingId:id,subjectId:100+id,code:'DEMO'+id,name:'Fictional subject '+id,credits:3,category:'CORE',compulsory:true,semesterTypes:id===3?['SHORT']:['NORMAL','SHORT'],outcome:['COMPLETED','REMAINING','REMAINING'][id-1],earnedCredits:id===1?3:0}));
const progressFixture={programme:'DEMO programme - NOT OFFICIAL',version:'DEMO_A',totalCredits:9,earnedCredits:3,completedCredits:3,exemptionCredits:0,remainingCredits:6,percent:33,completedSubjects:1,exemptedSubjects:0,zeroCreditExemptions:0,outstandingCompulsory:2,noHistory:false,warnings:[],links:[{id:1,from:2,required:1,kind:'MANDATORY'},{id:2,from:3,required:2,kind:'MANDATORY'},{id:3,from:3,required:1,kind:'RECOMMENDED'}],subjects:progressSubjects,requirements:[{type:'COMPULSORY',credits:9,subjects:3,earnedCredits:3,satisfiedSubjects:1,status:'OUTSTANDING'}]};
const gradFixture={requiredCredits:120,earnedCredits:90,remainingCredits:30,creditsMet:false,status:'NOT_YET_ELIGIBLE',missing:['30 more credits needed.','Confirm you have no outstanding fees.','Confirm you have your MUET certificate.'],feesClearedConfirmedAt:null,muetConfirmedAt:null};
const planSubject=(id,code,credits,extra={})=>({curriculumSubjectId:id,subjectCode:code,subjectName:'Fictional '+code,creditHours:credits,category:'Core',compulsory:true,semesterTypes:['NORMAL'],prerequisites:[],...extra});
const PLAN_TOKEN='a'.repeat(64);
const planFixture={programmeName:'DEMO programme - NOT OFFICIAL',curriculumVersion:'DEMO_A',totalCredits:21,earnedCredits:0,passed:[],approvedFirst:null,start:{academicYear:'2026/2027',semesterNo:2},curriculumId:1,recorded:{},baselineVersion:PLAN_TOKEN,
 limits:[['2026/2027',2],['2026/2027',3],['2027/2028',1],['2027/2028',2],['2027/2028',3],['2028/2029',1],['2028/2029',2],['2028/2029',3]].map(([academicYear,semesterNo],i)=>({semesterId:21+i,academicYear,semesterNo,maxSubjects:3,maxCredits:semesterNo===3?6:10})),
 requirements:[{requirementType:'CORE',requiredSubjects:4,requiredCredits:12},{requirementType:'ELECTIVE_E1',requiredSubjects:1,requiredCredits:null},{requirementType:'UNIVERSITY_COMPULSORY',requiredSubjects:3,requiredCredits:6}],
 subjects:[planSubject(1,'DEMA1013',3),planSubject(2,'DEMA2013',3,{prerequisites:[1]}),planSubject(3,'DEMA3013',3,{prerequisites:[2]}),planSubject(4,'DEMB1013',3),
  planSubject(5,'DEME1013',3,{category:'Elective E1',compulsory:false}),planSubject(6,'DEME2013',3,{category:'Elective E1',compulsory:false}),planSubject(7,'DEME3013',3,{category:'Elective E1',compulsory:false,prerequisites:[5]}),
  planSubject(8,'DEML1112',2,{category:'University Compulsory',semesterTypes:['SHORT']}),planSubject(9,'DEML2122',2,{category:'University Compulsory',semesterTypes:['SHORT'],prerequisites:[8]}),planSubject(10,'DEML3132',2,{category:'University Compulsory',semesterTypes:['SHORT'],prerequisites:[9]})]};
async function mock(page,state={}){
 await page.route(/\/api\//,async route=>{
  const path=new URL(route.request().url()).pathname;
  if(path.startsWith('/api/admin/')){await route.fulfill({status:200,contentType:'application/json',body:JSON.stringify({data:adminFixtureResponse(new URL(route.request().url()))})});return;}
  (state.requests??=[]).push({path,method:route.request().method(),viewAs:route.request().headers()['x-view-as']??null});
  // View as Student (S3-P004-033): the API answers as the viewed student and refuses every write.
  if(state.viewAs&&path==='/api/me'){await route.fulfill({status:200,contentType:'application/json',body:JSON.stringify({data:{clerkUserId:'user_viewed',appRole:'STUDENT',roles:['SYSTEM_ADMIN','STUDENT'],availableRoles:['SYSTEM_ADMIN','STUDENT'],studentProfileState:'COMPLETE',accessStatus:'ACTIVE',profileState:'COMPLETE',landingPath:'/student',viewAs:{role:'STUDENT',studentId:14,adminClerkUserId:'user_test',studentName:'Fictional Student'}}})});return;}
  if(state.viewAs&&!['GET','HEAD'].includes(route.request().method())){(state.refused??=[]).push(path);await route.fulfill({status:403,contentType:'application/json',body:JSON.stringify({error:{code:'VIEW_AS_READ_ONLY',message:'Read only while viewing as a student.'}})});return;}
  if(path.startsWith('/api/academic-records/import/')){
   let data={enabled:Boolean(state.smpImport)};
   if(path.endsWith('/preview')){
    assert.match(route.request().headers()['content-type'], /^multipart\/form-data; boundary=/);
    assert.match(route.request().postData(), /filename="synthetic.pdf"/);
    data={token:'test-preview',allowedGrades:['E','B+','A'],issues:[],rows:[1,2].map((semesterNo,id)=>({
     id,subjectCode:'DEMO101',academicYear:'2024/2025',semesterNo,creditsOnPdf:3,
     gradeOnPdf:id?'B+':'E',source:{page:semesterNo,line:1},state:'READY',
    }))};
    if (state.curriculumPdf) {
     data.requiresOwnershipConfirmation = true;
     data.rows = [{ ...data.rows[1], academicYear: null, semesterNo: null }];
    }
   }
   if(path.endsWith('/confirm')){
    state.confirmed=route.request().postDataJSON();
    data={inserted:state.confirmed.rows.length,skipped:0};
   }
   await route.fulfill({status:200,contentType:'application/json',body:JSON.stringify({data})});
   return;
  }
  if(path==='/api/p001-sprint2/progress'){if(state.progressFail){await route.fulfill({status:503,contentType:'application/json',body:JSON.stringify({error:{code:'SPRINT2_UNAVAILABLE',message:'Please retry later.'}})});return;}await route.fulfill({status:200,contentType:'application/json',body:JSON.stringify({data:state.progress??progressFixture})});return;}
  if(path==='/api/planning/scenario'){const method=route.request().method();(state.scenarioWrites??=[]);
   if(method==='PUT'){const body=route.request().postDataJSON();state.scenarioWrites.push({method,body});if(state.holdSave)await new Promise(resolve=>{state.releaseSave=resolve;});if(state.scenarioFail){await route.fulfill({status:503,contentType:'application/json',body:JSON.stringify({error:{code:'SPRINT2_UNAVAILABLE',message:'Please retry later.'}})});return;}if(body.baselineVersion!==undefined&&body.baselineVersion!==(state.plan?.baselineVersion??planFixture.baselineVersion)){await route.fulfill({status:409,contentType:'application/json',body:JSON.stringify({error:{code:'PLANNING_BASELINE_CHANGED',message:'Your plan changed since you opened this page. Refresh the plan to continue.'}})});return;}state.scenario={changes:body.changes,savedAt:'2026-11-17T02:00:00.000Z'};}
   if(method==='DELETE'){state.scenarioWrites.push({method});state.scenario=null;}
   await route.fulfill({status:200,contentType:'application/json',body:JSON.stringify({data:method==='DELETE'?null:state.scenario??null})});return;}
  if(path==='/api/planning/input'){if(state.planFail){await route.fulfill({status:503,contentType:'application/json',body:JSON.stringify({error:{code:'SPRINT2_UNAVAILABLE',message:'Please retry later.'}})});return;}await route.fulfill({status:200,contentType:'application/json',body:JSON.stringify({data:state.plan??planFixture})});return;}
  if(path==='/api/graduation-check'||path==='/api/graduation-check/confirmations'){
   if(route.request().method()==='PUT'){const body=route.request().postDataJSON();(state.graduationPuts??=[]).push(body);if(state.graduationSaveFail){await route.fulfill({status:503,contentType:'application/json',body:JSON.stringify({error:{code:'GRADUATION_UNAVAILABLE',message:'Could not save your confirmations.'}})});return;}const at='2026-11-15T02:00:00.000Z',prev=state.graduation??gradFixture,fc=body.feesCleared?(prev.feesClearedConfirmedAt??at):null,mc=body.muet?(prev.muetConfirmedAt??at):null,missing=[];if(prev.requiredCredits===null)missing.push('The programme credit requirement is not configured.');else if(!prev.creditsMet)missing.push((prev.requiredCredits-prev.earnedCredits)+' more credits needed.');if(!fc)missing.push('Confirm you have no outstanding fees.');if(!mc)missing.push('Confirm you have your MUET certificate.');state.graduation={...prev,feesClearedConfirmedAt:fc,muetConfirmedAt:mc,missing,status:prev.requiredCredits===null?'CANNOT_ASSESS':missing.length===0?'ELIGIBLE':'NOT_YET_ELIGIBLE'};}
   await route.fulfill({status:200,contentType:'application/json',body:JSON.stringify({data:state.graduation??gradFixture})});return;}
  if(path==='/api/academic-records'&&state.recordsFail){await route.fulfill({status:503,json:{error:{code:'UNAVAILABLE',message:'Please retry later.'}}});return;}
  if(path==='/api/subject-requests'){
   // Fictional student curriculum; production uses the authenticated API and its actual catalogue.
   const curriculumSubjects=[
    ['101','DEMO101','Database Systems','NOT_TAKEN','NOT_OFFERED'],
    ['102','DEMO102','Computer Networks','NOT_TAKEN','OFFERED'],
    ['103','DEMO103','Data Structures','FAILED','NOT_OFFERED'],
    ['104','DEMO104','Programming Fundamentals','PASSED','NOT_OFFERED'],
    ['105','DEMO105','Web Programming','EXEMPTED','OFFERED'],
   ].map(([subjectId,code,name,academicStatus,offeringStatus])=>({subjectId,curriculumSubjectId:subjectId,code,name,academicStatus,offeringStatus,creditHours:3,alreadyRequested:false}));
   await route.fulfill({status:200,json:{data:{window:{status:'OPEN',targetSemesterId:'1',selectionOpensAt:null,selectionClosesAt:null,learningCentreName:'KL'},semester:{semesterId:'1',academicYear:'2026/2027',semesterNo:2},curriculumSubjects,requestable:curriculumSubjects.filter(row=>['101','103'].includes(row.subjectId)).map(row=>({...row,prerequisiteNotice:[],otherRequests:0})),requests:[]}}});return;
  }
  if(path==='/api/semester-offerings'&&state.offeringsFail){await route.fulfill({status:503,contentType:'application/json',body:JSON.stringify({error:{code:'UNAVAILABLE',message:'Please retry later.'}})});return;}
  if(path==='/api/me')state.accountReads=(state.accountReads??0)+1;
  if(path==='/api/profile'&&route.request().method()==='PUT')state.setup=false;
  const role=state.role??'STUDENT',roles=state.roles??[role],availableRoles=state.availableRoles??roles;
  const studentProfileState=availableRoles.includes('STUDENT')?(state.setup?'SETUP_REQUIRED':'COMPLETE'):'NOT_APPLICABLE';
  const data=path==='/api/me'?{clerkUserId:'user_test',appRole:role,roles,availableRoles,studentProfileState,accessStatus:'ACTIVE',profileState:role==='STUDENT'?studentProfileState:'NOT_APPLICABLE',landingPath:role==='SYSTEM_ADMIN'?'/admin':role==='COORDINATOR'?'/coordinator':state.setup?'/student/setup':'/student'}
   :path==='/api/profile'?(state.setup?null:profile):path==='/api/profile/options'?{learningCentres:[{learningCentreId:1,centreCode:'KL',centreName:'DEMO Kuala Lumpur'},{learningCentreId:2,centreCode:'JB',centreName:'DEMO Johor Bahru'}],curricula:[{curriculumId:1,curriculumVersion:'DEMO',programmeId:1,programmeCode:'DEMO',programmeName:'DEMO',effectiveYear:2022,totalCreditRequired:131}],subjects:[{subjectId:1,subjectCode:'DEMO101',subjectName:'DEMO Subject',creditHours:3,subjectCategory:'CORE'}],currentSemester:{semesterId:1,academicYear:'1001/1002',semesterNo:1,semesterType:'NORMAL'},currentAcademicYear:'1001/1002',semesters:[{semesterId:1,academicYear:'1001/1002',semesterNo:1,semesterType:'NORMAL'}]}
   :path==='/api/academic-records'?(state.calculatorHistory ?? []):path==='/api/semester-offerings'?{currentSemesterId:'1',window:{status:'OPEN',targetSemesterId:'1',selectionOpensAt:null,selectionClosesAt:null,learningCentreName:'KL'},curriculum:{curriculumId:'1',name:'DEMO',programmeName:'DEMO'},subjects:[{subjectId:'102',curriculumSubjectId:'1',code:'DEMO101',name:'DEMO Subject',creditHours:3}],semesters:[{semesterId:'1',academicYear:'1001/1002',semesterNo:1}],selection:{semesterId:'1',curriculumSubjectIds:[]}}
   :path==='/api/pathway/graph'?(state.pathway??{curriculumId:1,curriculumVersion:'DEMO',programmeName:'Fictional demo programme',demo:true,nodes:[
    {id:'1',subjectCode:'DEMO101',subjectName:'Foundations',creditHours:3,isCompulsory:true,subjectCategory:'CORE',status:'COMPLETED',grade:'A',recognizedCredits:3},
    {id:'2',subjectCode:'DEMO201',subjectName:'Applied study',creditHours:3,isCompulsory:true,subjectCategory:'CORE',status:'REMAINING',grade:null,recognizedCredits:null},
   ],edges:[{id:'1',source:'1',target:'2',requirementType:'MANDATORY'}]}):{};
  if (state.calculatorFixtures && path === '/api/profile/options') {
   data.subjects.push(
    {subjectId:2,subjectCode:'DEMO102',subjectName:'Database systems',creditHours:3,subjectCategory:'CORE'},
    {subjectId:3,subjectCode:'DEMO103',subjectName:'Technology and professional practice',creditHours:2,subjectCategory:'CORE'},
   );
  }
  if (state.calculatorFixtures && path === '/api/semester-offerings') {
   data.subjects[0].subjectId = '1';
   data.selection.curriculumSubjectIds = ['1'];
  }
  await route.fulfill({status:200,contentType:'application/json',body:JSON.stringify({data})});
 });
 return state;
}
async function clickStudentLink(page,name){
 const nav=page.getByRole('navigation',{name:'Student navigation',includeHidden:true});await nav.waitFor({state:'attached'});
 if(page.viewportSize().width<1280){const toggle=page.locator('button[aria-controls="student-sidebar"]');await toggle.waitFor();if(await toggle.getAttribute('aria-expanded')==='false')await toggle.click();}
 await nav.getByRole('link',{name,exact:true}).click();
}
async function check(name,body,width=390){if(process.env.INTEGRATION_CHECK&&!name.includes(process.env.INTEGRATION_CHECK))return;const page=await browser.newPage({viewport:{width,height:844}});const errors=[];page.on('pageerror',e=>errors.push(e.message));try{await body(page);await assertReadable(page,name);assert.deepEqual(errors,[]);passed++;console.log('PASS '+name);}finally{await page.close();}}
const shots=process.env.PROGRESS_SHOTS;
try{
 browser=await chromium.launch({headless:true,channel:process.env.PLAYWRIGHT_CHANNEL||undefined});
 for (const width of [320, 390, 768, 1440]) await check('P001 calculators UC28 and UC29 ' + width, async page => {
  page.setDefaultTimeout(6000);
  const state = await mock(page, { calculatorFixtures: true });
  await page.goto(base + '/student/calculators');
  const calc = page.locator('.s4-calc');
  const fill = (name, value) => calc.getByLabel(name, { exact: true }).fill(value);
  const click = name => calc.getByRole('button', { name, exact: true }).click();
  const summary = calc.locator('.calc-summary:visible');
  const shows = value => calc.getByText(value, { exact: true }).filter({visible:true}).first().waitFor();
  const add = async (where, query) => {
    await click('Add subject to ' + where);
    const search = page.getByRole('searchbox', { name: 'Search subjects' });
    assert.ok(await search.evaluate(el => el === document.activeElement));
    await search.fill('no matches');
    await shows('No matching subjects. Try another name or code.');
    await search.fill(query);
    await assertReadable(page, 'Calculator picker ' + width);
    await search.press('Enter');
    await page.getByRole('dialog').waitFor({ state: 'hidden' });
  };
  const checkScreen = async name => {
    await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
    const box = await summary.boundingBox();
    assert.ok(box.y >= 70 && box.y + box.height <= 844, 'Summary visible at end of list');
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    await assertReadable(page, name + width);
    await page.evaluate(() => window.scrollTo(0, 0));
    await shot(page, name + '-' + width);
  };
  const confirmReset = async name => {
    await click('Reset ' + name);
    await page.getByRole('dialog').getByRole('button', {name:'Reset',exact:true}).click();
  };
  await fill('Budget (RM)', '1200');
  await fill('Rate per credit (RM)', '150');
  await click('+ Add fixed charge');
  assert.ok(await calc.getByLabel('Charge 1', {exact:true}).evaluate(el => el === document.activeElement));
  await fill('Charge 1', 'Student services');
  await fill('Amount 1 (RM)', '100');
  await click('Use saved offerings');
  await click('Add subject to option A');
  await page.keyboard.press('Escape');
  await page.getByRole('dialog').waitFor({ state: 'hidden' });
  await add('option A','database');
  await shows('RM 200.00 left in your budget');
  await checkScreen('budget');
  await click('Compare options');
  await add('option B','demo103');
  await shows('RM 100.00 over budget');
  assert.deepEqual(await summary.locator('dd').allTextContents(), ['RM 1,000.00', 'RM 1,300.00', 'RM 300.00']);
  await checkScreen('compare');
  await click('Hide comparison');
  await click('Show comparison');
  await shows('RM 100.00 over budget');
  await fill('Budget (RM)', '1300');
  await shows('Exactly on budget');
  await fill('Budget (RM)', '-1');
  assert.equal(await calc.getByText('Exactly on budget').count(), 0);
  assert.equal(await calc.locator('.calc-error:visible').count(), 1);
  await click('Reset budget');
  await click('Cancel');
  assert.equal(await calc.getByLabel('Rate per credit (RM)').inputValue(), '150');
  await confirmReset('budget');
  assert.equal(await calc.getByLabel('Rate per credit (RM)').inputValue(), '');
  await click('CGPA impact');
  await fill('Current CGPA', '3.20');
  await fill('GPA credit hours', '60');
  await click('Use saved offerings');
  assert.deepEqual(await calc.getByRole('table').locator('tbody td:nth-child(3)').allTextContents(),
    ['3.24', '3.24', '3.22', '3.21', '3.19', '3.17', '3.16', '3.14', '3.13', '3.11', '3.10', '3.08', '3.05']);
  const grade = (code, value) => calc.getByLabel('Grade for ' + code).selectOption(value);
  await grade('DEMO101','A-');
  assert.equal(await summary.locator('dd').nth(1).textContent(), '3.22');
  await grade('DEMO101','A');
  await add('CGPA simulation','DEMO102');
  await grade('DEMO102','B');
  assert.deepEqual(await summary.locator('dd').allTextContents(), ['3.20','3.23','+0.03']);
  await grade('DEMO102','C');
  assert.deepEqual(await summary.locator('dd').allTextContents(), ['3.20','3.18','−0.02']);
  await grade('DEMO101','B');
  assert.equal(await calc.getByLabel('Compare one subject').inputValue(), '1');
  await grade('DEMO101','A');
  await click('Semester budget');
  await click('CGPA impact');
  await checkScreen('cgpa');
  await fill('Current CGPA','5');
  assert.equal(await calc.getByText(/Enter your current CGPA/).count(), 1);
  assert.equal(await calc.getByRole('table').count(), 0);
  await fill('Current CGPA','3.20');
  await calc.getByText('Advanced settings', { exact: true }).click();
  await fill('Quality points (optional)', '192');
  await fill('A points','3');
  assert.equal(await calc.getByText(/Points must decrease from A to E/).count(), 1);
  await fill('A points','4');
  await calc.getByText('Advanced settings', { exact: true }).click();
  await click('Clear predicted grades');
  assert.equal(await summary.locator('dd').nth(1).textContent(), '—');
  await grade('DEMO101','A');
  await click('Remove DEMO102');
  await page.waitForFunction(() => document.activeElement?.getAttribute('aria-label') === 'Remove DEMO101');
  await click('Taking this again? DEMO101');
  assert.equal(await calc.getByRole('table').count(), 0);
  const treatment = calc.getByLabel('Previous attempt for DEMO101');
  await treatment.selectOption('replace');
  await fill('Old GPA hours for DEMO101', '3');
  await fill('Old quality points for DEMO101', '0');
  assert.deepEqual(await summary.locator('dd').allTextContents(), ['3.20','3.40','+0.20']);
  await treatment.selectOption('count');
  assert.deepEqual(await summary.locator('dd').allTextContents(), ['3.20','3.24','+0.04']);
  await treatment.selectOption('new');
  await calc.getByLabel(/First semester with no/).check();
  assert.equal(await summary.locator('dd').nth(1).textContent(), '4.00');
  await confirmReset('simulator');
  assert.equal(await calc.getByLabel('Current CGPA').inputValue(), '');
  assert.ok(state.requests.every(r => r.method === 'GET'));
 }, width);
 await check('P001 calculators filter prior grades and require explicit repeats', async page => {
  page.setDefaultTimeout(20000);
  const state = await mock(page, { calculatorFixtures: true, calculatorHistory: [
   { subjectId: 1, status: 'FAILED', grade: 'E' },
   { subjectId: 1, status: 'COMPLETED', grade: 'C+' },
   { subjectId: 2, status: 'FAILED', grade: 'E' },
   { subjectId: 3, status: 'WITHDRAWN', grade: null },
  ] });
  await page.goto(base + '/student/calculators');
  const calc = page.locator('.s4-calc');
  const click = name => calc.getByRole('button', { name, exact: true }).click();
  await calc.getByRole('button', { name: 'Use saved offerings' }).waitFor();
  await calc.getByRole('button', { name: 'CGPA impact', exact: true }).click();
  await calc.getByText(/Saved offerings skip/).waitFor();
  assert.equal(await calc.getByRole('button', { name: 'Use saved offerings' }).count(), 0);
  await calc.getByLabel('Current CGPA').fill('3.20');
  await calc.getByLabel('GPA credit hours', { exact: true }).fill('60');
  await click('Add subject to CGPA simulation');
  const dialog = page.getByRole('dialog');
  const search = dialog.getByLabel('Search subjects');
  const options = dialog.locator('.calc-results button');
  assert.equal(await options.count(), 1);
  await search.fill('DEMO101');
  assert.equal(await options.count(), 0);
  await search.fill('DEMO103');
  await search.press('Enter');
  assert.equal(await calc.getByLabel('Previous attempt for DEMO103').inputValue(), 'new');
  assert.ok(await calc.getByRole('button', { name: 'Add subject to CGPA simulation' }).isDisabled());
  await click('Retake / Retarget');
  assert.equal(await options.count(), 2);
  await assertReadable(page, 'Retake search');
  await search.fill('DEMO101');
  await search.press('Enter');
  await calc.getByLabel('Grade for DEMO101').selectOption('B+');
  const previous = calc.getByLabel('Previous attempt for DEMO101');
  assert.equal(await previous.inputValue(), '');
  assert.equal(await calc.getByRole('table').count(), 0);
  await previous.selectOption('count');
  assert.equal(await calc.getByRole('table').locator('tbody tr').count(), 13);
  await click('Retake / Retarget');
  assert.equal(await options.count(), 1);
  await options.first().click();
  assert.equal(await calc.getByLabel('Previous attempt for DEMO102').inputValue(), '');
  assert.ok(await calc.getByRole('button', { name: 'Retake / Retarget' }).isDisabled());
  await click('Remove DEMO101');
  await click('Retake / Retarget');
  assert.equal(await options.count(), 1);
  await page.keyboard.press('Escape');
  assert.ok(state.requests.every(r => r.method === 'GET'));
 }, 320);
 await check('P001 calculators keep retakes accessible when no new subjects are available', async page => {
  await mock(page, { calculatorFixtures: true, calculatorHistory: [
   { subjectId: 1, status: 'COMPLETED', grade: 'B' },
   { subjectId: 2, status: 'FAILED', grade: 'E' },
   { subjectId: 3, status: 'EXEMPTED', grade: null },
  ] });
  await page.goto(base + '/student/calculators');
  const calc = page.locator('.s4-calc');
  await calc.getByRole('button', { name: 'CGPA impact', exact: true }).click();
  const empty = calc.getByRole('button', { name: 'No new subjects available', exact: true });
  await empty.waitFor();
  assert.ok(await empty.isDisabled());
  await calc.getByRole('button', { name: 'Retake / Retarget' }).click();
  const options = page.getByRole('dialog').locator('.calc-results button');
  assert.equal(await options.count(), 2);
  await options.first().click();
  await calc.getByLabel(/Previous attempt for DEMO/).waitFor();
  assert.ok(await empty.isDisabled());
 }, 320);
 await check('P001 calculators recover records independently and keep a manual budget in dark mode', async page => {
  const state = await mock(page, { calculatorFixtures:true, offeringsFail:true, recordsFail:true });
  await page.goto(base + '/student/calculators');
  await page.getByRole('button',{name:'Switch to dark mode',exact:true}).click();
  await page.getByText(/Saved offerings unavailable/).first().waitFor();
  await page.getByLabel('Budget (RM)').fill('1500');
  await page.getByLabel('Rate per credit (RM)').fill('100');
  await page.getByRole('button',{name:'Add subject to option A'}).click();
  await page.getByRole('searchbox').fill('DEMO102');
  await page.getByRole('dialog').getByText('Database systems').click();
  await page.getByText('RM 1,200.00 left in your budget').waitFor();
  await shotTop(page,'budget-dark');
  state.offeringsFail=false;
  await page.getByRole('button',{name:'Retry saved offerings'}).click();
  await page.getByRole('button',{name:'Use saved offerings'}).waitFor();
  await page.getByText('RM 1,200.00 left in your budget').waitFor();
  await page.getByRole('button',{name:'CGPA impact'}).click();
  await page.getByText(/Unable to check previous attempts/).waitFor();
  state.recordsFail=false;
  await page.getByRole('button',{name:'Try again'}).click();
  await page.getByLabel('Current CGPA').waitFor();
  await page.getByRole('button',{name:'Semester budget'}).click();
  await page.getByText('RM 1,200.00 left in your budget').waitFor();
  assert.ok(state.requests.every(r=>r.method==='GET'));
 },1440);
 await check('UC26 previews the PDF, cancels without saving and confirms only the selected result', async page => {
  const state = await mock(page, { smpImport: true });
  await page.goto(base + '/student/records');
  const open = page.getByRole('button', { name: 'Import results' });
  const upload = async () => {
   await open.click();
   await page.getByLabel('PDF file').setInputFiles({ name: 'synthetic.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4 sample') });
   await page.getByRole('button', { name: 'Upload' }).click();
   await page.getByRole('table', { name: 'Results found in your PDF' }).waitFor();
  };
  await upload();
  await assertReadable(page, 'UC26 preview');
  await page.getByRole('button', { name: 'Cancel', exact: true }).click();
  assert.equal(state.confirmed, undefined);
  await upload();
  await page.getByRole('checkbox', { name: 'Import DEMO101 2024/2025 Semester 1' }).uncheck();
  await page.getByRole('combobox', { name: 'Grade for DEMO101 2024/2025 Semester 2' }).selectOption('A');
  await page.getByRole('button', { name: 'Import 1 result' }).click();
  await page.getByText('1 result imported').waitFor();
  assert.deepEqual(state.confirmed, { token: 'test-preview', rows: [{ id: 1, grade: 'A' }] });
 }, 1100);
 await check('UC26 curriculum PDF requires selection and confirmation of own results', async page => {
  const state = await mock(page, { smpImport: true, curriculumPdf: true });
  await page.goto(base + '/student/records');
  await page.getByRole('button', { name: 'Import results' }).click();
  await page.getByLabel('PDF file').setInputFiles({ name: 'synthetic.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4 sample') });
  await page.getByRole('button', { name: 'Upload' }).click();
  await page.getByRole('cell', { name: 'Undated' }).waitFor();
  await page.getByRole('checkbox', { name: 'Import DEMO101', exact: true }).check();
  const submit = page.getByRole('button', { name: 'Import 1 result', exact: true });
  assert.ok(await submit.isDisabled());
  const ownership = page.getByRole('checkbox', { name: 'I confirm these are my own results.' });
  assert.ok(await ownership.isVisible());
  await ownership.check();
  await assertReadable(page, 'UC26 curriculum review');
  await submit.click();
  await page.getByText('1 result imported').waitFor();
  assert.deepEqual(state.confirmed, { token: 'test-preview', rows: [{ id: 1 }], ownCurriculumResults: true });
 }, 375);
 await check('UC26 review stays readable on a phone with the grade and actions in reach', async page => {
  await mock(page, { smpImport: true });
  await page.goto(base + '/student/records');
  await page.getByRole('button', { name: 'Import results' }).click();
  if (process.env.SMP_SHOT) await page.screenshot({ path: process.env.SMP_SHOT.replace('.png', '-upload.png') });
  await page.getByLabel('PDF file').setInputFiles({ name: 'synthetic.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4 sample') });
  await page.getByRole('button', { name: 'Upload' }).click();
  await page.getByRole('table', { name: 'Results found in your PDF' }).waitFor();
  assert.equal(await page.evaluate(() => document.activeElement?.id), 'uc26-heading');
  const grade = page.getByRole('combobox', { name: 'Grade for DEMO101 2024/2025 Semester 2' });
  assert.ok(((await grade.boundingBox())?.width ?? 0) >= 60, 'grade select shows its value');
  const submit = page.getByRole('button', { name: /^Import \d+ results?$/ });
  assert.ok(await submit.isVisible());
  if (process.env.SMP_SHOT) await page.screenshot({ path: process.env.SMP_SHOT, fullPage: false });
 }, 375);
 await check('a student-only account has no staff view selector',async page=>{
  await mock(page);await page.goto(base+'/student/profile');await page.getByLabel('Student name',{exact:true}).waitFor();
  assert.equal(await page.getByRole('combobox',{name:'Workspace view'}).count(),0);
 },1440);
 await check('an explicitly multi-role owner switches all views with one Clerk session and fresh access checks',async page=>{
  const state=await mock(page,{roles:['STUDENT','COORDINATOR','SYSTEM_ADMIN']});await page.goto(base+'/student/profile');
  const views=page.getByRole('combobox',{name:'Workspace view'});await views.waitFor();
  assert.deepEqual(await views.locator('option').allTextContents(),['Student','Academic Coordinator','System Admin']);
  const mounts=await page.evaluate(()=>document.documentElement.dataset.clerkMounts);
  for(const [role,path]of [['SYSTEM_ADMIN','/admin'],['COORDINATOR','/coordinator'],['STUDENT','/student']]){
   await page.getByRole('combobox',{name:'Workspace view'}).selectOption(role);await page.waitForURL('**'+path);
  }
  await page.getByRole('table',{name:'Subject records'}).waitFor();assert.equal(state.accountReads,4);
  assert.equal(await page.evaluate(()=>document.documentElement.dataset.clerkMounts),mounts);
 },1440);
 await check('an owner can open staff views before completing their student profile',async page=>{
  await mock(page,{roles:['STUDENT','COORDINATOR','SYSTEM_ADMIN'],setup:true});await page.goto(base+'/admin');
  const views=page.getByRole('combobox',{name:'Workspace view'});await views.waitFor();await views.selectOption('STUDENT');await page.waitForURL('**/student/setup');
  await page.getByRole('combobox',{name:'Workspace view'}).selectOption('SYSTEM_ADMIN');await page.waitForURL('**/admin');
  await page.getByRole('heading',{name:'Overview',exact:true}).waitFor();
 },1440);
 await check('a coordinator-only account has no student or admin choices',async page=>{
  const coordinator=await mock(page,{role:'COORDINATOR'});await page.goto(base+'/coordinator');await page.getByRole('heading',{name:'Overview',exact:true}).waitFor();
  assert.equal(await page.getByRole('link',{name:'Data Imports',exact:true}).count(),0);
  await page.getByRole('link',{name:'Offering History',exact:true}).click();await page.getByRole('heading',{name:'Offering History',exact:true}).waitFor();
  // S4-P004-011: the Overview reads the context for its status cards, then Offering History reads it again.
  assert.deepEqual(coordinator.requests.filter(request=>request.path.startsWith('/api/')).map(request=>request.path),['/api/me','/api/coordinator/forecast-context','/api/coordinator/forecast-context']);
  assert.equal(await page.getByRole('combobox',{name:'Workspace view'}).count(),0);
 },1440);
 await check('a revoked role cannot be selected using an older account snapshot',async page=>{
  const state=await mock(page,{roles:['STUDENT','COORDINATOR','SYSTEM_ADMIN']});await page.goto(base+'/student/profile');
  const views=page.getByRole('combobox',{name:'Workspace view'});await views.waitFor();state.roles=['STUDENT'];
  await views.selectOption('SYSTEM_ADMIN');await page.getByRole('alert').filter({hasText:'no longer available'}).waitFor();
  assert.equal(new URL(page.url()).pathname,'/student/profile');assert.equal(state.accountReads,2);
 },1440);
 for(const width of [320,390])await check('multi-role workspace control remains usable on mobile '+width,async page=>{
  await mock(page,{roles:['STUDENT','COORDINATOR','SYSTEM_ADMIN']});await page.goto(base+'/student/profile');
  await page.getByRole('button',{name:'Student account',exact:true}).click();const views=page.getByRole('combobox',{name:'Workspace view'});await views.waitFor();
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
  await views.selectOption('SYSTEM_ADMIN');await page.waitForURL('**/admin');
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
 },width);
 await check('role switching preserves a student draft when navigation is declined',async page=>{
  await mock(page,{roles:['STUDENT','COORDINATOR','SYSTEM_ADMIN']});await page.goto(base+'/student/profile');
  await page.getByLabel('Student name',{exact:true}).fill('DEMO keep this draft');
  page.once('dialog',dialog=>dialog.dismiss());await page.getByRole('combobox',{name:'Workspace view'}).selectOption('SYSTEM_ADMIN');
  assert.equal(new URL(page.url()).pathname,'/student/profile');assert.equal(await page.getByLabel('Student name',{exact:true}).inputValue(),'DEMO keep this draft');
 },1440);
 await check('a student cannot reach the admin view by typing its URL',async page=>{
  await mock(page);await page.goto(base+'/admin');await page.getByRole('alert').filter({hasText:'does not have access'}).waitFor();
  assert.equal(await page.getByRole('combobox',{name:'Workspace view'}).count(),0);
 },1440);
 for(const path of ['/student/profile','/student/records','/student/progress','/student/calculators','/student/graduation','/student/plan','/student/offerings','/student/recommendations','/student/pathway'])await check('shared route and navigation '+path,async page=>{
  await mock(page);await page.goto(base+path);const nav=page.getByRole('navigation',{name:'Student navigation',includeHidden:true});await nav.waitFor({state:'attached'});
  // Student batch 1: short labels, ordered by task.
  assert.deepEqual(await nav.getByRole('link',{includeHidden:true}).evaluateAll(links=>links.map(link=>[link.getAttribute('aria-label'),link.getAttribute('href')])),[['Records','/student/records'],['Offerings','/student/offerings'],['Subject requests','/student/subject-requests'],['Plan','/student/plan'],['Pathway','/student/pathway'],['Calculators','/student/calculators'],['Graduation','/student/graduation'],['Profile','/student/profile']]);
  // One title per page: no breadcrumb, no eyebrow above the h1.
  await page.locator('main h1').first().waitFor();assert.equal(await page.locator('main h1').count(),1,'one h1');
  assert.equal(await page.getByRole('navigation',{name:'Breadcrumb'}).count(),0,'no breadcrumb');
  assert.equal(await page.locator('main h1').evaluate(h=>{const prev=h.previousElementSibling;return !!prev&&/^(P|SPAN|DIV)$/.test(prev.tagName)&&getComputedStyle(prev).textTransform==='uppercase';}),false,'no eyebrow above the title');
  assert.equal(await page.getByRole('heading',{name:'Page not found',exact:true}).count(),0);
  if(installed)assert.equal(await page.getByText('This page is not available yet. Please try again when the service is enabled.',{exact:true}).count(),0);
 });


 async function progressPage(page,state){await mock(page,state);await page.goto(base+'/student/progress');await page.getByText('Credit completion: 33%',{exact:true}).waitFor();}
 async function shot(page,name){if(!shots)return;const {mkdirSync}=await import('node:fs');mkdirSync(shots,{recursive:true});await page.screenshot({path:shots+'/'+name+'.png',fullPage:true});}
 async function shotTop(page,name){if(!shots)return;await page.evaluate(()=>window.scrollTo(0,0));const {mkdirSync}=await import('node:fs');mkdirSync(shots,{recursive:true});await page.screenshot({path:shots+'/'+name+'.png',fullPage:false});}
 for(const width of [1440,375])await check('Subject requests is in the student menu and opens its page at '+width+' (S4-P004-020)',async page=>{
  await mock(page);await page.goto(base+'/student/offerings');
  await clickStudentLink(page,'Subject requests');await page.waitForURL('**/student/subject-requests');
  await page.getByRole('heading',{name:'Subject requests',level:1}).waitFor();
  const table=page.getByRole('region',{name:'Curriculum subjects table'});await table.waitFor();
  assert.equal(await table.locator('tbody tr').count(),5);
  await table.getByRole('button',{name:'Request DEMO101'}).click();
  await page.locator('.requests-selection').getByText('Database Systems').waitFor();
  assert.ok(await table.getByRole('button',{name:'Request DEMO102'}).isDisabled());
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'no page overflow');
  if(shots && width===1440){
   const {mkdirSync}=await import('node:fs');mkdirSync(shots,{recursive:true});
   await page.emulateMedia({reducedMotion:'reduce'});
   await page.setViewportSize({width,height:1350});
   await page.evaluate(()=>window.scrollTo(0,0));
   await page.waitForFunction(()=>document.querySelector('.student-sidebar')?.getBoundingClientRect().width>=280);
   await page.screenshot({path:shots+'/student-subject-requests-'+width+'.png',animations:'disabled'});
  }else{await page.evaluate(()=>window.scrollTo(0,0));await shot(page,'student-subject-requests-'+width);}
 },width);
 for(const width of [1440,375])await check('Academic progress is hidden from the menu, details show prerequisites, unlocks and approval at '+width,async page=>{
  await progressPage(page,{});
  const nav=page.getByRole('navigation',{name:'Student navigation',includeHidden:true});await nav.waitFor({state:'attached'});assert.equal(await nav.getByRole('link',{name:'Academic progress',exact:true,includeHidden:true}).count(),0);assert.equal(await nav.getByRole('link',{name:'Recommendations',exact:true,includeHidden:true}).count(),0);
  await page.getByText('DEMO1 — Fictional subject 1',{exact:true}).first().waitFor();await shot(page,'progress-'+width);
  const opener=page.getByRole('button',{name:'Details for DEMO2',exact:true});await opener.click();
  const dialog=page.getByRole('dialog',{name:'Fictional subject 2'});await dialog.waitFor();
  await dialog.getByRole('heading',{name:'Prerequisites',exact:true}).waitFor();await dialog.getByRole('heading',{name:'Unlocks',exact:true}).waitFor();await dialog.getByRole('heading',{name:'Next semester',exact:true}).waitFor();
  await dialog.getByText('Met',{exact:true}).waitFor();await dialog.getByText('DEMO3 — Fictional subject 3').waitFor();await dialog.getByText('Approved for next semester',{exact:true}).waitFor();
  assert.equal(await dialog.getByText('Availability not confirmed').count(),0);assert.equal(await dialog.locator('input,textarea,select').count(),0);
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));await shot(page,'details-'+width);
  await assertReadable(page,'progress details '+width);
  await page.keyboard.press('Escape');await dialog.waitFor({state:'detached'});await page.waitForFunction(()=>document.activeElement?.getAttribute('aria-label')==='Details for DEMO2');
 },width);
 await check('a subject with an unmet mandatory prerequisite, advice only and a Short-only note',async page=>{
  await progressPage(page,{});await page.getByRole('button',{name:'Details for DEMO3',exact:true}).click();const dialog=page.getByRole('dialog',{name:'Fictional subject 3'});
  await dialog.getByText('Not met',{exact:true}).waitFor();await dialog.getByText('Recommended (advice only)').waitFor();await dialog.getByText('Offered in Short semester (Semester 3) only',{exact:true}).waitFor();
  await dialog.getByText('Availability not confirmed',{exact:true}).waitFor();
  await dialog.getByRole('button',{name:'Close',exact:true}).click();await dialog.waitFor({state:'detached'});
  await page.getByRole('button',{name:'Details for DEMO1',exact:true}).click();await page.getByRole('dialog',{name:'Fictional subject 1'}).getByText('No mandatory prerequisite is configured',{exact:true}).waitFor();
 });
 await check('failed offerings request shows Availability not confirmed and the page still works',async page=>{
  await progressPage(page,{offeringsFail:true});await page.getByRole('button',{name:'Details for DEMO2',exact:true}).click();
  await page.getByRole('dialog',{name:'Fictional subject 2'}).getByText('Availability not confirmed',{exact:true}).waitFor();
 });
 await check('Academic progress filter shows only remaining subjects',async page=>{
  await progressPage(page,{});await page.getByLabel('Show subjects').selectOption('REMAINING');
  await page.getByText('DEMO2 — Fictional subject 2',{exact:true}).first().waitFor();assert.equal(await page.getByText('DEMO1 — Fictional subject 1',{exact:true}).count(),0);
 });
 await check('Academic progress failure offers retry without fabricated totals',async page=>{
  const state={progressFail:true};await mock(page,state);await page.goto(base+'/student/progress');await page.getByRole('alert').first().waitFor();assert.equal(await page.locator('progress').count(),0);
  state.progressFail=false;await page.getByRole('button',{name:'Refresh progress'}).click();await page.getByText('Credit completion: 33%',{exact:true}).waitFor();
 });
 await check('Academic progress with incomplete credit configuration shows no percentage',async page=>{
  await mock(page,{progress:{...progressFixture,percent:null,totalCredits:null,remainingCredits:null,warnings:['The programme credit requirement is not configured.']}});await page.goto(base+'/student/progress');
  await page.getByText('Not configured',{exact:true}).first().waitFor();assert.equal(await page.locator('progress').count(),0);
 });
 await check('Academic progress needs a completed profile',async page=>{await mock(page,{setup:true});await page.goto(base+'/student/progress');await page.waitForURL('**/student/setup');});
 async function graduationPage(page,state){await mock(page,state);await page.goto(base+'/student/records');await clickStudentLink(page,'Graduation');await page.waitForURL('**/student/graduation');await page.getByText('Not yet eligible',{exact:true}).waitFor();}
 for(const width of [1440,375])await check('Graduation check lists what is missing, saves a confirmation and fails safely at '+width,async page=>{
  const state={};await graduationPage(page,state);
  const nav=page.getByRole('navigation',{name:'Student navigation',includeHidden:true});assert.equal(await nav.getByRole('link',{name:'Graduation',exact:true,includeHidden:true}).getAttribute('aria-current'),'page');
  for(const line of ['30 more credits needed.','Confirm you have no outstanding fees.','Confirm you have your MUET certificate.'])await page.getByText(line,{exact:true}).waitFor();
  await page.getByText('90 / 120 credits',{exact:true}).waitFor();await page.getByText('30 remaining',{exact:true}).waitFor();assert.equal(await page.locator('progress').count(),1);
  await page.getByText('Self-reported. Not an official UTMSPACE decision.',{exact:true}).waitFor();
  // Student batch 1: no eyebrow or lead, no "not confirmed" beside an unticked box, not-yet-eligible is not red.
  assert.equal(await page.getByText('not confirmed',{exact:true}).count(),0);assert.equal(await page.getByText(/only you can confirm/).count(),0);
  assert.equal(await page.locator('.graduation-status').evaluate(el=>getComputedStyle(el).color),'rgb(130, 92, 26)');
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
  const muet=page.getByLabel('MUET certificate',{exact:true});await muet.check();await page.getByText('15 Nov 2026',{exact:true}).waitFor();await page.getByText('Confirm you have your MUET certificate.',{exact:true}).waitFor({state:'detached'});await page.getByText('Confirm you have no outstanding fees.',{exact:true}).waitFor();
  assert.deepEqual(state.graduationPuts.at(-1),{feesCleared:false,muet:true});assert.equal(await muet.isChecked(),true);
  await shot(page,'graduation-'+width);await assertReadable(page,'graduation '+width);
  state.graduationSaveFail=true;const fees=page.getByLabel('No outstanding fees',{exact:true});await fees.check();
  await page.getByRole('alert').filter({hasText:'Could not save your confirmations.'}).waitFor();assert.equal(await fees.isChecked(),false);
  state.graduationSaveFail=false;await page.getByRole('button',{name:'Try again',exact:true}).click();await page.getByRole('alert').waitFor({state:'detached'});assert.equal(await fees.isChecked(),true);
 },width);
 for(const dark of [false,true])await check('View as Student (S3-P004-033): read-only banner, every call carries the view, a refused save is explained'+(dark?' (dark)':''),async page=>{
  await page.addInitScript(()=>sessionStorage.setItem('sa.viewAs',JSON.stringify({role:'STUDENT',studentId:14,label:'Fictional Student'})));
  const state={viewAs:true};await mock(page,state);await page.goto(base+'/student/graduation');await page.getByText('Not yet eligible',{exact:true}).waitFor();
  if(dark){await page.getByRole('button',{name:'Switch to dark mode',exact:true}).click();await page.locator('.student-dark').waitFor();}
  const banner=page.locator('.view-as-banner');assert.equal((await banner.innerText()).replace(/\s+/g,' ').trim(),'Viewing as student — Fictional Student (read only) Exit view');
  assert.ok(state.requests.length>0&&state.requests.every(request=>request.viewAs==='STUDENT;student=14'),'every call carries the view');
  await page.getByLabel('MUET certificate',{exact:true}).check();
  await page.getByRole('alert').filter({hasText:'Read only while viewing as a student.'}).waitFor();
  assert.deepEqual(state.refused,['/api/graduation-check/confirmations']);
  await assertReadable(page,'view as student'+(dark?' dark':''));
 },1440);
 await check('View as Student banner fits at 375px',async page=>{
  await page.addInitScript(()=>sessionStorage.setItem('sa.viewAs',JSON.stringify({role:'STUDENT',studentId:14,label:'Fictional Student'})));
  await mock(page,{viewAs:true});await page.goto(base+'/student/graduation');await page.getByText('Not yet eligible',{exact:true}).waitFor();await page.locator('.view-as-banner').waitFor();
  const wide=await page.evaluate(()=>[...document.querySelectorAll('body *')].filter(el=>el.getBoundingClientRect().right>innerWidth+1).slice(0,5).map(el=>el.className||el.tagName));
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'overflowing: '+JSON.stringify(wide));
  await shot(page,'view-as-student-375');
 },375);
 await check('Graduation check shows eligible and cannot-assess states',async page=>{
  await mock(page,{graduation:{...gradFixture,status:'ELIGIBLE',earnedCredits:120,remainingCredits:0,creditsMet:true,missing:[],feesClearedConfirmedAt:'2026-11-15T02:00:00.000Z',muetConfirmedAt:'2026-11-15T02:00:00.000Z'}});await page.goto(base+'/student/graduation');
  await page.getByText('Eligible to graduate',{exact:true}).waitFor();assert.equal(await page.getByLabel('MUET certificate',{exact:true}).isChecked(),true);
 });
 await check('Graduation check with no configured requirement shows no progress bar',async page=>{
  await mock(page,{graduation:{...gradFixture,status:'CANNOT_ASSESS',requiredCredits:null,remainingCredits:null,creditsMet:null,missing:['The programme credit requirement is not configured.']}});await page.goto(base+'/student/graduation');
  await page.getByText('Cannot assess',{exact:true}).waitFor();assert.equal(await page.locator('progress').count(),0);
 });
 await check('Graduation check load failure offers retry',async page=>{
  await mock(page,{});await page.route('**/api/graduation-check',route=>route.fulfill({status:503,contentType:'application/json',body:JSON.stringify({error:{code:'X',message:'Please retry later.'}})}));
  await page.goto(base+'/student/graduation');await page.getByRole('alert').getByText('Please retry later.').waitFor();assert.equal(await page.locator('progress').count(),0);
 });
 await check('Graduation check needs a completed profile',async page=>{await mock(page,{setup:true});await page.goto(base+'/student/graduation');await page.waitForURL('**/student/setup');});
 for(const width of [1440,375])await check('Graduation plan shows completion, semesters, bottlenecks and assumptions at '+width,async page=>{
  const state=await mock(page);await page.goto(base+'/student/records');await clickStudentLink(page,'Plan');await page.waitForURL('**/student/plan');
  await page.locator('.planning-board').waitFor();assert.equal(await page.getByRole('region',{name:'Plan summary'}).count(),0,'no summary card');
  assert.ok(state.requests.some(r=>r.path==='/api/planning/input'&&r.method==='GET'));
  const semesters=page.locator('.planning-semester');assert.equal(await semesters.count(),8);
  assert.deepEqual(await semesters.first().locator('[data-subject]').evaluateAll(rows=>rows.map(r=>r.dataset.subject)),['DEMA1013','DEMB1013','DEME1013']);
  await semesters.first().getByText('Elective · 1 of 3',{exact:true}).waitFor();
  await page.getByText('Nothing to take yet',{exact:true}).first().waitFor();
  await page.getByText('Delaying DEMA1013 delays 2 later subjects (DEMA1013 → DEMA2013 → DEMA3013).',{exact:true}).waitFor();
  // Student batch 1: a quiet footnote with the rules in a closed details.
  await page.getByText('Advice only. Not a registration.',{exact:true}).waitFor();await page.locator('.planning-about summary').click();
  await page.locator('.planning-about').getByText('This plan is advice only.',{exact:false}).waitFor();
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
  await shot(page,'plan-'+width);await assertReadable(page,'plan '+width);
 },width);
 async function whatIfOption(page,code,option){
  await page.getByRole('button',{name:'Move '+code,exact:true}).click();
  const dialog=page.getByRole('dialog',{name:'Move Fictional '+code});await dialog.waitFor();
  await dialog.getByRole('group',{name:'What if…'}).getByRole('button',{name:new RegExp('^'+option)}).click();await dialog.waitFor({state:'hidden'});
 }
 const PLAN_LOADS_KEY='subject-advisors:planning-loads:'+PLAN_TOKEN;
 async function clearPlanLoads(page){await page.evaluate(key=>localStorage.removeItem(key),PLAN_LOADS_KEY);await page.reload();await page.locator('.planning-board').waitFor();}
 async function dragToPostpone(page,code){
  const grip=page.locator('[data-subject="'+code+'"]:not(.planning-failed) .planning-subject-name').first(); // the whole card drags (S3-P004-047)await grip.scrollIntoViewIfNeeded();
  const g=await grip.boundingBox();
  await page.mouse.move(g.x+g.width/2,g.y+g.height/2);await page.mouse.down();await page.mouse.move(g.x+g.width/2+6,g.y+g.height/2+6,{steps:4});
  const t=await page.locator('.planning-postpone-zone').boundingBox();
  await page.mouse.move(t.x+t.width/2,t.y+t.height/2,{steps:20});await page.waitForTimeout(120);await page.mouse.move(t.x+t.width/2+2,t.y+t.height/2+2,{steps:2});await page.waitForTimeout(120);await page.mouse.up();
 }
 await check('Graduation plan opens on the board; postpone by drop, fail and replace from Move…, compare and reset',async page=>{
  await page.setViewportSize({width:1440,height:2400});
  const state=await mock(page);await page.goto(base+'/student/plan');await page.locator('.planning-board').waitFor();
  assert.equal(await page.getByRole('region',{name:'What if…'}).count(),0,'no What if form');
  assert.equal(await page.getByText('A semester-by-semester plan',{exact:false}).count(),0,'no lead text');
  assert.equal(await page.getByRole('button',{name:'Dependencies',exact:true}).count(),0,'the duplicate Dependencies toggle is retired');
  assert.equal(await page.getByRole('group',{name:'Plan view'}).count(),0,'the plan has no view toggle');
  assert.equal(await page.getByRole('region',{name:'Plan summary'}).count(),0,'no summary card');
  assert.ok(await page.evaluate(()=>document.querySelector('.planning-overview').getBoundingClientRect().top<document.querySelector('.planning-board').getBoundingClientRect().top),'the overview comes before the board');
  await dragToPostpone(page,'DEML1112');
  const changes=page.getByRole('region',{name:'Your changes',exact:true});const postponed=page.getByRole('list',{name:'Postponed subjects',exact:true});await postponed.getByText('Fictional DEML1112',{exact:true}).waitFor(); // shown inside the postpone area (S3-P004-047)
  const compare=page.getByRole('region',{name:'Effect of your changes'});await compare.getByText('3 semesters later',{exact:true}).waitFor();
  await compare.getByRole('definition').getByText('2029/2030 – Semester 3 (Short Semester)',{exact:true}).waitFor();
  await compare.locator('tbody tr[data-subject="DEML1112"]').waitFor();
  await page.getByRole('heading',{name:'Plan with your changes',exact:true}).waitFor();
  await page.getByRole('button',{name:'Move DEML1112',exact:true}).click();
  const moveDialog=page.getByRole('dialog',{name:'Move Fictional DEML1112'});
  assert.deepEqual((await moveDialog.getByRole('group',{name:'What if…'}).getByRole('button').allInnerTexts()).map(text=>text.split(/(?=Don’t|Don't|You take|It leaves)/)[0].trim()),['Postpone or withdraw','Fail']);
  await moveDialog.getByRole('button',{name:'Close',exact:true}).click();await moveDialog.waitFor({state:'hidden'});
  await whatIfOption(page,'DEMB1013','Fail');
  await page.locator('.planning-semester').first().locator('.planning-failed[data-subject="DEMB1013"]').waitFor();
  await page.locator('.planning-semester').getByText('Failed · retake',{exact:true}).first().waitFor();
  await page.getByRole('button',{name:'Move DEME1013',exact:true}).click();
  const replaceDialog=page.getByRole('dialog',{name:'Move Fictional DEME1013'});
  const replaceOptions=await replaceDialog.getByRole('group',{name:'What if…'}).getByRole('button').allInnerTexts();
  assert.deepEqual(replaceOptions.filter(text=>text.startsWith('Replace')).map(text=>text.split('Take this elective')[0].trim()),['Replace with Fictional DEME2013 (DEME2013)','Replace with Fictional DEME3013 (DEME3013)']);
  await replaceDialog.getByRole('group',{name:'What if…'}).getByRole('button',{name:/^Replace with Fictional DEME2013 \(DEME2013\)/}).click();
  await page.locator('.planning-semester [data-subject="DEME2013"]').first().waitFor();
  assert.equal(await changes.getByRole('listitem').count(),2); // the postpone is listed in the postpone area, not here
  await postponed.getByRole('button',{name:'Undo postpone: Fictional DEML1112',exact:true}).click();await postponed.waitFor({state:'detached'});assert.equal(await changes.getByRole('listitem').count(),2);
  await assertReadable(page,'plan what-if');assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
  await changes.getByRole('button',{name:'Reset and optimise plan',exact:true}).click();
  const resetDialog=page.getByRole('dialog',{name:'Go back to the suggested plan?'});await resetDialog.waitFor();
  await resetDialog.getByRole('button',{name:'Cancel',exact:true}).click();await resetDialog.waitFor({state:'hidden'});
  await page.waitForFunction(()=>document.activeElement?.textContent==='Reset and optimise plan',null,{timeout:3000});
  assert.equal(await changes.getByRole('listitem').count(),2);assert.equal((state.scenarioWrites??[]).filter(w=>w.method==='DELETE').length,0);
  await changes.getByRole('button',{name:'Reset and optimise plan',exact:true}).click();
  await page.getByRole('dialog',{name:'Go back to the suggested plan?'}).getByRole('button',{name:'Reset and optimise plan',exact:true}).click();
  await compare.waitFor({state:'detached'});assert.equal(await page.getByRole('region',{name:'Your changes',exact:true}).count(),0);
  await page.waitForFunction(()=>(document.activeElement?.getAttribute('aria-label')??document.activeElement?.textContent)==='Refresh plan',null,{timeout:3000});
  assert.ok(state.requests.every(r=>r.method==='GET'||r.path==='/api/planning/scenario'));
 await page.locator('.planning-save').getByText('Saved',{exact:true}).waitFor();assert.equal(state.scenarioWrites.at(-1).method,'DELETE');
 });
 await check('Study Plan UX baseline explains finish, credits, timeline, legend and what-if actions',async page=>{
  await mock(page);await page.goto(base+'/student/plan');
  const overview=page.locator('.planning-overview');await overview.getByText('You could finish in',{exact:true}).waitFor();
  await overview.getByRole('heading',{name:'2028/2029 – Semester 3 (Short Semester)',exact:true}).waitFor();
  await overview.getByText('0 / 21 credits earned · 21 credits in this plan',{exact:true}).waitFor();
  const timeline=page.getByRole('list',{name:'Initial plan timeline',exact:true});
  assert.equal(await timeline.getByRole('listitem').count(),8);
  await timeline.getByRole('listitem').last().getByText('Finish',{exact:true}).waitFor();
  const first=timeline.getByRole('listitem').first();assert.match(await first.getAttribute('aria-label'),/, next semester$/);
  const marker=await first.locator('.planning-next-marker').boundingBox(),firstLabel=await first.locator('.planning-timeline-label').boundingBox();
  assert.ok(marker&&firstLabel&&marker.y+marker.height<=firstLabel.y+1,'the Next marker must not overlap the semester label');
  const intersections=await first.evaluate(element=>{const label=element.querySelector('.planning-timeline-label').getBoundingClientRect();return [...element.children].filter(child=>!child.classList.contains('planning-timeline-label')).filter(child=>{const box=child.getBoundingClientRect();return box.left<label.right&&box.right>label.left&&box.top<label.bottom&&box.bottom>label.top;}).map(child=>child.textContent);});
  assert.deepEqual(intersections,[],'no text element may intersect the semester label');
  if(shots){const {mkdirSync}=await import('node:fs');mkdirSync(shots,{recursive:true});await first.screenshot({path:shots+'/first-segment-crop.png'});}
  const legend=page.locator('.planning-legend');await legend.getByText('What the labels mean',{exact:true}).click();
  for(const label of ['Moved','Failed · retake',"Can't move",'Retake','Postponed','Elective · 2 of 4','Full','Short semester','Normal semester','Estimate'])await legend.getByText(label,{exact:true}).first().waitFor();
  await page.getByRole('button',{name:'Move DEME1013',exact:true}).click();
  const dialog=page.getByRole('dialog',{name:'Move Fictional DEME1013'});
  await dialog.getByText("Don't take it in 2026/2027 – Semester 2, or drop it partway. It leaves this semester and moves to a later one.",{exact:true}).waitFor();
  await dialog.getByText("You take it and fail. It still counts toward this semester's load, and a retake is added later.",{exact:true}).waitFor();
  assert.equal(await dialog.getByRole('button',{name:/^Withdraw/}).count(),0);
  await dialog.getByText("Take this elective instead. It's from the same elective group.",{exact:true}).first().waitFor();
  await dialog.getByRole('button',{name:'Close',exact:true}).click();
  await shot(page,'plan-ux-baseline-desktop');await assertReadable(page,'Study Plan UX baseline');
 },1440);
 await check('Study Plan UX scenario timeline and difference disappear after Reset',async page=>{
  await mock(page);await page.goto(base+'/student/plan');await whatIfOption(page,'DEML1112','Postpone');
  const region=page.getByRole('region',{name:'Timeline',exact:true});await page.getByRole('list',{name:'With your changes timeline',exact:true}).waitFor();
  await page.locator('.planning-overview').getByText('3 semesters later',{exact:true}).waitFor();
  await page.locator('.planning-overview').getByText('With your changes, you could finish in',{exact:true}).waitFor();
  const assertFinishVisible=async()=>{
   const bounds=await region.boundingBox();assert.ok(bounds);
   const size=await region.evaluate(element=>({scrollWidth:element.scrollWidth,clientWidth:element.clientWidth}));
   assert.ok(size.scrollWidth<=size.clientWidth+1,'timeline should not scroll on desktop '+JSON.stringify(size));
   for(const label of ['Initial plan timeline','With your changes timeline']){
    const box=await page.getByRole('list',{name:label,exact:true}).locator('.is-finish').boundingBox();
    assert.ok(box&&box.x>=bounds.x-1&&box.x+box.width<=bounds.x+bounds.width+1,label+' finish is visible');
   }
  };
  await assertFinishVisible();
  await shot(page,'plan-ux-changes-desktop');
  await page.setViewportSize({width:1024,height:844});await assertFinishVisible();
  await page.setViewportSize({width:1440,height:844});
  await page.getByRole('region',{name:'Your changes',exact:true}).getByRole('button',{name:'Reset and optimise plan',exact:true}).click();
  await page.getByRole('dialog',{name:'Go back to the suggested plan?'}).getByRole('button',{name:'Reset and optimise plan',exact:true}).click();
  assert.equal(await page.getByRole('list',{name:'With your changes timeline',exact:true}).count(),0);
  assert.equal(await page.locator('.planning-overview').getByText('3 semesters later',{exact:true}).count(),0);
 },1440);
 await check('Study Plan UX guide defaults open and remembers being closed',async page=>{
  await mock(page);await page.goto(base+'/student/profile');await page.evaluate(()=>localStorage.removeItem('subject-advisors:planning-guide'));await page.goto(base+'/student/plan');
  const guide=page.locator('.planning-guide');await guide.getByText('We placed your remaining subjects',{exact:true}).waitFor();
  assert.equal(await guide.evaluate(element=>element.open),true);
  await guide.getByText('How this plan works',{exact:true}).click();assert.equal(await guide.evaluate(element=>element.open),false);
  await page.reload();await page.locator('.planning-guide').waitFor();assert.equal(await page.locator('.planning-guide').evaluate(element=>element.open),false);
 });
 for(const width of [320,390])await check('Study Plan UX timeline scrolls locally with no page overflow at '+width,async page=>{
  await mock(page);await page.goto(base+'/student/plan');const region=page.getByRole('region',{name:'Timeline',exact:true});await region.waitFor();
  assert.ok(await region.evaluate(element=>element.scrollWidth>element.clientWidth),'timeline should scroll inside its region');
  await page.getByText('Scroll to see the finish →',{exact:true}).waitFor();
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'page overflow');
  if(width===390)await shot(page,'plan-ux-phone-390');
 },width);
 await check('Study Plan UX overview and timeline are readable in dark mode',async page=>{
  await mock(page);await page.goto(base+'/student/profile');await page.getByRole('button',{name:'Switch to dark mode',exact:true}).click();
  await page.goto(base+'/student/plan');await page.locator('.planning-overview').waitFor();
  const colours=await page.locator('.planning-timeline-scroll').evaluate(element=>({background:getComputedStyle(element).backgroundColor,color:getComputedStyle(element).color}));
  assert.notEqual(colours.background,'rgb(255, 255, 255)');assert.notEqual(colours.background,colours.color);
  await shot(page,'plan-ux-dark');await assertReadable(page,'Study Plan UX dark');
 },1440);
 await check('Plan semester limit lightens a semester, persists and resets',async page=>{
  await mock(page);await page.goto(base+'/student/plan');await page.locator('.planning-board').waitFor();await clearPlanLoads(page);
  const first=page.locator('.planning-semester[data-semester="2026/2027-2"]');
  const slider=first.getByRole('slider',{name:'Subjects to take in 2026/2027 – Semester 2',exact:true});
  const before=await slider.boundingBox();
  await slider.focus();await page.keyboard.press('ArrowLeft');
  await first.getByText('Limited',{exact:true}).waitFor();
  // The value text changes length ("Up to 3 (full load)" -> "Up to 2"); the slider must keep its position and width.
  const after=await slider.boundingBox();assert.ok(before&&after&&Math.abs(before.x-after.x)<1&&Math.abs(before.width-after.width)<1,`slider moved or resized: ${JSON.stringify({before,after})}`);assert.equal(await first.locator('[data-subject]').count(),2);
  await page.locator('[data-subject="DEME1013"]').getByText('Postponed',{exact:true}).waitFor();
  await page.getByRole('list',{name:'With your changes timeline',exact:true}).waitFor();
  await page.locator('.planning-overview .planning-difference').waitFor();
  await page.getByRole('region',{name:'Your changes'}).getByText('2026/2027 – Semester 2: up to 2 subjects',{exact:true}).waitFor();
  await shot(page,'limit-desktop-limited');
  await page.reload();await first.getByText('Limited',{exact:true}).waitFor();assert.equal(await slider.inputValue(),'2');
  await page.getByRole('region',{name:'Your changes'}).getByRole('button',{name:'Reset and optimise plan',exact:true}).click();
  const reset=page.getByRole('dialog',{name:'Go back to the suggested plan?'});await reset.getByText("Your changes and semester limits will be removed, and the planner's suggested plan is shown again.",{exact:true}).waitFor();
  await reset.getByRole('button',{name:'Reset and optimise plan',exact:true}).click();await page.locator('.planning-board').waitFor();
  await page.waitForFunction(()=>document.querySelector('input[aria-label="Subjects to take in 2026/2027 – Semester 2"]')?.value==='3');
  assert.equal(await page.evaluate(key=>localStorage.getItem(key),PLAN_LOADS_KEY),null);
 },1440);
 await check('Plan semester limit can skip a semester and marks postponed subjects',async page=>{
  await mock(page);await page.goto(base+'/student/plan');await page.locator('.planning-board').waitFor();await clearPlanLoads(page);
  const first=page.locator('.planning-semester[data-semester="2026/2027-2"]'),slider=first.getByRole('slider');
  await slider.evaluate(element=>{element.value='0';element.dispatchEvent(new Event('input',{bubbles:true}));element.dispatchEvent(new PointerEvent('pointerup',{bubbles:true}));});
  await first.getByText('Skip this semester',{exact:true}).waitFor();await first.getByText('Skipped',{exact:true}).waitFor();
  assert.equal(await first.locator('[data-subject]').count(),0);await page.locator('[data-subject="DEMA1013"]').getByText('Postponed',{exact:true}).waitFor();
  await page.getByRole('region',{name:'Your changes'}).getByText('2026/2027 – Semester 2: skipped',{exact:true}).waitFor();
  await shot(page,'limit-desktop-skipped');
  await page.getByRole('region',{name:'Your changes'}).getByRole('button',{name:'Reset and optimise plan',exact:true}).click();
  await page.getByRole('dialog',{name:'Go back to the suggested plan?'}).getByRole('button',{name:'Reset and optimise plan',exact:true}).click();
 },1440);
 await check('Plan semester limit refuses lowering pinned load and raises itself for drag or Move',async page=>{
  await page.setViewportSize({width:1440,height:2400});
  await mock(page);await page.goto(base+'/student/plan');await page.locator('.planning-board').waitFor();await clearPlanLoads(page);
  const target=page.locator('.planning-semester[data-semester="2027/2028-2"]'),slider=target.getByRole('slider');
  await page.getByRole('button',{name:'Move DEMB1013',exact:true}).click();
  await page.getByRole('dialog',{name:'Move Fictional DEMB1013'}).getByRole('group',{name:'Move to'}).getByRole('button',{name:'2027/2028 – Semester 2',exact:true}).click();
  await slider.focus();await page.keyboard.press('Home');
  await page.getByLabel('Notifications').getByText(/DEMB1013|already full|no longer in your plan/).waitFor();assert.equal(await slider.inputValue(),'3');
  await page.getByRole('region',{name:'Your changes'}).getByRole('button',{name:'Reset and optimise plan',exact:true}).click();
  await page.getByRole('dialog',{name:'Go back to the suggested plan?'}).getByRole('button',{name:'Reset and optimise plan',exact:true}).click();

  await slider.focus();await page.keyboard.press('Home');await target.getByText('Skipped',{exact:true}).waitFor();
  const grip=page.locator('[data-subject="DEMB1013"]:not(.planning-failed) .planning-subject-name').first(),g=await grip.boundingBox(),t=await target.locator('.planning-cards').boundingBox();
  await page.mouse.move(g.x+g.width/2,g.y+g.height/2);await page.mouse.down();await page.mouse.move(g.x+g.width/2+6,g.y+g.height/2+6,{steps:4});
  await page.mouse.move(t.x+t.width/2,t.y+Math.min(t.height/2,24),{steps:20});await page.waitForTimeout(120);await page.mouse.up();
  await target.locator('[data-subject="DEMB1013"]').waitFor();await page.waitForFunction(()=>document.querySelector('input[aria-label="Subjects to take in 2027/2028 – Semester 2"]')?.value==='1');
  await page.getByLabel('Notifications').getByText('2027/2028 – Semester 2 now takes up to 1 subject.',{exact:true}).last().waitFor();
  await page.getByRole('region',{name:'Your changes'}).getByText('2027/2028 – Semester 2: up to 1 subject',{exact:true}).waitFor();
  await page.getByRole('region',{name:'Your changes'}).getByRole('button',{name:'Reset and optimise plan',exact:true}).click();
  await page.getByRole('dialog',{name:'Go back to the suggested plan?'}).getByRole('button',{name:'Reset and optimise plan',exact:true}).click();

  await slider.focus();await page.keyboard.press('Home');await target.getByText('Skipped',{exact:true}).waitFor();
  await page.getByRole('button',{name:'Move DEMB1013',exact:true}).click();
  const dialog=page.getByRole('dialog',{name:'Move Fictional DEMB1013'}),raised=dialog.getByRole('button',{name:/^2027\/2028 – Semester 2 Raises this semester to up to 1$/});
  await raised.waitFor();await raised.click();await target.locator('[data-subject="DEMB1013"]').waitFor();await page.waitForFunction(()=>document.querySelector('input[aria-label="Subjects to take in 2027/2028 – Semester 2"]')?.value==='1');
  await page.getByLabel('Notifications').getByText('2027/2028 – Semester 2 now takes up to 1 subject.',{exact:true}).last().waitFor();

  await slider.focus();await page.keyboard.press('ArrowRight');await page.waitForFunction(()=>document.querySelector('input[aria-label="Subjects to take in 2027/2028 – Semester 2"]')?.value==='2');
  await page.getByRole('button',{name:'Move DEME1013',exact:true}).click();
  await page.getByRole('dialog',{name:'Move Fictional DEME1013'}).getByRole('button',{name:'2027/2028 – Semester 2',exact:true}).click();
  await target.locator('[data-subject="DEME1013"]').waitFor();
  await page.getByRole('button',{name:'Move DEMA1013',exact:true}).click();
  const full=page.getByRole('dialog',{name:'Move Fictional DEMA1013'}).getByRole('button',{name:/^2027\/2028 – Semester 2 Back to a full load$/});
  await full.waitFor();await full.click();await target.locator('[data-subject="DEMA1013"]').waitFor();
  await page.getByLabel('Notifications').getByText('2027/2028 – Semester 2 is back to a full load.',{exact:true}).waitFor();
  await page.waitForFunction(()=>document.querySelector('input[aria-label="Subjects to take in 2027/2028 – Semester 2"]')?.value==='3');assert.equal(await target.getByText('Limited',{exact:true}).count(),0);
  assert.equal(await page.getByRole('region',{name:'Your changes'}).getByText(/2027\/2028 – Semester 2: up to/).count(),0);
 },1440);
 await check('Plan semester slider is usable on phone without page overflow',async page=>{
  await mock(page);await page.goto(base+'/student/plan');await page.locator('.planning-board').waitFor();await clearPlanLoads(page);
  const slider=page.locator('.planning-semester[data-semester="2026/2027-2"]').getByRole('slider');await slider.focus();await page.keyboard.press('ArrowLeft');
  assert.ok((await slider.boundingBox()).height>=44);assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
  await shot(page,'limit-phone-390');
  await page.getByRole('region',{name:'Your changes'}).getByRole('button',{name:'Reset and optimise plan',exact:true}).click();
  await page.getByRole('dialog',{name:'Go back to the suggested plan?'}).getByRole('button',{name:'Reset and optimise plan',exact:true}).click();
 },390);
 await check('Plan semester slider remains readable in dark mode',async page=>{
  await mock(page);await page.goto(base+'/student/profile');await page.getByRole('button',{name:'Switch to dark mode',exact:true}).click();
  await page.goto(base+'/student/plan');await page.locator('.planning-board').waitFor();await clearPlanLoads(page);
  const slider=page.locator('.planning-semester[data-semester="2026/2027-2"]').getByRole('slider');await slider.focus();await page.keyboard.press('ArrowLeft');
  await page.locator('.planning-limited').first().waitFor();await shot(page,'limit-dark');await assertReadable(page,'plan semester limit dark');
  await page.getByRole('region',{name:'Your changes'}).getByRole('button',{name:'Reset and optimise plan',exact:true}).click();
  await page.getByRole('dialog',{name:'Go back to the suggested plan?'}).getByRole('button',{name:'Reset and optimise plan',exact:true}).click();
 },1440);
 const panel=(page,key)=>page.locator('.planning-semester[data-semester="'+key+'"]');
 async function dragCard(page,code,key){
  const grip=page.locator('[data-subject="'+code+'"]:not(.planning-failed) .planning-subject-name').first(); // the whole card drags (S3-P004-047)await grip.scrollIntoViewIfNeeded();
  const g=await grip.boundingBox(),t=await panel(page,key).locator('.planning-cards').boundingBox();
  await page.mouse.move(g.x+g.width/2,g.y+g.height/2);await page.mouse.down();await page.mouse.move(g.x+g.width/2+6,g.y+g.height/2+6,{steps:4});
  await page.mouse.move(t.x+t.width/2,t.y+Math.min(t.height/2,24),{steps:20});await page.waitForTimeout(120);await page.mouse.move(t.x+t.width/2+2,t.y+Math.min(t.height/2,24)+2,{steps:2});await page.waitForTimeout(120);await page.mouse.up();
 }
 for(const width of [1440,375])await check('Plan semesters are coloured by semester number and show their type at '+width,async page=>{
  await mock(page);await page.goto(base+'/student/plan');await page.locator('.planning-board').waitFor();
  const panels=await page.locator('.planning-semester').evaluateAll(list=>list.map(el=>({no:el.dataset.semesterNo,color:getComputedStyle(el).borderLeftColor,text:el.textContent})));
  assert.equal(panels.length,8);
  const byNo={};for(const p of panels){byNo[p.no]??=new Set();byNo[p.no].add(p.color);}
  assert.deepEqual(Object.keys(byNo).sort(),['1','2','3']);for(const set of Object.values(byNo))assert.equal(set.size,1);
  assert.equal(new Set(Object.values(byNo).map(s=>[...s][0])).size,3);
  for(const p of panels)assert.ok(p.text.includes(p.no==='3'?'Short semester':'Normal semester'));
  await page.locator('.planning-semester').first().locator('svg').first().waitFor();
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
  await shot(page,'plan-board-'+width);
 },width);
 await check('Move… lists only semesters of the subject type, in the board colours, one click to move',async page=>{
  await mock(page);await page.goto(base+'/student/plan');await page.locator('.planning-board').waitFor();
  const labels=async code=>{
   await page.getByRole('button',{name:'Move '+code,exact:true}).click();
   const dialog=page.getByRole('dialog',{name:'Move Fictional '+code});await dialog.waitFor();
   const texts=await dialog.getByRole('group',{name:'Move to'}).getByRole('button').allInnerTexts();
   const blocked=await dialog.locator('.planning-unavailable').allInnerTexts();
   assert.equal(await dialog.getByText('Runs only in',{exact:false}).count(),0,code+' shows no semester-type reason');
   const now=await dialog.locator('.planning-dialog-lead strong').innerText();
   assert.ok(!texts.includes(now),code+' does not offer its current semester');
   return {dialog,texts,blocked};
  };
  const normal=await labels('DEMB1013');
  assert.ok(normal.texts.length>0);
  assert.ok([...normal.texts,...normal.blocked].every(t=>!t.includes('Short Semester')),'a Normal subject sees only Normal semesters');
  const colours=await normal.dialog.getByRole('group',{name:'Move to'}).getByRole('button').evaluateAll(list=>list.map(b=>[b.dataset.semesterNo,getComputedStyle(b).backgroundColor]));
  const tint={1:'rgb(232, 242, 241)',2:'rgb(239, 236, 246)'};
  for(const [no,colour] of colours) assert.equal(colour,tint[no],'semester '+no+' button uses the board colour');
  await normal.dialog.locator('details').evaluate(d=>{d.open=true;});await shotTop(page,'move-dialog-normal');
  await assertReadable(page,'move dialog');
  await normal.dialog.getByRole('button',{name:'Close',exact:true}).click();await normal.dialog.waitFor({state:'hidden'});
  const short=await labels('DEML1112');
  assert.ok(short.texts.length>0);
  assert.ok([...short.texts,...short.blocked].every(t=>t.includes('Short Semester')),'a Short subject sees only Short semesters');
  assert.ok(await short.dialog.getByRole('group',{name:'Move to'}).getByRole('button').evaluateAll(list=>list.every(b=>getComputedStyle(b).backgroundColor==='rgb(248, 240, 225)')));
  await shotTop(page,'move-dialog-short');
  await short.dialog.getByRole('button',{name:'Close',exact:true}).click();
 });
 await check('Move… pins a subject, re-plans, saves and survives a reload',async page=>{
  const state=await mock(page);await page.goto(base+'/student/plan');await page.locator('.planning-board').waitFor();
  await page.getByRole('button',{name:'Move DEMB1013',exact:true}).click();
  const dialog=page.getByRole('dialog',{name:'Move Fictional DEMB1013'});await dialog.waitFor();
  await dialog.getByRole('group',{name:'Move to'}).getByRole('button',{name:'2027/2028 – Semester 2',exact:true}).click();
  const card=panel(page,'2027/2028-2').locator('[data-subject="DEMB1013"]');await card.waitFor();await card.getByText('Moved',{exact:true}).waitFor();
  await page.locator('.planning-save').getByText('Saved',{exact:true}).waitFor();
  await page.waitForFunction(()=>document.activeElement?.closest('[data-subject]')?.closest('.planning-semester')?.dataset.semester==='2027/2028-2',null,{timeout:3000});
  assert.deepEqual(state.scenarioWrites.at(-1),{method:'PUT',body:{changes:[{kind:'PLACE',curriculumSubjectId:4,semesterId:24}],baselineVersion:PLAN_TOKEN}});
  await page.getByRole('region',{name:'Your changes',exact:true}).getByText('Fictional DEMB1013 → 2027/2028 – Semester 2',{exact:true}).waitFor();
  await page.reload();await panel(page,'2027/2028-2').locator('[data-subject="DEMB1013"]').waitFor();
  assert.equal(state.scenarioWrites.length,1);
 });
 await check('A refused move explains why and saves nothing',async page=>{
  await page.setViewportSize({width:1440,height:2400});
  const state=await mock(page);await page.goto(base+'/student/plan');await page.locator('.planning-board').waitFor();
  await page.getByRole('button',{name:'Move DEMB1013',exact:true}).click();
  const dialog=page.getByRole('dialog',{name:'Move Fictional DEMB1013'});
  await dialog.getByText('Now in',{exact:false}).waitFor();
  assert.equal(await dialog.getByText('2026/2027 – Semester 3 (Short Semester)',{exact:false}).count(),0,'a Normal subject is not offered a Short semester');
  await dialog.getByRole('button',{name:'Close',exact:true}).click();await dialog.waitFor({state:'hidden'});
  await page.waitForFunction(()=>document.activeElement?.getAttribute('aria-label')==='Move DEMB1013',null,{timeout:3000});
  await dragCard(page,'DEMB1013','2026/2027-3');
  await page.getByLabel('Notifications',{exact:true}).getByText('Runs only in Normal semesters.',{exact:true}).waitFor();
  assert.equal(await page.locator('.planning-move-message').count(),0);
  assert.equal(await page.locator('[data-subject="DEMB1013"]').count(),1);assert.equal((state.scenarioWrites??[]).length,0);
 });
 await check('Dragging a card to another semester moves it; dropping it back on its own semester does nothing',async page=>{
  await page.setViewportSize({width:1440,height:2400});
  const state=await mock(page);await page.goto(base+'/student/plan');await page.locator('.planning-board').waitFor();
  await dragCard(page,'DEMB1013','2026/2027-2');await page.waitForTimeout(300);assert.equal((state.scenarioWrites??[]).length,0);
  await dragCard(page,'DEMB1013','2027/2028-2');
  await panel(page,'2027/2028-2').locator('[data-subject="DEMB1013"]').getByText('Moved',{exact:true}).waitFor();
  await page.locator('.planning-save').getByText('Saved',{exact:true}).waitFor();
  assert.deepEqual(state.scenarioWrites.at(-1).body,{changes:[{kind:'PLACE',curriculumSubjectId:4,semesterId:24}],baselineVersion:PLAN_TOKEN});
  assert.equal(await page.locator('.planning-board [data-subject="DEMB1013"]').count(),1);
 });
 await check('Reset clears the saved what-if; a failed save can be retried',async page=>{
  const state=await mock(page,{scenarioFail:true});await page.goto(base+'/student/plan');await page.locator('.planning-board').waitFor();
  await page.getByRole('button',{name:'Move DEMB1013',exact:true}).click();
  const dialog=page.getByRole('dialog',{name:'Move Fictional DEMB1013'});await dialog.getByRole('group',{name:'Move to'}).getByRole('button',{name:'2027/2028 – Semester 2',exact:true}).click();
  const save=page.locator('.planning-save');await save.getByText('Not saved',{exact:true}).waitFor();
  await page.getByLabel('Notifications',{exact:true}).getByText('Change not saved.',{exact:true}).waitFor();
  state.scenarioFail=false;await save.getByRole('button',{name:'Try again',exact:true}).click();await save.getByText('Saved',{exact:true}).waitFor();
  assert.ok(state.scenario);
  await page.getByRole('region',{name:'Your changes',exact:true}).getByRole('button',{name:'Reset and optimise plan',exact:true}).click();
  const resetDialog=page.getByRole('dialog',{name:'Go back to the suggested plan?'});await resetDialog.waitFor();await page.keyboard.press('Escape');
  await resetDialog.waitFor({state:'hidden'});assert.equal((state.scenarioWrites??[]).filter(w=>w.method==='DELETE').length,0);
  await page.getByRole('region',{name:'Your changes',exact:true}).getByRole('button',{name:'Reset and optimise plan',exact:true}).click();
  await page.getByRole('dialog',{name:'Go back to the suggested plan?'}).getByRole('button',{name:'Reset and optimise plan',exact:true}).click();
  await page.locator('.planning-semester').first().locator('[data-subject="DEMB1013"]').waitFor();
  await save.getByText('Saved',{exact:true}).waitFor();assert.equal(state.scenarioWrites.at(-1).method,'DELETE');assert.equal(state.scenario,null);
 });
 await check('Saved changes that no longer apply are removed with a notice',async page=>{
  const state=await mock(page,{scenario:{changes:[{kind:'PLACE',curriculumSubjectId:999,semesterId:24},{kind:'PLACE',curriculumSubjectId:4,semesterId:24}],savedAt:'2026-11-16T00:00:00.000Z'}});
  await page.goto(base+'/student/plan');await page.getByText('Some saved changes no longer apply and were removed.',{exact:true}).waitFor();
  await panel(page,'2027/2028-2').locator('[data-subject="DEMB1013"]').waitFor();
  await page.locator('.planning-save').getByText('Saved',{exact:true}).waitFor();
  assert.deepEqual(state.scenarioWrites,[{method:'PUT',body:{changes:[{kind:'PLACE',curriculumSubjectId:4,semesterId:24}],baselineVersion:PLAN_TOKEN}}]);
 });
 await check('A saved what-if opens editable; a plan without a calendar is read-only',async page=>{
  await mock(page,{scenario:{changes:[{kind:'PLACE',curriculumSubjectId:4,semesterId:24}],savedAt:'2026-11-16T00:00:00.000Z'}});
  await page.goto(base+'/student/plan');await panel(page,'2027/2028-2').locator('[data-subject="DEMB1013"]').waitFor();
  assert.ok(await page.locator('.planning-grip').count()>0);await page.locator('.planning-postpone-zone').waitFor();
  await page.unrouteAll({behavior:'ignoreErrors'});
  await mock(page,{plan:{...planFixture,start:null,limits:[]}});await page.goto(base+'/student/plan');await page.locator('.planning-board').waitFor();
  await page.locator('.planning-semester-head').getByText('Plan semester 1',{exact:true}).first().waitFor();
  assert.equal(await page.locator('.planning-grip').count(),0);assert.equal(await page.getByRole('button',{name:/^Move /}).count(),0);assert.equal(await page.locator('.planning-postpone-zone').count(),0);
 });
 await check('Study Plan dims the next semester until offerings are out (S3-P004-047)',async page=>{
  await mock(page,{plan:{...planFixture,offeringsReady:false}});await page.goto(base+'/student/plan');
  const first=page.locator('.planning-semester').first();await first.getByRole('note').filter({hasText:/^Estimate$/}).waitFor();
  assert.ok(await first.evaluate(el=>el.classList.contains('planning-semester--estimate')));
  assert.equal(await page.locator('.planning-semester--estimate').count(),1,'only the next semester is dimmed');
  await page.unroute(/\/api\//);await mock(page,{plan:{...planFixture,offeringsReady:true}});await page.reload();await page.locator('.planning-semester').first().waitFor();
  assert.equal(await page.locator('.planning-semester--estimate').count(),0);
 });
 await check('Graduation plan shows done, unplanned and load-failure states',async page=>{
  await mock(page,{plan:{...planFixture,passed:[1,2,3,4,5,8,9,10]}});await page.goto(base+'/student/plan');
  await page.getByText('No subjects left to plan',{exact:true}).waitFor();assert.equal(await page.locator('.planning-postpone-zone').count(),0);
  await page.unrouteAll({behavior:'ignoreErrors'});
  await mock(page,{plan:{...planFixture,requirements:[],subjects:[...planFixture.subjects,planSubject(11,'DEMX4118',12)]}});await page.goto(base+'/student/plan');
  await page.getByRole('heading',{name:'Some subjects cannot be planned',exact:true}).waitFor();await page.getByText('Worth 12 credits, more than any semester allows.',{exact:false}).waitFor();
  await page.unrouteAll({behavior:'ignoreErrors'});
  const state={planFail:true};await mock(page,state);await page.goto(base+'/student/plan');await page.getByRole('alert').getByText('Please retry later.').waitFor();
  state.planFail=false;await page.getByRole('button',{name:'Try again',exact:true}).click();await page.locator('.planning-board').waitFor();
 });
 for(const width of [1440,375])await check('Recommendations rank the next semester, explain why and list alternatives at '+width,async page=>{
  const state=await mock(page);await page.goto(base+'/student/recommendations');
  await page.getByRole('heading',{name:'Recommended for 2026/2027 – Semester 2',exact:true}).waitFor();
  const best=page.getByRole('region',{name:'Recommended subjects'});
  assert.deepEqual(await best.locator('tbody tr').evaluateAll(rows=>rows.map(r=>r.dataset.subject)),['DEMA1013','DEMB1013','DEME1013']);
  await best.getByText('Unlocks 2 later subjects',{exact:true}).waitFor();await best.getByText('Counts toward Elective E1',{exact:true}).waitFor();
  await page.getByText('No specific prerequisite warning was found from the available data.',{exact:true}).waitFor();
  assert.equal(await page.locator('.recommend-alternatives > li').count(),3);
  await page.getByRole('heading',{name:'Option 2',exact:true}).waitFor();
  assert.equal(await page.getByText('Same completion as the recommendation',{exact:false}).count(),3);
  assert.equal(await page.getByRole('link',{name:'Save your picks on Semester offerings',exact:true}).getAttribute('href'),'/student/offerings');
  assert.equal(await page.getByRole('link',{name:'Try what-ifs in your Study Plan',exact:true}).getAttribute('href'),'/student/plan');
  assert.ok(state.requests.every(r=>r.method==='GET'));
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
  await shot(page,'recommend-'+width);await assertReadable(page,'recommendations '+width);
 },width);
 await check('Recommendations warn about a Short-only chain and handle no candidates and failures',async page=>{
  await mock(page,{plan:{...planFixture,start:{academicYear:'2026/2027',semesterNo:3}}});await page.goto(base+'/student/recommendations');
  await page.getByText('Short semester only: the next chance is 2027/2028 – Semester 3 (Short Semester)',{exact:true}).waitFor();
  await page.getByText('If you do not take DEML1112 in 2026/2027 – Semester 3 (Short Semester), your earliest completion moves from',{exact:false}).waitFor();
  await page.unrouteAll({behavior:'ignoreErrors'});
  await mock(page,{plan:{...planFixture,approvedFirst:[]}});await page.goto(base+'/student/recommendations');
  await page.getByRole('heading',{name:'No recommendation for 2026/2027 – Semester 2',exact:true}).waitFor();
  await page.getByText('Only subjects your coordinator approved for 2026/2027 – Semester 2 are recommended.',{exact:true}).waitFor();
  await page.unrouteAll({behavior:'ignoreErrors'});
  const state={planFail:true};await mock(page,state);await page.goto(base+'/student/recommendations');await page.getByRole('alert').getByText('Please retry later.').waitFor();
  state.planFail=false;await page.getByRole('button',{name:'Try again',exact:true}).click();await page.getByRole('heading',{name:'Recommended for 2026/2027 – Semester 2',exact:true}).waitFor();
 });
 await check('P003 pathway loads a graph, inspects a node and switches to the accessible list',async page=>{
  const state=await mock(page);await page.goto(base+'/student/pathway');
  const node=page.getByRole('button',{name:'DEMO101 Foundations, 3 credits, Completed'});await node.waitFor();
  assert.ok(state.requests.some(request=>request.path==='/api/pathway/graph'&&request.method==='GET'));
  await shot(page,'pathway-375');
  await node.click();await page.getByRole('complementary',{name:'Selected subject details'}).getByText('Completed',{exact:true}).waitFor();
  await shot(page,'pathway-375-selected');
  await page.getByRole('button',{name:'Switch to list view'}).click();
  await page.getByRole('list',{name:'Curriculum subjects'}).getByText('Applied study').waitFor();
  await shot(page,'pathway-375-list');
 });
 // Review screenshots of the pathway at desktop width (only written when PROGRESS_SHOTS is set).
 await check('P003 pathway at 1440',async page=>{
  await mock(page);await page.goto(base+'/student/pathway');
  await page.getByRole('button',{name:'DEMO101 Foundations, 3 credits, Completed'}).waitFor();
  await shot(page,'pathway-1440');
 },1440);
 await check('profile-to-offerings navigation uses shared route',async page=>{await mock(page);await page.goto(base+'/student/profile');await clickStudentLink(page,'Offerings');await page.waitForURL('**/student/offerings');await page.getByRole('navigation',{name:'Student navigation',includeHidden:true}).waitFor({state:'attached'});});
 for(const path of ['/student/records','/student/progress','/student/calculators','/student/graduation','/student/plan','/student/offerings','/student/recommendations','/student/pathway'])await check('setup guard covers '+path,async page=>{await mock(page,{setup:true});await page.goto(base+path);await page.waitForURL('**/student/setup');await page.getByRole('navigation',{name:'Student navigation',includeHidden:true}).waitFor({state:'attached'});});
 await check('coordinator cannot open student offerings',async page=>{await mock(page,{role:'COORDINATOR'});await page.goto(base+'/student/offerings');await page.getByRole('alert').waitFor();assert.equal(await page.getByRole('navigation',{name:'Student navigation',includeHidden:true}).count(),0);});
 await check('P001 actions use burgundy and explicit Cancel uses red in the shared shell',async page=>{
  await mock(page);await page.goto(base+'/student/profile');const name=page.getByLabel('Student name',{exact:true});await name.waitFor();await name.fill('DEMO updated');
  const save=page.getByRole('button',{name:'Save profile',exact:true}),cancel=page.getByRole('button',{name:'Cancel changes',exact:true});
  assert.equal(await save.evaluate(el=>getComputedStyle(el).backgroundColor),'rgb(107, 29, 47)');await save.hover();assert.equal(await save.evaluate(el=>getComputedStyle(el).backgroundColor),'rgb(82, 22, 36)');
  assert.equal(await cancel.evaluate(el=>getComputedStyle(el).backgroundColor),'rgb(185, 28, 28)');await cancel.hover();assert.equal(await cancel.evaluate(el=>getComputedStyle(el).backgroundColor),'rgb(153, 27, 27)');
 });
 for(const width of [320,1440])await check('shared shell avoids page overflow at '+width,async page=>{await mock(page);await page.goto(base+'/student/offerings');await page.getByRole('navigation',{name:'Student navigation',includeHidden:true}).waitFor({state:'attached'});assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth));},width);
 await check('student links keep the document, Clerk provider and account snapshot alive',async page=>{
  const state=await mock(page);let documents=0;page.on('request',request=>{if(request.isNavigationRequest()&&request.frame()===page.mainFrame())documents++;});
  await page.goto(base+'/student/profile?scenario=sdk-boot');await page.getByRole('navigation',{name:'Student navigation',includeHidden:true}).waitFor({state:'attached'});
  const mounts=await page.evaluate(()=>document.documentElement.dataset.clerkMounts);
  await page.evaluate(()=>{document.documentElement.dataset.sameDocument='yes';new MutationObserver(()=>{if(document.body.innerText.includes('Loading sign-in'))document.documentElement.dataset.repeatedSignInLoading='yes';}).observe(document.body,{childList:true,subtree:true,characterData:true});});
  for(const name of ['Records','Offerings','Pathway','Profile']){await clickStudentLink(page,name);await page.waitForFunction(expected=>document.querySelector('nav[aria-label="Student navigation"] a[aria-current="page"]')?.textContent?.trim()===expected,name);}
  assert.equal(await page.evaluate(()=>document.documentElement.dataset.sameDocument),'yes');assert.equal(await page.evaluate(()=>document.documentElement.dataset.clerkMounts),mounts);assert.equal(await page.evaluate(()=>document.documentElement.dataset.repeatedSignInLoading),undefined);assert.equal(documents,1);assert.equal(state.accountReads,1);
 });
 await check('browser back and forward update the student page without restarting Clerk',async page=>{
  await mock(page);await page.goto(base+'/student/profile');await page.getByRole('navigation',{name:'Student navigation',includeHidden:true}).waitFor({state:'attached'});
  await clickStudentLink(page,'Records');await page.waitForURL('**/student/records');await clickStudentLink(page,'Offerings');await page.waitForURL('**/student/offerings');
  await page.goBack();await page.waitForURL('**/student/records');await page.goBack();await page.waitForURL('**/student/profile');await page.goForward();await page.waitForURL('**/student/records');assert.equal(await page.getByRole('link',{name:'Records',exact:true,includeHidden:true}).getAttribute('aria-current'),'page');
 });
 if(installed){
  await check('profile navigation warns and preserves the draft when discard is cancelled',async page=>{
   await mock(page);await page.goto(base+'/student/profile');await page.getByLabel('Student name',{exact:true}).fill('DEMO unsaved');
   const prompt=page.waitForEvent('dialog');const click=clickStudentLink(page,'Records');await(await prompt).dismiss();await click;
   assert.equal(new URL(page.url()).pathname,'/student/profile');assert.equal(await page.getByLabel('Student name',{exact:true}).inputValue(),'DEMO unsaved');
   const discard=page.waitForEvent('dialog');const proceed=clickStudentLink(page,'Records');await(await discard).accept();await proceed;await page.waitForURL('**/student/records');
  });
  await check('record draft can cancel browser back without losing the page or history',async page=>{
   await mock(page);await page.goto(base+'/student/profile');await clickStudentLink(page,'Records');await page.getByLabel('Taken for DEMO101 DEMO Subject',{exact:true}).check();
   const prompt=page.waitForEvent('dialog');const back=page.evaluate(()=>history.back());await(await prompt).dismiss();await back;await page.waitForURL('**/student/records');assert.equal(await page.getByLabel('Taken for DEMO101 DEMO Subject',{exact:true}).isChecked(),true);
   await page.getByRole('button',{name:'Cancel changes',exact:true}).click();await page.goBack();await page.waitForURL('**/student/profile');
  });
  await check('offering draft also protects shared navigation',async page=>{
   await mock(page);await page.goto(base+'/student/offerings');await page.getByRole('checkbox').first().check();
   const prompt=page.waitForEvent('dialog');const click=clickStudentLink(page,'Profile');await(await prompt).dismiss();await click;assert.equal(new URL(page.url()).pathname,'/student/offerings');assert.equal(await page.getByRole('checkbox').first().isChecked(),true);
  });
  await check('saving setup reaches records in the same initialized document',async page=>{
   const state=await mock(page,{setup:true});await page.goto(base+'/student/setup');await page.getByRole('button',{name:'Save profile',exact:true}).waitFor();const mounts=await page.evaluate(()=>document.documentElement.dataset.clerkMounts);
   await page.getByLabel('Student name',{exact:true}).fill('DEMO new student');await page.getByLabel('Matric number',{exact:true}).fill('A22EC0001');await page.getByLabel('Programme',{exact:true}).selectOption('1');await page.getByLabel('Intake year',{exact:true}).selectOption('2023');await page.getByText('Curriculum: DEMO (from 2022) · 131 credits',{exact:true}).waitFor();await page.getByLabel('Learning centre',{exact:true}).selectOption('1');await page.getByLabel('Work hours per week',{exact:true}).fill('0');await page.getByLabel('Study hours per week').fill('8');assert.equal(await page.getByLabel('Academic year').inputValue(),'1001/1002');
   await page.getByRole('button',{name:'Save profile',exact:true}).click();await page.waitForURL('**/student');await page.getByRole('table',{name:'Subject records'}).waitFor();assert.equal(state.accountReads,1);assert.equal(await page.evaluate(()=>document.documentElement.dataset.clerkMounts),mounts);
  });
 }
 for(const dark of [false,true])await check('setup intake year and curriculum fit 375px and stay readable'+(dark?' (dark)':''),async page=>{
  if(dark)await page.addInitScript(()=>localStorage.setItem('subject-advisors-theme','dark'));
  await mock(page,{setup:true});await page.goto(base+'/student/setup');await page.getByRole('button',{name:'Save profile',exact:true}).waitFor();
  if(dark)await page.locator('.student-dark').waitFor();
  await page.getByLabel('Programme',{exact:true}).selectOption('1');await page.getByLabel('Intake year',{exact:true}).selectOption('2023');await page.getByText('Curriculum: DEMO (from 2022) · 131 credits',{exact:true}).waitFor();
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));await page.screenshot({path:'.wrangler/profile-setup-intake-375'+(dark?'-dark':'')+'.png',fullPage:true});
 },375);
 await check('theme follows the device setting when nothing is stored (student batch 1)',async page=>{
  await page.emulateMedia({colorScheme:'dark'});await mock(page);await page.goto(base+'/student/profile');await page.getByRole('button',{name:'Switch to light mode'}).waitFor();
  assert.equal(await page.locator('.student-shell').evaluate(el=>getComputedStyle(el).backgroundColor),'rgb(30, 21, 24)');
 },1440);
 await check('theme, dark preference, account and responsive sidebar',async page=>{
  await mock(page);await page.goto(base+'/student/profile');await page.getByRole('button',{name:'Toggle sidebar',exact:true}).waitFor();
  const sidebar=page.locator('#student-sidebar');
  assert.equal(Math.round((await sidebar.boundingBox()).width),290);
  await page.getByRole('button',{name:'Toggle sidebar',exact:true}).click();
  await page.waitForFunction(()=>Math.round(document.querySelector('#student-sidebar').getBoundingClientRect().width)===90);
  // Student batch 1: hovering the compact sidebar no longer reflows the page; there is no page search.
  await sidebar.hover();await page.waitForTimeout(300);assert.equal(Math.round((await sidebar.boundingBox()).width),90);
  await page.getByRole('button',{name:'Toggle sidebar',exact:true}).click();
  assert.equal(await page.getByRole('searchbox',{name:'Search pages'}).count(),0,'no page search');assert.equal(await page.getByText('MENU',{exact:true}).count(),0);
  await clickStudentLink(page,'Offerings');await page.waitForURL('**/student/offerings');
  await page.screenshot({path:'.wrangler/theme-desktop.png',fullPage:true});
  await page.getByRole('button',{name:'Switch to dark mode'}).click();
  await page.reload();await page.getByRole('button',{name:'Switch to light mode'}).waitFor();
  assert.equal(await page.locator('.student-shell').evaluate(el=>getComputedStyle(el).backgroundColor),'rgb(30, 21, 24)');
  // Student batch 1: the shared search box is dark in dark mode too (offerings page).
  const searchBg=await page.locator('.table-toolbar .tt-search').first().evaluate(el=>getComputedStyle(el).backgroundColor.match(/\d+/g).slice(0,3).map(Number));
  assert.ok(searchBg.reduce((a,b)=>a+b,0)<300,'dark search box '+searchBg);
  await page.getByRole('button',{name:'Student account',exact:true}).click();await page.getByRole('button',{name:'Sign out',exact:true}).waitFor();
  await page.keyboard.press('Escape');assert.equal(await page.locator('#student-account-menu').count(),0);
  await page.screenshot({path:'.wrangler/theme-dark.png',fullPage:true});
  await page.setViewportSize({width:390,height:844});await page.getByRole('button',{name:'Open navigation',exact:true}).waitFor();
  assert.equal(await sidebar.getAttribute('inert'),'');
  await page.getByRole('button',{name:'Open navigation',exact:true}).click();await sidebar.getByRole('link',{name:'Profile',exact:true}).waitFor();
  await page.keyboard.press('Escape');await page.getByRole('button',{name:'Open navigation',exact:true}).waitFor();
  // Phones: theme and account sit in the header, no "…" button.
  assert.equal(await page.getByRole('button',{name:'Toggle header controls'}).count(),0);
  await page.getByRole('button',{name:'Switch to light mode'}).click();await page.getByRole('button',{name:'Student account',exact:true}).waitFor();
  await page.screenshot({path:'.wrangler/theme-mobile.png',fullPage:true});
  for(const width of [320,390,768,1024,1279,1280,1440]){await page.setViewportSize({width,height:844});await page.waitForFunction(()=>document.documentElement.scrollWidth<=innerWidth);}
 },1440);
 await check('pathway route is explicit and performs read-only graph access',async page=>{
  const state=await mock(page);await page.goto(base+'/student/pathway');await page.getByRole('heading',{name:'Academic pathway',exact:true}).waitFor();
  assert.equal(await page.getByRole('navigation',{name:'Student navigation',includeHidden:true}).getByRole('link',{name:'Pathway',exact:true,includeHidden:true}).getAttribute('aria-current'),'page');
  await page.getByRole('button',{name:'DEMO101 Foundations, 3 credits, Completed'}).waitFor();
  assert.ok(state.requests.some(request=>request.path==='/api/pathway/graph'&&request.method==='GET'));
  assert.ok(state.requests.every(request=>request.method==='GET'));
  await clickStudentLink(page,'Records');await page.waitForURL('**/student/records');
 });
 await check('Pathway shows Study Plan placement without a change note on the base plan',async page=>{
  await mock(page);await page.goto(base+'/student/pathway');await page.getByRole('heading',{name:'Academic pathway',exact:true}).waitFor();
  await page.getByRole('button',{name:'DEMO201 Applied study, 3 credits, Remaining'}).click();
  const details=page.getByRole('complementary',{name:'Selected subject details'});
  await details.getByText('In this plan',{exact:true}).waitFor();await details.getByText('2027/2028 – Semester 1',{exact:true}).waitFor();
  await page.getByRole('button',{name:'DEMO101 Foundations, 3 credits, Completed',exact:true}).click();await details.getByText('DEMO101',{exact:true}).waitFor();
  assert.equal(await details.getByText('In this plan',{exact:true}).count(),0,'a completed subject is never annotated');
  assert.equal(await page.locator('.pathway-node.is-changed').count(),0);
  assert.equal(await page.locator('.pathway-plan-note').count(),0);
  await page.getByText('From your saved records and Study Plan. Not official.',{exact:true}).waitFor();
  await page.getByRole('button',{name:'Switch to list view'}).click();
  const items=page.getByRole('list',{name:'Curriculum subjects'}).getByRole('listitem');
  await items.nth(0).getByText('Foundations').waitFor();assert.equal(await items.nth(0).getByText('In this plan',{exact:false}).count(),0,'no plan line on a completed list item');
  await items.nth(1).getByText('In this plan: 2027/2028 – Semester 1',{exact:false}).waitFor();
 });
 await check('Pathway flags a saved Study Plan change on graph and list',async page=>{
  const state=await mock(page,{scenario:{changes:[{kind:'PLACE',curriculumSubjectId:2,semesterId:24}],savedAt:'2026-11-17T02:00:00.000Z'}});
  await page.goto(base+'/student/pathway');await page.getByRole('heading',{name:'Academic pathway',exact:true}).waitFor();
  const note=page.locator('.pathway-plan-note');await note.getByText('Showing your Study Plan changes.',{exact:false}).waitFor();
  await note.getByRole('link',{name:'Open Study Plan',exact:true}).waitFor();
  await page.locator('.pathway-node.is-changed').first().waitFor();
  await page.getByRole('button',{name:'DEMO201 Applied study, 3 credits, Remaining'}).click();
  const details=page.getByRole('complementary',{name:'Selected subject details'});
  await details.getByText('In this plan',{exact:true}).waitFor();await details.getByText('2027/2028 – Semester 2',{exact:true}).waitFor();
  await details.getByText('Was',{exact:true}).waitFor();await details.getByText('2027/2028 – Semester 1',{exact:true}).waitFor();
  await page.getByRole('button',{name:'Switch to list view'}).click();
  const list=page.getByRole('list',{name:'Curriculum subjects'});await list.locator('.pathway-changed-badge').first().waitFor();
  await list.getByText('In this plan: 2027/2028 – Semester 2 (was 2027/2028 – Semester 1)',{exact:false}).waitFor();
  assert.ok(state.requests.every(request=>request.method==='GET'),'pathway stays read-only');
 });
 await check('Pathway flags a Study Plan subject postponed by a stored semester limit',async page=>{
  await page.addInitScript(([key,value])=>localStorage.setItem(key,value),['subject-advisors:planning-loads:'+PLAN_TOKEN,JSON.stringify({'2026/2027-2':0})]);
  await mock(page);await page.goto(base+'/student/pathway');await page.getByRole('heading',{name:'Academic pathway',exact:true}).waitFor();
  await page.locator('.pathway-plan-note').waitFor();
  await page.locator('.pathway-node.is-changed').first().waitFor();
 });
 await check('Pathway still renders when the Study Plan cannot load',async page=>{
  await mock(page,{planFail:true});await page.goto(base+'/student/pathway');await page.getByRole('heading',{name:'Academic pathway',exact:true}).waitFor();
  await page.getByRole('button',{name:'DEMO101 Foundations, 3 credits, Completed'}).waitFor();
  assert.equal(await page.getByRole('alert').count(),0);assert.equal(await page.locator('.pathway-plan-note').count(),0);
  assert.equal(await page.getByRole('group',{name:'Graph layout'}).count(),0);
 });
 await check('Pathway My plan lays subjects out in semester rows',async page=>{
  await mock(page);await page.goto(base+'/student/pathway');await page.getByRole('heading',{name:'Academic pathway',exact:true}).waitFor();
  const group=page.getByRole('group',{name:'Graph layout'});await group.waitFor();
  await group.getByRole('button',{name:'My plan',exact:true}).click();
  await page.locator('svg[aria-label="Planned pathway by semester"]').waitFor();
  await page.locator('[data-row-label="Done"]').waitFor();await page.locator('[data-row-label="2027/2028 – Semester 1"]').waitFor();
  await page.locator('.pathway-plan-note').getByText('Your suggested Study Plan, by semester.',{exact:false}).waitFor();
  const done=await page.getByRole('button',{name:'DEMO101 Foundations, 3 credits, Completed',exact:true}).getAttribute('data-row');
  const next=await page.getByRole('button',{name:'DEMO201 Applied study, 3 credits, Remaining'}).getAttribute('data-row');
  assert.equal(done,'0');assert.ok(Number(next)>0,'the remaining subject sits on a later row');
  assert.ok(await page.locator('[data-edge-id]').count()>=1,'the prerequisite arrow still connects the rows');
  await shot(page,'pathway-myplan-1440-base');
  await group.getByRole('button',{name:'Curriculum map',exact:true}).click();
  await page.locator('svg[aria-label="Prerequisite talent tree"]').waitFor();assert.equal(await page.locator('[data-row-label]').count(),0);
 },1440);
 await check('Pathway My plan moves a changed subject to its new semester row',async page=>{
  await mock(page,{scenario:{changes:[{kind:'PLACE',curriculumSubjectId:2,semesterId:24}],savedAt:'2026-11-17T02:00:00.000Z'}});
  await page.goto(base+'/student/pathway');await page.getByRole('heading',{name:'Academic pathway',exact:true}).waitFor();
  await page.getByRole('group',{name:'Graph layout'}).getByRole('button',{name:'My plan',exact:true}).click();
  await page.locator('[data-row-label="2027/2028 – Semester 2"]').waitFor();
  const node=page.getByRole('button',{name:'DEMO201 Applied study, 3 credits, Remaining'});await node.waitFor();
  assert.ok(await node.getAttribute('class').then(name=>name?.includes('is-changed')),'the moved subject is flagged');
  assert.ok(await page.locator('[data-edge-id]').count()>=1,'the arrow follows the subject to its new row');
  await node.click();await shot(page,'pathway-myplan-1440-changed');
 },1440);
 await check('Pathway My plan shows a limit-postponed subject in a later row',async page=>{
  await page.addInitScript(([key,value])=>localStorage.setItem(key,value),['subject-advisors:planning-loads:'+PLAN_TOKEN,JSON.stringify({'2026/2027-2':0})]);
  await mock(page);await page.goto(base+'/student/pathway');await page.getByRole('heading',{name:'Academic pathway',exact:true}).waitFor();
  await page.getByRole('group',{name:'Graph layout'}).getByRole('button',{name:'My plan',exact:true}).click();
  await page.locator('[data-row-label="2027/2028 – Semester 2"]').waitFor();
  await page.locator('.pathway-node.is-changed').first().waitFor();
 });
 await check('Pathway My plan fits a 375 phone',async page=>{
  await mock(page,{scenario:{changes:[{kind:'PLACE',curriculumSubjectId:2,semesterId:24}],savedAt:'2026-11-17T02:00:00.000Z'}});
  await page.goto(base+'/student/pathway');await page.getByRole('group',{name:'Graph layout'}).getByRole('button',{name:'My plan',exact:true}).click();
  await page.locator('.pathway-node.is-changed').first().waitFor();
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth),'no page overflow');
  await shot(page,'pathway-myplan-375');
 },375);
 await check('Pathway My plan stays readable in dark mode',async page=>{
  await page.addInitScript(()=>localStorage.setItem('subject-advisors-theme','dark'));
  await mock(page,{scenario:{changes:[{kind:'PLACE',curriculumSubjectId:2,semesterId:24}],savedAt:'2026-11-17T02:00:00.000Z'}});
  await page.goto(base+'/student/pathway');await page.locator('.student-dark').waitFor();
  await page.getByRole('group',{name:'Graph layout'}).getByRole('button',{name:'My plan',exact:true}).click();
  await page.locator('.pathway-node.is-changed').first().waitFor();
  await shot(page,'pathway-myplan-dark');
 });
 await check('Pathway My plan review screenshots with a fuller graph',async page=>{
  const node=(id,code,name,status,extra={})=>({id,subjectCode:code,subjectName:name,creditHours:3,isCompulsory:true,subjectCategory:'CORE',status,grade:null,recognizedCredits:null,...extra});
  const rich={curriculumId:1,curriculumVersion:'DEMO',programmeName:'Fictional demo programme',demo:true,nodes:[
   node('8','DEML1112','Integrity course','COMPLETED',{grade:'A',recognizedCredits:2}),
   node('1','DEMA1013','Foundations','ELIGIBLE'),node('2','DEMA2013','Applied study','REMAINING'),node('3','DEMA3013','Capstone','LOCKED'),
   node('4','DEMB1013','Studio one','REMAINING'),node('5','DEME1013','Elective one','REMAINING',{isCompulsory:false,subjectCategory:'ELECTIVE_E1'}),
   node('7','DEME3013','Elective three','REMAINING',{isCompulsory:false,subjectCategory:'ELECTIVE_E1'}),
   node('9','DEML2122','Service course','REMAINING'),node('10','DEML3132','Graduation course','LOCKED'),
  ],edges:[
   {id:'e0',source:'8',target:'1',requirementType:'MANDATORY'},{id:'e1',source:'1',target:'2',requirementType:'MANDATORY'},{id:'e2',source:'2',target:'3',requirementType:'MANDATORY'},
   {id:'e3',source:'4',target:'5',requirementType:'COREQUISITE'},{id:'e4',source:'8',target:'9',requirementType:'MANDATORY'},{id:'e5',source:'9',target:'10',requirementType:'MANDATORY'},
  ]};
  await mock(page,{pathway:rich});await page.goto(base+'/student/pathway');await page.getByRole('heading',{name:'Academic pathway',exact:true}).waitFor();
  await page.getByRole('group',{name:'Graph layout'}).getByRole('button',{name:'My plan',exact:true}).click();
  await page.locator('[data-row-label="Done"]').waitFor();
  await page.waitForFunction(()=>Number(document.querySelector('[aria-label="Zoom level"]').textContent.replace('%',''))>=50,undefined,{timeout:10000});
  await shot(page,'pathway-myplan-1440-rich-base');
  await page.getByText('not in your plan',{exact:false}).first().waitFor();
  const state=await mock(page,{pathway:rich,scenario:{changes:[{kind:'PLACE',curriculumSubjectId:1,semesterId:23}],savedAt:'2026-11-17T02:00:00.000Z'}});
  await page.reload();await page.getByRole('group',{name:'Graph layout'}).getByRole('button',{name:'My plan',exact:true}).click();
  const moved=page.getByRole('button',{name:'DEMA1013 Foundations, 3 credits, Eligible'});await moved.waitFor();
  await moved.click();await shot(page,'pathway-myplan-1440-rich-changed');
  assert.ok(state.requests.every(request=>request.method==='GET'),'pathway stays read-only');
 },1440);
 for(const role of ['COORDINATOR','SYSTEM_ADMIN'])await check(role+' cannot open student pathway',async page=>{
  await mock(page,{role});await page.goto(base+'/student/pathway');await page.getByRole('alert').waitFor();assert.equal(await page.getByRole('heading',{name:'Academic pathway',exact:true}).count(),0);
 });
 await check('signed-out pathway navigation requires sign-in',async page=>{
  const state=await mock(page);await page.goto(base+'/student/pathway?scenario=signed-out');await page.waitForURL('**/sign-in');assert.equal(state.requests?.length??0,0);assert.equal(await page.getByRole('heading',{name:'Academic pathway',exact:true}).count(),0);
 });
 if(installed)await check('academic navigation reuses cached options and records, the profile page always rereads the profile (admin programme change); save invalidates',async page=>{
  await mock(page);const reads={};page.on('request',request=>{const path=new URL(request.url()).pathname;if(request.method()==='GET'&&['/api/profile','/api/profile/options','/api/academic-records'].includes(path))reads[path]=(reads[path]??0)+1;});
  await page.goto(base+'/student/profile');await page.getByRole('button',{name:'Save profile',exact:true}).waitFor();
  await clickStudentLink(page,'Records');await page.getByLabel('Taken for DEMO101 DEMO Subject',{exact:true}).waitFor();
  await clickStudentLink(page,'Profile');await page.getByRole('button',{name:'Save profile',exact:true}).waitFor();
  await clickStudentLink(page,'Records');await page.getByLabel('Taken for DEMO101 DEMO Subject',{exact:true}).waitFor();
  assert.deepEqual(reads,{'/api/profile':2,'/api/profile/options':2,'/api/academic-records':1});
  await page.reload();await page.getByLabel('Taken for DEMO101 DEMO Subject',{exact:true}).waitFor();
  await clickStudentLink(page,'Profile');await page.getByRole('button',{name:'Save profile',exact:true}).waitFor();
  assert.deepEqual(reads,{'/api/profile':3,'/api/profile/options':3,'/api/academic-records':1});
  await clickStudentLink(page,'Profile');await page.getByRole('button',{name:'Save profile',exact:true}).click();await page.getByText('Profile saved.',{exact:true}).waitFor();
  await clickStudentLink(page,'Records');await page.getByLabel('Taken for DEMO101 DEMO Subject',{exact:true}).waitFor();
  assert.equal(reads['/api/academic-records'],2);assert.equal(reads['/api/profile/options'],4);
 },1440);
  await check('A stale baseline stops writes, keeps the draft and refreshes after confirmation',async page=>{
  const state=await mock(page);await page.goto(base+'/student/plan');await page.locator('.planning-board').waitFor();
  state.plan={...planFixture,baselineVersion:'b'.repeat(64)};
  await page.getByRole('button',{name:'Move DEMB1013',exact:true}).click();
  const dialog=page.getByRole('dialog',{name:'Move Fictional DEMB1013'});await dialog.getByRole('group',{name:'Move to'}).getByRole('button',{name:'2027/2028 – Semester 2',exact:true}).click();
  await page.locator('.planning-stale').getByText("Plan is out of date. Your changes weren't saved.",{exact:true}).waitFor();
  // Student batch 1: one banner, no repeat toast or second notice.
  assert.equal(await page.getByLabel('Notifications',{exact:true}).getByText(/out of date/).count(),0);
  assert.equal(await page.locator('.planning-postpone-zone').count(),0);
  assert.equal(await page.locator('.planning-grip').count(),0);
  assert.equal(await page.getByRole('button',{name:'Try again',exact:true}).count(),0);
  assert.equal(state.scenarioWrites.length,1);
  await page.getByRole('button',{name:'Refresh plan',exact:true}).first().click();
  const confirm=page.getByRole('dialog',{name:'Refresh the plan?'});await confirm.waitFor();
  await confirm.getByRole('button',{name:'Cancel',exact:true}).click();await confirm.waitFor({state:'hidden'});
  await page.locator('.planning-stale').getByText("Plan is out of date. Your changes weren't saved.",{exact:true}).waitFor();
  await page.getByRole('button',{name:'Refresh plan',exact:true}).first().click();
  await page.getByRole('dialog',{name:'Refresh the plan?'}).getByRole('button',{name:'Refresh plan',exact:true}).click();
  await page.locator('.planning-postpone-zone').waitFor();
  assert.equal(await page.locator('.planning-stale').getByText("Plan is out of date. Your changes weren't saved.",{exact:true}).count(),0);
  assert.equal(state.scenarioWrites.length,1);
 });
 await check('Comparison reports projected requirements and never fabricates completion',async page=>{
  await mock(page);await page.goto(base+'/student/plan');await page.locator('.planning-board').waitFor();
  await whatIfOption(page,'DEML1112','Postpone');
  const compare=page.getByRole('region',{name:'Effect of your changes'});
  await compare.getByText('Requirement changes',{exact:false}).click();
  const reqTable=compare.getByRole('region',{name:'Requirement comparison'});
  await reqTable.getByRole('columnheader',{name:'Initial plan',exact:true}).waitFor();
  await reqTable.locator('tbody').getByText('Projected',{exact:false}).first().waitFor();
  await assertReadable(page,'plan requirements');
  await page.unrouteAll({behavior:'ignoreErrors'});
  await mock(page,{plan:{...planFixture,totalCredits:null}});
  await page.goto(base+'/student/plan');await page.locator('.planning-board').waitFor();
  await whatIfOption(page,'DEML1112','Postpone');
  const incomplete=page.getByRole('region',{name:'Effect of your changes'});
  await incomplete.getByText("Can't compare yet",{exact:true}).waitFor();
  assert.equal(await incomplete.locator('dd').getByText('Cannot confirm yet',{exact:true}).count(),2);
 });
 await check('A queued save is discarded when the page unmounts',async page=>{
  const state=await mock(page,{holdSave:true});await page.goto(base+'/student/plan');await page.locator('.planning-board').waitFor();
  await page.getByRole('button',{name:'Move DEMB1013',exact:true}).click();
  const dialog=page.getByRole('dialog',{name:'Move Fictional DEMB1013'});await dialog.getByRole('group',{name:'Move to'}).getByRole('button',{name:'2027/2028 – Semester 2',exact:true}).click();
  await page.waitForTimeout(300);
  await page.getByRole('button',{name:'Move DEMA1013',exact:true}).click();
  const dialog2=page.getByRole('dialog',{name:'Move Fictional DEMA1013'});await dialog2.getByRole('group',{name:'Move to'}).getByRole('button',{name:'2027/2028 – Semester 1',exact:true}).click();
  await clickStudentLink(page,'Graduation');await page.waitForURL('**/student/graduation');
  if(state.releaseSave)state.releaseSave();state.holdSave=false;await page.waitForTimeout(300);
  assert.equal(state.scenarioWrites.length,1);
 });
 await check('Move dialog names the current semester and unconfigured panels say they are not set up',async page=>{
  await mock(page);await page.goto(base+'/student/plan');await page.locator('.planning-board').waitFor();
  await page.getByRole('button',{name:'Move DEMB1013',exact:true}).click();
  const dialog=page.getByRole('dialog',{name:'Move Fictional DEMB1013'});
  await dialog.getByText('now in',{exact:false}).waitFor();
  await dialog.getByRole('strong').getByText('2026/2027 – Semester 2',{exact:true}).waitFor();
  await dialog.getByRole('button',{name:'Close',exact:true}).click();
  await page.unrouteAll({behavior:'ignoreErrors'});
  const shortLimits=planFixture.limits.slice(0,4);
  await mock(page,{plan:{...planFixture,limits:shortLimits}});
  await page.goto(base+'/student/plan');await page.locator('.planning-board').waitFor();
  await page.getByText('Not open yet',{exact:true}).first().waitFor();
 });
 await check('Plan controls keep touch targets at 768 and stay usable at 200% zoom',async page=>{
  await page.setViewportSize({width:768,height:1000});
  await mock(page);await page.goto(base+'/student/plan');await page.locator('.planning-board').waitFor();
  const heights=await page.locator('.planning-move').evaluateAll(list=>list.map(el=>el.getBoundingClientRect().height));
  assert.ok(heights.length>0&&heights.every(h=>h>=44));
  await shot(page,'plan-768');
  await page.evaluate(()=>{document.documentElement.style.zoom='2';});
  const move=page.locator('.planning-move').first();await move.scrollIntoViewIfNeeded();
  assert.ok((await move.boundingBox()).height>=44);
  await move.focus();assert.ok(await move.evaluate(el=>{const r=el.getBoundingClientRect();return r.top>=0&&r.bottom<=(window.innerHeight+2)&&r.left>=0&&r.right<=(window.innerWidth+2);}));
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+2));
  await shotTop(page,'plan-zoom200');
 },768);
 await check('Planning controls and dialogs stay readable in dark mode',async page=>{
  await page.setViewportSize({width:1440,height:900});
  await mock(page);await page.goto(base+'/student/profile');await page.getByRole('button',{name:'Switch to dark mode',exact:true}).click();
  await page.goto(base+'/student/plan');await page.locator('.planning-board').waitFor();
  await whatIfOption(page,'DEML1112','Postpone');
  await page.getByRole('region',{name:'Your changes',exact:true}).getByRole('button',{name:'Reset and optimise plan',exact:true}).click();
  const dialog=page.getByRole('dialog',{name:'Go back to the suggested plan?'});await dialog.waitFor();
  const dialogBg=await dialog.evaluate(el=>getComputedStyle(el).backgroundColor);
  assert.notEqual(dialogBg,'rgba(0, 0, 0, 0)');
  await dialog.getByRole('button',{name:'Cancel',exact:true}).click();
  // Student batch 1: semester headers are dark in dark mode.
  const headBg=await page.locator('.planning-semester-head').first().evaluate(el=>getComputedStyle(el).backgroundColor.match(/\d+/g).slice(0,3).map(Number));
  assert.ok(headBg.reduce((a,b)=>a+b,0)<300,'dark semester header '+headBg);
  await shotTop(page,'plan-dark-1440');
 },1440);
console.log(JSON.stringify({passed,installedOwnerPages:installed,clerkAndApi:'MOCKED'}));
}finally{await browser?.close();await new Promise(r=>server.close(r));}
