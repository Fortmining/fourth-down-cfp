import * as pushPolicy from '../app/lib/push-delivery-policy.ts';
import * as pulseClassifier from '../app/lib/pulse-news-alerts.ts';
import * as pulseNewsPreferences from '../app/lib/pulse-news-preferences.ts';
import * as workerDiagnostics from '../app/lib/worker-diagnostics.ts';
import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';
import {createRequire} from 'node:module';
import {pulsePreset} from '../app/lib/pulse-preferences.ts';
import * as rankingRecovery from '../app/lib/ranking-recovery.ts';
import * as pulse from '../app/lib/pulse.ts';
import * as outlook from '../app/lib/outlook-snapshots.ts';
import * as alerts from '../app/lib/alerts.ts';
import * as gameAlerts from '../app/lib/game-alerts.ts';
import * as recovery from '../app/lib/kickoff-recovery.ts';
const require=createRequire(import.meta.url);
const env={UPSTASH_REDIS_REST_URL:'https://test-redis.invalid',UPSTASH_REDIS_REST_TOKEN:'test-only',VAPID_PUBLIC_KEY:'test',VAPID_PRIVATE_KEY:'test',VAPID_SUBJECT:'https://fourth-down-cfp.vercel.app',CRON_SECRET:'test-secret'};
function harness({resumePublisher,releaseEnabled=false,pulseNewsEvents=[],sourcePacket,previewEnv,watchBoard}={}) {
 let sendError=null,auditError=false,feedError=false;const news=[];
 const afterTasks=[];
 const values=new Map(),hashes=new Map(),lists=new Map();const sent=[], commands=[];
 let feed={season:2026,updatedAt:new Date().toISOString(),games:[],polls:[]};
 const json=(body,init)=>new Response(JSON.stringify(body),{status:init?.status||200,headers:init?.headers});
 function command(args){
  const [raw,key,...rest]=args,op=raw.toUpperCase();
  commands.push({op,key,operations:1+(op==='EVAL'?(key.match(/redis\.call\(/gi)||[]).length:0)});
  if(op==='LPUSH'){if(auditError)throw Error('Isolated audit failure');const list=lists.get(key)||[];list.unshift(rest[0]);lists.set(key,list);return list.length;}
  if(op==='LTRIM'){lists.set(key,(lists.get(key)||[]).slice(Number(rest[0]),Number(rest[1])+1));return 'OK';}
  if(op==='LRANGE')return (lists.get(key)||[]).slice(Number(rest[0]),Number(rest[1])+1);
  if(op==='DEL'){values.delete(key);lists.delete(key);hashes.delete(key);return 1;}
  if(op==='LREM'){const list=lists.get(key)||[];lists.set(key,list.filter(x=>x!==rest[1]));return list.filter(x=>x===rest[1]).length;}
  if(op==='GET')return values.get(key)??null;
  if(op==='GETDEL'){const v=values.get(key)??null;values.delete(key);return v;}
  if(op==='SET'){if(rest.includes('NX')&&values.has(key))return null;values.set(key,rest[0]);return 'OK';}
  if(op==='INCR'){const next=Number(values.get(key)||0)+1;values.set(key,next);return next;}
  if(op==='EXPIRE')return 1;
  if(op==='EVAL'){
   if(args[1].includes('-- repair-subscription')){const h=hashes.get(args[3]),oldId=args[4],newId=args[5];if(h?.get(oldId)!==args[6])return 0;if(oldId!==newId&&h.has(newId))return -1;h.set(newId,args[7]);if(oldId!==newId)h.delete(oldId);return 1;}

   if(args[1].includes("redis.call('DECR'")){const value=Math.max(0,Number(values.get(args[3])||0)-1);values.set(args[3],String(value));return value;}
   if(args[1].includes("redis.call('INCR'"))return command(['INCR',args[3]]);
   if(args[1].includes("redis.call('LPUSH'")){if(auditError)throw Error('Isolated audit failure');const k=args[3],limit=Number(args[5]);const list=(lists.get(k)||[]).slice(0,limit-1);list.unshift(args[4]);lists.set(k,list);return 1;}
   if(args[1].includes("redis.call('hget'")){const h=hashes.get(args[3]);if(h?.get(args[4])!==args[5])return 0;h.set(args[4],args[6]);return 1;}
   values.delete(args[3]);return 1;
  }
  if(op==='HGET')return hashes.get(key)?.get(rest[0])??null;
  if(op==='HSET'||op==='HSETNX'){if(!hashes.has(key))hashes.set(key,new Map());const h=hashes.get(key);if(op==='HSETNX'&&h.has(rest[0]))return 0;h.set(rest[0],rest[1]);return 1;}
  if(op==='HDEL')return Number(hashes.get(key)?.delete(rest[0])||0);
  if(op==='HGETALL')return [...(hashes.get(key)||new Map()).entries()].flat();
  if(op==='HSCAN')return ['0',[...(hashes.get(key)||new Map()).entries()].flat()];
  throw Error(op);
 }
 function load(path,mapping={}){
  const exports={};const source=ts.transpileModule(fs.readFileSync(path,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,esModuleInterop:true}}).outputText;
  vm.runInNewContext(source,{exports,process:{env:{...env,...previewEnv,...(sourcePacket?{VERCEL_ENV:"production"}:{}),...(releaseEnabled?{FOURTH_DOWN_RESUME_RELEASE:"confirmed-2026-v1"}:{})}},Buffer,URL,Request,Response,AbortSignal,Date,console,setTimeout:callback=>callback(),
   fetch:async(_url,options)=>json({result:command(JSON.parse(options.body))}),
   require:name=>mapping[name]??(name.includes('push-delivery-policy')?pushPolicy:name.endsWith('/pulse-news-preferences')?pulseNewsPreferences:name.endsWith('/pulse-news-dispatch')?{loadPulseNewsAlerts:async()=>pulseNewsEvents}:name.includes('worker-diagnostics')?workerDiagnostics:name.includes('ranking-recovery')?rankingRecovery:name.includes('outlook-snapshots')?outlook:name.includes('notification-history')?history:name.includes('lib/pulse')?pulse:name.includes('game-alerts')?gameAlerts:name.includes('kickoff-recovery')?recovery:name.includes('lib/push-store')?store:name.includes('lib/alerts')||name==='./alerts'?alerts:name==='next/server'?{NextResponse:{json}}:require(name))});
  return exports;
 }
 const store=load('app/lib/push-store.ts');
 const history=load('app/lib/notification-history.ts',{'./push-store':store});
 const inbox=load('app/api/alerts/history/route.ts');
 const subscription=load('app/api/alerts/subscription/route.ts');
 const config=load('app/api/alerts/config/route.ts');
 const health=load('app/api/alerts/health/route.ts');
 const kickoffDiagnostics=load('app/lib/kickoff-diagnostics.ts');
 const pulseLoader=sourcePacket ? load('app/lib/pulse-news-dispatch.ts',{
  'next/server':{after:task=>afterTasks.push(task)}, './push-store':store,
  './portal-stream-service':{refreshPortal:async()=>null}, './cfbd-http-reader':{}, './news-pulse-service':{newsPacket:sourcePacket},
  './pulse-news-alerts':pulseClassifier, './sec-availability':{hasSecAvailability:()=>false},
 }) : {loadPulseNewsAlerts:async()=>pulseNewsEvents};
 const dispatcher=load('app/api/alerts/dispatch/route.ts',{...(watchBoard?{'next/server':{NextResponse:{json},after:task=>afterTasks.push(task)}}:{}),'../../../lib/pulse-news-dispatch':pulseLoader,'../../../lib/playoff/resume-production':{publishReleasedResumes:async(...args)=>resumePublisher(...args)},'../../../lib/kickoff-diagnostics':kickoffDiagnostics,'../../../lib/live-feed':{changedGameIds:watchBoard,loadLiveFeed:async options=>{assert.equal(options?.forAlerts,true);if(options.resumeCapture)options.resumeCapture.batch={controlled:true};return feedError?json({error:'Fixture outage'},{status:503}):json(feed);}},'../../../data/confirmed-developments.json':news, 'web-push':{setVapidDetails(){},async sendNotification(s,payload,options){sent.push({s,payload:JSON.parse(payload),options});if(sendError)throw sendError;return {statusCode:201};}}});
 const sender={'web-push':{setVapidDetails(){},async sendNotification(s,payload,options){sent.push({s,payload:JSON.parse(payload),options});if(sendError)throw sendError;}}};
 const testDelivery=load('app/api/alerts/test/route.ts',sender);
 const receipt=load('app/api/alerts/receipt/route.ts');
 const verification=load('app/api/alerts/verification/route.ts');
 const diagnostics=load('app/api/alerts/diagnostics/route.ts',{'../../../lib/kickoff-diagnostics':kickoffDiagnostics});
 return {health,diagnostics,afterTasks,inbox,verification,news,setFeedError(value){feedError=value;},setAuditError(value){auditError=value;},setSendError(error){sendError=error;},testDelivery,receipt,store,subscription,config,dispatcher,values,hashes,lists,sent,commands,setFeed(next){feed=next;},command};
}
const request=(data,origin='https://fourth-down-cfp.vercel.app')=>new Request('https://fourth-down-cfp.vercel.app/api/alerts/subscription',{method:'POST',headers:{origin,'Content-Type':'application/json'},body:JSON.stringify(data)});
const endpoint={endpoint:'https://fcm.googleapis.com/fcm/send/test',keys:{p256dh:'B'.repeat(87),auth:'A'.repeat(22)}};
const run=h=>h.dispatcher.GET(new Request('https://fourth-down-cfp.vercel.app/api/alerts/dispatch',{headers:{authorization:'Bearer test-secret'}}));
test('rejects private endpoints, credentials, malicious subdomains and cross-origin mutations',async()=>{
 const h=harness();assert.equal(h.store.validPushSubscription(endpoint),true);
 for(const url of ['https://localhost/foo','https://127.0.0.1','https://fcm.googleapis.com.evil.test/foo','http://fcm.googleapis.com/foo','https://user:pass@fcm.googleapis.com/foo','https://fcm.googleapis.com:444/foo'])assert.equal(h.store.validPushSubscription({...endpoint,endpoint:url}),false);
 assert.equal((await h.subscription.POST(request({action:'create',subscription:endpoint},'https://evil.test'))).status,403);
 assert.equal((await h.dispatcher.GET(new Request('https://example.test'))).status,401);
});
test('health remains unavailable until a protected scheduled baseline succeeds; subscriptions require capability for updates/deletes',async()=>{
 const h=harness();assert.equal((await(await h.config.GET()).json()).available,false);
 assert.equal((await h.subscription.POST(request({action:'create',subscription:endpoint}))).status,503);
 assert.equal((await run(h)).status,200);assert.equal((await(await h.config.GET()).json()).available,true);
 const result=await(await h.subscription.POST(request({action:'create',subscription:endpoint,preferences:alerts.defaultAlertPreferences()}))).json();
 assert.ok(result.token);assert.ok(result.id);
 assert.equal((await h.subscription.POST(request({action:'delete',id:result.id,token:'0'.repeat(64)}))).status,403);
 assert.equal((await h.subscription.POST(request({action:'delete',id:result.id,token:result.token}))).status,200);
 assert.equal((await h.subscription.POST(request({action:'delete',id:result.id,token:result.token}))).status,200);
});
test('protected dispatch coalesces favorite final and breaking upset, dedupes reruns and honors unsubscribe',async()=>{
 const h=harness();const baselineTime=Date.now()-60000;
 const game={id:'g1',name:'Favorite at Top Ten',date:new Date(baselineTime-300000).toISOString(),status:'in',providerStatus:'STATUS_IN_PROGRESS',completed:false,teams:[{id:'1',name:'Favorite',score:'31'},{id:'2',name:'Top Ten',score:'28',rank:3}]};
 h.setFeed({season:2026,updatedAt:new Date(baselineTime).toISOString(),games:[game],polls:[]});await run(h);
 const preferences=alerts.defaultAlertPreferences();preferences.favorites=[{id:'1',name:'Favorite'}];preferences.myTeams={enabled:true,kickoff:true,final:true};preferences.breaking.enabled=true;preferences.breaking.upsets=true;
 const created=await(await h.subscription.POST(request({action:'create',subscription:endpoint,preferences}))).json();
 h.setFeed({season:2026,updatedAt:new Date(Date.now()+10).toISOString(),games:[{...game,status:'post',completed:true,providerStatus:'STATUS_FINAL',teams:[{...game.teams[0],winner:true},game.teams[1]]}],polls:[]});
 assert.equal((await run(h)).status,200);assert.equal(h.sent.length,1);assert.equal(h.sent[0].payload.id,'game:g1:final');
 // Simulate overlapping/repeated checks with the same preceding snapshot.
 h.values.set('fd:v05:baseline',JSON.stringify({season:2026,updatedAt:new Date(baselineTime).toISOString(),games:[game],polls:[]}));h.commands.length=0;await run(h);printCommandCount('duplicate final',h);assert.equal(h.sent.length,1);
 await h.subscription.POST(request({action:'delete',...created}));
 h.values.set('fd:v05:baseline',JSON.stringify({season:2026,updatedAt:new Date(baselineTime).toISOString(),games:[game],polls:[]}));await run(h);assert.equal(h.sent.length,1);
});
test('changing one category preserves activation time and choices in the other',()=>{
 const h=harness();const p=alerts.defaultAlertPreferences();p.favorites=[{id:'1',name:'One'}];p.myTeams={enabled:true,kickoff:true,final:true};p.breaking={enabled:true,upsets:true,developments:true,ap:true,coaches:true,cfp:true};
 const initial=h.store.activationTimes(null,p,1000);
 const old={preferences:p,typeSince:initial};const next=structuredClone(p);next.myTeams.enabled=false;
 const times=h.store.activationTimes(old,next,2000);assert.equal(times.ap,1000);assert.equal(times.development,1000);
 next.myTeams.enabled=true;const reenabled=h.store.activationTimes({...old,preferences:{...p,myTeams:{...p.myTeams,enabled:false}}},next,3000);assert.equal(reenabled.kickoff,3000);assert.equal(reenabled.ap,1000);
});

