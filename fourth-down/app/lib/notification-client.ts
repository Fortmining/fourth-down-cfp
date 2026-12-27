import {verifyFollowRegistration} from './follow-registration';
import {hasAlerts,normalizePreferences,type AlertPreferences,type TemporaryFollow,followAlertTypes,followChoices} from './alerts';
import {PREFS,CHANGED,readPreferences} from './following-client';
export const DRAFT='fourth-down-alert-draft-v071';
export const CONTROL='fourth-down-push-control-v1';
export type PushControl={id:string;token:string};
export function readControl():PushControl|null {try{return JSON.parse(localStorage.getItem(CONTROL)||'null');}catch{return null;}}
export async function writeWorker(p:AlertPreferences,requirePortal=false){
 let registration=await navigator.serviceWorker?.getRegistration('/');if(!registration?.active)throw Error('Device notification worker is unavailable. Renew notifications on this device.');
 // Load the current worker before sending per-follow options to an older installed PWA.
 if(registration.update){await registration.update();const installing=registration.installing||registration.waiting;if(installing)await new Promise<void>((resolve,reject)=>{const timeout=setTimeout(()=>{installing.removeEventListener('statechange',changed);reject(Error('Device worker update needs retry.'));},8000);function changed(){if(installing!.state==='activated'){clearTimeout(timeout);installing!.removeEventListener('statechange',changed);resolve();}else if(installing!.state==='redundant'){clearTimeout(timeout);reject(Error('Device worker update needs retry.'));}}installing.addEventListener('statechange',changed);changed();});registration=await navigator.serviceWorker.getRegistration('/');if(!registration?.active)throw Error('Device delivery controls need retry.');}
 const worker=await new Promise<{pulseNewsVersion?:number;portalVersion?:number}>((resolve,reject)=>{const channel=new MessageChannel();const timeout=setTimeout(()=>{channel.port1.close();reject(Error('Device delivery controls need retry.'));},5000);channel.port1.onmessage=e=>{clearTimeout(timeout);channel.port1.close();if(e.data?.ok)resolve(e.data);else reject(Error('Device delivery controls need retry.'));};registration.active!.postMessage({type:'alert-preferences',preferences:p},[channel.port2]);});
 if(requirePortal&&worker.portalVersion!==1)throw Error('Close and reopen Fourth Down to update the notification worker, then retry.');
 if(worker.pulseNewsVersion===1){
  const confirmation=confirmPulseWorker(worker.portalVersion);
  if(requirePortal)await confirmation;else await confirmation.catch(()=>{});
 }
}
function commit(p:AlertPreferences){localStorage.setItem(PREFS,JSON.stringify(p));window.dispatchEvent(new Event(CHANGED));}
function keyBytes(key:string){return Uint8Array.from(atob(key.replace(/-/g,'+').replace(/_/g,'/')),c=>c.charCodeAt(0));}
// This is called directly by an explicit Save / Confirm gesture. Never by background sync.
export async function persistNotifications(p:AlertPreferences,followingOnly=false):Promise<string>{
 const control=readControl();const wantsFollowing=!!p.following?.enabled&&p.following.items.some(f=>followAlertTypes.some(t=>followChoices(p,f)[t]));
 if(!control&&((followingOnly&&!wantsFollowing)||(!followingOnly&&!hasAlerts(p)))){commit(followingOnly?{...readPreferences(),following:p.following}:p);if(!followingOnly){localStorage.removeItem(DRAFT);localStorage.removeItem('fourth-down-alert-settings-pending-v1');}return 'Saved on this device. Notifications are off; no server subscription is active.';}
 // An existing capability is sufficient to edit or mute delivery, even when permission is blocked.
 if(control){
  if(followingOnly&&localStorage.getItem('fourth-down-alert-settings-pending-v1')==='true'&&!localStorage.getItem(DRAFT))localStorage.setItem(DRAFT,JSON.stringify(readPreferences()));
  const response=await fetch('/api/alerts/subscription',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(followingOnly?{action:'following',...control,following:p.following}:{action:'update',...control,preferences:p})});
  const result=await response.json();if(!response.ok)throw Error(result.error||'Save failed. Your changes are still here; retry.');
  const saved=normalizePreferences(result.preferences);try{commit(saved);}catch{throw Error('Saved on the server, but device storage could not be updated. Keep your changes and retry.');}localStorage.removeItem('fourth-down-following-pending');
  if(!followingOnly){localStorage.removeItem(DRAFT);localStorage.removeItem('fourth-down-alert-settings-pending-v1');}
  try{await writeWorker(saved);localStorage.removeItem('fourth-down-worker-pending');}catch{localStorage.setItem('fourth-down-worker-pending','true');return 'Saved on the server. Retry saving to refresh device delivery controls.';}
  await verifyFollowRegistration();
  return 'Saved. Your notification choices are confirmed by the server.';
 }
 if(!('Notification' in window)||!('serviceWorker' in navigator)||!('PushManager' in window))throw Error('Push is unavailable here. On iPhone open the Home Screen app, or turn off notification choices to save a watchlist-only follow.');
 if(Notification.permission==='denied')throw Error('Notifications are blocked in device settings. Allow them there, or turn off notification choices to save a watchlist-only follow.');
 const grant=Notification.permission==='granted'?'granted':await Notification.requestPermission();
 if(grant!=='granted')throw Error('Permission was not granted. Your changes are still here. Allow notifications, or turn off notification choices.');
 let created:PushSubscription|null=null;let serverSaved=false;
 try{
  const configResponse=await fetch('/api/alerts/config',{cache:'no-store'});const config=await configResponse.json();if(!configResponse.ok||!config.available||!config.publicKey)throw Error('Notification service is unavailable. Retry when connected.');
  const registration=await navigator.serviceWorker.register('/alerts-sw.js',{scope:'/'});await navigator.serviceWorker.ready;
  let subscription=await registration.pushManager.getSubscription();
  if(!subscription){if(control)throw Error('This device needs notification renewal in More → Notifications. Your follow has not changed.');subscription=await registration.pushManager.subscribe({userVisibleOnly:true,applicationServerKey:keyBytes(config.publicKey)});created=subscription;}
  const response=await fetch('/api/alerts/subscription',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({action:'create',subscription:subscription.toJSON(),preferences:p})});
  const result=await response.json();if(!response.ok)throw Error(result.error||'Save failed. Retry when connected.');
  serverSaved=true;const saved=normalizePreferences(result.preferences);try{localStorage.setItem(CONTROL,JSON.stringify({id:result.id,token:result.token}));}catch{const rollback=await fetch('/api/alerts/subscription',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({action:'delete',id:result.id,token:result.token})});if(rollback.ok){serverSaved=false;throw Error('Device storage is blocked. Alerts were not enabled; allow storage and retry.');}throw Error('Server saved alerts but device storage failed. Revoke notifications in device settings and retry.');}commit(saved);
  localStorage.removeItem('fourth-down-following-pending');
  if(!followingOnly){localStorage.removeItem(DRAFT);localStorage.removeItem('fourth-down-alert-settings-pending-v1');}
  try{await writeWorker(saved);localStorage.removeItem('fourth-down-worker-pending');}catch{localStorage.setItem('fourth-down-worker-pending','true');return 'Saved on the server. Reopen Notifications and retry saving to refresh this device’s delivery controls.';}
  await verifyFollowRegistration();
  return 'Saved. Your notification choices are confirmed by the server.';
 }catch(e){if(created&&!serverSaved)await created.unsubscribe().catch(()=>false);if(serverSaved)throw Error('Saved on the server, but device storage could not be updated. Retry saving on this device.');throw e;}
}
export async function persistFollow(follow:TemporaryFollow){
 const p=readPreferences(),items=(p.following?.items||[]).filter(f=>!(f.kind===follow.kind&&f.id===follow.id)&&f.expiresAt>Date.now());
 if(items.length>=40)throw Error('You have 40 follows. Remove one in More → Following and retry.');
 const enabled=followAlertTypes.some(t=>follow.alerts?.[t]);
 // Turning on this follow must not silently enable previously muted follows.
 if(enabled&&!p.following?.enabled)for(const f of items)f.alerts=Object.fromEntries(followAlertTypes.map(t=>[t,false])) as ReturnType<typeof followChoices>;
 p.following={enabled:p.following?.enabled===true||enabled,items:[...items,follow]};return persistNotifications(p,true);
}

