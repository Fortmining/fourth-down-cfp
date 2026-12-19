import {test} from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';import vm from 'node:vm';import ts from 'typescript';import {webcrypto} from 'node:crypto';import * as alerts from '../app/lib/alerts.ts';
function client({verify=403,createStatus=200,subscribeFails=false,sameEndpoint=false,workerFails=false,unsubscribeOld=true}={}){
 const CONTROL='fourth-down-push-control-v1',DRAFT='fourth-down-alert-draft-v071',values=new Map(),requests=[],unsubscribed=[];
 const saved=alerts.defaultAlertPreferences();saved.favorites=[{id:'2633',name:'Tennessee'}];saved.myTeams.enabled=true;
 const draft={...saved,favorites:[{id:'1',name:'Draft'}]};
 values.set(CONTROL,JSON.stringify({id:'1'.repeat(64),token:'2'.repeat(64)}));values.set('fourth-down-alert-preferences-v1',JSON.stringify(saved));values.set(DRAFT,JSON.stringify(draft));
 const mk=name=>{const s={endpoint:'https://push.example/'+name,toJSON:()=>({endpoint:s.endpoint,keys:{auth:'A',p256dh:'B'}}),unsubscribe:async()=>{unsubscribed.push(name);if(s===current)current=null;return name==='old'?unsubscribeOld:true;}};return s;};
 let current=mk('old');let n=0;
 const registration={active:{postMessage:(m,ports)=>ports[0].reply(workerFails?{ok:false}:{ok:true})},pushManager:{getSubscription:async()=>current,subscribe:async()=>{if(subscribeFails)throw Error('denied');n++;current=mk(sameEndpoint?'old':'new'+n);return current;}}};
 const exports={},source=ts.transpileModule(fs.readFileSync('app/lib/notification-client.ts','utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
 vm.runInNewContext(source,{exports,require:name=>name==='./alerts'?alerts:name==='./following-client'?{PREFS:'fourth-down-alert-preferences-v1',CHANGED:'changed',readPreferences:()=>JSON.parse(values.get('fourth-down-alert-preferences-v1'))}:{verifyFollowRegistration:async()=>{}},crypto:webcrypto,AbortSignal,TextEncoder,Uint8Array,atob:v=>Buffer.from(v,'base64').toString('binary'),Date,Event,setTimeout,clearTimeout,
 localStorage:{getItem:k=>values.get(k)??null,setItem:(k,v)=>values.set(k,v),removeItem:k=>values.delete(k)},window:{PushManager:function(){},Notification:{permission:'granted'},dispatchEvent(){}},Notification:{permission:'granted'},navigator:{serviceWorker:{register:async()=>registration,ready:Promise.resolve(registration),getRegistration:async()=>registration}},MessageChannel:class{constructor(){this.port1={onmessage:null,close(){}};this.port2={reply:d=>this.port1.onmessage?.({data:d})};}},
 fetch:async(url,o)=>{const body=o?.body?JSON.parse(o.body):null;requests.push({url,body});const r=(d,s=200)=>({ok:s>=200&&s<300,status:s,json:async()=>d});
  if(url.endsWith('/config'))return r({available:true,publicKey:'AQID'});
  if(body.action==='verify'){if(verify==='network')throw Error('offline');return verify===200?r({preferences:saved}):r({error:verify===403?'Not authorized':verify===404?'Subscription expired; enable alerts again.':'x'},verify);}
  if(body.action==='create')return createStatus===200?r({id:'9'.repeat(64),token:'8'.repeat(64),preferences:body.preferences}):r({error:'Save failed'},createStatus);
  if(body.action==='delete')return r({ok:true});
  throw Error('Unexpected request '+url);}});
 return {api:exports,values,requests,unsubscribed,saved,draft,control:()=>JSON.parse(values.get(CONTROL)),current:()=>current,creates:()=>requests.filter(r=>r.body?.action==='create'),draftKept:()=>values.get(DRAFT)===JSON.stringify(draft)};
}
for(const status of [403,404])test(`${status} verify allows recovery and preserves local choices`,async()=>{
 const c=client({verify:status});const before=JSON.stringify(c.saved);
 assert.match(await c.api.recoverStaleDevice(),/re-registered/);
 assert.deepEqual(c.unsubscribed,['old']);assert.equal(c.current().endpoint,'https://push.example/new1');
 assert.equal(c.creates().length,1);assert.equal(c.creates()[0].body.subscription.endpoint,'https://push.example/new1');assert.equal(JSON.stringify(c.creates()[0].body.preferences),before);
 assert.equal(c.control().id,'9'.repeat(64));assert.equal(JSON.stringify(c.saved),before);assert.ok(c.draftKept());
 assert.equal(c.requests.some(r=>r.body?.action==='delete'||r.url.endsWith('/test')),false);});
for(const verify of [200,500,503,'network',401])test(`verify ${verify} never recovers or alters anything`,async()=>{
 const c=client({verify});const result=await c.api.recoverStaleDevice().catch(e=>e.message);
 assert.match(result,verify===200?/still valid/:/Could not confirm/);
 assert.deepEqual(c.unsubscribed,[]);assert.equal(c.creates().length,0);assert.equal(c.control().id,'1'.repeat(64));assert.ok(c.draftKept());assert.equal(c.current().endpoint,'https://push.example/old');});
test('checkDeviceCapability classifies only 403/404 as invalid',async()=>{
 for(const [v,e] of [[403,'invalid'],[404,'invalid'],[200,'valid'],[500,'unknown'],['network','unknown']])assert.equal(await client({verify:v}).api.checkDeviceCapability(),e);});
test('server create failure keeps controls and choices, removes the unsaved new subscription, and retry is possible',async()=>{
 const c=client({createStatus:500});await assert.rejects(c.api.recoverStaleDevice(),/Save failed/);
 assert.equal(c.control().id,'1'.repeat(64));assert.ok(c.draftKept());assert.deepEqual(c.unsubscribed,['old','new1']);assert.equal(c.requests.some(r=>r.body?.action==='delete'),false);
 assert.equal(c.current(),null);});
test('subscribe failure after old removal keeps controls and choices',async()=>{
 const c=client({subscribeFails:true});await assert.rejects(c.api.recoverStaleDevice(),/denied/);assert.equal(c.control().id,'1'.repeat(64));assert.ok(c.draftKept());assert.equal(c.creates().length,0);});
test('old subscription that cannot be unsubscribed stops before any change',async()=>{
 const c=client({unsubscribeOld:false});await assert.rejects(c.api.recoverStaleDevice(),/could not be removed/);assert.equal(c.creates().length,0);assert.equal(c.control().id,'1'.repeat(64));});
test('an identical endpoint is rejected without contacting the server create flow',async()=>{
 const c=client({sameEndpoint:true});await assert.rejects(c.api.recoverStaleDevice(),/same subscription/);assert.equal(c.creates().length,0);assert.equal(c.control().id,'1'.repeat(64));});
test('server saved but local worker failure is safe: new controls kept, worker retry flagged, choices preserved',async()=>{
 const c=client({workerFails:true});assert.match(await c.api.recoverStaleDevice(),/Save Changes/);
 assert.equal(c.control().id,'9'.repeat(64));assert.equal(c.values.get('fourth-down-worker-pending'),'true');assert.ok(c.draftKept());assert.equal(c.unsubscribed.includes('new1'),false);});