test('test delivery requires subscription capability; only a single-use worker receipt verifies delivery',async()=>{
 const h=harness();await run(h);const p=alerts.defaultAlertPreferences();p.breaking.enabled=true;p.breaking.ap=true;
 const {id,token}=await(await h.subscription.POST(request({action:'create',subscription:endpoint,preferences:p}))).json();
 const cap={id,token};
 assert.equal((await h.testDelivery.POST(request({...cap,token:'0'.repeat(64)}))).status,403);
 assert.equal((await h.testDelivery.POST(request(cap))).status,200);
 assert.equal(h.sent.length,1);assert.equal(h.sent[0].payload.test,true);
 assert.equal((await(await h.config.GET()).json()).deliveryVerifiedAt,null);
 const proof={receipt:h.sent[0].payload.receipt};
 assert.equal((await h.receipt.POST(request(proof,'https://evil.test'))).status,403);
 assert.equal((await h.receipt.POST(request(proof))).status,200);
 assert.ok((await(await h.config.GET()).json()).deliveryVerifiedAt);
 assert.equal((await h.receipt.POST(request(proof))).status,410);
 assert.equal((await h.testDelivery.POST(request(cap))).status,429);
});

async function subscribe(h,preferences,suffix='test',existing=true) {
 const cap=await (await h.subscription.POST(request({action:'create',subscription:{...endpoint,endpoint:endpoint.endpoint+suffix},preferences}))).json();
 // These routing fixtures model an already opted-in device. Late saves are tested separately.
 if(existing){const record=JSON.parse(h.hashes.get(h.store.SUBS).get(cap.id));record.pulseNewsReady=true;const earlier=Date.now()-86400000;record.kickoffAccess.favorites=Object.fromEntries(preferences.favorites.map(t=>[t.id,earlier]));record.kickoffAccess.follows=Object.fromEntries((preferences.following?.items||[]).map(f=>[f.kind+':'+f.id,earlier]));record.kickoffAccess.followTypes=Object.fromEntries(Object.keys(record.kickoffAccess.followTypes||{}).map(k=>[k,earlier]));record.kickoffAccess.favoriteEnabledAt=earlier;record.kickoffAccess.followingEnabledAt=earlier;h.hashes.get(h.store.SUBS).set(cap.id,JSON.stringify(record));}
 return cap;
}
const snapshot=(games=[],polls=[],offset=-1000)=>({season:2026,updatedAt:new Date(Date.now()+offset).toISOString(),games,polls});
const routingKickoffDate=new Date(Date.now()-100).toISOString();
const match=(status='pre')=>({id:'123',name:'One at Two',date:routingKickoffDate,period:status==='in'?1:0,clock:status==='in'?899.95:0,status,providerStatus:status==='post'?'STATUS_FINAL':status==='in'?'STATUS_IN_PROGRESS':'STATUS_SCHEDULED',completed:status==='post',teams:[{id:'1',name:'One',score:'31',winner:status==='post'},{id:'2',name:'Two',score:'28',rank:3}]});
test('scheduled background test waits, delivers once, and records a distinct receipt only after browser acknowledgement',async()=>{
 const h=harness();await run(h);const p=alerts.defaultAlertPreferences();p.breaking.enabled=true;p.breaking.ap=true;const cap=await subscribe(h,p);
 assert.equal((await h.testDelivery.POST(request({id:cap.id,token:cap.token,mode:'background'}))).status,200);
 assert.equal((await run(h)).status,200);assert.equal(h.sent.length,0,'not sent while user is closing the app');
 const queued=h.hashes.get('fd:v05:background-tests');const job=JSON.parse(queued.get(cap.id));job.dueAt=Date.now()-1;queued.set(cap.id,JSON.stringify(job));
 assert.equal((await run(h)).status,200);assert.equal(h.sent.length,1);assert.equal(h.sent[0].payload.test,true);assert.match(h.sent[0].payload.title,/Background test/);
 await run(h);assert.equal(h.sent.length,1);
 assert.equal((await(await h.config.GET()).json()).backgroundVerifiedAt,null);
 assert.equal((await h.receipt.POST(request({receipt:h.sent[0].payload.receipt}))).status,200);
 assert.ok((await(await h.config.GET()).json()).backgroundVerifiedAt);
});
test('scheduled tests expire and respect unsubscribe or all categories muted before dispatch',async()=>{
 for(const condition of ['expired','unsubscribed','muted']){
  const h=harness();await run(h);const p=alerts.defaultAlertPreferences();p.breaking.enabled=true;p.breaking.ap=true;const cap=await subscribe(h,p);
  await h.testDelivery.POST(request({id:cap.id,token:cap.token,mode:'background'}));const queued=h.hashes.get('fd:v05:background-tests');const job=JSON.parse(queued.get(cap.id));job.dueAt=Date.now()-1;if(condition==='expired')job.expiresAt=Date.now()-1;queued.set(cap.id,JSON.stringify(job));
  if(condition==='unsubscribed')await h.subscription.POST(request({action:'delete',...cap}));
  if(condition==='muted')await h.subscription.POST(request({action:'update',...cap,subscription:{...endpoint,endpoint:endpoint.endpoint+'test'},preferences:{...alerts.defaultAlertPreferences(),pulseNews:{teamNews:false,playerAvailability:false,rosterRecruiting:false,nationalNews:false}}}));
  await run(h);assert.equal(h.sent.length,0,condition);assert.equal(queued.size,0);
 }
});
test('favorite kickoff routing excludes unrelated favorites and disabled types',async()=>{
 const h=harness();const before=snapshot([match()],[],-60000);h.setFeed(before);await run(h);
 for(const [id,team,kickoff] of [['a','1',true],['b','9',true],['c','1',false]]){const p=alerts.defaultAlertPreferences();p.favorites=[{id:team,name:team}];p.myTeams={enabled:true,kickoff,final:true};await subscribe(h,p,id);}
 h.setFeed(snapshot([match('in')],[],10));await run(h);assert.equal(h.sent.length,1);assert.ok(h.sent[0].s.endpoint.endsWith('a'));assert.deepEqual(h.sent[0].payload.types,['kickoff']);
 h.values.set('fd:v05:baseline',JSON.stringify(before));await run(h);assert.equal(h.sent.length,1);
});
test('AP, Coaches, CFP and reviewed developments route independently and repeated checks dedupe',async()=>{
 const h=harness();const now=Date.now();const poll=(id,week)=>({id,name:id,status:'available',season:2026,week,date:new Date(now-(week===8?86400000:100)).toISOString(),providerUpdatedAt:new Date().toISOString(),teams:Array.from({length:25},(_,i)=>({rank:i+1,teamId:String(i+1),name:'Team '+i}))});
 const before=snapshot([],['ap','coaches'].map(id=>poll(id,8)),-60000);h.setFeed(before);await run(h);
 for(const type of ['ap','coaches','cfp','developments']){const p=alerts.defaultAlertPreferences();p.breaking.enabled=true;p.breaking[type]=true;const cap=await subscribe(h,p,type);const record=JSON.parse(h.hashes.get(h.store.SUBS).get(cap.id));record.typeSince.development=now-5000;record.typeSince.cfp=now-5000;h.hashes.get(h.store.SUBS).set(cap.id,JSON.stringify(record));}
 h.news.push({id:'test-reviewed-report',title:'TEST ONLY official report',summary:'Isolated fixture, never published.',sourceUrl:'https://collegefootballplayoff.com/news/test',publishedAt:new Date(now-1000).toISOString(),verifiedAt:new Date(now-500).toISOString(),confirmed:true});
 h.setFeed(snapshot([],['ap','coaches','cfp'].map(id=>poll(id,9)),10));await run(h);assert.equal(h.sent.length,4);
 for(const type of ['ap','coaches','cfp'])assert.equal(h.sent.filter(s=>s.payload.types.includes(type)).length,1);
 assert.equal(h.sent.filter(s=>s.payload.types.includes('development')).length,1);
 h.values.set('fd:v05:baseline',JSON.stringify(before));
 h.values.delete('fd:v08:ranking-state');
 await run(h);assert.equal(h.sent.length,4);
});
test('provider expiration removes endpoints and ambiguous delivery failures never retry the same event',async()=>{
 for(const statusCode of [410,undefined]){
  const h=harness();const before=snapshot([match('in')],[],-60000);h.setFeed(before);await run(h);const p=alerts.defaultAlertPreferences();p.favorites=[{id:'1',name:'One'}];p.myTeams.enabled=true;p.myTeams.final=true;const cap=await subscribe(h,p);
  h.setSendError(Object.assign(new Error('provider test failure'),{statusCode}));h.setFeed(snapshot([match('post')],[],10));const result=await run(h);assert.equal(result.status,502,JSON.stringify({check:h.values.get('fd:v05:last-check'),audit:h.lists.get(`fd:v06:audit:${cap.id}`)}));assert.equal(h.sent.length,1);
  assert.equal(!!await h.store.loadSubscription(cap.id),statusCode!==410);
  h.values.set('fd:v05:baseline',JSON.stringify(before));await run(h);assert.equal(h.sent.length,1);
 }
});

test('a failed background test does not prevent real event processing or the next baseline',async()=>{
 const h=harness();h.setFeed(snapshot([match('in')],[],-60000));await run(h);const p=alerts.defaultAlertPreferences();p.favorites=[{id:'1',name:'One'}];p.myTeams.enabled=true;p.myTeams.final=true;const cap=await subscribe(h,p);
 await h.testDelivery.POST(request({id:cap.id,token:cap.token,mode:'background'}));const jobs=h.hashes.get('fd:v05:background-tests');const job=JSON.parse(jobs.get(cap.id));job.dueAt=Date.now()-1;jobs.set(cap.id,JSON.stringify(job));
 h.setSendError(new Error('ambiguous timeout'));h.setFeed(snapshot([match('post')],[],10));const response=await run(h);assert.equal(response.status,502);assert.equal(h.sent.length,2);assert.equal(h.sent[0].payload.test,true);assert.equal(h.sent[1].payload.id,'game:123:final');assert.equal(JSON.parse(h.values.get('fd:v05:baseline')).games[0].status,'post');
});

test('real event receipts verify only selected types; private verification exposes no endpoint or capability',async()=>{
 const h=harness();h.setFeed(snapshot([match('in')],[],-60000));await run(h);const p=alerts.defaultAlertPreferences();p.favorites=[{id:'1',name:'One'}];p.myTeams.enabled=true;p.myTeams.final=true;await subscribe(h,p);
 h.setFeed(snapshot([match('post')],[],10));await run(h);assert.deepEqual(h.sent[0].payload.types,['final']);
 assert.equal((await h.verification.GET(new Request('https://fourth-down-cfp.vercel.app/api/alerts/verification'))).status,401);
 const privateRequest=new Request('https://fourth-down-cfp.vercel.app/api/alerts/verification',{headers:{authorization:'Bearer test-secret'}});
 assert.deepEqual((await(await h.verification.GET(privateRequest)).json()).verifiedEventTypes,{});
 await h.receipt.POST(request({receipt:h.sent[0].payload.receipt}));const proof=await(await h.verification.GET(privateRequest)).json();assert.equal(proof.enabledDeviceCounts.final,1);assert.equal(proof.enabledDeviceCounts.kickoff,0);assert.equal(proof.verifiedEventTypes.final.eventId,'game:123:final');assert.equal(proof.verifiedEventTypes.upset,undefined);assert.equal(JSON.stringify(proof).includes(endpoint.endpoint),false);
});

