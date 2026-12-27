"use client";
import { useEffect, useMemo, useRef, useState } from 'react';
import usePortalUpdates from './usePortalUpdates';
import {pulseNewsDefaults,pulseNewsLabels,pulseNewsSetting} from '../lib/pulse-news-preferences';
import { defaultGameAlerts,defaultAlertPreferences,hasAlerts,normalizePreferences,type AlertPreferences } from '../lib/alerts';
import {DRAFT,RENEWAL,renewThisDevice,recoverStaleDevice,checkDeviceCapability,persistNotifications,writeWorker} from '../lib/notification-client';
import {Bell,BellOff,Star,ArrowRightLeft,GraduationCap,HeartPulse,Radio,Newspaper} from 'lucide-react';
import PulsePreferences from './PulsePreferences';
import UnsavedGuard from './UnsavedGuard';
import {CHANGED,inspectThisDevice} from '../lib/following-client';
const PREFS='fourth-down-alert-preferences-v1';
const CONTROL='fourth-down-push-control-v1';
type Control={id:string;token:string};
type Team={id:string;name:string};
type Props={teams:Team[]};
function read<T>(key:string,fallback:T):T {try{return JSON.parse(localStorage.getItem(key)||'null')??fallback;}catch{return fallback;}}
export default function AlertSettings({teams}:Props) {
 const tracker=usePortalUpdates();
 const [preferences,setPreferences]=useState(defaultAlertPreferences);
 const [config,setConfig]=useState<{available:boolean;publicKey:string|null}|null>(null);
 const [control,setControl]=useState<Control|null>(null);
 const [search,setSearch]=useState('');const [status,setStatus]=useState('');
 const [inspectionStatus,setInspectionStatus]=useState('');
 const [saved,setSaved]=useState(false);
 useEffect(()=>{
  function reveal(){
    const id=location.hash.slice(1);
    if(id!=='portal-alerts'&&id!=='favorite-teams')return;
    const section=document.getElementById(id);
    if(section instanceof HTMLDetailsElement)section.open=true;
    section?.scrollIntoView({block:'start'});
  }
  reveal();window.addEventListener('hashchange',reveal);
  return()=>window.removeEventListener('hashchange',reveal);
 },[]);
 useEffect(()=>{if(!saved)return;const timer=setTimeout(()=>setSaved(false),5000);return()=>clearTimeout(timer);},[saved]);
 const [busy,setBusy]=useState(false);const [ready,setReady]=useState(false);
 const [storageOk,setStorageOk]=useState(true);const [supported,setSupported]=useState(false);
 const [permission,setPermission]=useState<NotificationPermission>('default');
 const [desktop,setDesktop]=useState(false);
 const [browserSubscribed,setBrowserSubscribed]=useState<boolean|null>(null);
 const [renewalPending,setRenewalPending]=useState(false);
 const [capability,setCapability]=useState<'invalid'|'valid'|'unknown'>('unknown');
 const [dirty,setDirty]=useState(false);const working=useRef(false);const followingEdited=useRef(false);
 useEffect(()=>{
  const initial=normalizePreferences(read(DRAFT,read(PREFS,null)));setPreferences(initial);followingEdited.current=localStorage.getItem('fourth-down-follow-master-draft')==='true';
  setControl(read(CONTROL,null));setRenewalPending(!!localStorage.getItem(RENEWAL));
  if(localStorage.getItem('fourth-down-worker-pending')==='true')setStatus('Server settings are saved. Save Changes again to refresh this device’s delivery controls.');
  if(read<Control|null>(CONTROL,null)&&'serviceWorker' in navigator)void navigator.serviceWorker.getRegistration('/').then(reg=>reg?.update()).catch(()=>{});
  try{setDirty(localStorage.getItem(DRAFT)!==null||localStorage.getItem('fourth-down-alert-settings-pending-v1')==='true');}catch{}
  try {if(!localStorage.getItem(PREFS))localStorage.setItem(PREFS,JSON.stringify(initial));}catch{setStorageOk(false);}
  setDesktop(!/iPhone|iPad|iPod|Android/.test(navigator.userAgent)&&!(navigator.platform==='MacIntel'&&navigator.maxTouchPoints>1));
  setSupported('serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window);
  if('Notification' in window)setPermission(Notification.permission);
  fetch('/api/alerts/config',{cache:'no-store'}).then(r=>r.ok?r.json():Promise.reject()).then(setConfig).catch(()=>setConfig({available:false,publicKey:null}));
  if(read<Control|null>(CONTROL,null))void checkDeviceCapability().then(setCapability);
  setReady(true);
  function changed(e:StorageEvent) {
   if(e.key===PREFS&&!localStorage.getItem(DRAFT)){setPreferences(normalizePreferences(read(PREFS,null)));}
   if(e.key===CONTROL)setControl(read(CONTROL,null));
  if(read<Control|null>(CONTROL,null)&&'serviceWorker' in navigator)void navigator.serviceWorker.getRegistration('/').then(reg=>reg?.update()).catch(()=>{});
  }
  function inspectPermission() {
   if('Notification' in window)setPermission(Notification.permission);
   if('serviceWorker' in navigator)navigator.serviceWorker.getRegistration('/').then(reg=>reg?.pushManager.getSubscription()).then(sub=>setBrowserSubscribed(!!sub)).catch(()=>setBrowserSubscribed(false));
  }
  inspectPermission();window.addEventListener('focus',inspectPermission);
  const refresh=()=>{setControl(read(CONTROL,null));if(!localStorage.getItem(DRAFT))setPreferences(normalizePreferences(read(PREFS,null)));};window.addEventListener(CHANGED,refresh);
  window.addEventListener('storage',changed);return()=>{window.removeEventListener(CHANGED,refresh);window.removeEventListener('storage',changed);window.removeEventListener('focus',inspectPermission);};
 },[]);
 function change(next:AlertPreferences) {
  setPreferences(next);setDirty(true);setSaved(false);setStatus('');
  try{localStorage.setItem(DRAFT,JSON.stringify(next));localStorage.setItem('fourth-down-alert-settings-pending-v1','true');}catch{setStorageOk(false);setStatus('Browser storage is unavailable. Enable storage to keep settings and unsubscribe controls.');}
 }
 const choices=useMemo(()=>{
  const all=new Map([...preferences.favorites,...teams].map(t=>[t.id,t]));
  return [...all.values()].filter(t=>t.name.toLowerCase().includes(search.trim().toLowerCase())).sort((a,b)=>a.name.localeCompare(b.name));
 },[teams,preferences.favorites,search]);
 const active=!!control;
 const permissionLabel=!supported?'Not available in this browser':permission==='granted'?'Allowed':permission==='denied'?'Blocked':'Not requested';
 function discard(){localStorage.removeItem(DRAFT);localStorage.removeItem('fourth-down-follow-master-draft');followingEdited.current=false;localStorage.removeItem('fourth-down-alert-settings-pending-v1');setPreferences(normalizePreferences(read(PREFS,null)));setDirty(false);setSaved(false);setStatus('');}
 async function save():Promise<boolean> {
  if(working.current||!storageOk)return false;
  working.current=true;setBusy(true);setSaved(false);setStatus('');
  try{
   // A follow saved while this page is being edited remains authoritative.
   const latest=normalizePreferences(read(PREFS,null));const p={...preferences,following:{enabled:followingEdited.current?preferences.following?.enabled===true:latest.following?.enabled===true,items:latest.following?.items||[]}};
   // Browsing and saving teams also work on devices without a push service.
   if(!active&&!read<Control|null>(CONTROL,null)&&(!supported||config?.available===false||permission==='denied')){
    const next=normalizePreferences(p);
    localStorage.setItem(PREFS,JSON.stringify(next));
    localStorage.removeItem(DRAFT);
    localStorage.removeItem('fourth-down-alert-settings-pending-v1');
    localStorage.removeItem('fourth-down-follow-master-draft');
    followingEdited.current=false;
    setPreferences(next);setDirty(false);
    setStatus('Saved on this device. Push delivery is off.');
    window.dispatchEvent(new Event(CHANGED));
    return true;
   }
   const message=await persistNotifications(p);if('Notification' in window)setPermission(Notification.permission);setPreferences(normalizePreferences(read(PREFS,null)));setControl(read(CONTROL,null));setBrowserSubscribed(await navigator.serviceWorker?.getRegistration('/').then(reg=>reg?.pushManager.getSubscription()).then(Boolean).catch(()=>false));setDirty(false);followingEdited.current=false;localStorage.removeItem('fourth-down-follow-master-draft');if(message==='Saved. Your notification choices are confirmed by the server.'){setStatus('');setSaved(true);}else setStatus(message);return true;
  }catch(error){setStatus(error instanceof Error?error.message:'Could not save. Your changes are still here; retry.');return false;}
  finally{working.current=false;setBusy(false);}
 }
 async function enableDevice(){if(!hasAlerts(preferences)){setStatus('Choose the alerts you want below, then enable desktop notifications. Favorites and follows are saved separately for each browser.');return;}await save();}
 async function inspectDevice(){if(working.current)return;working.current=true;setBusy(true);setInspectionStatus('Reading this device and saving its report…');try{setInspectionStatus(await inspectThisDevice());}catch(e){setInspectionStatus(e instanceof Error?e.message:'Device inspection failed.');}finally{working.current=false;setBusy(false);}}
 async function testDelivery(mode?:'background'|'pulse'|'portal'|'portal-status') {
  if(!control||working.current)return;working.current=true;setBusy(true);
  try{if(mode!=='portal-status')await writeWorker(normalizePreferences(read(PREFS,null)),mode==='portal');const r=await fetch('/api/alerts/test',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({...control,mode})});const result=await r.json();setStatus(result.message||result.error||'Test could not be confirmed.');}
  catch{setStatus('Test delivery could not be confirmed.');}finally{working.current=false;setBusy(false);}
 }
 async function renewDevice(){
  if(working.current)return;working.current=true;setBusy(true);setStatus('Renewing this device while keeping your choices…');
  try{setStatus(await renewThisDevice());setControl(read(CONTROL,null));setPreferences(normalizePreferences(read(PREFS,null)));}
  catch(error){setStatus(error instanceof Error?error.message:'Renewal was not confirmed. Your choices are kept.');}
  finally{setRenewalPending(!!localStorage.getItem(RENEWAL));setBrowserSubscribed(await navigator.serviceWorker.getRegistration('/').then(reg=>reg?.pushManager.getSubscription()).then(Boolean).catch(()=>false));working.current=false;setBusy(false);}
 }
 async function recoverDevice(){
  if(working.current)return;working.current=true;setBusy(true);setStatus('Re-registering this browser while keeping your choices…');
  try{setStatus(await recoverStaleDevice());}
  catch(error){setStatus(error instanceof Error?error.message:'Re-registration was not confirmed. Your choices are kept; retry.');}
  finally{setControl(read(CONTROL,null));setCapability(await checkDeviceCapability());setBrowserSubscribed(await navigator.serviceWorker.getRegistration('/').then(reg=>reg?.pushManager.getSubscription()).then(Boolean).catch(()=>false));working.current=false;setBusy(false);}
 }
 async function unsubscribe() {
  if(working.current)return;working.current=true;setBusy(true);setStatus('');
  try{
   const off={...preferences,pulseNews:{teamNews:false,playerAvailability:false,rosterRecruiting:false,transferPortal:false,nationalNews:false},pulse:preferences.pulse?{...preferences.pulse,enabled:false}:undefined,following:{...preferences.following!,enabled:false},myTeams:{...preferences.myTeams,enabled:false},breaking:{...preferences.breaking,enabled:false}};
   change(off);
   if('serviceWorker' in navigator)await writeWorker(off);
   if(control){
    const r=await fetch('/api/alerts/subscription',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({action:'delete',...control})});
    if(!r.ok)throw Error('Server unsubscribe could not be confirmed. This device is muted; retry to remove the server subscription.');
   }
   if('serviceWorker' in navigator){const reg=await navigator.serviceWorker.getRegistration('/');const sub=await reg?.pushManager.getSubscription();if(sub)await sub.unsubscribe();}
   localStorage.setItem(PREFS,JSON.stringify(off));localStorage.removeItem(DRAFT);localStorage.removeItem(CONTROL);window.dispatchEvent(new Event(CHANGED));localStorage.removeItem('fourth-down-alert-settings-pending-v1');setControl(null);setBrowserSubscribed(false);setRenewalPending(false);setCapability('unknown');setDirty(false);setStatus('Unsubscribed from all alerts on this device. Your favorite teams are kept.');
  }catch(error){setStatus(error instanceof Error?error.message:'Could not confirm unsubscribe. Please retry.');}
  finally{working.current=false;setBusy(false);}
 }
 function category(group:'myTeams'|'breaking',key:string,value:boolean) {change({...preferences,[group]:{...preferences[group],[key]:value}});}
 function gameType(group:'favorites'|'following',type:string,value:boolean){const choices=preferences.gameAlerts||defaultGameAlerts();change({...preferences,gameAlerts:{...choices,[group]:{...choices[group],[type]:value}}});}
 const gameLabels={halftime:'Halftime scores',close:'Close game',upsetWatch:'Upset Watch',confirmedUpset:'Confirmed Upset',scoring:'Scoring updates'} as const;
 const gameChoices=(group:'favorites'|'following')=><div className="alertTypeChoices">{(Object.keys(gameLabels) as (keyof typeof gameLabels)[]).map(type=><label key={type}><input type="checkbox" aria-label={`${group==='following'?'Temporary follows':'Favorite teams'} · ${gameLabels[type]}`} checked={preferences.gameAlerts?.[group][type]===true} onChange={e=>gameType(group,type,e.target.checked)}/>{gameLabels[type]}</label>)}</div>;
 const subscribed=active&&browserSubscribed===true&&permission==='granted'&&capability!=='invalid'&&!renewalPending;
 const deviceLabel=!ready?'Checking this device…':permission==='denied'?'Blocked in device settings':
  !supported?'Open the installed app for push':active&&!subscribed?'Check device & delivery below':
  !config?'Checking delivery…':!config.available?'Delivery unavailable here':subscribed?'Enabled on this device':'Off on this device';
 const newsOptions=[
   ['newsTransfer',ArrowRightLeft,'Transfer portal tracker',tracker.pending?'Checking tracker…':tracker.automatic?'New reports and moves for teams you follow':'Tests available · Automatic alerts wait for verified portal data'],
   ['newsRecruiting',GraduationCap,'Recruiting',tracker.automatic?'Commitments and signings':'Commitments, signings and portal headlines'],
   ['newsAvailability',HeartPulse,'Injuries & availability','Player status updates'],
   ['newsTeam',Newspaper,'Team news','Breaking stories for your teams'],
   ['newsNational',Radio,'National news','Major stories across college football']
 ] as const;
 const canTest=subscribed&&!dirty&&!busy&&config?.available===true;
 function turnOff(){
  if(window.confirm('Turn off all alerts on this device? This clears alert selections and keeps your favorite teams.'))void unsubscribe();
 }
 return <section id="alerts" className="alertSettings fdAlerts" aria-labelledby="alert-settings-heading">
  <UnsavedGuard dirty={dirty} save={save} discard={discard} busy={busy}/>
  <div className="fdAlertsTitle"><h2 id="alert-settings-heading">Notifications</h2></div>
  <div className="notificationSave"><p role="status" aria-live="polite" aria-atomic="true">{saved?<><span aria-hidden="true">✓ </span>Saved<span className="srOnly">. Server confirmed your changes.</span></>:status?<a href="#notification-feedback">{dirty?'Not saved':status.startsWith('Saved on this device')?'Saved locally':'Review'}</a>:dirty&&!busy?'Unsaved changes':'This device'}</p><button aria-describedby={status?'notification-feedback':undefined} disabled={!ready||busy||!storageOk} onClick={save}>{busy?'Saving…':'Save Changes'}</button></div>
  {status&&<p id="notification-feedback" className="notificationFeedback" role="alert" tabIndex={-1}>{status}</p>}
  <div className="fdDeviceRow">
    {subscribed?<Bell size={20}/>:<BellOff size={20}/>}
    <div><b>Push notifications</b><small role="status">{deviceLabel}</small></div>
    {active?<button disabled={busy||dirty} onClick={turnOff}>Turn off</button>:
      <button disabled={!ready||busy||!supported||permission==='denied'||!storageOk||!config?.available} onClick={enableDevice}>Enable</button>}
  </div>
  {ready&&config&&!config.available&&<p className="alertHint">Push delivery is unavailable in this environment. Your installed app has its own settings.</p>}
  <button className="fdFavJump" type="button" onClick={()=>{
   const picker=document.querySelector<HTMLDetailsElement>('#favorite-teams');
   if(picker){picker.open=true;picker.scrollIntoView({block:'start'});picker.querySelector<HTMLInputElement>('input[type=search]')?.focus({preventScroll:true});}
  }}><Star size={17}/><span>{preferences.favorites.length?preferences.favorites.slice(0,2).map(t=>t.name).join(' · ')+(preferences.favorites.length>2?' +'+(preferences.favorites.length-2):''):'Choose favorite teams'}</span><b>Manage</b></button>
  <div id="portal-alerts" className="fdTopics">
   <fieldset disabled={!ready||busy}><legend>News &amp; transfers</legend>
    {newsOptions.map(([type,Icon,title,description])=>{
     const key=pulseNewsSetting(type);
     return <label className="fdTopic" key={type}>
       <Icon aria-hidden="true" size={19}/><span><b>{title}</b><small>{description}</small></span>
       <input type="checkbox" role="switch" aria-label={pulseNewsLabels[type]}
       checked={(preferences.pulseNews??pulseNewsDefaults)[key]}
       onChange={e=>change({...preferences,pulseNews:{...(preferences.pulseNews??pulseNewsDefaults),[key]:e.target.checked}})}/>
     </label>;
    })}
    {preferences.pulseNews?.transferPortal&&<>
      <p>{!config?.available||!supported?'Test delivery in the installed app with push enabled.':!preferences.favorites.length?'Add a favorite team to test delivery.':dirty||!active?'Save changes before testing.':'Send a test for '+preferences.favorites[0].name+' to this device only.'}</p>
      <div className="alertActions">
        <button type="button" disabled={!canTest||!preferences.favorites.length} onClick={()=>testDelivery('portal')}>Send transfer test</button>
        <button type="button" disabled={!canTest} onClick={()=>testDelivery('portal-status')}>Check test result</button>
      </div>
      {status&&<p role="status">{status}</p>}
    </>}
   </fieldset>
  </div>
  <details className="notificationSection"><summary>National game alerts<span className="settingDisclosure" aria-hidden="true"/></summary><PulsePreferences value={preferences.pulse} disabled={!ready||busy} onChange={pulse=>change({...preferences,pulse})}/></details>
  <details className="notificationSection"><summary>Temporary follows<span className="settingDisclosure" aria-hidden="true"/></summary><fieldset className="followingAlert" disabled={!ready||busy}><legend>Temporary Following</legend><label className="alertToggle"><input type="checkbox" checked={preferences.following?.enabled===true} onChange={e=>{followingEdited.current=true;localStorage.setItem('fourth-down-follow-master-draft','true');change({...preferences,following:{items:preferences.following?.items||[],enabled:e.target.checked}});}}/><span><b>Following alerts</b><small>Choose defaults for follows without individual choices. Manage each follow in Following. Independent of permanent favorites and rankings.</small></span></label><p>Game and team dialogs have individual choices. This switch pauses all follow alerts.</p><div className="alertTypeChoices">{(['kickoff','final'] as const).map(type=><label key={type}><input type="checkbox" aria-label={`Temporary follows · ${type==='kickoff'?'Kickoff confirmed':'Final scores'}`} checked={preferences.gameAlerts?.following[type]!==false} onChange={e=>gameType('following',type,e.target.checked)}/>{type==='kickoff'?'Kickoff confirmed':'Final scores'}</label>)}</div>{gameChoices('following')}</fieldset></details>
  <div className="alertCategories">
   <details className="notificationSection" id="favorite-teams"><summary>Favorite teams &amp; game alerts<span className="settingDisclosure" aria-hidden="true"/></summary><fieldset disabled={!ready||busy}><legend>My Teams</legend>
    <label className="alertToggle"><input type="checkbox" checked={preferences.myTeams.enabled} onChange={e=>category('myTeams','enabled',e.target.checked)}/><span><b>My Teams alerts</b><small>Only the teams you choose.</small></span></label>
    <div className="alertTypeChoices">
     <label><input type="checkbox" checked={preferences.myTeams.kickoff} onChange={e=>category('myTeams','kickoff',e.target.checked)}/> Kickoff confirmed</label>
     <label><input type="checkbox" checked={preferences.myTeams.final} onChange={e=>category('myTeams','final',e.target.checked)}/> Final scores</label>
    </div>
    {gameChoices('favorites')}
    <details className="alertPolicy"><summary>Game alert details</summary><p>Kickoff follows confirmed live status; final scores require a verified final. Scoring updates report verified score changes, at most once every ten minutes. Close game: within eight points in the final five minutes, or overtime. These options apply to permanent favorites independently of temporary follows.</p></details>
    <label className="teamSearch">Find your teams<input type="search" value={search} onChange={e=>setSearch(e.target.value)} placeholder="Search by team name"/></label>
    <p className="alertHint">{preferences.favorites.length} of 20 teams selected · Choose from all {teams.length} programs.</p>
    <div className="favoriteChips">{preferences.favorites.map(t=><button key={t.id} onClick={()=>change({...preferences,favorites:preferences.favorites.filter(x=>x.id!==t.id)})} aria-label={`Remove ${t.name}`}>{t.name} ×</button>)}</div>
    <div className="favoriteList" role="group" aria-label="Favorite teams">{choices.map(t=><label key={t.id}><input type="checkbox" checked={preferences.favorites.some(x=>x.id===t.id)} disabled={!preferences.favorites.some(x=>x.id===t.id)&&preferences.favorites.length>=20} onChange={e=>change({...preferences,favorites:e.target.checked?[...preferences.favorites,t]:preferences.favorites.filter(x=>x.id!==t.id)})}/>{t.name}</label>)}{!choices.length&&<p className="alertHint">{teams.length?'No matching teams. Try another name.':'Team choices appear once the live feed loads.'}</p>}</div>
   </fieldset></details>
   <details className="notificationSection"><summary>Breaking CFP News<span className="settingDisclosure" aria-hidden="true"/></summary><fieldset disabled={!ready||busy}><legend>Breaking CFP News</legend>
    <label className="alertToggle"><input type="checkbox" checked={preferences.breaking.enabled} onChange={e=>category('breaking','enabled',e.target.checked)}/><span><b>Breaking CFP News alerts</b><small>Independent of your favorite teams.</small></span></label>
    <div className="alertTypeChoices">
     <label><input type="checkbox" checked={preferences.breaking.upsets} onChange={e=>category('breaking','upsets',e.target.checked)}/> Confirmed major upsets</label>
     <label><input type="checkbox" checked={preferences.breaking.developments} onChange={e=>category('breaking','developments',e.target.checked)}/> Verified playoff developments</label>
     <label><input type="checkbox" checked={preferences.breaking.ap} onChange={e=>category('breaking','ap',e.target.checked)}/> New AP Top 25</label>
     <label><input type="checkbox" checked={preferences.breaking.coaches} onChange={e=>category('breaking','coaches',e.target.checked)}/> New Coaches Poll</label>
     <label><input type="checkbox" checked={preferences.breaking.cfp} onChange={e=>category('breaking','cfp',e.target.checked)}/> New CFP committee rankings</label>
    </div>
    <details className="alertPolicy"><summary>How we verify breaking alerts</summary><p className="alertHint">Major upset means a confirmed final in which a provider-ranked top-10 team loses to an unranked team or one ranked at least 10 places lower. No alerts during a possible upset.</p>
    <p className="alertHint">Playoff developments require an editor-verified report linked to an official or established source. Rankings alerts require a new published edition. No projections, rumors, historical catch-up alerts, or substitution between polls.</p></details>
   </fieldset></details>
  </div>
  <details className="alertPolicy"><summary>Game alert rules & repeat limits</summary><p>Close game: margin of eight points or less in the final five minutes of Q4, or overtime. Upset Watch: in that same late window, an AP top-10 team leads by eight or less, is tied, or trails an unranked team or one at least ten places lower. Confirmed Upset requires a verified final and winner.</p><p>AP rankings are frozen for each game from the published pregame or first-quarter edition. Missing AP data means no new upset alerts; Coaches and CFP are not substituted. Halftime requires ESPN’s halftime state and scores. Scoring updates may combine multiple scores between checks and are limited to one per game every ten minutes.</p><p>Close game and Upset Watch share one alert per regulation/overtime phase and a five-minute game cooldown. At most six optional live alerts per device in a rolling 15-minute window. Kickoff, finals and ranking publications keep their own event identities. All new types stay off until selected and saved.</p></details>
  <details className="notificationSection" id="device-delivery"><summary>Device &amp; delivery<span className="settingDisclosure" aria-hidden="true"/></summary><div className="alertDelivery">
   <p className="permissionStatus">Notification permission: <b>{ready?permissionLabel:'Checking…'}</b></p>
   <b>{!ready?'Checking this device…':active&&browserSubscribed===false?'Saved subscription needs renewal. Your choices are kept.':active?dirty?'Settings changed · save to update delivery':'Subscribed on this device':'No active subscription on this device'}</b>
   {ready&&!supported&&<p>This browser cannot enable push here. On iPhone, open the installed Home Screen app first.</p>}
   {ready&&config&&!config.available&&<p>{active?'Background checks are temporarily unavailable. Your subscription is saved, but delivery cannot currently be confirmed.':'Background delivery is being set up. Your choices are saved; alerts are not active yet.'}</p>}
   {!storageOk&&<p role="alert">Browser storage is blocked. Persistent settings and alert controls require storage.</p>}
   {permission==='denied'&&<p>Notifications are blocked in browser or device settings. No permission prompts will be repeated automatically.</p>}
   {(active&&(browserSubscribed===false||renewalPending))&&<div className="alertActions"><button disabled={busy||dirty||permission!=='granted'||!storageOk} onClick={renewDevice}>Renew this device &amp; test Pulse</button></div>}
   <div className="alertActions">{active&&<button disabled={busy||dirty||permission!=='granted'||browserSubscribed!==true} onClick={()=>testDelivery()}>Send test notification</button>}{active&&<button disabled={busy||dirty||permission!=='granted'||browserSubscribed!==true} onClick={()=>testDelivery('background')}>Send background test</button>}{active&&<button disabled={busy||dirty||permission!=='granted'||browserSubscribed!==true||!preferences.favorites.length||preferences.pulseNews?.playerAvailability===false} onClick={()=>testDelivery('pulse')}>Test Pulse injury alert</button>}</div>
   {active&&<p>To turn off one category or alert type, uncheck it and save alert settings. Disabling stops alerts only for this browser or device and keeps your favorites.</p>}
   {!hasAlerts(preferences)&&ready&&<p>Select a category and at least one alert type. My Teams also needs a favorite team.</p>}
   {active&&capability==='invalid'&&<div className="alertActions"><p role="status">Not authorized / expired: the server no longer accepts this device’s saved controls. Your local choices and unsaved changes are kept.</p><button disabled={busy||permission!=='granted'||!storageOk||!config?.available} onClick={recoverDevice}>Re-register this device</button></div>}
   <div className="alertActions"><button disabled={!ready||busy} onClick={inspectDevice} aria-describedby="device-inspection-status">Inspect this device</button></div><p id="device-inspection-status" role="status" aria-live="polite" aria-atomic="true">{inspectionStatus}</p><p className="alertHint">Read saved follow timestamps and delivery diagnostics from this browser or installed app. This does not change settings, request permission, or send a test.</p><details className="alertPolicy"><summary>Delivery & privacy</summary><p>Push may be delayed by your browser, device, or the feed. A single event matching both categories produces one notification. Clearing browser data removes these local controls; you can always revoke notifications in device settings.</p></details>

  {desktop&&<details><summary>Browser &amp; background delivery help</summary><p>No installation required. Choose alerts below; Enable saves those choices for this browser. Each device and browser has its own subscription and preferences; enabling or disabling this browser does not change your iPhone.</p><p>Chrome, Edge and Firefox support standard Web Push where enabled. Safari requires compatible macOS and Safari versions (Safari 16.1+ on macOS Ventura or later). Browser capability checks determine availability.</p><p>Closing this tab can still allow delivery. Fully quitting the browser, sleeping the computer, private browsing, enterprise policies, Focus / Do Not Disturb, battery settings and OS notification permissions may delay or block it. Firefox normally needs to remain running. Check macOS System Settings → Notifications or Windows Settings → System → Notifications as well as this browser’s site permissions.</p><p>A successful test submission means the push provider accepted it, not that the computer displayed it. Use Inspect this device below for worker and display acknowledgments; only you can confirm seeing the OS notification.</p></details>}
  </div></details>
 </section>;
}
