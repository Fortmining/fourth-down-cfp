import {test} from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import fs from 'node:fs';
import ts from 'typescript';
function client({optedIn=true,fail=false}={}){
 const calls=[];let time=Date.now();
 const source=ts.transpileModule(fs.readFileSync('app/lib/notification-client.ts','utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
 const exports={};vm.runInNewContext(source,{exports,require:()=>({}),Date:{now:()=>time},navigator:{serviceWorker:{getRegistration:async scope=>{calls.push(scope);return {update:async()=>{calls.push('update');if(fail)throw Error('offline');}};}}},localStorage:{getItem:key=>optedIn&&key==='fourth-down-push-control-v1'?JSON.stringify({id:'a',token:'b'}):null,setItem(){throw Error('must not rewrite settings');}},Promise});
 return {api:exports,calls,advance:()=>{time+=16*60_000;}};
}
test('app entry upgrades only an existing opted-in worker, coalesces concurrent checks, and throttles repeat navigation',async()=>{
 const c=client();await Promise.all([c.api.refreshExistingNotificationWorker(),c.api.refreshExistingNotificationWorker()]);assert.deepEqual(c.calls,['/','update']);
 await c.api.refreshExistingNotificationWorker();assert.equal(c.calls.length,2);c.advance();await c.api.refreshExistingNotificationWorker();assert.equal(c.calls.length,4);
 const fresh=client({optedIn:false});await fresh.api.refreshExistingNotificationWorker();assert.equal(fresh.calls.length,0);
});
test('an offline worker update can retry without creating subscriptions or changing preferences',async()=>{
 const c=client({fail:true});await c.api.refreshExistingNotificationWorker();await c.api.refreshExistingNotificationWorker();assert.deepEqual(c.calls,['/','update','/','update']);
});