// All following scenarios below use isolated fake feeds/storage/push transport.
test('temporary game + one-game team + favorite + upset overlap delivers a single final before expiry',async()=>{
 const h=harness(),now=Date.now();const game={...match('in'),id:'123'};const before=snapshot([game],[],-60000);h.setFeed(before);await run(h);
 const p=alerts.defaultAlertPreferences();p.favorites=[{id:'1',name:'One'}];p.myTeams={enabled:true,kickoff:true,final:true};p.breaking.enabled=true;p.breaking.upsets=true;
 p.following={enabled:true,items:[{kind:'game',id:'123',name:'One at Two',duration:'game',gameId:'123',createdAt:now-1000,expiresAt:now+86400000},{kind:'team',id:'1',name:'One',duration:'game',gameId:'123',createdAt:now-1000,expiresAt:now+86400000}]};
 const cap=await subscribe(h,p);h.setFeed(snapshot([{...match('post'),id:'123'}],[],10));assert.equal((await run(h)).status,200);
 assert.equal(h.sent.length,1);assert.equal(h.sent[0].payload.id,'game:123:final');
 const saved=await h.store.loadSubscription(cap.id);assert.equal(saved.preferences.following.items.length,0);assert.equal(saved.preferences.favorites.length,1);assert.equal(saved.preferences.breaking.upsets,true);
 h.values.set('fd:v05:baseline',JSON.stringify(before));await run(h);assert.equal(h.sent.length,1);
});
test('temporary-only subscription routes kickoff and final, expires one game, never requests favorites',async()=>{
 const h=harness(),now=Date.now();h.setFeed(snapshot([{...match(),id:'123'}],[],-60000));await run(h);
 const p=alerts.defaultAlertPreferences();p.following={enabled:true,items:[{kind:'team',id:'1',name:'One',duration:'game',gameId:'123',createdAt:now-3600000,expiresAt:now+86400000}]};const cap=await subscribe(h,p);
 assert.equal(alerts.hasAlerts(p),true);h.setFeed(snapshot([{...match('in'),id:'123'}],[],5));await run(h);assert.equal(h.sent.length,1);assert.deepEqual(h.sent[0].payload.types,['kickoff']);
 h.setFeed(snapshot([{...match('post'),id:'123'}],[],20));await run(h);assert.equal(h.sent.length,2);assert.deepEqual(h.sent[1].payload.types,['final']);
 assert.equal((await h.store.loadSubscription(cap.id)).preferences.following.items.length,0);
});
test('24-hour and 7-day team follows survive a final; expired or disabled follows never send',async()=>{
 for(const duration of ['24h','7d']){
  const h=harness(),now=Date.now();h.setFeed(snapshot([match('in')],[],-60000));await run(h);
  for(const [suffix,enabled,expiresAt] of [['on',true,now+(duration==='24h'?86400000:7*86400000)-1000],['off',false,now+10000],['expired',true,now-1]]){
   const p=alerts.defaultAlertPreferences();p.following={enabled,items:[{kind:'team',id:'1',name:'One',duration,createdAt:now-1000,expiresAt}]};await subscribe(h,p,suffix);
  }
  h.setFeed(snapshot([match('post')],[],10));await run(h);assert.equal(h.sent.length,1);assert.ok(h.sent[0].s.endpoint.endsWith('on'));
  const saved=[...h.hashes.get(h.store.SUBS).values()].map(JSON.parse).find(x=>x.subscription.endpoint.endsWith('on'));assert.equal(saved.preferences.following.items.length,1);
 }
});
test('following opt-in and mutation preserve favorite and poll activation times',()=>{
 const h=harness(),p=alerts.defaultAlertPreferences();p.favorites=[{id:'1',name:'One'}];p.myTeams={enabled:true,kickoff:true,final:true};p.breaking.enabled=true;p.breaking.ap=true;
 const old={preferences:structuredClone(p),typeSince:h.store.activationTimes(null,p,1000)};
 p.following={enabled:true,items:[{kind:'team',id:'2',name:'Two',duration:'24h',createdAt:1500,expiresAt:86401500}]};
 const times=h.store.activationTimes(old,p,2000);assert.equal(times.kickoff,1000);assert.equal(times.final,1000);assert.equal(times.ap,1000);
});

test('production audit retains original follow time, provider selection and completed-follow removal',async()=>{
 const h=harness(),now=Date.now();h.setFeed(snapshot([{...match('in'),id:'123'}],[],-60000));await run(h);
 const p=alerts.defaultAlertPreferences();p.following={enabled:true,items:[{kind:'game',id:'123',name:'One at Two',duration:'game',gameId:'123',createdAt:now-900000,expiresAt:now+86400000}]};const cap=await subscribe(h,p);
 h.setFeed(snapshot([{...match('post'),id:'123'}],[],10));await run(h);
 const audit=h.lists.get('fd:v06:audit:'+cap.id).map(JSON.parse);assert.ok(audit.find(x=>x.kind==='settings-saved'&&x.following.items[0].createdAt===now-900000));assert.ok(audit.find(x=>x.kind==='provider-accepted'&&x.eventId==='game:123:final'));const end=audit.find(x=>x.kind==='follows-ended');assert.equal(end.previousFollowing.items[0].createdAt,now-900000);assert.equal(end.following.items.length,0);
 const proof={receipt:h.sent[0].payload.receipt,workerVersion:'0.6.1',platform:'ios',openClients:0};assert.equal((await h.receipt.POST(request(proof))).status,200);const display=h.lists.get('fd:v06:audit:'+cap.id).map(JSON.parse).find(x=>x.kind==='browser-displayed');assert.equal(display.platform,'ios');assert.equal(display.openClients,0);assert.equal(display.deviceAlias,cap.id.slice(0,12));
});

test('an audit outage does not mute a final and cannot erase its original follow timestamp',async()=>{
 const h=harness(),now=Date.now();h.setFeed(snapshot([{...match('in'),id:'123'}],[],-60000));await run(h);const p=alerts.defaultAlertPreferences();p.following={enabled:true,items:[{kind:'game',id:'123',name:'One at Two',duration:'game',gameId:'123',createdAt:now-900000,expiresAt:now+86400000}]};const cap=await subscribe(h,p);
 h.setAuditError(true);h.setFeed(snapshot([{...match('post'),id:'123'}],[],10));assert.equal((await run(h)).status,200);assert.equal(h.sent.length,1);assert.equal((await h.store.loadSubscription(cap.id)).preferences.following.items[0].createdAt,now-900000);
 h.setAuditError(false);h.setFeed(snapshot([{...match('post'),id:'123'}],[],20));await run(h);assert.equal(h.sent.length,1);assert.equal((await h.store.loadSubscription(cap.id)).preferences.following.items.length,0);assert.ok(h.lists.get('fd:v06:audit:'+cap.id).map(JSON.parse).find(x=>x.kind==='follow-cleanup-snapshot'));
});

