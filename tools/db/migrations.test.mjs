import {test} from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {mkdtemp,cp,readFile,writeFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join,resolve,relative,isAbsolute} from 'node:path';
import {loadMigrations,validateTarget,verifyConnectedTarget,migrationStatus,applyMigrations} from './migrations.mjs';
import {reviewSchema} from './review.mjs';

const target={kind:'local-disposable',development:true,disposable:true,approvedForSchemaCreation:true,approvedBy:'explicit test approval',host:'127.0.0.1',port:55432,database:'utm_db_foundation_test',connectionStringEnvironmentVariable:'DB_FOUNDATION_URL'};
const environment={DB_FOUNDATION_URL:'postgresql://test:test@127.0.0.1:55432/utm_db_foundation_test'};
const entry={version:'0001',file:'0001_test.sql',sha256:'a'.repeat(64),sql:'-- TEST-ONLY synthetic DDL'};
function client({applied=[],tables=[],fail=false}={}){
 const queries=[];
 return {queries,async query(sql,params){
   queries.push({sql,params});
   if(sql.startsWith('SELECT to_regclass'))return {rows:[{tracked:applied.length>0}]};
   if(sql.startsWith('SELECT version,filename,sha256'))return {rows:applied};
   if(sql.startsWith('SELECT c.relname'))return {rows:tables.map(relname=>({relname}))};
   if(fail&&sql===entry.sql)throw Error('simulated DDL failure');
   return {rows:[]};
 }};
}
test('authoritative source maps exactly 26 entities, 171 fields and 39 FKs; native SQL and PL/pgSQL syntax parses',async()=>{
 const result=await reviewSchema();
 assert.equal(result.domainTables,26);assert.equal(result.columns,171);assert.equal(result.explicitForeignKeys,39);
 assert.equal(result.databaseExecution,'NOT_PERFORMED_BY_STATIC_REVIEW');
});
test('ordered canonical manifest includes registered forward extensions and excludes superseded UUID migration',async()=>{
 const entries=await loadMigrations();
 assert.deepEqual(entries.map(m=>m.version),['0000','0001','0002','0003','0004','0005','0006','0007','0008','0009','0010','0011','0012','0013','0014','0015','0016','0017','0018','0019','0020','0021','0022']);
 assert.ok(entries.every(m=>m.sha256.length===64));
 assert.ok(entries.every(m=>!m.file.startsWith('20261024')));
 assert.match(entries[3].sql,/ADD COLUMN current_semester_id integer NULL/);
 assert.match(entries[3].sql,/REFERENCES public\.academic_semester \(semester_id\)\s+ON DELETE RESTRICT/);
 assert.doesNotMatch(entries[3].sql,/UPDATE public\.student_profile|DEFAULT|NOT NULL/i);
 assert.match(entries[4].sql,/CREATE TABLE public\.user_role_assignment/);
 assert.match(entries[4].sql,/CREATE TABLE public\.user_role_audit_log/);
 assert.match(entries[4].sql,/email_policy IN \('ROLE_DOMAIN','OWNER_STUDENT_COORDINATOR'\)/);
 assert.match(entries[4].sql,/grant_source IN \('MIGRATION_COMPAT','LEGACY_INIT','OPERATOR'\)/);
 assert.match(entries[4].sql,/DROP TRIGGER preserve_last_admin/);
 assert.match(entries[4].sql,/Cannot remove the last active System Administrator/);
 assert.match(entries[4].sql,/Protected owner administrator membership cannot be removed/);
 assert.match(entries[4].sql,/REVOKE ALL ON public\.user_role_assignment FROM PUBLIC/);
 assert.doesNotMatch(entries[4].sql,/UPDATE public\.user_access_assignment\s+SET app_role/i);
});
test('0005 is additive only and registers the approved nullable curriculum metadata',async()=>{
 const entries=await loadMigrations();const migration=entries.find(m=>m.version==='0005');
 assert.ok(migration);assert.equal(migration.file,'0005_network_security_reference_support.sql');
 assert.match(migration.sql,/ADD COLUMN display_name varchar\(255\)/i);
 assert.match(migration.sql,/ADD COLUMN prerequisite_details jsonb/i);
 assert.match(migration.sql,/prerequisite_details \?& ARRAY\['expression','conditions','fixedCourseEdgesShown','sourcePrerequisiteStatus'\]/i);
 assert.match(migration.sql,/jsonb_typeof\(prerequisite_details->'conditions'\) = 'array'/i);
 assert.match(migration.sql,/CREATE TABLE migration_meta\.reference_data_imports/i);
 assert.match(migration.sql,/manifest_sha256 ~ '\^\[0-9a-f\]\{64\}\$'/i);
 assert.match(migration.sql,/REFERENCES public\.curriculum\(curriculum_id\) ON DELETE RESTRICT/i);
 assert.match(migration.sql,/REVOKE ALL ON SCHEMA migration_meta FROM PUBLIC/i);
 assert.match(migration.sql,/REVOKE ALL ON migration_meta\.reference_data_imports FROM PUBLIC/i);
 assert.doesNotMatch(migration.sql,/\b(?:INSERT\s+INTO|UPDATE\s+\w+|DELETE\s+FROM|TRUNCATE|DROP\s+(?:TABLE|COLUMN|SCHEMA))\b/i);
 assert.deepEqual([...migration.sql.matchAll(/CREATE\s+TABLE\s+([^\s(]+)/gi)].map(match=>match[1]),['migration_meta.reference_data_imports']);
 const review=await reviewSchema();assert.equal(review.sourceContractColumns,171);assert.equal(review.engineeringExtensionColumns,30);
});
test('0006 audits access-status changes and adds a protected pending-invitation table',async()=>{
 const entries=await loadMigrations();const migration=entries.find(m=>m.version==='0006');
 assert.ok(migration);assert.equal(migration.file,'0006_admin_user_management.sql');
 assert.match(migration.sql,/CREATE TRIGGER user_access_status_audit AFTER UPDATE OF access_status ON public\.user_access_assignment/);
 assert.match(migration.sql,/'ACCESS_STATUS_CHANGE'/);
 assert.match(migration.sql,/CREATE UNIQUE INDEX admin_user_invitation_one_pending_email_idx[^;]+WHERE status = 'PENDING'/);
 assert.match(migration.sql,/REFERENCES public\.user_access_assignment\(access_assignment_id\) ON DELETE RESTRICT/);
 assert.match(migration.sql,/BEFORE DELETE ON public\.admin_user_invitation/);
 assert.match(migration.sql,/REVOKE ALL ON public\.admin_user_invitation FROM PUBLIC/);
 assert.doesNotMatch(migration.sql,/\bprotected_owner\s+boolean|\bDROP\s+(?:TABLE|TRIGGER)|UPDATE\s+public\./i);
 assert.deepEqual([...migration.sql.matchAll(/CREATE\s+TABLE\s+([^\s(]+)/gi)].map(match=>match[1]),['public.admin_user_invitation']);
});
test('0007 adds programme-scoped forecast persistence and protected offering confirmation',async()=>{
 const entries=await loadMigrations();const migration=entries.find(m=>m.version==='0007');
 assert.ok(migration);assert.equal(migration.file,'0007_uc20_forecast_and_confirmation.sql');
 assert.match(migration.sql,/CREATE UNIQUE INDEX forecast_run_programme_scope_version_key[^;]+WHERE programme_id IS NOT NULL/);
 assert.match(migration.sql,/CREATE UNIQUE INDEX forecast_run_legacy_centre_version_key[^;]+WHERE programme_id IS NULL/);
 assert.match(migration.sql,/CREATE TRIGGER imported_student_freeze/);
 assert.match(migration.sql,/Confirmation requires a FINALIZED forecast run/);
 assert.match(migration.sql,/Subject is excluded from offering confirmation/);
 assert.match(migration.sql,/app\.offering_actor/);
 assert.match(migration.sql,/BEFORE UPDATE OR DELETE ON public\.confirmed_offering_audit/);
 assert.match(migration.sql,/REVOKE ALL ON public\.confirmed_offering_audit FROM PUBLIC/);
 assert.doesNotMatch(migration.sql.replace(/--.*$/gm,''),/coordinator_assignment|public\.faculty|is_current|ALTER TABLE public\.student_profile|student_offering_pick|DROP\s+(?:TABLE|COLUMN)|DELETE\s+FROM|INSERT\s+INTO/i);
 assert.deepEqual([...migration.sql.matchAll(/CREATE\s+TABLE\s+([^\s(]+)/gi)].map(match=>match[1]),['public.forecast_adjustment_audit','public.offering_confirmation','public.confirmed_offering','public.confirmed_offering_audit']);
 const review=await reviewSchema();assert.equal(review.engineeringExtensionColumns,30);
});
test('refuses unapproved, non-development and default application credentials',()=>{
 assert.throws(()=>validateTarget({...target,approvedForSchemaCreation:false},environment));
 assert.throws(()=>validateTarget({...target,development:false},environment));
 assert.throws(()=>validateTarget({...target,connectionStringEnvironmentVariable:'DATABASE_URL'},{DATABASE_URL:environment.DB_FOUNDATION_URL}));
});
test('local approval is bound to loopback, exact port and isolated database name',()=>{
 assert.equal(validateTarget(target,environment),environment.DB_FOUNDATION_URL);
 assert.throws(()=>validateTarget({...target,database:'production'},environment));
 assert.throws(()=>validateTarget(target,{DB_FOUNDATION_URL:environment.DB_FOUNDATION_URL.replace('55432','5432')}));
});
test('Neon target requires exact project, branch and encrypted transport',()=>{
 const neon={...target,kind:'neon-development',host:'ep-test.neon.tech',port:5432,database:'neondb',projectId:'project-test',branchId:'branch-test',disposable:false};
 const env={DB_FOUNDATION_URL:'postgresql://test:test@ep-test.neon.tech/neondb?sslmode=require'};
 assert.equal(validateTarget(neon,env),env.DB_FOUNDATION_URL);
 assert.throws(()=>validateTarget({...neon,branchId:null},env));
 assert.throws(()=>validateTarget(neon,{DB_FOUNDATION_URL:env.DB_FOUNDATION_URL.split('?')[0]}));
});
test('connected branch identity is checked before any schema operation',async()=>{
 const mock={query:async()=>({rows:[{database:'neondb',server_version:180006,project_id:'project-test',branch_id:'production-branch'}]})};
 await assert.rejects(verifyConnectedTarget(mock,{kind:'neon-development',database:'neondb',projectId:'project-test',branchId:'dev-branch'}));
});
test('history rejects checksum drift and unknown versions',async()=>{
 await assert.rejects(migrationStatus(client({applied:[{version:'0001',filename:entry.file,sha256:'b'.repeat(64)}]}),[entry]));
 await assert.rejects(migrationStatus(client({applied:[{version:'9999',filename:'unknown',sha256:entry.sha256}]}),[entry]));
});
test('first application locks, writes schema and records checksum in the same transaction',async()=>{
 const c=client();assert.deepEqual(await applyMigrations(c,[entry]),['0001']);
 assert.equal(c.queries[0].sql,'BEGIN');
 assert.ok(c.queries.some(q=>q.sql.includes('pg_advisory_xact_lock')));
 assert.ok(c.queries.some(q=>q.sql===entry.sql));
 assert.deepEqual(c.queries.find(q=>q.sql.startsWith('INSERT INTO migration_meta')).params,['0001',entry.file,entry.sha256]);
 assert.equal(c.queries.at(-1).sql,'COMMIT');
});
test('repeated migration is idempotent and does not rerun DDL',async()=>{
 const c=client({applied:[{version:entry.version,filename:entry.file,sha256:entry.sha256}]});
 assert.deepEqual(await applyMigrations(c,[entry]),[]);
 assert.ok(!c.queries.some(q=>q.sql===entry.sql));
});
test('existing schema is rejected unless explicitly recognized legacy adoption is approved',async()=>{
 await assert.rejects(applyMigrations(client({tables:['user_access_assignment']}),[entry]));
 await assert.rejects(applyMigrations(client({tables:['student_profile']}),[entry],{allowLegacyP004Adoption:true}));
 const c=client({tables:['user_access_assignment']});
 assert.deepEqual(await applyMigrations(c,[entry],{allowLegacyP004Adoption:true}),['0001']);
});
test('DDL failure rolls back and never commits partial migration state',async()=>{
 const c=client({fail:true});await assert.rejects(applyMigrations(c,[entry]));
 assert.equal(c.queries.at(-1).sql,'ROLLBACK');assert.ok(!c.queries.some(q=>q.sql==='COMMIT'));
});
test('CLI refuses migration without an explicit target even if DATABASE_URL exists',()=>{
 const result=spawnSync(process.execPath,['tools/db/cli.mjs','migrate'],{encoding:'utf8',env:{...process.env,DATABASE_URL:'postgresql://test:test@production.invalid/db'},timeout:10000,windowsHide:true});
 assert.equal(result.status,1);assert.match(result.stderr,/EXPLICIT_TARGET_FILE_REQUIRED/);
});

// Mutate isolated copies so a checker regression cannot damage the checkout.
for(const [label,file,replace,expected] of [
 ['nonboolean NULL default','db/migrations/0008_admin_academic_setup.sql',s=>s.replace('is_current boolean NOT NULL DEFAULT false','is_current boolean NOT NULL DEFAULT NULL'),/COLUMN_SHAPE_MISMATCH/],
 ['nonliteral boolean default','db/migrations/0008_admin_academic_setup.sql',s=>s.replace('is_current boolean NOT NULL DEFAULT false',"is_current boolean NOT NULL DEFAULT (1=0)"),/COLUMN_SHAPE_MISMATCH/],
 ['nullable default','db/migrations/0008_admin_academic_setup.sql',s=>s.replace('faculty_id integer NULL REFERENCES','faculty_id integer NULL DEFAULT NULL REFERENCES'),/COLUMN_SHAPE_MISMATCH/],
 ['wrong required default','db/engineering-extensions.json',s=>s.replace('"default": false','"default": true'),/INVALID_ENGINEERING_EXTENSION_COLUMN/],
 ['unregistered required column','db/engineering-extensions.json',s=>s.replace('"name": "is_current"','"name": "unexpected"'),/INVALID_ENGINEERING_EXTENSION_COLUMN/],
 ['baseline type drift','db/migrations/0001_initial_schema.sql',s=>s.replace('programme_code varchar(20)','programme_code varchar(21)'),/COLUMN_MAPPING_MISMATCH/]
])test('schema review rejects '+label,async()=>{
 const root=await mkdtemp(join(tmpdir(),'academic-checker-'));
 try{
  await cp('db',join(root,'db'),{recursive:true});
  const path=join(root,file);const original=await readFile(path,'utf8');const changed=replace(original);
  assert.notEqual(changed,original,'fixture mutation must match');await writeFile(path,changed);
  await assert.rejects(reviewSchema(root),expected);
 }finally{
  const cleanupRoot=resolve(root);const parent=resolve(tmpdir());const boundary=relative(parent,cleanupRoot);
  assert.ok(boundary&&!boundary.startsWith('..')&&!isAbsolute(boundary)&&boundary.startsWith('academic-checker-'),'cleanup must stay in its generated temporary directory');
  await rm(cleanupRoot,{recursive:true,force:true});
 }
});
test('0008 follows the exact 0007 prefix and shared history remains enforced',async()=>{
 const entries=(await loadMigrations()).slice(0,9);assert.deepEqual(entries.slice(-2).map(m=>m.version),['0007','0008']);
 assert.doesNotMatch(entries.at(-1).sql,/confirmed_offering|forecast_configuration|confirmed_semester/i);
 const applied=entries.slice(0,-1).map(m=>({version:m.version,filename:m.file,sha256:m.sha256}));
 assert.deepEqual((await migrationStatus(client({applied}),entries)).pending.map(m=>m.version),['0008']);
 const eight=entries.at(-1);
 await assert.rejects(migrationStatus(client({applied:applied.filter(m=>m.version!=='0007').concat([{version:'0008',filename:eight.file,sha256:eight.sha256}])}),entries),/NOT_A_PREFIX/);
 await assert.rejects(migrationStatus(client({applied:applied.map(m=>m.version==='0007'?{...m,sha256:'0'.repeat(64)}:m)}),entries),/HISTORY_OR_CHECKSUM/);
});
test('0009 follows the exact 0008 prefix and stays additive',async()=>{
 const entries=(await loadMigrations()).slice(0,10);assert.deepEqual(entries.slice(-2).map(m=>m.version),['0008','0009']);
 assert.doesNotMatch(entries.at(-1).sql,/DROP\s|TRUNCATE\s+TABLE|ALTER\s+TABLE\s+public\.(offering_confirmation|confirmed_offering)/i);
 const applied=entries.slice(0,-1).map(m=>({version:m.version,filename:m.file,sha256:m.sha256}));
 assert.deepEqual((await migrationStatus(client({applied}),entries)).pending.map(m=>m.version),['0009']);
 const nine=entries.at(-1);
 await assert.rejects(migrationStatus(client({applied:applied.filter(m=>m.version!=='0008').concat([{version:'0009',filename:nine.file,sha256:nine.sha256}])}),entries),/NOT_A_PREFIX/);
 await assert.rejects(migrationStatus(client({applied:applied.map(m=>m.version==='0008'?{...m,sha256:'0'.repeat(64)}:m)}),entries),/HISTORY_OR_CHECKSUM/);
});
test('0010 follows the exact 0009 prefix, adds only the department level and stays additive',async()=>{
 const entries=(await loadMigrations()).slice(0,11);assert.deepEqual(entries.slice(-2).map(m=>m.version),['0009','0010']);
 const sql=entries.at(-1).sql;
 assert.doesNotMatch(sql.replace(/--.*$/gm,''),/DROP\s+(?:TABLE|COLUMN)|TRUNCATE\s+TABLE|DELETE\s+FROM|INSERT\s+INTO\s+public\.(?:department|faculty|programme)/i);
 assert.deepEqual([...sql.matchAll(/CREATE\s+TABLE\s+([^\s(]+)/gi)].map(match=>match[1]),['public.department']);
 assert.match(sql,/ADD COLUMN department_id integer NULL REFERENCES public\.department\(department_id\) ON DELETE RESTRICT/);
 assert.match(sql,/DEPARTMENT_HAS_PROGRAMMES/);
 const applied=entries.slice(0,-1).map(m=>({version:m.version,filename:m.file,sha256:m.sha256}));
 assert.deepEqual((await migrationStatus(client({applied}),entries)).pending.map(m=>m.version),['0010']);
 const ten=entries.at(-1);
 await assert.rejects(migrationStatus(client({applied:applied.filter(m=>m.version!=='0009').concat([{version:'0010',filename:ten.file,sha256:ten.sha256}])}),entries),/NOT_A_PREFIX/);
 await assert.rejects(migrationStatus(client({applied:applied.map(m=>m.version==='0009'?{...m,sha256:'0'.repeat(64)}:m)}),entries),/HISTORY_OR_CHECKSUM/);
});
test('0011 follows the exact 0010 prefix, adds no public table and keeps the programme change audited',async()=>{
 const all=await loadMigrations();const idx=all.findIndex(m=>m.version==='0011');const entries=all.slice(0,idx+1);assert.deepEqual(entries.slice(idx-1,idx+1).map(m=>m.version),['0010','0011']);
 const sql=entries[idx].sql;
 assert.deepEqual([...sql.matchAll(/CREATE\s+TABLE\s+([^\s(]+)/gi)].map(match=>match[1]),['migration_meta.programme_change_context']);
 assert.doesNotMatch(sql.replace(/--.*$/gm,''),/DROP\s+(?:TABLE|COLUMN)|TRUNCATE\s+TABLE|ALTER\s+TABLE/i);
 assert.match(sql,/CREATE FUNCTION public\.db_change_student_programme\(target_student_id integer, target_curriculum_id integer\)/);
 assert.match(sql,/'student_programme',target_student_id,'CHANGE_PROGRAMME'/);
 assert.match(sql,/REVOKE EXECUTE ON FUNCTION public\.db_change_student_programme\(integer,integer\) FROM PUBLIC/);
 const applied=entries.slice(0,idx).map(m=>({version:m.version,filename:m.file,sha256:m.sha256}));
 assert.deepEqual((await migrationStatus(client({applied}),entries)).pending.map(m=>m.version),['0011']);
 const eleven=entries[idx];
 await assert.rejects(migrationStatus(client({applied:applied.filter(m=>m.version!=='0010').concat([{version:'0011',filename:eleven.file,sha256:eleven.sha256}])}),entries),/NOT_A_PREFIX/);
 await assert.rejects(migrationStatus(client({applied:applied.map(m=>m.version==='0010'?{...m,sha256:'0'.repeat(64)}:m)}),entries),/HISTORY_OR_CHECKSUM/);
});
test('0012 follows 0011, adds no table, activates NULL curricula and audits programme/curriculum',async()=>{
 const entries=(await loadMigrations()).slice(0,14);assert.deepEqual(entries.slice(-3,-1).map(m=>m.version),['0011','0012']);
 const sql=entries.at(-2).sql, code=sql.replace(/--.*$/gm,'');
 assert.doesNotMatch(code,/CREATE\s+TABLE|DROP\s+(?:TABLE|COLUMN)|TRUNCATE|ALTER\s+TABLE/i);
 assert.match(code,/UPDATE public\.curriculum SET status='ACTIVE' WHERE status IS NULL;/);
 assert.match(code,/CREATE TRIGGER academic_programme_audit AFTER INSERT OR UPDATE ON public\.programme/);
 assert.match(code,/CREATE TRIGGER academic_curriculum_audit AFTER INSERT OR UPDATE ON public\.curriculum/);
 assert.match(code,/CREATE TRIGGER academic_curriculum_guard BEFORE INSERT OR UPDATE OF programme_id ON public\.curriculum/);
 const applied=entries.slice(0,-2).map(m=>({version:m.version,filename:m.file,sha256:m.sha256}));
 assert.deepEqual((await migrationStatus(client({applied}),entries)).pending.map(m=>m.version),['0012','0013']);
});
test('0013 follows 0012 and only adds two nullable student_profile timestamps',async()=>{
 const entries=(await loadMigrations()).slice(0,14);assert.deepEqual(entries.slice(-2).map(m=>m.version),['0012','0013']);
 const sql=entries.at(-1).sql, code=sql.replace(/--.*$/gm,'');
 assert.match(code,/ADD COLUMN IF NOT EXISTS fees_cleared_confirmed_at timestamptz/);
 assert.match(code,/ADD COLUMN IF NOT EXISTS muet_confirmed_at timestamptz/);
 assert.doesNotMatch(code,/CREATE\s+TABLE|DEFAULT|NOT\s+NULL/i);
 const applied=entries.slice(0,-1).map(m=>({version:m.version,filename:m.file,sha256:m.sha256}));
 assert.deepEqual((await migrationStatus(client({applied}),entries)).pending.map(m=>m.version),['0013']);
});
test('0014 follows 0013, adds only the immutable snapshot removal table and leaves the snapshot freeze alone',async()=>{
 const entries=(await loadMigrations()).slice(0,15);assert.deepEqual(entries.slice(-2).map(m=>m.version),['0013','0014']);
 const sql=entries.at(-1).sql, code=sql.replace(/--.*$/gm,'');
 assert.deepEqual([...code.matchAll(/CREATE\s+TABLE\s+([^\s(]+)/gi)].map(match=>match[1]),['public.academic_import_batch_removal']);
 assert.doesNotMatch(code,/DROP\s|TRUNCATE\s+TABLE|ALTER\s+TABLE|academic_import_batch\s+(?:SET|DISABLE)|DELETE\s+FROM/i);
 assert.match(code,/REFERENCES public\.academic_import_batch\(import_batch_id\) ON DELETE RESTRICT/);
 assert.match(code,/CREATE TRIGGER immutable_import_batch_removal BEFORE UPDATE OR DELETE ON public\.academic_import_batch_removal/);
 assert.match(code,/import_status = 'ACCEPTED'/);
 assert.match(code,/REVOKE ALL ON public\.academic_import_batch_removal FROM PUBLIC/);
 const applied=entries.slice(0,-1).map(m=>({version:m.version,filename:m.file,sha256:m.sha256}));
 assert.deepEqual((await migrationStatus(client({applied}),entries)).pending.map(m=>m.version),['0014']);
});
test('0015 follows 0014, is pinned to the two owner Clerk IDs and only moves the owner flag and revokes the graduate staff roles',async()=>{
 const entries=(await loadMigrations()).slice(0,16);assert.deepEqual(entries.slice(-2).map(m=>m.version),['0014','0015']);
 const code=entries.at(-1).sql.replace(/--.*$/gm,'');
 assert.match(code,/user_3L9068HIQmPtA3AzFTo6bBpRAyO/);assert.match(code,/user_3MPgmlCxY4NFIuYgPaypFquJ0l6/);
 assert.doesNotMatch(code,/CREATE\s|DROP\s|TRUNCATE|ALTER\s+TABLE\s+(?!public\.user_role_assignment\s+(?:DISABLE|ENABLE)\s+TRIGGER\s+user_role_audit_guard)/i);
 assert.equal([...code.matchAll(/DISABLE TRIGGER/g)].length,1);assert.equal([...code.matchAll(/ENABLE TRIGGER/g)].length,1);
 assert.ok(code.indexOf('ENABLE TRIGGER')<code.indexOf('DELETE FROM'),'the revoke runs with the owner lock enabled');
 const applied=entries.slice(0,-1).map(m=>({version:m.version,filename:m.file,sha256:m.sha256}));
 assert.deepEqual((await migrationStatus(client({applied}),entries)).pending.map(m=>m.version),['0015']);
});
test('0016 follows 0015, adds only the nullable student_profile intake year and backfills it from the curriculum effective year',async()=>{
 const entries=(await loadMigrations()).slice(0,17);assert.deepEqual(entries.slice(-2).map(m=>m.version),['0015','0016']);
 const code=entries.at(-1).sql.replace(/--.*$/gm,'');
 assert.match(code,/ALTER TABLE public\.student_profile\s+ADD COLUMN IF NOT EXISTS intake_year smallint\s+CONSTRAINT student_profile_intake_year_range CHECK \(intake_year IS NULL OR intake_year BETWEEN 1990 AND 2200\);/);
 assert.match(code,/UPDATE public\.student_profile p SET intake_year=c\.effective_year FROM public\.curriculum c\s+WHERE c\.curriculum_id=p\.curriculum_id AND p\.intake_year IS NULL AND c\.effective_year IS NOT NULL/);
 assert.doesNotMatch(code,/CREATE\s|DROP\s|TRUNCATE|DELETE\s+FROM|INSERT\s+INTO|DEFAULT|NOT\s+NULL\b(?!\s+AND)|DISABLE\s+TRIGGER/i);
 assert.doesNotMatch(code,/SET\s+(?:(?!FROM)[^;])*curriculum_id\s*=/i,'the backfill never writes curriculum_id');
 assert.equal([...code.matchAll(/\bUPDATE\b/g)].length,1);
 const review=await reviewSchema();assert.equal(review.engineeringExtensionColumns,30);
 const applied=entries.slice(0,-1).map(m=>({version:m.version,filename:m.file,sha256:m.sha256}));
 assert.deepEqual((await migrationStatus(client({applied}),entries)).pending.map(m=>m.version),['0016']);
});
test('0016 structural check is registered for verify, review and the disposable database run',async()=>{
 const check=await readFile('db/checks/020_student_intake_year.sql','utf8');
 assert.match(check,/intake_year/);assert.match(check,/preserve_student_curriculum/);
 for(const file of ['tools/db/cli.mjs','tools/db/review.mjs','tools/admin/test-academic-database.mjs'])
  assert.match(await readFile(file,'utf8'),/'020_student_intake_year\.sql'/,file);
});

test('0017 follows 0016 and only relaxes coordinator_assignment.programme_id, adds the faculty index and replaces the assignment guard (S3-P004-040)',async()=>{
 const entries=(await loadMigrations()).slice(0,18);assert.deepEqual(entries.slice(-2).map(m=>m.version),['0016','0017']);
 const code=entries.at(-1).sql.replace(/--.*$/gm,'');
 assert.match(code,/ALTER TABLE public\.coordinator_assignment ALTER COLUMN programme_id DROP NOT NULL;/);
 assert.match(code,/CREATE UNIQUE INDEX IF NOT EXISTS coordinator_assignment_one_live_faculty_idx\s+ON public\.coordinator_assignment\(access_assignment_id, faculty_id, learning_centre_id\) WHERE programme_id IS NULL AND ended_at IS NULL;/);
 assert.match(code,/CREATE OR REPLACE FUNCTION public\.db_academic_setup_assignment_guard\(\)/);
 assert.match(code,/IF NEW\.programme_id IS NOT NULL THEN/);
 assert.match(code,/ACADEMIC_SETUP:PROGRAMME_FACULTY_MISMATCH/);
 assert.doesNotMatch(code,/DROP\s+(TABLE|INDEX|TRIGGER)|TRUNCATE|DELETE\s+FROM|INSERT\s+INTO|UPDATE\s+public|DISABLE\s+TRIGGER/i);
 const applied=entries.slice(0,-1).map(m=>({version:m.version,filename:m.file,sha256:m.sha256}));
 assert.deepEqual((await migrationStatus(client({applied}),entries)).pending.map(m=>m.version),['0017']);
});
test('0017 structural check is registered for verify, review and the disposable database run',async()=>{
 const check=await readFile('db/checks/021_coordinator_faculty_scope.sql','utf8');
 assert.match(check,/coordinator_assignment_one_live_faculty_idx/);assert.match(check,/attnotnull/);
 const behaviour=await readFile('db/checks/022_coordinator_faculty_scope_behavior.sql','utf8');
 assert.match(behaviour,/^-- DEVELOPMENT ONLY/);assert.match(behaviour,/ROLLBACK;\s*$/);assert.match(behaviour,/do not block moving a programme/);
 for(const file of ['tools/db/cli.mjs','tools/db/review.mjs','tools/admin/test-academic-database.mjs'])
  assert.match(await readFile(file,'utf8'),/'022_coordinator_faculty_scope_behavior\.sql'/,file);
 for(const file of ['tools/db/cli.mjs','tools/db/review.mjs','tools/admin/test-academic-database.mjs'])
  assert.match(await readFile(file,'utf8'),/'021_coordinator_faculty_scope\.sql'/,file);
});

test('0018 follows 0017 and only adds the curriculum audit function and its five triggers (S3-P004-041)',async()=>{
 const entries=(await loadMigrations()).slice(0,19);assert.deepEqual(entries.slice(-2).map(m=>m.version),['0017','0018']);
 const code=entries.at(-1).sql.replace(/--.*$/gm,'');
 assert.match(code,/CREATE OR REPLACE FUNCTION public\.db_curriculum_audit\(\)/);
 for(const table of ['subject','curriculum_subject','subject_prerequisite','subject_semester_rule'])
  assert.match(code,new RegExp('AFTER INSERT OR UPDATE OR DELETE ON public\\.'+table+'\\s+FOR EACH ROW EXECUTE FUNCTION public\\.db_curriculum_audit\\(\\)'),table);
 assert.match(code,/AFTER DELETE ON public\.simulation_subject\s+FOR EACH ROW EXECUTE FUNCTION public\.db_curriculum_audit\(\)/);
 assert.doesNotMatch(code,/DROP\s+TABLE|TRUNCATE|DELETE\s+FROM|UPDATE\s+public|ALTER\s+TABLE|DISABLE\s+TRIGGER/i);
 const applied=entries.slice(0,-1).map(m=>({version:m.version,filename:m.file,sha256:m.sha256}));
 assert.deepEqual((await migrationStatus(client({applied}),entries)).pending.map(m=>m.version),['0018']);
});
test('0018 checks are registered for verify, review and the disposable database run',async()=>{
 const check=await readFile('db/checks/023_curriculum_audit.sql','utf8');assert.match(check,/db_curriculum_audit/);
 const behaviour=await readFile('db/checks/024_curriculum_audit_behavior.sql','utf8');
 assert.match(behaviour,/^-- DEVELOPMENT ONLY/);assert.match(behaviour,/ROLLBACK;\s*$/);assert.match(behaviour,/no-op update writes no audit row/);
 for(const file of ['tools/db/cli.mjs','tools/db/review.mjs','tools/admin/test-academic-database.mjs']){
  const text=await readFile(file,'utf8');
  assert.match(text,/'023_curriculum_audit\.sql'/,file);assert.match(text,/'024_curriculum_audit_behavior\.sql'/,file);
 }
});

test('0019 follows 0018 and only adds the subject request tables (S4-P004-004)',async()=>{
 const entries=(await loadMigrations()).slice(0,20);assert.deepEqual(entries.slice(-2).map(m=>m.version),['0018','0019']);
 const code=entries.at(-1).sql.replace(/--.*$/gm,'');
 assert.match(code,/CREATE TABLE public\.offering_request \(/);
 assert.match(code,/CREATE TABLE public\.offering_request_reply \(/);
 assert.match(code,/CONSTRAINT offering_request_student_subject_unique UNIQUE \(student_id, semester_id, subject_id\)/);
 assert.match(code,/reason IN \('GRADUATION','REPEATING','PREREQUISITE','TIMETABLE','INTEREST'\)/);
 assert.match(code,/notes varchar\(500\)/);assert.match(code,/remark varchar\(300\) NOT NULL/);
 assert.match(code,/UNIQUE \(programme_id, learning_centre_id, semester_id, subject_id\)/);
 assert.match(code,/CREATE INDEX offering_request_scope_idx ON public\.offering_request\(programme_id, learning_centre_id, semester_id, subject_id\)/);
 assert.match(code,/REVOKE ALL ON public\.offering_request, public\.offering_request_reply FROM PUBLIC;/);
 assert.doesNotMatch(code,/DROP\s|TRUNCATE|DELETE\s+FROM|UPDATE\s+public|ALTER\s+TABLE|INSERT\s+INTO|DISABLE\s+TRIGGER/i);
 const applied=entries.slice(0,-1).map(m=>({version:m.version,filename:m.file,sha256:m.sha256}));
 assert.deepEqual((await migrationStatus(client({applied}),entries)).pending.map(m=>m.version),['0019']);
});

test('0019 structural check is registered and the table inventory counts the two request tables (S4-P004-004)',async()=>{
 const check=await readFile('db/checks/025_subject_requests.sql','utf8');
 for(const table of ['offering_request','offering_request_reply'])assert.match(check,new RegExp('public\.'+table));
 assert.match(check,/offering_request_student_subject_unique/);assert.match(check,/grantee=0/);
 for(const file of ['tools/db/cli.mjs','tools/db/review.mjs','tools/admin/test-academic-database.mjs'])
  assert.match(await readFile(file,'utf8'),/'025_subject_requests\.sql'/,file);
 const inventory=await readFile('db/checks/005_multi_role_access.sql','utf8');
 assert.match(inventory,/<> 43 THEN/);assert.match(inventory,/the 0019 subject request tables/);
});

test('0020 follows 0019, adds only the nullable offering group columns and relaxes the audit move check (S4-P004-027)',async()=>{
 const entries=(await loadMigrations()).slice(0,21);assert.deepEqual(entries.slice(-2).map(m=>m.version),['0019','0020']);
 const code=entries.at(-1).sql.replace(/--.*$/gm,'');
 assert.match(code,/ALTER TABLE public\.offering_decision ADD COLUMN group_no smallint;/);
 assert.match(code,/ALTER TABLE public\.offering_decision_audit ADD COLUMN before_group smallint;/);
 assert.match(code,/ALTER TABLE public\.offering_decision_audit ADD COLUMN after_group smallint;/);
 assert.match(code,/ALTER TABLE public\.offering_decision_audit DROP CONSTRAINT offering_decision_audit_change_rule;/);
 assert.match(code,/CHECK \(before_status <> after_status OR before_group IS DISTINCT FROM after_group\);/);
 assert.doesNotMatch(code,/DROP\s+(?:TABLE|COLUMN|TRIGGER|INDEX)|CREATE\s+TABLE|TRUNCATE|INSERT\s+INTO|UPDATE\s+public|DELETE\s+FROM|DISABLE\s+TRIGGER/i);
 const applied=entries.slice(0,-1).map(m=>({version:m.version,filename:m.file,sha256:m.sha256}));
 assert.deepEqual((await migrationStatus(client({applied}),entries)).pending.map(m=>m.version),['0020']);
});

test('0020 structural check is registered for verify, review and the disposable database run (S4-P004-027)',async()=>{
 const check=await readFile('db/checks/026_offering_groups.sql','utf8');
 assert.match(check,/group_no/);assert.match(check,/before_group IS DISTINCT FROM after_group/);assert.match(check,/grantee = 0/);
 for(const file of ['tools/db/cli.mjs','tools/db/review.mjs','tools/admin/test-academic-database.mjs'])
  assert.match(await readFile(file,'utf8'),/'026_offering_groups\.sql'/,file);
});

test('0021 follows 0020, adds subject.has_scheduled_class defaulting true and flags the 8 no-class subjects (S4-P004-028)',async()=>{
 const entries=(await loadMigrations()).slice(0,22);assert.deepEqual(entries.slice(-2).map(m=>m.version),['0020','0021']);
 const code=entries.at(-1).sql.replace(/--.*$/gm,'');
 assert.match(code,/ALTER TABLE public\.subject ADD COLUMN has_scheduled_class boolean NOT NULL DEFAULT true;/);
 for(const subjectCode of ['SECJ3032','SECJ4134','SECJ4114','SECJ4118','SECR3032','SECR4134','SECR4114','SECR4118'])
  assert.match(code,new RegExp(`'${subjectCode}'`));
 assert.doesNotMatch(code,/DROP\s|CREATE\s+TABLE|TRUNCATE|INSERT\s+INTO|DELETE\s+FROM|DISABLE\s+TRIGGER/i);
 const applied=entries.slice(0,-1).map(m=>({version:m.version,filename:m.file,sha256:m.sha256}));
 assert.deepEqual((await migrationStatus(client({applied}),entries)).pending.map(m=>m.version),['0021']);
});

test('0021 structural check is registered for verify, review and the disposable database run (S4-P004-028)',async()=>{
 const check=await readFile('db/checks/027_no_class_subjects.sql','utf8');
 assert.match(check,/has_scheduled_class/);assert.match(check,/grantee = 0/);
 for(const file of ['tools/db/cli.mjs','tools/db/review.mjs','tools/admin/test-academic-database.mjs'])
  assert.match(await readFile(file,'utf8'),/'027_no_class_subjects\.sql'/,file);
 const schemaCheck=await readFile('db/checks/001_schema_verification.sql','utf8');
 assert.match(schemaCheck,/t->>'table'='subject' THEN 1/);
});

test('0022 registers automatic project setup without writing student selections (S4-P004-048)',async()=>{
 const entries=await loadMigrations();
 assert.deepEqual(entries.slice(-2).map(m=>m.version),['0021','0022']);
 const code=entries.at(-1).sql.replace(/--.*$/gm,'');
 assert.match(code,/REVOKE EXECUTE ON FUNCTION public\.db_sync_project_offerings\(\) FROM PUBLIC/);
 assert.doesNotMatch(code,/(?:DELETE FROM|INSERT INTO|UPDATE)\s+public\.semester_offering\b/i);
 const applied=entries.slice(0,-1).map(m=>({version:m.version,filename:m.file,sha256:m.sha256}));
 assert.deepEqual((await migrationStatus(client({applied}),entries)).pending.map(m=>m.version),['0022']);
 for(const file of ['tools/db/cli.mjs','tools/db/review.mjs','tools/admin/test-academic-database.mjs'])
  assert.match(await readFile(file,'utf8'),/'028_automatic_projects\.sql'/,file);
});
