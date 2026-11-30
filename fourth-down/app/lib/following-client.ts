import {normalizePreferences,type AlertPreferences,type TemporaryFollow} from './alerts';
export const PREFS='fourth-down-alert-preferences-v1';
export const CHANGED='fourth-down-preferences-changed';
export function readPreferences(){try{return normalizePreferences(JSON.parse(localStorage.getItem(PREFS)||'null'));}catch{return normalizePreferences(null);}}
export function storePreferences(p:AlertPreferences){localStorage.setItem(PREFS,JSON.stringify(p));window.dispatchEvent(new Event(CHANGED));}
// Never requests permission or creates a push subscription. Reuses explicit opt-in.
export async function saveFollowing(items:TemporaryFollow[]){
 const p=readPreferences();p.following={enabled:p.following?.enabled===true,items};storePreferences(p);
 localStorage.setItem('fourth-down-following-pending','true');
 return syncFollowing();
}
let syncQueue:Promise<unknown>=Promise.resolve();
export function syncFollowing():Promise<string>{
 const next=syncQueue.catch(()=>{}).then(performSyncFollowing);syncQueue=next;return next;
}
const SYNC_HISTORY='fourth-down-following-sync-history-v1';
type SyncStage='started'|'no-push-controls'|'no-active-subscription'|'worker-save-failed'|'settings-save-required'|'server-save-failed'|'server-saved';
function readSyncHistory():unknown[]{try{const v=JSON.parse(localStorage.getItem(SYNC_HISTORY)||'[]');return Array.isArray(v)?v.slice(-10):[];}catch{return [];}}
async function recordSync(stage:SyncStage,p:AlertPreferences,control:unknown,httpStatus?:number){
 const attempt={stage,at:Date.now(),following:p.following,pendingSettings:localStorage.getItem('fourth-down-alert-settings-pending-v1')==='true',httpStatus};
 try{localStorage.setItem(SYNC_HISTORY,JSON.stringify([...readSyncHistory(),attempt].slice(-10)));}catch{}
 // Offline/deferred attempts also remain on this device for later inspection.
 if(stage==='started'||!control)return;
 try{await fetch('/api/alerts/diagnostics',{method:'POST',headers:{'Content-Type':'application/json'},signal:AbortSignal.timeout(1500),body:JSON.stringify({...control as object,action:'sync-attempt',attempt})});}catch{}
}
async function performSyncFollowing(){
 const p=readPreferences();
 const control=JSON.parse(localStorage.getItem('fourth-down-push-control-v1')||'null');
 await recordSync('started',p,control);
 if(!control){await recordSync('no-push-controls',p,control);return 'Watchlist saved. Enable optional following alerts in More > Following.';}
 let stage:SyncStage='no-active-subscription';let httpStatus:number|undefined;
 try{
  const registration=await navigator.serviceWorker?.getRegistration('/');
  const subscription=await registration?.pushManager.getSubscription();
  if(!registration?.active||!subscription)throw Error('Watchlist saved. Renew notifications in More to update delivery.');
  stage='worker-save-failed';
  await new Promise<void>((resolve,reject)=>{
   const channel=new MessageChannel();const timeout=setTimeout(()=>{channel.port1.close();reject(Error('Watchlist saved. Retry to update alert delivery.'));},5000);
   channel.port1.onmessage=e=>{clearTimeout(timeout);channel.port1.close();if(e.data?.ok)resolve();else reject(Error('Watchlist saved. Notification storage unavailable.'));};
   registration.active!.postMessage({type:'alert-preferences',preferences:p},[channel.port2]);
  });
  stage='server-save-failed';
  const r=await fetch('/api/alerts/subscription',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({action:'following',...control,following:p.following})});
  httpStatus=r.status;if(!r.ok)throw Error('Watchlist saved. Retry to update alert delivery.');
  const result=await r.json();if(result.preferences)storePreferences(normalizePreferences(result.preferences));
  localStorage.removeItem('fourth-down-following-pending');
  await recordSync('server-saved',p,control,httpStatus);
  return p.following?.enabled?'Watchlist and following alerts updated.':'Watchlist saved. Following alerts are off.';
 }catch(error){await recordSync(stage,p,control,httpStatus);throw error;}
}

// Remember completed one-game follows locally even after the feed window rolls.
// Keep the worker snapshot untouched here: a queued final may still need display.
export function cleanFinishedFollows(finalIds:string[]){
 const p=readPreferences();if(!p.following)return;
 const items=p.following.items.filter(f=>f.expiresAt>Date.now()&&!(f.duration==='game'&&finalIds.includes(f.gameId||'')));
 if(items.length!==p.following.items.length)storePreferences({...p,following:{...p.following,items}});
}