test('kickoff observations retain four-minute states and hours-old follow eligibility, plus provider result',async()=>{
 const h=harness(),now=Date.now(),g={...match(),id:'401869845'};
 const before=snapshot([g],[],-240000);h.setFeed(before);await run(h);
 const p=alerts.defaultAlertPreferences();p.following={enabled:true,items:[{kind:'game',id:g.id,gameId:g.id,name:g.name,duration:'game',createdAt:now-3*3600000,expiresAt:now+86400000}]};
 const cap=await subscribe(h,p);h.setFeed(snapshot([{...g,status:'in',providerStatus:'STATUS_IN_PROGRESS',period:1,clock:899.95}],[],10));await run(h);
 assert.equal(h.sent.length,1);assert.equal(h.sent[0].payload.id,`game:${g.id}:kickoff`);
 const trace=JSON.parse(h.lists.get(`fd:v06:kickoff:${cap.id}:${g.id}`)[0]);
 assert.equal(trace.decision,'kickoff-detected');assert.equal(trace.previous.status,'pre');assert.equal(trace.current.providerStatus,'STATUS_IN_PROGRESS');assert.equal(trace.matchingFollows[0].createdAt,now-3*3600000);assert.deepEqual(trace.eligibility.types,['kickoff']);assert.ok(trace.runId);
 const accepted=h.lists.get(`fd:v06:audit:${cap.id}`).map(JSON.parse).find(e=>e.kind==='provider-accepted');assert.equal(accepted.runId,trace.runId);
 assert.equal(JSON.parse(h.values.get('fd:v05:last-check')).diagnosticsHealthy,true);
});
test('missed poll, omitted game and disabled following explain missing kickoff without issuing a catch-up',async()=>{
 for(const mode of ['missed-poll','missing-game','following-off','activation-after-observation']){
  const h=harness(),now=Date.now(),g={...match(),id:'401869845'};h.setFeed(snapshot([g],[],-1000));await run(h);
  const p=alerts.defaultAlertPreferences();p.following={enabled:mode!=='following-off',items:[{kind:'game',id:g.id,gameId:g.id,name:g.name,duration:'game',createdAt:now-3*3600000,expiresAt:now+86400000}]};const cap=await subscribe(h,p);
  if(mode==='missed-poll')h.values.set('fd:v05:baseline',JSON.stringify(snapshot([g],[],-480000)));
  if(mode==='missing-game')h.values.set('fd:v05:baseline',JSON.stringify(snapshot([],[],-240000)));
  if(mode==='activation-after-observation'){const record=JSON.parse(h.hashes.get(h.store.SUBS).get(cap.id));record.typeSince.kickoff=now+60000;record.kickoffAccess.followingEnabledAt=now+60000;h.hashes.get(h.store.SUBS).set(cap.id,JSON.stringify(record));}
  h.setFeed(snapshot([{...g,status:'in',providerStatus:'STATUS_IN_PROGRESS',period:1,clock:899.95}],[],10));await run(h);assert.equal(h.sent.length,['missed-poll','missing-game'].includes(mode)?1:0,mode);
  const trace=JSON.parse(h.lists.get(`fd:v06:kickoff:${cap.id}:${g.id}`)[0]);
  if(mode==='missed-poll')assert.equal(trace.decision,'baseline-gap-over-five-minutes');
  if(mode==='missing-game')assert.equal(trace.decision,'game-missing-from-baseline');
  if(mode==='following-off'){assert.equal(trace.followingEnabled,false);assert.deepEqual(trace.eligibility.types,[]);}
  if(mode==='activation-after-observation')assert.equal(h.lists.get(`fd:v06:audit:${cap.id}`).map(JSON.parse).find(e=>e.kind==='event-filtered').eligibility.decisions[0].activationPassed,false);
  assert.equal(h.values.has(`fd:v05:sent:${cap.id}:game:${g.id}:kickoff`),['missed-poll','missing-game'].includes(mode));
 }
});
test('diagnostic histories are bounded and never persist endpoint, keys or token hashes',async()=>{
 const h=harness();h.lists.set('fd:v06:kickoff:device:123',Array(2005).fill('{}'));await h.store.appendKickoffAudit('device','123',{kind:'fixture'});assert.equal(h.lists.get('fd:v06:kickoff:device:123').length,200);
 h.lists.set('fd:v06:scheduler',Array(24005).fill('{}'));await h.store.appendSchedulerAudit({kind:'fixture'});assert.equal(h.lists.get('fd:v06:scheduler').length,512);
 const g={...match(),id:'123'};h.setFeed(snapshot([g],[],-60000));await run(h);const p=alerts.defaultAlertPreferences();p.favorites=[{id:'1',name:'One'}];p.myTeams={enabled:true,kickoff:true,final:true};const cap=await subscribe(h,p);h.setFeed(snapshot([{...g,status:'in',providerStatus:'STATUS_IN_PROGRESS',period:1,clock:899.95}],[],10));await run(h);
 const history=JSON.stringify([...h.lists]);for(const secret of [endpoint.endpoint,endpoint.keys.auth,endpoint.keys.p256dh,cap.token])assert.equal(history.includes(secret),false);
});
test('feed outage and audit outage record failure stage or expose diagnostic health without suppressing eligible push',async()=>{
 const h=harness();await run(h);const baseline=h.values.get('fd:v05:baseline');h.setFeedError(true);assert.equal((await run(h)).status,503);assert.equal(h.values.get('fd:v05:baseline'),baseline);
 const failure=h.lists.get('fd:v06:scheduler').map(JSON.parse).find(e=>e.kind==='run-failed');assert.equal(failure.stage,'fetch-feed');
 h.setFeedError(false);const g={...match(),id:'123'};h.setFeed(snapshot([g],[],-60000));await run(h);const p=alerts.defaultAlertPreferences();p.favorites=[{id:'1',name:'One'}];p.myTeams={enabled:true,kickoff:true,final:true};await subscribe(h,p);
 h.setAuditError(true);h.setFeed(snapshot([{...g,status:'in',providerStatus:'STATUS_IN_PROGRESS',period:1,clock:899.95}],[],10));assert.equal((await run(h)).status,200);assert.equal(h.sent.length,1);assert.equal(JSON.parse(h.values.get('fd:v05:last-check')).diagnosticsHealthy,false);
});
test('scheduler captures kickoff transition even when the device follow never synchronized',async()=>{
 const h=harness(),g={...match(),id:'401869845'};h.setFeed(snapshot([g],[],-240000));await run(h);h.setFeed(snapshot([{...g,status:'in',providerStatus:'STATUS_IN_PROGRESS',period:1,clock:899.95}],[],10));await run(h);
 assert.equal(h.sent.length,0);const history=h.lists.get('fd:v06:scheduler').map(JSON.parse);const trace=history.find(e=>e.kind==='feed-observed'&&e.games.some(g=>g.decision==='kickoff-detected'));
 assert.equal(trace.games[0].gameId,g.id);assert.equal(trace.games[0].previous.status,'pre');assert.equal(trace.games[0].current.status,'in');assert.equal(trace.feedGate,'ready');
});
test('recovered kickoff deduplicates across fresh polling snapshots and excludes a newly saved backdated follow',async()=>{
 const h=harness(),now=Date.now(),g={...match(),id:'123',date:new Date(now-240000).toISOString()};h.setFeed(snapshot([g],[],-480000));await run(h);
 const p=alerts.defaultAlertPreferences();p.following={enabled:true,items:[{kind:'game',id:'123',gameId:'123',name:'One',duration:'game',createdAt:now-3600000,expiresAt:now+86400000}]};await subscribe(h,p,'existing');await subscribe(h,p,'late',false);
 const live={...g,status:'in',providerStatus:'STATUS_IN_PROGRESS',period:1,clock:840};h.setFeed(snapshot([live],[],10));await run(h);assert.equal(h.sent.length,1);assert.ok(h.sent[0].s.endpoint.endsWith('existing'));
 h.setFeed(snapshot([live],[],100));await run(h);assert.equal(h.sent.length,1);assert.equal(Number(h.values.get('fd:v05:duplicates-suppressed')),1);
});
test('recovered kickoff at clock 900 needs fresh primary trace and shares one claim with the later advanced-clock poll',async()=>{
 const freshTrace=()=>({policy:'no-store',requestStartedAt:new Date(Date.now()-500).toISOString(),responseReceivedAt:new Date(Date.now()-100).toISOString(),bodyParsedAt:new Date(Date.now()-100).toISOString(),status:200,ageSeconds:0,ok:true});
 const withTrace=(feed,trace)=>({...feed,sourceFetch:{scoreboard:trace,rankings:trace},scoreboardAvailable:true});
 const h=harness(),now=Date.now(),g={...match(),id:'123',date:new Date(now-240000).toISOString()};h.setFeed(snapshot([g],[],-480000));await run(h);
 const p=alerts.defaultAlertPreferences();p.following={enabled:true,items:[{kind:'game',id:'123',gameId:'123',name:'One',duration:'game',createdAt:now-3600000,expiresAt:now+86400000}]};await subscribe(h,p,'existing');
 const live=(clock)=>({...g,status:'in',providerStatus:'STATUS_IN_PROGRESS',period:1,clock});
 // Stale or unsuccessful evidence and a missing trace leave the kickoff unclaimed.
 for(const trace of [undefined,{...freshTrace(),bodyParsedAt:new Date(Date.now()-120000).toISOString()},{...freshTrace(),ok:false},{...freshTrace(),status:304},{...freshTrace(),ageSeconds:31}]){
  h.setFeed(trace?withTrace(snapshot([live(900)],[],-100),trace):snapshot([live(900)],[],-100));await run(h);assert.equal(h.sent.length,0,JSON.stringify(trace));
 }
 h.setFeed(withTrace(snapshot([live(900)],[],10),freshTrace()));await run(h);assert.equal(h.sent.length,1);assert.ok(h.sent[0].s.endpoint.endsWith('existing'));assert.deepEqual(h.sent[0].payload.types,['kickoff']);
 // The same event identity is suppressed on the next normal-clock poll and on a repeated missing-clock poll.
 h.setFeed(withTrace(snapshot([live(840)],[],100),freshTrace()));await run(h);assert.equal(h.sent.length,1);assert.equal(Number(h.values.get('fd:v05:duplicates-suppressed')),1);
 h.setFeed(withTrace(snapshot([live(undefined)],[],200),freshTrace()));await run(h);assert.equal(h.sent.length,1);assert.equal(Number(h.values.get('fd:v05:duplicates-suppressed')),2);
});
test('optional live alerts enforce scope opt-in, coalesce tactical types and cap rolling device volume without muting finals',async()=>{
 const h=harness(),now=Date.now(),games=Array.from({length:7},(_,i)=>({...match(),id:String(100+i),date:new Date(now-7200000).toISOString(),status:'pre',providerStatus:'STATUS_SCHEDULED',period:0,clock:0}));h.setFeed(snapshot(games,[],-1000));await run(h);
 const p=alerts.defaultAlertPreferences();p.following={enabled:true,items:[{kind:'team',id:'1',name:'One',duration:'24h',createdAt:now-1000,expiresAt:now+86400000-1000}]};p.gameAlerts.following.close=true;const cap=await subscribe(h,p);
 const live=games.map(g=>({...g,status:'in',providerStatus:'STATUS_IN_PROGRESS',period:4,clock:300}));h.setFeed(snapshot(live,[],10));await run(h);assert.equal(h.sent.length,6);assert.ok(h.sent.every(s=>s.payload.types.includes('close')));
 h.setFeed(snapshot(live,[],50));await run(h);assert.equal(h.sent.length,6);assert.ok(h.lists.get(`fd:v06:audit:${cap.id}`).map(JSON.parse).some(e=>e.kind==='rate-limited'));
 const final={...live[0],status:'post',providerStatus:'STATUS_FINAL',completed:true,clock:0,teams:[{...live[0].teams[0],winner:true},live[0].teams[1]]};h.setFeed(snapshot([final,...live.slice(1)],[],100));await run(h);assert.equal(h.sent.length,7);assert.ok(h.sent.at(-1).payload.types.includes('final'));
});
test('consecutive scoring changes each deliver once, repeated polls stay silent',async()=>{
 const h=harness(),now=Date.now(),g={...match('in'),date:new Date(now-7200000).toISOString(),period:4,clock:330,teams:[{id:'1',name:'One',score:'24'},{id:'2',name:'Two',score:'31'}]};h.setFeed(snapshot([g],[],-1000));await run(h);
 const p=alerts.defaultAlertPreferences();p.following={enabled:true,items:[{kind:'game',id:'123',gameId:'123',name:'One',duration:'game',createdAt:now-3600000,expiresAt:now+86400000}]};p.gameAlerts.following.scoring=true;const cap=await subscribe(h,p);
 const score={...g,clock:290,teams:[{...g.teams[0],score:'38'},g.teams[1]]};h.setFeed(snapshot([score],[],10));await run(h);assert.equal(h.sent.length,1);assert.deepEqual(h.sent[0].payload.types,['scoring']);
 h.setFeed(snapshot([{...score,clock:280,teams:[{...score.teams[0],score:'45'},score.teams[1]]}],[],50));await run(h);assert.equal(h.sent.length,2);assert.notEqual(h.sent[0].payload.id,h.sent[1].payload.id);
 h.setFeed(snapshot([{...score,clock:270,teams:[{...score.teams[0],score:'52'},score.teams[1]]}],[],100));await run(h);assert.equal(h.sent.length,3);await run(h);assert.equal(h.sent.length,3);
});
test('AP tactical overlap and Confirmed Upset use single identities and receipts report only opted-in types',async()=>{
 const h=harness(),now=Date.now(),g={...match(),date:new Date(now-7200000).toISOString()};const poll={id:'ap',name:'AP Top 25',status:'available',season:2026,week:9,date:new Date(now-86400000).toISOString(),teams:Array.from({length:25},(_,i)=>({teamId:String(i+2),rank:i+1,name:`Team ${i+1}`}))};h.setFeed(snapshot([g],[poll],-1000));await run(h);
 const p=alerts.defaultAlertPreferences();p.following={enabled:true,items:[{kind:'game',id:'123',gameId:'123',name:'One',duration:'game',createdAt:now-3600000,expiresAt:now+86400000}]};p.gameAlerts.following.final=false;p.gameAlerts.following.close=true;p.gameAlerts.following.upsetWatch=true;p.gameAlerts.following.confirmedUpset=true;await subscribe(h,p);
 const live={...g,status:'in',providerStatus:'STATUS_IN_PROGRESS',period:4,clock:300};h.setFeed(snapshot([live],[poll],10));await run(h);assert.equal(h.sent.length,1);assert.deepEqual(h.sent[0].payload.types,['close','upsetWatch']);
 h.setFeed(snapshot([live],[poll],50));await run(h);assert.equal(h.sent.length,1);
 const final={...live,status:'post',providerStatus:'STATUS_FINAL',completed:true,clock:0,teams:[{...live.teams[0],score:'34',winner:true},{...live.teams[1],score:'31',winner:false}]};h.setFeed(snapshot([final],[poll],100));await run(h);assert.equal(h.sent.length,2);assert.equal(h.sent[1].payload.id,'game:123:final');assert.deepEqual(h.sent[1].payload.types,['confirmedUpset']);
 assert.equal((await h.receipt.POST(request({receipt:h.sent[1].payload.receipt,workerVersion:'0.7.0',platform:'ios',openClients:0}))).status,200);assert.ok(h.hashes.get('fd:v05:verified-types').has('confirmedUpset'));assert.equal(h.hashes.get('fd:v05:verified-types').has('final'),false);
});
test('kickoff cannot suppress an opted-in score in the same check',async()=>{
 const h=harness(),now=Date.now(),g={...match(),teams:[{id:'1',name:'One',score:'0'},{id:'2',name:'Two',score:'0'}]};h.setFeed(snapshot([g],[],-1000));await run(h);
 const p=alerts.defaultAlertPreferences();p.following={enabled:true,items:[{kind:'game',id:'123',gameId:'123',name:'One',duration:'game',createdAt:now-3600000,expiresAt:now+86400000}]};p.gameAlerts.following.scoring=true;await subscribe(h,p);
 h.setFeed(snapshot([{...g,status:'in',providerStatus:'STATUS_IN_PROGRESS',period:1,clock:899.95,teams:[{...g.teams[0],score:'7'},g.teams[1]]}],[],10));await run(h);assert.equal(h.sent.length,2);assert.deepEqual(h.sent.map(s=>s.payload.types),[['kickoff'],['scoring']]);
});

test('following-only atomic patch preserves permanent favorites, rankings, endpoint and activation times',async()=>{
 const h=harness();await run(h);const p=alerts.defaultAlertPreferences();p.favorites=[{id:'9',name:'Permanent'}];p.myTeams={enabled:true,kickoff:true,final:true};p.breaking={...p.breaking,enabled:true,ap:true};const cap=await subscribe(h,p);const before=JSON.parse(JSON.stringify(await h.store.loadSubscription(cap.id)));
 const following={enabled:true,items:[{kind:'game',id:'123',name:'Test',duration:'game',gameId:'123',createdAt:Date.now()-1000,expiresAt:Date.now()+86400000-1000,alerts:{kickoff:false,final:true,halftime:true,close:false,scoring:false,upsetWatch:false,confirmedUpset:false}}]};
 const result=await h.subscription.POST(request({action:'following',...cap,following,preferences:{favorites:[],breaking:{enabled:false}}}));assert.equal(result.status,200);const saved=JSON.parse(JSON.stringify(await h.store.loadSubscription(cap.id)));assert.deepEqual(JSON.parse(JSON.stringify(saved.preferences.following)),following);assert.deepEqual(saved.preferences.favorites,p.favorites);assert.deepEqual(saved.preferences.myTeams,p.myTeams);assert.deepEqual(saved.preferences.breaking,p.breaking);assert.deepEqual(saved.subscription,before.subscription);assert.equal(saved.typeSince.ap,before.typeSince.ap);
});
test('following patch rejects invalid capability and cannot silently report a rejected save as confirmed',async()=>{
 const h=harness();await run(h);const cap=await subscribe(h,alerts.defaultAlertPreferences());const before=await h.store.loadSubscription(cap.id);const result=await h.subscription.POST(request({action:'following',...cap,token:'a'.repeat(64),following:{enabled:true,items:[]}}));assert.equal(result.status,403);assert.deepEqual(await h.store.loadSubscription(cap.id),before);
});
test('concurrent settings changes reject the following patch instead of overwriting another save',async()=>{
 const h=harness();await run(h);const cap=await subscribe(h,alerts.defaultAlertPreferences());const original=h.store.redis;
 h.store.redis=async(...args)=>{if(args[0]==='EVAL'){const record=await h.store.loadSubscription(cap.id);record.preferences.breaking.ap=true;h.hashes.get(h.store.SUBS).set(cap.id,JSON.stringify(record));}return original(...args);};
 const result=await h.subscription.POST(request({action:'following',...cap,following:{enabled:true,items:[]}}));assert.equal(result.status,409);const saved=await h.store.loadSubscription(cap.id);assert.equal(saved.preferences.breaking.ap,true);assert.equal(saved.preferences.following.enabled,false);
});