// Upgrade previously opted-in devices on any app entry, without changing the
// server subscription, prompting for permission, or rewriting saved preferences.
let workerRefresh:Promise<void>|undefined;
let lastWorkerRefresh=0;
export function refreshExistingNotificationWorker():Promise<void>{
 if(workerRefresh)return workerRefresh;
 if(typeof navigator==='undefined'||!('serviceWorker' in navigator)||!readControl()||Date.now()-lastWorkerRefresh<15*60_000)return Promise.resolve();
 lastWorkerRefresh=Date.now();
 workerRefresh=(async()=>{
  try{
   const registration=await navigator.serviceWorker.getRegistration('/');await registration?.update();
   if(!registration?.active?.postMessage)return;
   const report=await new Promise<{workerBuild?:string;pulseNewsVersion?:number;portalVersion?:number;settingsPresent?:boolean}>(resolve=>{const channel=new MessageChannel(),timer=setTimeout(()=>{channel.port1.close();resolve({});},1500);channel.port1.onmessage=e=>{clearTimeout(timer);channel.port1.close();resolve(e.data||{});};registration.active!.postMessage({type:'alert-diagnostics'},[channel.port2]);});
   if(!report.settingsPresent||report.pulseNewsVersion!==1){
    // Repair missing worker storage from the saved server choices. Never submit
    // a draft, request permission, create transport, or change user preferences.
    const control=readControl();if(!control)return;
    const response=await fetch('/api/alerts/subscription',{method:'POST',headers:{'Content-Type':'application/json'},signal:AbortSignal.timeout(5000),body:JSON.stringify({action:'verify',...control})});
    if(!response.ok)throw Error('Saved device choices unavailable');
    const saved=await response.json();await writeWorker(normalizePreferences(saved.preferences));
   }else if(report.pulseNewsVersion===1||report.workerBuild==='pulse-evidence-20261130')await confirmPulseWorker(report.portalVersion);else lastWorkerRefresh=0;
  }catch{lastWorkerRefresh=0;}
 })().finally(()=>{workerRefresh=undefined;});
 return workerRefresh;
}