// Read the old worker snapshot before any update; completed follows may survive here.
export async function inspectThisDevice(){
 const control=JSON.parse(localStorage.getItem('fourth-down-push-control-v1')||'null');
 if(!control)throw Error('Open the installed iPhone app that has notifications enabled, then inspect this device there.');
 const workerFollowing=await new Promise<AlertPreferences['following']>((resolve)=>{
  const request=indexedDB.open('fourth-down-alerts');
  request.onupgradeneeded=()=>request.transaction?.abort();
  request.onerror=()=>resolve(undefined);
  request.onsuccess=()=>{const db=request.result;if(!db.objectStoreNames.contains('settings')){db.close();resolve(undefined);return;}const tx=db.transaction('settings','readonly');const get=tx.objectStore('settings').get('preferences');get.onsuccess=()=>resolve(normalizePreferences(get.result).following);get.onerror=()=>resolve(undefined);tx.oncomplete=()=>db.close();};
 });
 const registration=await navigator.serviceWorker?.getRegistration('/');
 let subscriptionKeysHash:string|null=null;
 let pushSubscriptionPresent:boolean|null=null,subscriptionMatchesControl:boolean|null=null,workerScriptExpected:boolean|null=null;
 try{const subscription=await registration?.pushManager?.getSubscription();pushSubscriptionPresent=!!subscription;
  if(subscription&&typeof crypto!=='undefined'&&crypto.subtle){const keys=subscription.toJSON().keys;if(keys){const keyBytes=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(JSON.stringify({auth:keys.auth,p256dh:keys.p256dh})));subscriptionKeysHash=Array.from(new Uint8Array(keyBytes),b=>b.toString(16).padStart(2,'0')).join('');}const bytes=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(subscription.endpoint));subscriptionMatchesControl=Array.from(new Uint8Array(bytes),b=>b.toString(16).padStart(2,'0')).join('')===control.id;}
  if(registration?.active?.scriptURL){const script=new URL(registration.active.scriptURL);workerScriptExpected=script.origin===location.origin&&script.pathname==='/alerts-sw.js';}
 }catch{}
 const local=readPreferences();
 const workerEvidence=await new Promise<Record<string,unknown>>(resolve=>{
  if(!registration?.active){resolve({workerBuild:null});return;}
  const channel=new MessageChannel(),timer=setTimeout(()=>{channel.port1.close();resolve({workerBuild:null});},3000);
  channel.port1.onmessage=e=>{clearTimeout(timer);channel.port1.close();resolve(e.data||{});};
  registration.active.postMessage({type:'alert-diagnostics',probe:{id:'pulse-test:inspection',types:['newsAvailability'],teamIds:local.favorites.slice(0,1).map(t=>t.id),observedAt:Date.now()}},[channel.port2]);
 });
 const response=await fetch('/api/alerts/diagnostics',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({
  ...control,subscriptionKeysHash,workerEvidence,pushSubscriptionPresent,subscriptionMatchesControl,workerScriptExpected,workerPending:localStorage.getItem('fourth-down-worker-pending')==='true',syncHistory:readSyncHistory(),clientNow:Date.now(),workerFollowing,localFollowing:readPreferences().following,
  pendingSettings:localStorage.getItem('fourth-down-alert-settings-pending-v1')==='true',followingPending:localStorage.getItem('fourth-down-following-pending')==='true',
  permission:typeof Notification==='undefined'?'unsupported':Notification.permission,
  standalone:window.matchMedia('(display-mode: standalone)').matches||(navigator as Navigator&{standalone?:boolean}).standalone===true,
  platform:/iPhone|iPad|iPod/.test(navigator.userAgent)?'ios':/Macintosh/.test(navigator.userAgent)?'macos':'other',workerPresent:!!registration?.active
 })});
 const result=await response.json();if(!response.ok)throw Error(result.error||'Could not save device diagnostics.');
 const stages=(result.pulseDelivery||[]).map((e:{kind:string;outcome?:string;at:string})=>`${e.outcome||e.kind} at ${e.at}`).join('; ')||'No retained Pulse events';
 return `Device ${result.deviceAlias}. Pulse stages: ${stages}. Worker: ${workerEvidence.workerBuild||'no diagnostic reply'}; injury selection: ${workerEvidence.pulseSelected===true?'yes':workerEvidence.pulseSelected===false?'no':'unknown'}. Subscription matches this app: ${subscriptionMatchesControl===true?'yes':subscriptionMatchesControl===false?'no':'unknown'}; encryption keys match: ${result.subscriptionKeysMatch===true?'yes':result.subscriptionKeysMatch===false?'no':'unknown'}; worker path: ${workerScriptExpected===true?'expected':workerScriptExpected===false?'unexpected':'unknown'}. Permission: ${typeof Notification==='undefined'?'unsupported':Notification.permission}. No test sent.`;

}