const pulsePoll=(now=Date.now())=>({id:'ap',name:'AP Top 25',status:'available',season:2026,date:new Date(now-86400000).toISOString(),week:9,teams:Array.from({length:25},(_,i)=>({teamId:String(i+1),name:`Team ${i+1}`,rank:i+1}))});
function nationalPreferences(){const p=alerts.defaultAlertPreferences();p.pulse.enabled=true;p.pulse.preset='allIn';p.pulse.categories.pulseInteresting=true;return p;}
test('national discovery uses the existing delivery stream once, adds nothing to follows and retains private history',async()=>{
 const h=harness(),now=Date.now(),poll=pulsePoll(now),g={...match(),date:new Date(now-3600000).toISOString()};h.setFeed(snapshot([g],[poll],-1000));await run(h);const p=nationalPreferences(),cap=await subscribe(h,p);const live={...g,status:'in',providerStatus:'STATUS_IN_PROGRESS',period:1,clock:800};h.setFeed(snapshot([live],[poll],10));await run(h);assert.equal(h.sent.length,1);assert.deepEqual(h.sent[0].payload.types,['pulseInteresting']);assert.match(h.sent[0].payload.url,/\/game\/123\?follow=1/);assert.ok(h.sent[0].payload.expiresAt<=Date.now()+120000);assert.equal((await h.store.loadSubscription(cap.id)).preferences.following.items.length,0);
 h.setFeed(snapshot([{...live,clock:700}],[poll],50));await run(h);assert.equal(h.sent.length,1);const inbox=await(await h.inbox.POST(request({...cap,action:'list'}))).json();assert.equal(inbox.entries.length,1);assert.equal(inbox.entries[0].id,h.sent[0].payload.id);assert.equal(JSON.stringify(inbox).includes(endpoint.endpoint),false);assert.equal(JSON.stringify(inbox).includes(cap.token),false);
});
test('national and existing tactical notifications coalesce without changing the followed-game payload',async()=>{
 const h=harness(),now=Date.now(),poll=pulsePoll(now),g={...match(),date:new Date(now-7200000).toISOString()};h.setFeed(snapshot([g],[poll],-1000));await run(h);
 const national=nationalPreferences();national.pulse.categories.pulseInteresting=false;national.pulse.categories.pulseClose=true;const cap=await subscribe(h,national,'national');
 const followed=structuredClone(national);followed.following={enabled:true,items:[{kind:'game',id:'123',name:'Game',duration:'game',gameId:'123',createdAt:now-3600000,expiresAt:now+86400000}]};followed.gameAlerts.following.close=true;await subscribe(h,followed,'followed');
 h.setFeed(snapshot([{...g,status:'in',providerStatus:'STATUS_IN_PROGRESS',period:4,clock:240}],[poll],10));await run(h);assert.equal(h.sent.length,2);const a=h.sent.find(x=>x.s.endpoint.endsWith('national')).payload,b=h.sent.find(x=>x.s.endpoint.endsWith('followed')).payload;assert.deepEqual(a.types,['pulseClose']);assert.match(a.url,/follow=1/);assert.deepEqual(b.types,['close']);assert.equal(b.url,'/game/123');assert.equal(b.body.includes('Tap to'),false);assert.equal(a.id,b.id);
 assert.ok(h.values.has(`fd:v08:pulse-budget:${cap.id}`));
});
test('late-created follows still suppress national invitations and cannot receive retroactive kickoff',async()=>{
 const h=harness(),now=Date.now(),poll=pulsePoll(now),g={...match(),date:new Date(now-3600000).toISOString()};h.setFeed(snapshot([g],[poll],-1000));await run(h);const p=nationalPreferences();p.following={enabled:false,items:[{kind:'game',id:'123',gameId:'123',name:'Game',duration:'game',createdAt:now+1,expiresAt:now+86400000}]};await subscribe(h,p);h.setFeed(snapshot([{...g,status:'in',providerStatus:'STATUS_IN_PROGRESS',period:1,clock:800}],[poll],10));await run(h);assert.equal(h.sent.length,0);
});
test('national budget does not mute an independently opted-in favorite and existing subscribers stay opted out',async()=>{
 const h=harness(),now=Date.now(),poll=pulsePoll(now),g={...match(),date:new Date(now-7200000).toISOString()};h.setFeed(snapshot([g],[poll],-1000));await run(h);
 const p=nationalPreferences();p.pulse.categories.pulseClose=true;p.favorites=[{id:'1',name:'Favorite'}];p.myTeams.enabled=true;p.gameAlerts.favorites.close=true;const cap=await subscribe(h,p);h.values.set(`fd:v08:pulse-budget:${cap.id}`,JSON.stringify(Array.from({length:12},()=>({at:Date.now(),types:['pulseClose']}))));await subscribe(h,alerts.defaultAlertPreferences(),'legacy');
 h.setFeed(snapshot([{...g,status:'in',providerStatus:'STATUS_IN_PROGRESS',period:4,clock:240}],[poll],10));await run(h);assert.equal(h.sent.length,1);assert.deepEqual(h.sent[0].payload.types,['close']);
});
test('national confirmed major upset requires verified final and frozen AP ranking and merges overlapping legacy upset',async()=>{
 const h=harness(),now=Date.now(),poll=pulsePoll(now);poll.teams=Array.from({length:25},(_,i)=>({teamId:String(i+2),rank:i+1,name:`Team ${i+2}`}));const g={...match(),date:new Date(now-7200000).toISOString()};h.setFeed(snapshot([g],[poll],-1000));await run(h);const p=alerts.defaultAlertPreferences();p.pulse.enabled=true;p.pulse.categories.pulseFinal=true;p.breaking.enabled=true;p.breaking.upsets=true;await subscribe(h,p);h.setFeed(snapshot([{...g,status:'in',providerStatus:'STATUS_IN_PROGRESS',period:4,clock:120}],[poll],10));await run(h);assert.equal(h.sent.length,0);const final={...g,status:'post',providerStatus:'STATUS_FINAL',completed:true,period:4,clock:0,teams:[{...g.teams[0],score:'34',winner:true},{...g.teams[1],score:'31',winner:false}]};h.setFeed(snapshot([final],[poll],50));await run(h);assert.equal(h.sent.length,1);assert.ok(h.sent[0].payload.types.includes('pulseFinal'));assert.ok(h.sent[0].payload.types.includes('upset'));assert.equal(h.sent[0].payload.id,'game:123:final');
});
test('notification history capability isolates devices; dismiss and clear do not reset push claims',async()=>{
 const h=harness();await run(h);const p=alerts.defaultAlertPreferences();p.breaking.enabled=true;p.breaking.ap=true;const a=await subscribe(h,p,'a'),b=await subscribe(h,p,'b');const entry={id:'poll:ap:2026:9',title:'AP published',body:'Actual edition',url:'/?ranking=ap#rankings-heading',types:['ap'],generatedAt:Date.now(),recordedAt:Date.now(),delivery:'generated-display-unverified'};h.lists.set(`fd:v08:inbox:${a.id}`,[JSON.stringify(entry)]);h.values.set(`fd:v05:sent:${a.id}:${entry.id}`,'claimed');
 assert.equal((await h.inbox.POST(request({id:a.id,token:b.token,action:'list'}))).status,403);assert.equal((await(await h.inbox.POST(request({...b,action:'list'}))).json()).entries.length,0);assert.equal((await(await h.inbox.POST(request({...a,action:'list'}))).json()).entries.length,1);assert.equal((await h.inbox.POST(request({...a,action:'dismiss',eventId:entry.id}))).status,200);assert.equal(h.lists.get(`fd:v08:inbox:${a.id}`).length,0);h.lists.set(`fd:v08:inbox:${a.id}`,[JSON.stringify(entry)]);await h.inbox.POST(request({...a,action:'clear'}));assert.ok(h.values.has(`fd:v05:sent:${a.id}:${entry.id}`));assert.equal(h.lists.has(`fd:v08:inbox:${a.id}`),false);
});
test('history rejects cross-origin access and untrusted links without revealing capabilities',async()=>{
 const h=harness();await run(h);const a=await subscribe(h,alerts.defaultAlertPreferences());assert.equal((await h.inbox.POST(request({...a,action:'list'},'https://evil.test'))).status,403);h.lists.set(`fd:v08:inbox:${a.id}`,[JSON.stringify({id:'evil',title:'Evil',body:'Bad',url:'https://evil.test/',types:[],generatedAt:Date.now(),recordedAt:Date.now()})]);const data=await(await h.inbox.POST(request({...a,action:'list'}))).json();assert.equal(data.entries.length,0);
});
test('outlook snapshots require two checks and hold same-edition corrections without sending model alerts',async()=>{
 const h=harness(),now=Date.now(),poll=pulsePoll(now);h.setFeed(snapshot([],[poll],-1000));await run(h);assert.equal(h.values.has('fd:v08:outlook'),false);h.setFeed(snapshot([],[poll],10));await run(h);assert.ok(h.values.has('fd:v08:outlook'));const stable=JSON.parse(h.values.get('fd:v08:outlook'));assert.equal(stable.snapshot.predictive,false);assert.equal(stable.comparison.notificationsSupported,false);[poll.teams[0].rank,poll.teams[1].rank]=[2,1];h.setFeed(snapshot([],[poll],50));await run(h);h.setFeed(snapshot([],[poll],100));await run(h);assert.deepEqual(JSON.parse(h.values.get('fd:v08:outlook')).snapshot.teams,stable.snapshot.teams);assert.equal(h.sent.length,0);
});
test('explicit v0.8.1 Balanced save persists all three game choices and independent rankings without replacing the endpoint',async()=>{
 const h=harness();await run(h);const p=alerts.defaultAlertPreferences();p.pulse.enabled=true;p.pulse.categories.pulseFinal=true;p.pulse.categories.pulseClose=true;p.pulse.rankings={ap:true,coaches:false,cfp:true};p.favorites=[{id:'9',name:'Permanent'}];p.myTeams={enabled:true,kickoff:true,final:true};const cap=await subscribe(h,p);const before=JSON.parse(JSON.stringify(await h.store.loadSubscription(cap.id)));const next={...p,pulse:pulsePreset('balanced',p.pulse)};
 const response=await h.subscription.POST(request({action:'update',...cap,preferences:next}));assert.equal(response.status,200);const saved=JSON.parse(JSON.stringify(await h.store.loadSubscription(cap.id)));assert.equal(saved.preferences.pulse.categories.pulseUpset,true);assert.equal(saved.preferences.pulse.categories.pulseFinal,true);assert.equal(saved.preferences.pulse.categories.pulseClose,true);assert.equal(saved.preferences.pulse.categories.pulseInteresting,false);assert.equal(saved.preferences.pulse.gameSelectionMade,true);assert.deepEqual(saved.preferences.pulse.rankings,p.pulse.rankings);assert.deepEqual(saved.preferences.favorites,p.favorites);assert.deepEqual(saved.subscription,before.subscription);assert.equal(saved.tokenHash,before.tokenHash);assert.equal(saved.typeSince.kickoff,before.typeSince.kickoff);
});

test('Tennessee permanent-favorite pipeline sends each opted-in game type without temporary subscriptions',async()=>{
 for(const type of ['kickoff','scoring','halftime','close','final']){
  const h=harness(),now=Date.now(),teams=[{id:'2633',name:'Tennessee Volunteers',score:'0'},{id:'2579',name:'South Carolina',score:'0'}];
  const base={id:'401856731',name:'Tennessee at South Carolina',date:new Date(now-(type==='kickoff'?60000:3600000)).toISOString(),status:type==='kickoff'?'pre':'in',providerStatus:type==='kickoff'?'STATUS_SCHEDULED':'STATUS_IN_PROGRESS',completed:false,period:type==='close'?3:2,clock:500,teams};
  h.setFeed(snapshot([base],[],-1000));await run(h);const p=alerts.defaultAlertPreferences();p.favorites=[{id:'2633',name:'Tennessee Volunteers'}];p.myTeams={enabled:true,kickoff:true,final:true};p.gameAlerts.favorites.scoring=true;p.gameAlerts.favorites.halftime=true;p.gameAlerts.favorites.close=true;const cap=await subscribe(h,p);
  const record=await h.store.loadSubscription(cap.id);record.kickoffAccess.favorites['2633']=now-86400000;record.kickoffAccess.favoriteEnabledAt=now-86400000;h.hashes.get(h.store.SUBS).set(cap.id,JSON.stringify(record));
  const live={...base,status:'in',providerStatus:'STATUS_IN_PROGRESS',period:type==='kickoff'?1:type==='close'?4:2,clock:type==='kickoff'?899.95:type==='close'?299:480};
  const next=type==='final'?{...live,status:'post',providerStatus:'STATUS_FINAL',completed:true}:type==='halftime'?{...live,providerStatus:'STATUS_HALFTIME',clock:0}:type==='scoring'?{...live,teams:[{...teams[0],score:'7'},teams[1]]}:live;
  h.commands.length=0;h.setFeed(snapshot([next],[],10));assert.equal((await run(h)).status,200,type);printCommandCount(type,h);assert.equal(h.sent.length,1,type);assert.deepEqual(h.sent[0].payload.types,[type]);assert.equal(h.sent[0].options.urgency,type==='close'?'normal':'high');assert.ok(h.sent[0].options.TTL>0&&h.sent[0].options.TTL<=300);
  const saved=await h.store.loadSubscription(cap.id);assert.equal(saved.preferences.following.enabled,false);assert.equal(saved.preferences.following.items.length,0);
  const attempt=h.lists.get(`fd:v083:game-delivery:${cap.id}:401856731`).map(JSON.parse).find(e=>e.kind==='provider-send-attempt');assert.deepEqual(attempt.favoriteTeamIds,['2633']);assert.equal(attempt.myTeams.enabled,true);
 }
});
test('worker arrival and suppression reports never count as confirmed browser display and preserve legacy one-time receipts',async()=>{
 const h=harness();h.setFeed(snapshot([match('in')],[],-60000));await run(h);const p=alerts.defaultAlertPreferences();p.favorites=[{id:'1',name:'One'}];p.myTeams={enabled:true,kickoff:true,final:true};const cap=await subscribe(h,p);h.setFeed(snapshot([match('post')],[],10));await run(h);const receipt=h.sent[0].payload.receipt;
 assert.equal((await h.receipt.POST(request({receipt,outcome:'arbitrary'}))).status,400);
 assert.equal((await h.receipt.POST(request({receipt,outcome:'received',receivedAt:Date.now(),workerVersion:'0.8.3',platform:'ios',openClients:0}))).status,200);
 assert.ok(h.values.has('fd:v05:receipt:'+h.store.tokenHash(receipt)));assert.equal(h.hashes.get('fd:v05:verified-types')?.has('final')||false,false);
 assert.equal((await h.receipt.POST(request({receipt,outcome:'expired',scope:{favoriteMatch:true,secret:'PRIVATE'},platform:'ios'}))).status,200);assert.equal(h.hashes.get('fd:v05:verified-types')?.has('final')||false,false);
 const log=h.lists.get(`fd:v083:game-delivery:${cap.id}:123`).map(JSON.parse);assert.ok(log.some(e=>e.kind==='worker-received'));assert.ok(log.some(e=>e.kind==='worker-suppressed'&&e.outcome==='expired'));assert.equal(JSON.stringify(log).includes('PRIVATE'),false);
 assert.equal((await h.receipt.POST(request({receipt,outcome:'displayed'}))).status,410);
});
test('game-specific delivery evidence survives unrelated game traffic and stays bounded without capability snapshots',async()=>{
 const h=harness();await h.store.appendDeliveryAudit('device',{kind:'provider-accepted',eventId:'game:123:kickoff',following:{secret:'PRIVATE'},settingsSavedAt:1});
 for(let i=0;i<205;i++)await h.store.appendDeliveryAudit('device',{kind:'event-filtered',eventId:'game:999:score:'+i,favoriteTeamIds:[]});
 assert.equal(h.lists.get('fd:v06:audit:device').length,200);const evidence=h.lists.get('fd:v083:game-delivery:device:123');assert.equal(evidence.length,1);assert.equal(evidence[0].includes('PRIVATE'),false);assert.equal(h.lists.has('fd:v083:game-delivery:device:999'),false);
});