export const RENEWAL='fourth-down-notification-renewal-v1';
type PendingRenewal={from:PushControl;to:PushControl};
/** Explicit gesture only. Replace missing transport while retaining server choices. */
export async function renewThisDevice():Promise<string>{
 const control=readControl();if(!control)throw Error('This device has no saved notification controls. Enable notifications first.');
 if(localStorage.getItem(DRAFT)||localStorage.getItem('fourth-down-alert-settings-pending-v1')==='true')throw Error('Save or discard your pending choices before renewing.');
 if(!('serviceWorker' in navigator)||!('PushManager' in window)||Notification.permission!=='granted')throw Error('Allow notifications for the installed app before renewing.');
 const configResponse=await fetch('/api/alerts/config',{cache:'no-store'}),config=await configResponse.json();
 if(!configResponse.ok||!config.available||!config.publicKey)throw Error('Scheduled delivery is temporarily unavailable. Your choices are kept; retry later.');
 const registration=await navigator.serviceWorker.register('/alerts-sw.js',{scope:'/',updateViaCache:'none'});await navigator.serviceWorker.ready;
 const subscription=await registration.pushManager.getSubscription()||await registration.pushManager.subscribe({userVisibleOnly:true,applicationServerKey:keyBytes(config.publicKey)});
 const digest=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(subscription.endpoint));
 const id=Array.from(new Uint8Array(digest),b=>b.toString(16).padStart(2,'0')).join('');
 let pending:PendingRenewal|null=null;try{pending=JSON.parse(localStorage.getItem(RENEWAL)||'null');}catch{}
 if(pending&&(pending.to?.id!==id||!/^[a-f0-9]{64}$/.test(pending.to?.token||'')||!pending.from?.id||!pending.from?.token))throw Error('The connection changed during renewal. Your saved controls are kept; inspect this device before retrying.');
 const post=async(body:object)=>{const response=await fetch('/api/alerts/subscription',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});return {response,data:await response.json()};};
 let saved:Awaited<ReturnType<typeof post>>|undefined;
 if(pending){const recovered=await post({action:'verify',...pending.to});if(recovered.response.ok)saved=recovered;}
 if(!pending){const random=crypto.getRandomValues(new Uint8Array(32));pending={from:control,to:{id,token:Array.from(random,b=>b.toString(16).padStart(2,'0')).join('')}};localStorage.setItem(RENEWAL,JSON.stringify(pending));}
 if(!saved)saved=await post({action:'repair',...pending.from,renewalToken:pending.to.token,subscription:subscription.toJSON()});
 if(!saved.response.ok)throw Error(saved.data.error||'Renewal was not confirmed. Your choices and retry controls are kept.');
 localStorage.setItem(CONTROL,JSON.stringify(pending.to));const preferences=normalizePreferences(saved.data.preferences);commit(preferences);localStorage.removeItem(RENEWAL);
 try{await writeWorker(preferences);localStorage.removeItem('fourth-down-worker-pending');}catch{localStorage.setItem('fourth-down-worker-pending','true');return 'The connection is renewed and choices are preserved. Save Changes to finish refreshing this device before testing.';}
 if(!preferences.favorites.length||preferences.pulseNews?.playerAvailability===false)return 'Connection renewed. Your game and news choices are preserved.';
 try{const test=await fetch('/api/alerts/test',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({...pending.to,mode:'pulse'})});const result=await test.json();
 return test.ok?'Connection renewed; favorites, follows and game-alert choices preserved. '+result.message:'Connection renewed; your choices are preserved. Pulse test was not confirmed: '+(result.error||'retry the test later.');
 }catch{return 'Connection renewed and choices preserved. Test submission could not be confirmed; check for the alert before sending another test.';}
}

