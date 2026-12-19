import * as workerDiagnostics from '../app/lib/worker-diagnostics.ts';
import {test} from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';import vm from 'node:vm';import ts from 'typescript';import * as alerts from '../app/lib/alerts.ts';import * as gameAlerts from '../app/lib/game-alerts.ts';import * as recovery from '../app/lib/kickoff-recovery.ts';
function route(history=[]){const exports={};const debug={};vm.runInNewContext(ts.transpileModule(fs.readFileSync('app/lib/kickoff-diagnostics.ts','utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText,{exports:debug,require:name=>name.includes('game-alerts')?gameAlerts:name.includes('kickoff-recovery')?recovery:alerts});let reads=0;const writes=[];const source=ts.transpileModule(fs.readFileSync('app/api/alerts/diagnostics/route.ts','utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;const s={id:'a'.repeat(64),tokenHash:'PRIVATE_CAPABILITY_HASH',subscription:{endpoint:'https://web.push.apple.com/PRIVATE_ENDPOINT',keys:{auth:'PRIVATE_AUTH',p256dh:'PRIVATE_KEY'}},updatedAt:1000,typeSince:{kickoff:900,final:900},preferences:{version:1,favorites:[],following:{enabled:true,items:[]},myTeams:{enabled:false},breaking:{enabled:false}}};vm.runInNewContext(source,{exports,URL,Date,Promise,require:name=>name.includes('worker-diagnostics')?workerDiagnostics:name.includes('kickoff-diagnostics')?debug:name==='next/server'?{NextResponse:{json:(b,i)=>new Response(JSON.stringify(b),{status:i?.status||200})}}:{...alerts,SUBS:'subs',appendDeliveryAudit:async(id,entry)=>{writes.push({id,entry});return true;},loadSubscription:async()=>s,sameToken:(t,h)=>t==='b'.repeat(64)&&h===s.tokenHash,cronAuthorized:r=>r.headers.get('authorization')==='Bearer test',redis:async(op,key,...args)=>{reads++;if(op==='LRANGE'&&key.startsWith('fd:v06:audit:'))return history.slice(0,200);if(op==='SET')writes.push({key,value:JSON.parse(args[0])});if(op==='HSCAN')return ['0',['device',JSON.stringify(s)]];if(key==='fd:v05:baseline')return JSON.stringify({updatedAt:'2026-10-23T00:00Z',games:[]});return key.endsWith(':final')?'claimed':null;}}});return {...exports,writes,get reads(){return reads;}};}
test('diagnostics authenticate before storage access and validate requested game',async()=>{const h=route();assert.equal((await h.GET(new Request('https://test/api?gameId=123'))).status,401);assert.equal(h.reads,0);assert.equal((await h.GET(new Request('https://test/api?gameId=no',{headers:{authorization:'Bearer test'}}))).status,400);assert.equal(h.reads,0);});
test('diagnostics expose timestamps and claim state without endpoints, encryption keys or capabilities',async()=>{const h=route(),r=await h.GET(new Request('https://test/api?gameId=123',{headers:{authorization:'Bearer test'}}));assert.equal(r.status,200);const text=await r.text();assert.equal(text.includes('PRIVATE_'),false);const body=JSON.parse(text);assert.equal(body.devices[0].pushService,'web.push.apple.com');assert.equal(body.devices[0].claims.final,true);assert.equal(body.devices[0].settingsSavedAt,'1970-01-01T00:00:01.000Z');assert.equal(body.historicalFollowAuditAvailable,false);});

test('device inspection requires same-origin capability and stores sanitized report without modifying subscription',async()=>{
 const h=route();const request=(data,origin='https://test')=>new Request('https://test/api',{method:'POST',headers:{origin},body:JSON.stringify(data)});
 assert.equal((await h.POST(request({id:'a'.repeat(64),token:'b'.repeat(64)},'https://evil.test'))).status,403);
 assert.equal((await h.POST(request({id:'a'.repeat(64),token:'c'.repeat(64)}))).status,403);
 const r=await h.POST(request({id:'a'.repeat(64),token:'b'.repeat(64),clientNow:Date.now(),workerFollowing:{enabled:true,items:[]},platform:'ios',permission:'granted',standalone:true}));assert.equal(r.status,200);assert.equal((await r.json()).workerFollowCount,0);
});
test('sync telemetry is sanitized, authenticated and preserves the recovered device report and subscription',async()=>{
 const h=route();const request=(token,attempt)=>new Request('https://test/api',{method:'POST',headers:{origin:'https://test'},body:JSON.stringify({id:'a'.repeat(64),token,action:'sync-attempt',attempt})});
 assert.equal((await h.POST(request('c'.repeat(64),{stage:'server-saved',at:Date.now()}))).status,403);
 assert.equal((await h.POST(request('b'.repeat(64),{stage:'arbitrary',at:Date.now()}))).status,400);
 const attempt={stage:'settings-save-required',at:Date.now(),pendingSettings:true,following:{enabled:true,items:[]},endpoint:'PRIVATE_ENDPOINT',token:'PRIVATE_CAPABILITY'};
 assert.equal((await h.POST(request('b'.repeat(64),attempt))).status,200);assert.equal(h.writes.length,1);
 const entry=h.writes[0].entry;assert.equal(entry.kind,'following-sync');assert.equal(entry.clientAttempt.stage,'settings-save-required');assert.equal(entry.serverSettingsSavedAt,1000);assert.equal(JSON.stringify(h.writes).includes('PRIVATE_'),false);
});
test('inspection retains sanitized offline sync attempts for later diagnosis',async()=>{
 const h=route();const data={id:'a'.repeat(64),token:'b'.repeat(64),syncHistory:[{stage:'server-save-failed',at:Date.now(),following:{enabled:true,items:[]},httpStatus:503,secret:'PRIVATE_SECRET'}]};
 assert.equal((await h.POST(new Request('https://test/api',{method:'POST',headers:{origin:'https://test'},body:JSON.stringify(data)}))).status,200);
 const report=h.writes[0].value;assert.equal(report.syncHistory[0].stage,'server-save-failed');assert.equal(report.syncHistory[0].httpStatus,503);assert.equal(JSON.stringify(report).includes('PRIVATE_'),false);
});

test('kickoff diagnostic state exposes period and clock alongside recovery outcomes for normal, 900, null and delayed',()=>{
 const mod={};vm.runInNewContext(ts.transpileModule(fs.readFileSync('app/lib/kickoff-diagnostics.ts','utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText,{exports:mod,require:name=>name.includes('game-alerts')?gameAlerts:name.includes('kickoff-recovery')?recovery:alerts});
 const start=Date.parse('2026-10-24T19:30:00Z'),now=start+240000;
 const g=(extra)=>({id:'123',name:'One at Two',date:new Date(start).toISOString(),status:'in',providerStatus:'STATUS_IN_PROGRESS',period:1,clock:840,teams:[{id:'1',name:'One'},{id:'2',name:'Two'}],...extra});
 const feed=(at,games)=>({season:2026,updatedAt:new Date(at).toISOString(),games,polls:[],scoreboardAvailable:true});
 const memory=recovery.recoverKickoffs(null,feed(start-3600000,[g({status:'pre',providerStatus:'STATUS_SCHEDULED',period:0,clock:0})]),null,start-3600000).memory;
 const cases=[['normal',g({}),{period:1,clock:840},'kickoff-recovered'],['900',g({clock:900}),{period:1,clock:900},'not-confirmed-first-quarter-progress'],['null',g({clock:undefined,period:undefined}),{period:null,clock:null},'not-confirmed-first-quarter-progress'],['delayed',g({providerStatus:'STATUS_DELAYED'}),{period:1,clock:840},'not-confirmed-live']];
 for(const [name,game,fields,reason] of cases){
  const cur=feed(now,[game]);const [obs]=mod.kickoffFeedObservations(null,cur,now);
  assert.equal(obs.current.period,fields.period,name);assert.equal(obs.current.clock,fields.clock,name);
  assert.equal(recovery.recoverKickoffs(null,cur,memory,now).decisions['123'].reason,reason,name);
 }
});
test('game diagnostics find retained event evidence beyond the latest fifty unrelated records',async()=>{
 const history=Array.from({length:160},(_,i)=>JSON.stringify({at:new Date(1000+i).toISOString(),kind:'event-filtered',eventId:'game:999:score:'+i}));history.push(JSON.stringify({at:'2026-10-24T19:44:01.675Z',kind:'provider-accepted',eventId:'game:123:kickoff'}));const h=route(history);const r=await h.GET(new Request('https://test/api?gameId=123',{headers:{authorization:'Bearer test'}}));assert.equal(r.status,200);const d=await r.json();assert.equal(d.devices[0].audit.length,50);assert.equal(d.devices[0].eventHistory.length,1);assert.equal(d.devices[0].eventHistory[0].kind,'provider-accepted');
});