test('fresh-source fetch timing survives through scheduled checks and selected final send evidence',async()=>{
 const h=harness();h.setFeed(snapshot([match('in')],[],-60000));await run(h);const p=alerts.defaultAlertPreferences();p.favorites=[{id:'1',name:'One'}];p.myTeams={enabled:true,kickoff:true,final:true};const cap=await subscribe(h,p);
 const trace={policy:'no-store',requestStartedAt:new Date(Date.now()-100).toISOString(),responseReceivedAt:new Date().toISOString(),bodyParsedAt:new Date().toISOString(),responseDate:new Date().toUTCString(),ageSeconds:0,ok:true};h.setFeed({...snapshot([match('post')],[],10),sourceFetch:{scoreboard:trace,rankings:trace}});await run(h);assert.equal(h.sent.length,1);
 const observed=h.lists.get('fd:v06:scheduler').map(JSON.parse).find(x=>x.kind==='feed-observed');assert.equal(observed.sourceFetch.scoreboard.policy,'no-store');assert.equal(observed.sourceFetch.scoreboard.bodyParsedAt,trace.bodyParsedAt);
 const event=h.lists.get(`fd:v083:game-delivery:${cap.id}:123`).map(JSON.parse).find(x=>x.kind==='provider-send-attempt');assert.equal(event.scoreboardSource.bodyParsedAt,trace.bodyParsedAt);assert.equal(event.scoreboardSource.ageSeconds,0);
});

test('desktop push endpoint families use isolated capabilities and deleting desktop keeps iPhone preferences and subscription',async()=>{
 const h=harness();await h.dispatcher.GET(new Request('https://fourth-down-cfp.vercel.app/api/alerts/dispatch',{headers:{authorization:'Bearer secret'}}));
 // Establish scheduler health without relying on a real production invocation.
 h.values.set('fd:v05:heartbeat',String(Date.now()));
 const p=alerts.defaultAlertPreferences();p.favorites=[{id:'2633',name:'Tennessee Volunteers'}];p.myTeams={enabled:true,kickoff:true,final:true};
 const phonesub={...endpoint,endpoint:'https://web.push.apple.com/iphone-fixture'};const phone=await(await h.subscription.POST(request({action:'create',subscription:phonesub,preferences:p}))).json();assert.ok(phone.id);
 for(const host of ['fcm.googleapis.com','updates.push.services.mozilla.com','wns2.notify.windows.com','web.push.apple.com'])assert.equal(h.store.validPushSubscription({...endpoint,endpoint:'https://'+host+'/desktop-fixture'}),true);
 const desktop=await(await h.subscription.POST(request({action:'create',subscription:endpoint,preferences:p}))).json();assert.ok(desktop.id);assert.notEqual(desktop.id,phone.id);assert.notEqual(desktop.token,phone.token);
 assert.equal((await h.subscription.POST(request({action:'create',subscription:endpoint,preferences:p}))).status,409);
 assert.equal((await h.subscription.POST(request({action:'delete',id:phone.id,token:desktop.token}))).status,403);
 assert.equal((await h.subscription.POST(request({action:'delete',id:desktop.id,token:desktop.token}))).status,200);assert.equal(JSON.stringify((await h.store.loadSubscription(phone.id)).preferences.favorites),JSON.stringify(p.favorites));
});

test('optional confirmed resume publishing runs after favorite final delivery and failure cannot break notifications',async()=>{
 let h,calls=0;h=harness({releaseEnabled:true,resumePublisher:async(batch,previous,startedAt)=>{calls++;assert.equal(batch.controlled,true);assert.equal(typeof startedAt,'number');if(calls===2){assert.equal(h.sent.length,1);throw Error('Isolated resume timeout');}return {status:'accepted',lastAcceptedAt:Date.now()};}});
 const date=new Date(Date.now()-3600000).toISOString(),game={id:'resume-safe',name:'Favorite at Rival',date,status:'in',providerStatus:'STATUS_IN_PROGRESS',completed:false,teams:[{id:'1',name:'Favorite',score:'7'},{id:'2',name:'Rival',score:'0'}]};
 h.setFeed({season:2026,updatedAt:new Date().toISOString(),games:[game],polls:[]});assert.equal((await run(h)).status,200);
 const preferences=alerts.defaultAlertPreferences();preferences.favorites=[{id:'1',name:'Favorite'}];preferences.myTeams={enabled:true,kickoff:true,final:true};await h.subscription.POST(request({action:'create',subscription:endpoint,preferences}));
 h.setFeed({season:2026,updatedAt:new Date().toISOString(),games:[{...game,status:'post',providerStatus:'STATUS_FINAL',completed:true,teams:[{...game.teams[0],score:'28',winner:true},game.teams[1]]}],polls:[]});
 assert.equal((await run(h)).status,200);assert.equal(calls,2);assert.equal(h.sent.length,1);assert.equal(h.sent[0].payload.id,'game:resume-safe:final');assert.equal(JSON.parse(h.values.get('fd:v05:last-check')).resumeSync.status,'failed');
});

test('provider acceptance preserves its actual status without capturing response headers, payload credentials or endpoint',async()=>{
 const h=harness(),now=Date.now(),game={id:'900000002',name:'One at Two',date:new Date(now-300000).toISOString(),status:'in',providerStatus:'STATUS_IN_PROGRESS',completed:false,period:4,clock:30,teams:[{id:'1',name:'One',score:'14'},{id:'2',name:'Two',score:'7'}]};
 h.setFeed({season:2026,updatedAt:new Date(now-60000).toISOString(),games:[game],polls:[]});await run(h);
 const p=alerts.defaultAlertPreferences();p.favorites=[{id:'1',name:'One'}];p.myTeams={enabled:true,kickoff:true,final:true};assert.equal((await h.subscription.POST(request({action:'create',subscription:endpoint,preferences:p}))).status,200);
 h.setFeed({season:2026,updatedAt:new Date(Date.now()+10).toISOString(),games:[{...game,status:'post',providerStatus:'STATUS_FINAL',completed:true,clock:0,teams:[{...game.teams[0],winner:true},game.teams[1]]}],polls:[]});assert.equal((await run(h)).status,200);
 const audits=[...h.lists.values()].flat().map(x=>JSON.parse(x)).filter(x=>x.kind==='provider-accepted');assert.ok(audits.length>0);assert.ok(audits.some(e=>e.status===201));assert.ok(audits.every(e=>!('subscription' in e)&&!('headers' in e)&&!('receipt' in e)));
});

test('oversized audit entries are bounded without mutating source',()=>{
 const h=harness(),entry={kind:'feed-observed',runId:'run',games:Array(138).fill({detail:'x'.repeat(10000)})};
 const before=JSON.stringify(entry),raw=h.store.boundedAuditEntry(entry);assert.ok(Buffer.byteLength(raw)<=16384);assert.equal(JSON.parse(raw).detailOmitted,true);assert.equal(JSON.parse(raw).gameObservationCount,138);assert.equal(JSON.stringify(entry),before);
});
test('audit recovery and concurrent writers stay bounded',async()=>{
 const h=harness();h.lists.set('fd:v06:scheduler',Array(10072).fill('{}'));await Promise.all(Array.from({length:12},(_,i)=>h.store.appendSchedulerAudit({kind:'concurrent',runId:String(i)})));assert.ok(h.lists.get('fd:v06:scheduler').length<=512);
});

function printCommandCount(label,h){
 const operations=h.commands.reduce((sum,command)=>sum+command.operations,0);
 console.log(`Redis ${label}: ${h.commands.length} requests, ${operations} operations including Lua calls (conservative)`);
 return operations;
}
test('quiet, scheduled and overlapping dispatches have bounded Redis usage',async()=>{
 for(const scheduled of [false,true]){
  const h=harness(),now=Date.now();
  const games=scheduled?[{id:'123456789',date:new Date(now+600000).toISOString(),status:'pre',providerStatus:'STATUS_SCHEDULED',teams:[{id:'1',name:'Favorite'},{id:'2',name:'Rival'}]}]:[];
  h.values.set('fd:v05:heartbeat',String(now));
  for(const suffix of ['a','b','c']){
   const preferences=alerts.defaultAlertPreferences();
   preferences.favorites=[{id:'1',name:'Favorite'}];
   preferences.myTeams={enabled:true,kickoff:true,final:true};
   await subscribe(h,preferences,suffix);
  }
  h.values.set('fd:v05:baseline',JSON.stringify(snapshot(games,[],-5000)));
  h.values.set('fd:v05:last-check',JSON.stringify({at:new Date().toISOString()}));
  h.setFeed(snapshot(games));
  h.commands.length=0;
  assert.equal((await run(h)).status,200);
  assert.ok(printCommandCount(scheduled?'scheduled unchanged':'quiet',h)<=19);
  assert.ok(h.values.has('fd:v05:heartbeat'));
  assert.equal(h.sent.length,0);
  h.commands.length=0;
  h.values.set('fd:v05:dispatch-lock','another-worker');
  const skipped=await run(h);
  assert.equal((await skipped.json()).skipped,'Already running');
  assert.equal(printCommandCount('overlapping',h),6);
 }
});

test('Pulse news uses existing subscriptions, provider claims and receipts without opting muted devices in',async()=>{
 const events=[];
 const h=harness({pulseNewsEvents:events});
 await run(h);
 for(const [device,team,enabled] of [['vols','2633',true],['muted','2633',false],['other','194',true]]){
  const preferences=alerts.defaultAlertPreferences();
  preferences.favorites=[{id:team,name:'Favorite'}];
  preferences.pulseNews.playerAvailability=enabled;
  await subscribe(h,preferences,device);
 }
 const observedAt=Date.now()+1;
 events.push({id:'pulse-news:tennessee-example-out',types:['newsAvailability'],teamIds:['2633'],
  title:'Example Runner · out',body:'Official SEC game availability',url:'/team/2633#availability',
  observedAt,expiresAt:observedAt+120000});
 await run(h);
 await run(h);
 assert.equal(h.sent.length,1);
 assert.ok(h.sent[0].s.endpoint.endsWith('vols'));
 assert.equal(h.sent[0].payload.url,'/team/2633#availability');
 assert.equal((await h.receipt.POST(request({receipt:h.sent[0].payload.receipt}))).status,200);
 assert.ok(h.hashes.get('fd:v05:verified-types').get('newsAvailability'));
 const response=await h.verification.GET(new Request('https://fourth-down-cfp.vercel.app/api/alerts/verification',{headers:{authorization:'Bearer test-secret'}}));
 assert.equal((await response.json()).enabledDeviceCounts.newsAvailability,2);
});

