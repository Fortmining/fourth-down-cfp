const WORKER_BUILD='portal-ready-20261227';
// Push only: never intercept or cache scores, rankings, API requests, or pages.
function openAlertsDb() {
 return new Promise((resolve,reject)=>{
  const request=indexedDB.open('fourth-down-alerts',2);
  request.onupgradeneeded=()=>{for(const name of ['seen','settings'])if(!request.result.objectStoreNames.contains(name))request.result.createObjectStore(name);};
  request.onsuccess=()=>resolve(request.result);request.onerror=()=>reject(request.error);
 });
}
function selected(message,p) {
 if(!p)return false;
 const news=p.pulseNews||{};
 if(message.test===true&&Object.entries({teamNews:true,playerAvailability:true,rosterRecruiting:false,transferPortal:false,nationalNews:true}).some(([key,value])=>news[key]??value))return true;
 if(message.test===true)return !!(p.myTeams?.enabled||p.breaking?.enabled||p.following?.enabled||p.pulse?.enabled);
 const types=Array.isArray(message.types)?message.types:[];
 const newsTeam=message.teamIds?.some(id=>p.favorites?.some(t=>t.id===id)||p.following?.items?.some(f=>f.kind==='team'&&f.id===id&&f.createdAt<=message.observedAt&&f.expiresAt>Date.now()));
 if((types.includes('newsNational')&&news.nationalNews!==false)||(newsTeam&&(
  (types.includes('newsTeam')&&news.teamNews!==false)||
  (types.includes('newsAvailability')&&news.playerAvailability!==false)||
  (types.includes('newsTransfer')&&news.transferPortal===true)||
  (types.includes('newsRecruiting')&&news.rosterRecruiting===true))))return true;
 const gameId=/^game:([^:]+):/.exec(message.id)?.[1];
 const extras=['halftime','close','upsetWatch','confirmedUpset','scoring'];
 const followsType=f=>types.some(t=>f.alerts ? f.alerts[t]===true : (t==='kickoff'||t==='final'?p.gameAlerts?.following?.[t]!==false:extras.includes(t)&&p.gameAlerts?.following?.[t]===true));
 const followed=p.following?.enabled&&p.following.items?.some(f=>followsType(f)&&f.createdAt<=(message.eligibilityAt??message.observedAt)&&f.expiresAt>Date.now()&&(f.duration==='game'?f.gameId===gameId:f.kind==='team'&&message.teamIds?.includes(f.id)));
 const team=p.myTeams?.enabled&&Array.isArray(message.teamIds)&&message.teamIds.some(id=>p.favorites?.some(t=>t.id===id));
 const favorite=team&&((p.myTeams.kickoff&&types.includes('kickoff'))||(p.myTeams.final&&types.includes('final'))||extras.some(t=>types.includes(t)&&p.gameAlerts?.favorites?.[t]===true));
 const breaking=p.breaking?.enabled&&((p.breaking.upsets&&types.includes('upset'))||(p.breaking.developments&&types.includes('development'))||['ap','coaches','cfp'].some(t=>p.breaking[t]&&types.includes(t)));
 const already=p.favorites?.some(t=>message.teamIds?.includes(t.id))||p.following?.items?.some(f=>f.expiresAt>Date.now()&&(f.duration==='game'?f.gameId===gameId:f.kind==='team'&&message.teamIds?.includes(f.id)));
 const national=p.pulse?.enabled&&types.some(t=>['pulseUpset','pulseFinal','pulseClose','pulseInteresting'].includes(t)?p.pulse.categories?.[t]===true:['ap','coaches','cfp'].includes(t)&&p.pulse.rankings?.[t]===true);
 const invite=types.some(t=>['pulseUpset','pulseClose','pulseInteresting'].includes(t));
 return !!(followed||favorite||breaking||(national&&(!invite||(!already&&message.discovery?.expiresAt>Date.now()))));
}
// Diagnostic facts only: selected() above remains the delivery authority.
function selectionScope(message,p) {
 const types=Array.isArray(message.types)?message.types:[],gameId=/^game:([^:]+):/.exec(message.id)?.[1],cutoff=message.eligibilityAt??message.observedAt;
 const follows=Array.isArray(p?.following?.items)?p.following.items:[],matching=follows.filter(f=>f&&(f.duration==='game'?f.gameId===gameId:f.kind==='team'&&message.teamIds?.includes(f.id)));
 const extras=['halftime','close','upsetWatch','confirmedUpset','scoring'];
 const chosen=f=>types.some(t=>f.alerts?f.alerts[t]===true:(t==='kickoff'||t==='final'?p?.gameAlerts?.following?.[t]!==false:extras.includes(t)&&p?.gameAlerts?.following?.[t]===true));
 return {settingsPresent:!!p,finalEnabled:p?.myTeams?.final===true,favoriteMatch:message.teamIds?.some(id=>p?.favorites?.some(t=>t.id===id))===true,favoriteEnabled:p?.myTeams?.enabled===true,kickoffEnabled:p?.myTeams?.kickoff===true,categoryEnabled:types.some(t=>p?.gameAlerts?.favorites?.[t]===true),followingEnabled:p?.following?.enabled===true,
  followingMatch:matching.length>0,followingCategoryEnabled:matching.some(chosen),followingCreatedBeforeEvent:matching.some(f=>chosen(f)&&f.createdAt<=cutoff),followingUnexpired:matching.some(f=>chosen(f)&&f.createdAt<=cutoff&&f.expiresAt>Date.now()),
  payloadObservedAtValid:Number.isFinite(message.observedAt),payloadEligibilityAtValid:Number.isFinite(message.eligibilityAt),payloadTeamIdsValid:Array.isArray(message.teamIds)&&message.teamIds.every(id=>typeof id==='string'),followingCount:Math.min(follows.length,40),matchingFollowCount:Math.min(matching.length,40)};
}
self.addEventListener('install',()=>self.skipWaiting());
self.addEventListener('activate',event=>event.waitUntil(self.clients.claim()));
self.addEventListener('message',event=>{
 if(event.data?.type==='alert-diagnostics'){
  event.waitUntil((async()=>{let db;try{
   db=await openAlertsDb();const p=await new Promise((resolve,reject)=>{const tx=db.transaction('settings','readonly'),get=tx.objectStore('settings').get('preferences');get.onsuccess=()=>resolve(get.result);get.onerror=reject;});
   event.ports[0]?.postMessage({portalVersion:1,pulseNewsVersion:1,workerBuild:WORKER_BUILD,settingsPresent:!!p,pulseSelected:!!event.data.probe&&selected(event.data.probe,p)});
  }catch{event.ports[0]?.postMessage({portalVersion:1,pulseNewsVersion:1,workerBuild:WORKER_BUILD,settingsPresent:false,pulseSelected:false});}finally{db?.close();}})());return;
 }
 if(event.data?.type!=='alert-preferences')return;
 event.waitUntil((async()=>{
  try{
   const db=await openAlertsDb();
   await new Promise((resolve,reject)=>{const tx=db.transaction('settings','readwrite');tx.objectStore('settings').put(event.data.preferences,'preferences');tx.oncomplete=resolve;tx.onabort=reject;});
   db.close();event.ports[0]?.postMessage({ok:true,portalVersion:1,pulseNewsVersion:1});
  }catch{event.ports[0]?.postMessage({ok:false});}
 })());
});
// Telemetry never gates showing an eligible notification. The received request runs
// alongside local checks; terminal outcomes are reported after display/suppression.
async function reportOutcome(message,outcome,receivedAt,scope) {
 if(!/^[a-f0-9]{64}$/.test(message.receipt||''))return;
 try{await fetch(outcome==='displayed'?'/api/alerts/receipt':'/api/alerts/receipt-status',{method:'POST',headers:{'Content-Type':'application/json'},...(typeof AbortSignal!=='undefined'&&AbortSignal.timeout?{signal:AbortSignal.timeout(2500)}:{}),body:JSON.stringify({receipt:message.receipt,outcome,receivedAt,scope,workerVersion:'0.8.6',workerBuild:WORKER_BUILD,platform:typeof navigator==='undefined'?'unknown':/iPhone|iPad|iPod/.test(navigator.userAgent)?'ios':/Macintosh/.test(navigator.userAgent)?'macos':'other',openClients:await self.clients.matchAll({type:'window',includeUncontrolled:true}).then(t=>Math.min(t.length,1000)).catch(()=>null)})});}catch{}
}
let claimQueue=Promise.resolve();
function claimSeen(message) {
 const job=claimQueue.then(async()=>{
  for(let attempt=0;attempt<2;attempt++){
   let db;
   try{
    db=await openAlertsDb();
    const claimed=await new Promise((resolve,reject)=>{
     const tx=db.transaction('seen','readwrite'),store=tx.objectStore('seen'),get=store.get(message.id);let fresh=false;
     get.onsuccess=()=>{if(!get.result||(/^pulse-news:/.test(message.id)&&Date.now()-get.result>=14*86400000)){store.put(Date.now(),message.id);fresh=true;}};
     tx.oncomplete=()=>resolve(fresh);tx.onabort=()=>reject(tx.error||Error('Claim aborted'));tx.onerror=()=>{};
    });
    return claimed;
   }catch{}finally{db?.close();}
  }
  return null;
 });
 claimQueue=job.then(()=>{},()=>{});return job;
}
self.addEventListener('push',event=>{
 if(!event.data)return;
 event.waitUntil((async()=>{
  let message;try{message=event.data.json();}catch{return;}
  if(!message.id||!message.title||!message.body)return;
  const receivedAt=Date.now(),received=reportOutcome(message,'received',receivedAt);
  const report=async(outcome,scope)=>{await received;await reportOutcome(message,outcome,receivedAt,scope);};
  if(message.expiresAt!==undefined&&(!Number.isFinite(message.expiresAt)||Date.now()>=message.expiresAt)){await report('expired');return;}
  let db,preferences;
  try{db=await openAlertsDb();preferences=await new Promise((resolve,reject)=>{const tx=db.transaction('settings','readonly');const get=tx.objectStore('settings').get('preferences');get.onsuccess=()=>resolve(get.result);get.onerror=reject;});}
  catch{db?.close();await report('storage-failed');return;}
  const scope=selectionScope(message,preferences);
  if(!selected(message,preferences)){db.close();await report('not-selected',scope);return;}
  db.close();
  // Serial atomic write claims avoid competing background IDB transactions on
  // iOS. A rejected/aborted transaction is rolled back and can be retried once.
  const fresh=await claimSeen(message);
  if(fresh===null){await report('storage-failed',scope);return;}
  if(!fresh){await report('duplicate',scope);return;}
  try{await self.registration.showNotification(message.title,{body:message.body,icon:'/icons/icon-192.png',badge:'/icons/icon-192.png',tag:message.id,data:{url:message.url},actions:[{action:'settings',title:'Alert settings'}]});}
  catch{
   // A rejected display is safe to retry. Keep successful and ambiguous displays
   // claimed, and never discard a concurrent successful notification.
   try{const retryDb=await openAlertsDb();await new Promise((resolve,reject)=>{const tx=retryDb.transaction('seen','readwrite');tx.objectStore('seen').delete(message.id);tx.oncomplete=resolve;tx.onabort=reject;});retryDb.close();}catch{}
   await report('display-failed',scope);return;
  }
  await report('displayed',scope);
 })());
});
self.addEventListener('notificationclick',event=>{
 event.notification.close();
 event.waitUntil((async()=>{
  let target=new URL('/#alerts',self.location.origin);
  if(event.action!=='settings')try{const candidate=new URL(event.notification.data?.url||'/',self.location.origin);if(candidate.protocol==='https:'&&(candidate.origin===self.location.origin||['www.espn.com','www.afca.com','apnews.com','collegefootballplayoff.com','www.ncaa.com','ncaa.com'].includes(candidate.hostname)))target=candidate;}catch{}
  const tabs=await self.clients.matchAll({type:'window',includeUncontrolled:true});
  for(const tab of tabs)if(new URL(tab.url).origin===target.origin){await tab.navigate(target.href);await tab.focus();return;}
  await self.clients.openWindow(target.href);
 })());
});