export type CapabilityState='invalid'|'valid'|'unknown';
/** Read-only check. Only an explicit 403/404 from verify is invalid; network errors, 5xx and anything else are unknown. */
export async function checkDeviceCapability():Promise<CapabilityState>{
 const control=readControl();if(!control||!/^[a-f0-9]{64}$/.test(control.id)||!/^[a-f0-9]{64}$/.test(control.token))return 'unknown';
 try{
  const response=await fetch('/api/alerts/subscription',{method:'POST',headers:{'Content-Type':'application/json'},signal:AbortSignal.timeout(5000),body:JSON.stringify({action:'verify',...control})});
  if(response.ok)return 'valid';
  if(response.status!==403&&response.status!==404)return 'unknown';
  const result=await response.json();
  return (response.status===403&&result.error==='Not authorized')||(response.status===404&&result.error==='Subscription expired; enable alerts again.')?'invalid':'unknown';
 }catch{return 'unknown';}
}
async function endpointId(endpoint:string){const digest=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(endpoint));return Array.from(new Uint8Array(digest),b=>b.toString(16).padStart(2,'0')).join('');}
/**
 * Explicit gesture only. Replaces only this browser's PushSubscription when the saved
 * capability is confirmed invalid (403/404). Local saved/draft choices are never cleared,
 * no test is sent, and no server subscription is deleted.
 */
export async function recoverStaleDevice():Promise<string>{
 if(!readControl())throw Error('This device has no saved notification controls. Enable notifications first.');
 const state=await checkDeviceCapability();
 if(state==='valid')return 'This device’s notification controls are still valid. Nothing was changed.';
 if(state!=='invalid')throw Error('Could not confirm whether this device is authorized. Nothing was changed; retry when connected.');
 if(!('serviceWorker' in navigator)||!('PushManager' in window)||!('Notification' in window)||Notification.permission!=='granted')throw Error('Allow notifications for this browser before re-registering. Your choices are kept.');
 const configResponse=await fetch('/api/alerts/config',{cache:'no-store'}),config=await configResponse.json();
 if(!configResponse.ok||!config.available||!config.publicKey)throw Error('Notification service is unavailable. Your choices are kept; retry later.');
 const registration=await navigator.serviceWorker.register('/alerts-sw.js',{scope:'/',updateViaCache:'none'});await navigator.serviceWorker.ready;
 const old=await registration.pushManager.getSubscription();const oldId=old?await endpointId(old.endpoint):null;
 if(old){let removed=false;try{removed=await old.unsubscribe();}catch{}if(!removed)throw Error('This browser’s old subscription could not be removed. Your choices are kept; retry.');}
 let created:PushSubscription|null=null,serverSaved=false;
 try{
  created=await registration.pushManager.subscribe({userVisibleOnly:true,applicationServerKey:keyBytes(config.publicKey)});
  if(oldId&&await endpointId(created.endpoint)===oldId)throw Error('The browser returned the same subscription. Your choices are kept; retry or restart the browser.');
  // The server derives its record from this subscription; existing saved choices are submitted unchanged. Drafts stay local.
  const saved=readPreferences();
  const response=await fetch('/api/alerts/subscription',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({action:'create',subscription:created.toJSON(),preferences:saved})});
  const result=await response.json();if(!response.ok)throw Error(result.error||'Re-registration was not confirmed. Your choices are kept; retry.');
  serverSaved=true;
  try{localStorage.setItem(CONTROL,JSON.stringify({id:result.id,token:result.token}));}
  catch{const rollback=await fetch('/api/alerts/subscription',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({action:'delete',id:result.id,token:result.token})}).catch(()=>null);if(rollback?.ok){serverSaved=false;throw Error('Device storage is blocked. Nothing was changed on the server; allow storage and retry.');}throw Error('Server saved the new registration but device storage failed. Allow storage and retry.');}
  window.dispatchEvent(new Event(CHANGED));
  try{await writeWorker(saved);localStorage.removeItem('fourth-down-worker-pending');}catch{localStorage.setItem('fourth-down-worker-pending','true');return 'This device is re-registered and your choices are kept. Save Changes to finish refreshing delivery controls.';}
  return 'This device is re-registered. Your saved and draft choices are preserved; no test was sent.';
 }catch(e){
  // Remove only the browser subscription created here, and only if the server did not keep it.
  if(created&&!serverSaved)await created.unsubscribe().catch(()=>false);
  throw e;
 }
}

async function confirmPulseWorker(portalVersion?:number){
 const control=readControl();if(!control)return;
 const response=await fetch('/api/alerts/subscription',{method:'POST',headers:{'Content-Type':'application/json'},signal:AbortSignal.timeout(5000),body:JSON.stringify({action:'worker-ready',...control,pulseNewsVersion:1,portalVersion})});
 if(!response.ok)throw Error('News worker confirmation unavailable');
}