test('scheduled Pulse refresh classifies source stories, caches results and caps sends without muting a game final',async()=>{
 const items=[];
 const h=harness({sourcePacket:async()=>({mode:'live',items,freshness:[{sourceId:'espn-ncf',status:'checked',lastSuccessAt:new Date().toISOString()}]})});
 await run(h);
 assert.equal(h.afterTasks.length,0);
 const preferences=alerts.defaultAlertPreferences();
 preferences.favorites=[{id:'2633',name:'Tennessee'}];
 preferences.myTeams={enabled:true,kickoff:false,final:true};
 await subscribe(h,preferences,'pulse-integration');
 const game={...match('in'),teams:[{id:'2633',name:'Tennessee',score:'31',winner:true},{id:'2',name:'Opponent',score:'10',winner:false}]};
 h.setFeed(snapshot([game],[],-5000));
 const at=new Date(Date.now()+1).toISOString();
 for(const [sourceId,player] of [['espn-ncf','Example Runner'],['fox-cfb','Example Runner'],['espn-ncf','Second Runner'],['fox-cfb','Third Runner']]){
  items.push({id:player.replace(' ','-'),sourceId,sourceName:sourceId,kind:'news',teamIds:['2633'],
   title:`${player} ruled out with ankle injury`,publishedAt:at,matchEvidence:[],contentEvidence:{resourceType:'article'}});
 }
 h.values.delete('fd:pulse-news:v1:check:portal-v2');
 await new Promise(resolve=>setTimeout(resolve,5));
 await run(h);
 assert.equal(h.sent.length,2,'fresh classifications are delivered in the same scheduler run');
 assert.equal(h.afterTasks.length,0);
 assert.equal(JSON.parse(h.values.get('fd:pulse-news:v1:events')).length,3);
 await run(h);
 await run(h);
 assert.equal(h.sent.length,2);
 assert.ok(h.sent.every(item=>item.payload.types.includes('newsAvailability')&&item.payload.url.startsWith('/pulse/story/')));
 h.setFeed(snapshot([{...game,status:'post',providerStatus:'STATUS_FINAL',completed:true}],[],10));
 await run(h);
 assert.equal(h.sent.length,3);
 assert.ok(h.sent[2].payload.types.includes('final'));
});

test('Preview dispatch requires its own authorization and scopes plain and script keys',async()=>{
 const previewEnv={VERCEL_ENV:'preview',FOURTH_DOWN_PULSE_NEWS_PUSH:'isolated-preview-v1',
  PULSE_PREVIEW_REDIS_URL:'https://preview-redis.invalid',PULSE_PREVIEW_REDIS_TOKEN:'preview-only',
  PULSE_PREVIEW_DISPATCH_SECRET:'preview-secret'};
 const h=harness({previewEnv});
 assert.equal((await run(h)).status,401);
 assert.equal(h.commands.length,0);
 await h.store.redis('SET','fd:v05:baseline','preview');
 assert.equal(h.values.get('fd-preview:pulse85:fd:v05:baseline'),'preview');
 assert.equal(h.values.has('fd:v05:baseline'),false);
 await h.store.redis('EVAL',"return redis.call('del',KEYS[1])",1,'fd:v05:baseline');
 assert.equal(h.values.has('fd-preview:pulse85:fd:v05:baseline'),false);
 await assert.rejects(h.store.redis('FLUSHDB'),/Unsupported Preview/);
 const unconfigured=harness({previewEnv:{VERCEL_ENV:'preview'}});
 assert.equal(unconfigured.store.pushConfigured(),false);
 await assert.rejects(unconfigured.store.redis('GET','fd:v05:baseline'),/Storage unavailable/);
});


test('Pulse delivery probe uses the injury category through the scheduled sender and never verifies real news',async()=>{
 const h=harness();await run(h);const p=alerts.defaultAlertPreferences();p.favorites=[{id:'2633',name:'Tennessee'}];const cap=await subscribe(h,p);
 const response=await h.testDelivery.POST(request({id:cap.id,token:cap.token,mode:'pulse'}));assert.equal(response.status,200);assert.match((await response.json()).message,/Pulse test queued/);
 await run(h);assert.equal(h.sent.length,0);
 const queue=h.hashes.get('fd:v05:background-tests');const job=JSON.parse(queue.get(cap.id));job.dueAt=Date.now()-1;queue.set(cap.id,JSON.stringify(job));
 await run(h);assert.equal(h.sent.length,1);const payload=h.sent[0].payload;assert.deepEqual(payload.types,['newsAvailability']);assert.deepEqual(payload.teamIds,['2633']);assert.equal(payload.test,undefined);assert.equal(payload.deliveryTest,true);assert.match(payload.body,/not an injury report/);
 assert.equal((await h.receipt.POST(request({receipt:payload.receipt,outcome:'displayed',workerBuild:'pulse-delivery-20261130',platform:'ios'}))).status,200);
 assert.ok(h.values.has(`fd:pulse-news:v1:test-display:${cap.id}`));assert.equal(h.hashes.get('fd:v05:verified-types')?.has('newsAvailability')??false,false);
 await run(h);assert.equal(h.sent.length,1);
});

test('Pulse probe rejects disabled injury alerts and respects a category change before scheduled delivery',async()=>{
 const h=harness();await run(h);const p=alerts.defaultAlertPreferences();p.favorites=[{id:'2633',name:'Tennessee'}];p.pulseNews.playerAvailability=false;const cap=await subscribe(h,p);
 assert.equal((await h.testDelivery.POST(request({id:cap.id,token:cap.token,mode:'pulse'}))).status,400);
 p.pulseNews.playerAvailability=true;await h.subscription.POST(request({action:'update',...cap,preferences:p}));
 assert.equal((await h.testDelivery.POST(request({id:cap.id,token:cap.token,mode:'pulse'}))).status,200);
 const queue=h.hashes.get('fd:v05:background-tests');const job=JSON.parse(queue.get(cap.id));job.dueAt=Date.now()-1;queue.set(cap.id,JSON.stringify(job));
 p.pulseNews.playerAvailability=false;await h.subscription.POST(request({action:'update',...cap,preferences:p}));await run(h);assert.equal(h.sent.length,0);
});


test('device Pulse inspection requires its capability and excludes other devices and subscription secrets',async()=>{
 const h=harness();await run(h);const p=alerts.defaultAlertPreferences(),cap=await subscribe(h,p),other=await subscribe(h,p,'other');
 h.command(['LPUSH',`fd:v06:audit:${cap.id}`,JSON.stringify({kind:'browser-displayed',eventId:'pulse-test:own',at:new Date().toISOString(),outcome:'displayed',workerBuild:'pulse-evidence-20261130'})]);
 h.command(['LPUSH',`fd:v06:audit:${other.id}`,JSON.stringify({kind:'browser-displayed',eventId:'pulse-test:other-secret',at:new Date().toISOString()})]);
 assert.equal((await h.diagnostics.POST(request({id:cap.id,token:'f'.repeat(64)}))).status,403);
 const response=await h.diagnostics.POST(request({id:cap.id,token:cap.token,workerEvidence:{workerBuild:'pulse-evidence-20261130',settingsPresent:true,pulseSelected:true},permission:'granted',platform:'ios',subscriptionMatchesControl:true,subscriptionKeysHash:h.store.tokenHash(JSON.stringify({auth:endpoint.keys.auth,p256dh:endpoint.keys.p256dh}))}));assert.equal(response.status,200);const result=await response.json();assert.equal(result.subscriptionKeysMatch,true);assert.equal(result.pulseDelivery[0].eventId,'pulse-test:own');const text=JSON.stringify(result);for(const secret of [cap.token,other.id,'other-secret','fcm.googleapis.com','p256dh'])assert.equal(text.includes(secret),false);
});


test('device inspection compares encryption material without returning it and distinguishes missing evidence',async()=>{
 const h=harness();await run(h);const cap=await subscribe(h,alerts.defaultAlertPreferences());
 for(const [hash,expected]of [['0'.repeat(64),false],[undefined,null]]){const response=await h.diagnostics.POST(request({id:cap.id,token:cap.token,subscriptionKeysHash:hash}));assert.equal(response.status,200);assert.equal((await response.json()).subscriptionKeysMatch,expected);}
});

test('device transport renewal preserves choices, activation, game access, duplicate claims, budgets and inbox identity',async()=>{
 const events=[],h=harness({pulseNewsEvents:events});await run(h);const p=alerts.defaultAlertPreferences();p.favorites=[{id:'2633',name:'Tennessee'}];p.myTeams={enabled:true,kickoff:true,final:true};p.following={enabled:true,items:[{kind:'team',id:'1',name:'One',duration:'24h',createdAt:Date.now()-1000,expiresAt:Date.now()+86390000}]};
 const cap=await subscribe(h,p),before=JSON.parse(JSON.stringify(await h.store.loadSubscription(cap.id))),renewalToken='e'.repeat(64),nextEndpoint={...endpoint,endpoint:endpoint.endpoint+'renewed'};
 const repaired=await h.subscription.POST(request({action:'repair',id:cap.id,token:cap.token,renewalToken,subscription:nextEndpoint}));assert.equal(repaired.status,200);const next=await repaired.json(),after=JSON.parse(JSON.stringify(await h.store.loadSubscription(next.id)));
 assert.equal(before.preferences.following.items.length,1);for(const key of ['preferences','typeSince','kickoffAccess','gameAccess','updatedAt'])assert.deepEqual(after[key],before[key],key+' preserved');assert.equal(after.deliveryId,cap.id);assert.equal(await h.store.loadSubscription(cap.id),null);
 assert.equal((await h.subscription.POST(request({action:'verify',id:next.id,token:next.token}))).status,200);assert.equal((await h.subscription.POST(request({action:'verify',id:cap.id,token:cap.token}))).status,404);
 events.push({id:'pulse-news:already-sent',types:['newsAvailability'],teamIds:['2633'],title:'Existing event',body:'Already sent',url:'/pulse',observedAt:Date.now()+1,expiresAt:Date.now()+3600000});h.values.set(`fd:v05:sent:${cap.id}:pulse-news:already-sent`,'claimed');await run(h);assert.equal(h.sent.length,0);
 await h.subscription.POST(request({action:'update',id:next.id,token:next.token,preferences:p}));assert.equal((await h.store.loadSubscription(next.id)).deliveryId,cap.id);
 h.values.set(`fd:pulse-news:v1:budget:${cap.id}`,2);events.push({...events[0],id:'pulse-news:new-after-renewal'});await run(h);assert.equal(h.sent.length,0,'news budget survives renewal');
 h.setFeed(snapshot([match('pre')],[],-1000));await run(h);h.setFeed(snapshot([match('post')],[],1));await run(h);assert.equal(h.sent.length,1,'a game final still reaches the renewed transport');assert.ok(h.values.has(`fd:v05:sent:${cap.id}:game:123:final`));
 const inbox=await (await h.inbox.POST(request({id:next.id,token:next.token,action:'list'}))).json();assert.equal(inbox.entries[0].id,'game:123:final');
});

test('renewal cannot overwrite another device, accept invalid transport or use someone else’s capability',async()=>{
 const h=harness();await run(h);const cap=await subscribe(h,alerts.defaultAlertPreferences()),other=await subscribe(h,alerts.defaultAlertPreferences(),'other'),existing=JSON.parse(JSON.stringify(await h.store.loadSubscription(other.id))),target=existing.subscription;
 assert.equal((await h.subscription.POST(request({action:'repair',id:cap.id,token:'f'.repeat(64),renewalToken:'e'.repeat(64),subscription:target}))).status,403);
 assert.equal((await h.subscription.POST(request({action:'repair',id:cap.id,token:cap.token,renewalToken:'e'.repeat(64),subscription:target}))).status,409);assert.deepEqual(JSON.parse(JSON.stringify(await h.store.loadSubscription(other.id))),existing);assert.ok(await h.store.loadSubscription(cap.id));
 assert.equal((await h.subscription.POST(request({action:'repair',id:cap.id,token:cap.token,renewalToken:'e'.repeat(64),subscription:{...target,endpoint:'https://localhost/push'}}))).status,400);
});

test('news waits for a capable worker acknowledgement while existing game finals remain eligible',async()=>{
 const events=[],h=harness({pulseNewsEvents:events});await run(h);const p=alerts.defaultAlertPreferences();p.favorites=[{id:'1',name:'One'}];p.myTeams={enabled:true,kickoff:true,final:true};const cap=await subscribe(h,p);
 const legacy=JSON.parse(h.hashes.get(h.store.SUBS).get(cap.id));delete legacy.pulseNewsReady;h.hashes.get(h.store.SUBS).set(cap.id,JSON.stringify(legacy));
 h.setFeed(snapshot([match('pre')],[],-1000));await run(h);events.push({id:'pulse-news:ready-gate',types:['newsAvailability'],teamIds:['1'],title:'Reported injury',body:'Source report',url:'/pulse',observedAt:Date.now()+1,expiresAt:Date.now()+3600000});
 h.setFeed(snapshot([match('post')],[],1));await run(h);assert.deepEqual(h.sent.map(s=>s.payload.id),['game:123:final']);assert.equal(h.values.has(`fd:v05:sent:${cap.id}:pulse-news:ready-gate`),false);
 assert.equal((await h.subscription.POST(request({action:'worker-ready',id:cap.id,token:cap.token,pulseNewsVersion:2}))).status,400);
 assert.equal((await h.subscription.POST(request({action:'worker-ready',id:cap.id,token:cap.token,pulseNewsVersion:1}))).status,200);
 const ready=JSON.parse(JSON.stringify(await h.store.loadSubscription(cap.id)));assert.equal(ready.pulseNewsReady,true);assert.deepEqual(ready.preferences,legacy.preferences);assert.deepEqual(ready.typeSince,legacy.typeSince);
 await run(h);assert.deepEqual(h.sent.map(s=>s.payload.id),['game:123:final','pulse-news:ready-gate']);
});

test('explicit 503 retains an event across a changed baseline, retries safely and stops at three attempts',async()=>{
 const h=harness();h.setFeed(snapshot([match('in')],[],-60000));await run(h);
 const p=alerts.defaultAlertPreferences();p.favorites=[{id:'1',name:'One'}];p.myTeams={enabled:true,kickoff:false,final:true};await subscribe(h,p,'retry');
 h.setSendError({statusCode:503});h.setFeed(snapshot([match('post')],[],10));await run(h);
 assert.equal(h.sent.length,1);assert.equal(JSON.parse(h.values.get('fd:v05:last-check')).retryEvents.length,1);
 // The baseline now contains the final, so only the durable retry can deliver it.
 h.setSendError(null);await run(h);assert.equal(h.sent.length,2);await run(h);assert.equal(h.sent.length,2);
 const other=harness();other.setFeed(snapshot([match('in')],[],-60000));await run(other);await subscribe(other,p,'exhausted');other.setSendError({statusCode:503});other.setFeed(snapshot([match('post')],[],10));
 for(let i=0;i<5;i++)await run(other);assert.equal(other.sent.length,3);assert.equal(JSON.parse(other.values.get('fd:v05:last-check')).retryEvents.length,0);
});

test('receipt gap becomes a persistent operational alert and clears on terminal device evidence without another send',async()=>{
 const h=harness();h.setFeed(snapshot([match('in')],[],-60000));await run(h);
 const p=alerts.defaultAlertPreferences();p.favorites=[{id:'1',name:'One'}];p.myTeams={enabled:true,kickoff:false,final:true};await subscribe(h,p,'gap');h.setFeed(snapshot([match('post')],[],10));await run(h);
 let check=JSON.parse(h.values.get('fd:v05:last-check'));assert.equal(check.pendingPushes.length,1);
 check.pendingPushes[0].checkAt=Date.now()-1;check.pendingPushes[0].at=Date.now()-600001;h.values.set('fd:v05:last-check',JSON.stringify(check));await run(h);
 check=JSON.parse(h.values.get('fd:v05:last-check'));assert.equal(check.deliveryHealth[0].status,'receipt-missing');assert.equal(h.sent.length,1);
 await run(h);assert.equal(JSON.parse(h.values.get('fd:v05:last-check')).deliveryHealth.length,1);
 const key=check.pendingPushes[0].key;
 assert.equal((await h.receipt.POST(request({receipt:h.sent[0].payload.receipt,outcome:'displayed'}))).status,200);
 assert.equal(h.values.get(key),'displayed');check.pendingPushes[0].checkAt=Date.now()-1;h.values.set('fd:v05:last-check',JSON.stringify(check));await run(h);
 assert.equal(JSON.parse(h.values.get('fd:v05:last-check')).deliveryHealth.length,0);assert.equal(h.sent.length,1);
});

test('safe retries re-read an unsubscribe and do not deliver a retained final to a deleted device',async()=>{
 const h=harness();h.setFeed(snapshot([match('in')],[],-60000));await run(h);const p=alerts.defaultAlertPreferences();p.favorites=[{id:'1',name:'One'}];p.myTeams={enabled:true,kickoff:false,final:true};const cap=await subscribe(h,p,'retry-unsub');
 h.setSendError({statusCode:503});h.setFeed(snapshot([match('post')],[],10));await run(h);await h.subscription.POST(request({action:'delete',...cap}));h.setSendError(null);await run(h);assert.equal(h.sent.length,1);
});

test('retained Pulse retry keeps readiness, preference and news budget gates and is not appended twice',async()=>{
 const events=[];const h=harness({pulseNewsEvents:events});await run(h);const p=alerts.defaultAlertPreferences();p.favorites=[{id:'2633',name:'Tennessee'}];await subscribe(h,p,'news-retry');
 const now=Date.now();events.push({id:'pulse-news:retry-fixture',types:['newsTeam'],teamIds:['2633'],title:'Reported team change',body:'Reported fact',url:'/pulse',observedAt:now,expiresAt:now+7200000});
 h.setSendError({statusCode:503});await run(h);assert.equal(h.sent.length,1);assert.equal(JSON.parse(h.values.get('fd:v05:last-check')).retryEvents.length,1);
 h.setSendError(null);await run(h);assert.equal(h.sent.length,2);assert.equal(h.sent[1].options.urgency,'high');await run(h);assert.equal(h.sent.length,2);
});

test('protected operations health detects a silent scheduler, classifier failure and receipt gaps independently',async()=>{
 const h=harness(),req=new Request('https://fourth-down-cfp.vercel.app/api/alerts/health',{headers:{authorization:'Bearer test-secret'}});
 assert.equal((await h.health.GET(new Request(req.url))).status,401);
 assert.equal((await h.health.GET(req)).status,503);
 await run(h);h.values.set('fd:pulse-news:v1:health',JSON.stringify({status:'ok',at:new Date().toISOString()}));
 assert.equal((await h.health.GET(req)).status,200);
 const check=JSON.parse(h.values.get('fd:v05:last-check'));check.deliveryHealth=[{deviceAlias:'private-alias',eventId:'private-event',status:'receipt-missing'}];h.values.set('fd:v05:last-check',JSON.stringify(check));
 const result=await h.health.GET(req);assert.equal(result.status,503);const summary=await result.json();assert.equal(summary.receiptGaps,1);assert.equal(JSON.stringify(summary).includes('private-'),false);
 check.deliveryHealth=[];h.values.set('fd:v05:last-check',JSON.stringify(check));h.values.set('fd:pulse-news:v1:health',JSON.stringify({status:'refresh-failed',at:new Date().toISOString()}));assert.equal((await h.health.GET(req)).status,503);
});

test('provider Retry-After defers a retained CFP event without sending early',async()=>{
 const events=[],h=harness({pulseNewsEvents:events});await run(h);const p=alerts.defaultAlertPreferences();p.favorites=[{id:'2633',name:'Tennessee'}];await subscribe(h,p,'rate-retry');
 const now=Date.now();events.push({id:'pulse-news:rate-retry',types:['newsTeam'],teamIds:['2633'],title:'Confirmed change',body:'Trusted report',url:'/pulse',observedAt:now,expiresAt:now+7200000});
 h.setSendError({statusCode:429,headers:{'retry-after':'600'}});await run(h);assert.equal(h.sent.length,1);h.setSendError(null);await run(h);assert.equal(h.sent.length,1);assert.equal(JSON.parse(h.values.get('fd:v05:last-check')).retryEvents.length,1);
 const check=JSON.parse(h.values.get('fd:v05:last-check'));check.retryEvents[0].retryAt=Date.now()-1;h.values.set('fd:v05:last-check',JSON.stringify(check));await run(h);assert.equal(h.sent.length,2);
});

test('source outage is reported and recovers at the next scheduled refresh',async()=>{
 let offline=true;const h=harness({sourcePacket:async()=>{if(offline)throw Error('Source timeout');return {mode:'live',items:[],freshness:[{sourceId:'espn-ncf',status:'checked',lastSuccessAt:new Date().toISOString()}]};}});
 await run(h);assert.equal(h.afterTasks.length,0);assert.equal(JSON.parse(h.values.get('fd:pulse-news:v1:health')).status,'source-unavailable');assert.equal(h.values.has('fd:pulse-news:v1:check:portal-v2'),true);
 // The in-memory Redis fixture has no clock. Simulate the refresh key expiring.
 h.values.delete('fd:pulse-news:v1:check:portal-v2');
 offline=false;await run(h);assert.equal(h.afterTasks.length,0);assert.equal(JSON.parse(h.values.get('fd:pulse-news:v1:health')).status,'ok');
});


test('a previous classifier timer cannot suppress the new release first refresh',async()=>{
 const h=harness({sourcePacket:async()=>({mode:'live',items:[],freshness:[{sourceId:'espn-ncf',status:'checked',lastSuccessAt:new Date().toISOString()}]})});h.values.set('fd:pulse-news:v1:check','old-build');
 await run(h);assert.equal(h.afterTasks.length,0);
 assert.equal(JSON.parse(h.values.get('fd:pulse-news:v1:health')).status,'ok');
 assert.equal(h.values.get('fd:pulse-news:v1:check'),'old-build');
});

test('real historical Pulse display proof restores only its device readiness and preserves every saved choice',async()=>{
 const events=[],h=harness({pulseNewsEvents:events});await run(h);const p=alerts.defaultAlertPreferences();p.favorites=[{id:'2633',name:'Tennessee'}];
 const proven=await subscribe(h,p,'proven-worker'),unknown=await subscribe(h,p,'unknown-worker');
 for(const cap of [proven,unknown]){const value=JSON.parse(h.hashes.get(h.store.SUBS).get(cap.id));value.pulseNewsReady=false;h.hashes.get(h.store.SUBS).set(cap.id,JSON.stringify(value));}
 const before=JSON.parse(h.hashes.get(h.store.SUBS).get(proven.id));
 h.hashes.set('fd:v05:verified-types',new Map([['newsAvailability',JSON.stringify({deviceAlias:proven.id.slice(0,12),eventId:'pulse-news:past-real',at:new Date().toISOString()})],['cfp',JSON.stringify({deviceAlias:unknown.id.slice(0,12),eventId:'poll:cfp:2026:past',at:new Date().toISOString()})]]));
 const check=JSON.parse(h.values.get('fd:v05:last-check'));delete check.pulseReadinessAudited;h.values.set('fd:v05:last-check',JSON.stringify(check));
 const now=Date.now();events.push({id:'pulse-news:proof-recovery',types:['newsAvailability'],teamIds:['2633'],title:'Confirmed report',body:'Trusted report',url:'/pulse',observedAt:now,expiresAt:now+7200000});await run(h);
 const after=JSON.parse(h.hashes.get(h.store.SUBS).get(proven.id));assert.equal(after.pulseNewsReady,true);delete after.pulseNewsReady;delete before.pulseNewsReady;assert.deepEqual(after,before);
 assert.equal(JSON.parse(h.hashes.get(h.store.SUBS).get(unknown.id)).pulseNewsReady,false);assert.equal(h.sent.length,1);assert.ok(h.sent[0].s.endpoint.endsWith('proven-worker'));
 const request=new Request('https://fourth-down-cfp.vercel.app/api/alerts/health',{headers:{authorization:'Bearer test-secret'}});h.values.set('fd:pulse-news:v1:health',JSON.stringify({at:new Date().toISOString(),status:'ok'}));assert.equal((await h.health.GET(request)).status,503);
});


test('an explicit worker storage failure safely redelivers once, refunds only its news reservation, and keeps unknown outcomes claimed',async()=>{
 const events=[],h=harness({pulseNewsEvents:events});await run(h);const p=alerts.defaultAlertPreferences();p.favorites=[{id:'2633',name:'Tennessee'}];const cap=await subscribe(h,p,'storage-retry');
 const now=Date.now();events.push({id:'pulse-news:worker-storage',types:['newsTeam'],teamIds:['2633'],title:'Real reported change',body:'Trusted report',url:'/pulse',observedAt:now,expiresAt:now+7200000});await run(h);assert.equal(h.sent.length,1);
 await h.receipt.POST(request({receipt:h.sent[0].payload.receipt,outcome:'storage-failed'}));
 const budget='fd:pulse-news:v1:budget:'+cap.id;h.values.set(budget,'2');
 let check=JSON.parse(h.values.get('fd:v05:last-check'));check.pendingPushes[0].checkAt=Date.now()+3600000;check.pendingPushes[0].status='worker-failed';check.pendingPushes[0].reported=true;h.values.set('fd:v05:last-check',JSON.stringify(check));await run(h);
 assert.equal(h.sent.length,2);assert.equal(Number(h.values.get(budget)),2);await h.receipt.POST(request({receipt:h.sent[1].payload.receipt,outcome:'displayed'}));
 check=JSON.parse(h.values.get('fd:v05:last-check'));check.pendingPushes[0].checkAt=Date.now()-1;h.values.set('fd:v05:last-check',JSON.stringify(check));await run(h);assert.equal(h.sent.length,2);assert.equal(JSON.parse(h.values.get('fd:v05:last-check')).pendingPushes.length,0);
});

test('watched game sends changes between external runs without recursive watchers or duplicate scores',async()=>{
 let checks=0;
 const h=harness({previewEnv:{VERCEL_ENV:'production'},watchBoard:async games=>{
  checks++;
  if(checks>2)return [];
  assert.equal(games.length,1);
  const next={...g,clock:500-checks,teams:[{...g.teams[0],score:String(3*checks)},g.teams[1]]};
  h.setFeed(snapshot([next],[],checks*100));
  return [g.id];
 }});
 const g={...match('in'),date:new Date(Date.now()-3600000).toISOString(),period:2,clock:500,teams:[{id:'1',name:'One',score:'0'},{id:'2',name:'Two',score:'7'}]};
 const p=alerts.defaultAlertPreferences();p.favorites=[{id:'1',name:'One'}];p.myTeams={enabled:true,kickoff:true,final:true};p.gameAlerts.favorites.scoring=true;
 await run(h);await subscribe(h,p,'live-watch');
 h.setFeed(snapshot([g],[],10));await run(h);
 const tasks=h.afterTasks.splice(0);
 for(const task of tasks)await task();
 assert.equal(checks,11);assert.equal(h.afterTasks.length,0);
 assert.deepEqual(h.sent.map(s=>s.payload.id),['game:123:score:1-3:2-7','game:123:score:1-6:2-7']);
});
