import {pulseNewsTypes} from '../../../lib/pulse-news-preferences';
import {pushDeliveryPolicy,safePushRetry,receiptHealth,pushRetryAt,type PendingPush,type RetryAlert} from '../../../lib/push-delivery-policy';
import {loadPulseNewsAlerts} from '../../../lib/pulse-news-dispatch';
import {recoverRankings,personalizeCfpEdition} from '../../../lib/ranking-recovery';
import {derivePulse,pulseBudgetAllows,nationalSelected,type PulseBudget} from '../../../lib/pulse';
import {recordNotification} from '../../../lib/notification-history';
import {outlookSnapshot,compareOutlooks} from '../../../lib/outlook-snapshots';
import { after, NextResponse } from 'next/server';
import { randomBytes } from 'node:crypto';
import webpush from 'web-push';
import {loadLiveFeed,changedGameIds} from '../../../lib/live-feed';
import { alertFeedGate,deriveAlertEvents,selectedEvent,hasAlerts,remainingFollows,type AlertFeed,type ConfirmedDevelopment } from '../../../lib/alerts';
import { appendDeliveryAudit,appendKickoffAudit,appendSchedulerAudit,cronAuthorized,loadSubscription,pushConfigured,redis,SUBS,tokenHash,type SavedSubscription } from '../../../lib/push-store';
import {kickoffFeedObservations,kickoffObservations,notificationEligibility} from '../../../lib/kickoff-diagnostics';
import {deriveGameAlerts,gameAlertRate} from '../../../lib/game-alerts';
import {recoverKickoffs} from '../../../lib/kickoff-recovery';
import developments from '../../../data/confirmed-developments.json';
export const dynamic='force-dynamic';
export const maxDuration=300;
export async function GET(request:Request) {
 return dispatch(request);
}

// Stay within one scheduler interval. Never hold the dispatch lock while
// sleeping or start a second watcher from a follow-up check.
async function watchGames(request:Request,started:number,games:AlertFeed['games']){
 let checks=0,errors=0;
 for(let tick=1;tick<=11&&games.length;tick++){
  const wait=started+tick*20000-Date.now();
  if(wait<0)continue;
  await new Promise(resolve=>setTimeout(resolve,wait));
  if(Date.now()-started>225000)break;
  try{
   const ids=await changedGameIds(games);
   checks++;
   if(!ids.length)continue;
   console.info('Game transition',JSON.stringify({ids,tick}));
   const response=await dispatch(request,feed=>{
    const next=feed.games.filter(g=>games.some(prev=>prev.id===g.id)&&g.status!=='post');
    if(feed.scoreboardAvailable)games=next;
   });
   if(!response.ok)errors++;
  }catch{errors++;}
 }
 console.info('Game watch complete',JSON.stringify({checks,errors}));
}

async function dispatch(request:Request,observed?:(feed:AlertFeed)=>void) {
 const json=(body:unknown,status=200)=>NextResponse.json(body,{status,headers:{'Cache-Control':'no-store'}});
 if(!cronAuthorized(request))return json({error:'Not authorized'},401);
 if(!pushConfigured())return json({error:'Push configuration incomplete'},503);
 const owner=randomBytes(16).toString('hex');
 const lock='fd:v05:dispatch-lock';let locked=false;
 const startedAt=Date.now(),runId=owner.slice(0,12);let stage='acquire-lock',auditHealthy=true;
 const schedulerAudit=async(entry:Record<string,unknown>)=>{if(!await appendSchedulerAudit({runId,startedAt,...entry}))auditHealthy=false;};
 const deliveryAudit=async(id:string,entry:Record<string,unknown>)=>{if(typeof entry.eventId==='string'&&/^game:\d+:/.test(entry.eventId))console.info('Game delivery',JSON.stringify({runId,event:entry.eventId,kind:entry.kind,status:entry.status,types:entry.types}));
 const ok=await appendDeliveryAudit(id,entry);if(!ok)auditHealthy=false;return ok;};
 try {
  locked=!!await redis('SET',lock,owner,'NX','EX',120);if(!locked){await schedulerAudit({kind:'run-skipped',reason:'dispatch-lock-held'});return json({skipped:'Already running'});}
  webpush.setVapidDetails(process.env.VAPID_SUBJECT!,process.env.VAPID_PUBLIC_KEY!,process.env.VAPID_PRIVATE_KEY!);
  stage='background-tests';const backgroundTests=await deliverBackgroundTests();
  stage='fetch-feed';
  const resumeCapture=process.env.FOURTH_DOWN_RESUME_RELEASE==='confirmed-2026-v1'?{} as {batch?:import('../../../lib/playoff/current-resume-producer').CapturedResumeBatch}:undefined;
  const response=await loadLiveFeed({forAlerts:true,...(resumeCapture?{resumeCapture}:{})});if(!response.ok)throw Error('Feed unavailable');
  const feed=await response.json() as AlertFeed;
  const previous=await redis('GET','fd:v05:baseline');
  const prior=previous?JSON.parse(previous) as AlertFeed:null;const observedAt=Date.now();
  const precedingCheck=await redis('GET','fd:v05:last-check');
  const previousRun=precedingCheck?JSON.parse(precedingCheck):null;
  const auditInterval=30*60_000;
  const periodicAudit=!Number.isFinite(Date.parse(previousRun?.at))||Math.floor(observedAt/auditInterval)!==Math.floor(Date.parse(previousRun.at)/auditInterval);
  const context={sourceFetch:feed.sourceFetch??null,previousFeedAt:prior?.updatedAt??null,currentFeedAt:feed.updatedAt,baselineAgeMs:prior?observedAt-Date.parse(prior.updatedAt):null,currentFeedAgeMs:observedAt-Date.parse(feed.updatedAt),pollGapMs:precedingCheck?observedAt-Date.parse(JSON.parse(precedingCheck).at):null,feedGate:alertFeedGate(prior,feed,observedAt),warnings:feed.warnings??[],scoreboardAvailable:feed.scoreboardAvailable??null,scoreboardDate:feed.scoreboardDate??null};
  stage='kickoff-recovery';
  let recovery:ReturnType<typeof recoverKickoffs>|null=null;
  try{
   const stored=await redis('GET','fd:v062:kickoff-state');
   recovery=recoverKickoffs(prior,feed,stored?JSON.parse(stored):null,observedAt);
   await redis('SET','fd:v062:kickoff-state',JSON.stringify(recovery.memory),'EX',2*86400);
  }catch{auditHealthy=false;await schedulerAudit({kind:'kickoff-recovery-unavailable'});}
  stage='game-alerts';let gameAlerts:ReturnType<typeof deriveGameAlerts>|null=null;
  try{const stored=await redis('GET','fd:v07:game-state');gameAlerts=deriveGameAlerts(prior,feed,stored?JSON.parse(stored):null,observedAt);await redis('SET','fd:v07:game-state',JSON.stringify(gameAlerts.state),'EX',2*86400);}catch{auditHealthy=false;await schedulerAudit({kind:'game-alert-state-unavailable'});}
  // Versioned, complete poll-position snapshots are groundwork, never CFP predictions.
  try{
   const snapshot=outlookSnapshot(feed,observedAt);if(snapshot){
    const fingerprint=JSON.stringify([snapshot.modelVersion,snapshot.season,snapshot.edition,snapshot.teams]);
    const rawCandidate=await redis('GET','fd:v08:outlook-candidate'),candidate=rawCandidate?JSON.parse(rawCandidate):null;
    if(candidate?.fingerprint===fingerprint&&candidate.at<observedAt&&observedAt-candidate.at<=600000){
     const rawStable=await redis('GET','fd:v08:outlook'),stable=rawStable?JSON.parse(rawStable):null;
     if(stable?.snapshot.id===snapshot.id&&stable.fingerprint&&stable.fingerprint!==fingerprint){await schedulerAudit({kind:'outlook-same-edition-correction-held'});}else{
     const comparison=stable?.snapshot.id===snapshot.id?stable.comparison:compareOutlooks(stable?.snapshot??null,snapshot);
     await redis('SET','fd:v08:outlook',JSON.stringify({snapshot,comparison,fingerprint}),'EX',9*86400);
     if(stable?.snapshot.id!==snapshot.id){await redis('LPUSH','fd:v08:outlook-history',JSON.stringify({snapshot,comparison,fingerprint}));await redis('LTRIM','fd:v08:outlook-history',0,9);await redis('EXPIRE','fd:v08:outlook-history',30*86400);}
     }
    }
    await redis('SET','fd:v08:outlook-candidate',JSON.stringify({fingerprint,at:observedAt}),'EX',660);
   }
  }catch{auditHealthy=false;await schedulerAudit({kind:'outlook-snapshot-unavailable'});}
  let rankingEvents:import('../../../lib/alerts').AlertEvent[]=[];
  try{const raw=await redis('GET','fd:v08:ranking-state');const ranked=recoverRankings(prior,feed,raw?JSON.parse(raw):null,observedAt);await redis('SET','fd:v08:ranking-state',JSON.stringify(ranked.state),'EX',14*86400);rankingEvents=ranked.events;}catch{auditHealthy=false;await schedulerAudit({kind:'ranking-recovery-unavailable'});rankingEvents=deriveAlertEvents(prior,feed,[],observedAt).filter(e=>e.types.some(t=>['ap','coaches'].includes(t))&&prior?.polls.some(p=>p.id===e.types[0]&&p.status==='available'));}
  let pulseEvents:import('../../../lib/alerts').AlertEvent[]=[];
  try{pulseEvents=derivePulse(feed,gameAlerts?.state??null,gameAlerts?.events||[],observedAt);}catch{auditHealthy=false;await schedulerAudit({kind:'pulse-detection-unavailable'});}
  const merged=new Map<string,import('../../../lib/alerts').AlertEvent>();
  for(const e of [...deriveAlertEvents(prior,feed,developments as ConfirmedDevelopment[],observedAt).filter(e=>!e.types.some(t=>['kickoff','ap','coaches','cfp'].includes(t))),...(recovery?.events||[]),...(gameAlerts?.events||[]),...pulseEvents,...rankingEvents]){
   const old=merged.get(e.id);const combined=old?[...new Set([...old.types,...e.types])]:e.types;
   merged.set(e.id,!old?e:e.types.some(t=>t.startsWith('pulse'))?{...old,discovery:e.discovery??old.discovery,pulseContent:{title:e.title,body:e.body,url:e.url,expiresAt:e.expiresAt},types:combined}:{...old,...e,types:combined});
  }
  // Carry only explicit transient failures across baselines. Every attempt still
  // re-reads subscriptions, preferences, eligibility and existing event claims.
  const pulseNews = await loadPulseNewsAlerts(feed,Date.now()).catch(async()=>{await schedulerAudit({kind:"pulse-news-cache-unavailable"});return [];});
  const currentPortal=(id:string)=>!id.startsWith('pulse-news:portal:')||pulseNews.some(e=>e.id===id);
  const newsKey=(device:string,id:string)=>'fd:pulse-news:v1:budget:'+(id.startsWith('pulse-news:portal:')?'portal:':'')+device;
  const retryEvents:RetryAlert[]=[];
  for(const event of (previousRun?.retryEvents||[]).slice(0,50)) {
   if(!currentPortal(event.id))continue;
   if(event.expiresAt>observedAt){merged.set(event.id,{...(merged.get(event.id)||event),retryCount:event.retryCount,retryAt:event.retryAt} as RetryAlert);if(event.retryAt>observedAt)retryEvents.push(event);}
  }
  const pendingPushes:PendingPush[]=[];
  const deliveryHealth:{deviceAlias:string;eventId:string;status:string}[]=[];
  for(const pending of ((previousRun?.pendingPushes||[]) as PendingPush[]).slice(-50)) {
   if(pending.expiresAt<=observedAt)continue;
   if(pending.checkAt>observedAt&&(pending.status!=='worker-failed'||(pending.event?.retryCount??0)>=2)){pendingPushes.push(pending);if(pending.reported)deliveryHealth.push({deviceAlias:pending.id.slice(0,12),eventId:pending.eventId,status:pending.status??'receipt-missing'});continue;}
   const outcome=await redis('GET',pending.key);
   const status=receiptHealth(outcome);
   if(status==='complete'||status==='suppressed')continue;
   const retry=pending.event??pulseNews.find(event=>event.id===pending.eventId) as RetryAlert|undefined;
   if(status==='worker-failed'&&currentPortal(pending.eventId)&&retry&&retry.expiresAt!>observedAt&&(retry.retryCount??0)<2){
    const current=await loadSubscription(pending.id);
    if(current){
     const deliveryId=current.deliveryId??current.id;
     await redis('DEL',`fd:v05:sent:${deliveryId}:${pending.eventId}`);
     if(pending.eventId.startsWith('pulse-news:'))await redis('EVAL',"local count=tonumber(redis.call('GET',KEYS[1]) or '0'); if count>0 then return redis.call('DECR',KEYS[1]) end; return 0",1,newsKey(deliveryId,pending.eventId));
     const next={...retry,retryCount:(retry.retryCount??0)+1};merged.set(next.id,next);
     await schedulerAudit({kind:'worker-retry-scheduled',deviceAlias:pending.id.slice(0,12),eventId:pending.eventId,status});
     continue;
    }
   }
   if((status==='receipt-missing'||status==='display-unconfirmed')&&observedAt-pending.at<600000){pendingPushes.push({...pending,checkAt:pending.at+600000});continue;}
   const issue={deviceAlias:pending.id.slice(0,12),eventId:pending.eventId,status};
   deliveryHealth.push(issue);
   if(!pending.reported){console.error('Notification delivery needs attention',JSON.stringify(issue));await schedulerAudit({kind:'delivery-health-alert',...issue});}
   pendingPushes.push({...pending,reported:true,status,checkAt:observedAt+3600000});
  }
  const events=[...merged.values()].sort((a,b)=>Number(b.types.includes('final')||b.types.includes('confirmedUpset'))-Number(a.types.includes('final')||a.types.includes('confirmedUpset')));
  stage='record-feed';
  const feedObservations=kickoffFeedObservations(prior,feed,observedAt);
  const statusChanged=feedObservations.some(({previous,current})=>previous?.status!==current?.status||previous?.providerStatus!==current?.providerStatus);
  const recordDetailedRun=periodicAudit||statusChanged||events.length>0||!auditHealthy||context.feedGate!=='ready'||context.warnings.length>0;
  if(recordDetailedRun)await schedulerAudit({kind:'feed-observed',gameAlertGate:gameAlerts?.gate??'storage-unavailable',kickoffRecoveryGate:recovery?.gate??'storage-unavailable',kickoffRecovery:recovery?.decisions??{},...context,currentGameCount:feed.games.length,previousGameCount:prior?.games.length??0,games:feedObservations,eventIds:events.map(e=>e.id)});
  if(previous&&Date.now()-Date.parse(JSON.parse(previous).updatedAt)>300_000)await deliveryAudit('_scheduler',{kind:'baseline-gap',previousAt:JSON.parse(previous).updatedAt,currentAt:feed.updatedAt});
  webpush.setVapidDetails(process.env.VAPID_SUBJECT!,process.env.VAPID_PUBLIC_KEY!,process.env.VAPID_PRIVATE_KEY!);
  let sent=0,failed=0;
  // Bounded scan; monitor multiple invocations for larger audiences. All keys
  // share a server-side claim per event/subscription, so overlapping scans dedupe.
  const newsSummary={candidates:pulseNews.length,sent:0,failed:0,deferred:0,filtered:0,rateLimited:0,duplicates:0,awaitingWorker:0};
  for(const event of pulseNews)if(!events.some(existing=>existing.id===event.id))events.push(event);
  // One bounded migration per running pipeline. A real, capability-authenticated
  // Pulse display receipt proves an older installed worker supports news. Never
  // infer readiness from provider acceptance, a test, CFP receipt or its age alone.
  let pulseReadinessAudited=previousRun?.pulseReadinessAudited===true;
  const provenNewsWorkers=new Set<string>();
  if(!pulseReadinessAudited||periodicAudit)try{
   const evidence=await redis('HGETALL','fd:v05:verified-types');
   for(let i=0;i<evidence.length;i+=2)if(pulseNewsTypes.includes(evidence[i])){
    const proof=JSON.parse(evidence[i+1]);
    if(/^pulse-news:/.test(proof.eventId)&&/^[a-f0-9]{12}$/.test(proof.deviceAlias)&&Date.parse(proof.at)>Date.now()-30*86400000)provenNewsWorkers.add(proof.deviceAlias);
   }
   pulseReadinessAudited=true;
  }catch{auditHealthy=false;}
  const watched=new Set<string>();
  const nearby=feed.games.filter(g=>g.status==='in'||(g.status==='pre'&&Date.parse(g.date)<=startedAt+240000&&Date.parse(g.date)>startedAt-3600000));
  const liveGames=feed.games.filter(g=>g.status==='in');
  if(liveGames.length)console.info('Live dispatch',JSON.stringify({runId,gap:context.pollGapMs,gate:gameAlerts?.gate,games:liveGames.map(g=>[g.id,g.period,g.clock,...g.teams.map(t=>t.score)]),events:events.filter(e=>e.id.startsWith('game:')).map(e=>e.id)}));
  stage='deliver-events';let cursor='0';let scanned=0;
  do {
   const [next,items]=await redis('HSCAN',SUBS,cursor,'COUNT',100);cursor=next;
   for(let i=0;i<items.length;i+=2){
    let record=JSON.parse(items[i+1]) as SavedSubscription;scanned++;
    if(!observed)for(const g of nearby){
     const p=record.preferences;
     if((p.myTeams.enabled&&p.favorites.some(f=>g.teams.some(t=>t.id===f.id)))||
        (p.following?.enabled&&p.following.items.some(f=>f.expiresAt>observedAt&&(f.duration==='game'?f.gameId===g.id:g.teams.some(t=>t.id===f.id)))))watched.add(g.id);
    }
    if(liveGames.length){
     const choices=liveGames.map(g=>{
      const event={id:'game:'+g.id+':score:probe',types:['scoring' as const],teamIds:g.teams.map(t=>t.id),title:'',body:'',url:'',observedAt,expiresAt:observedAt+300000};
      return [g.id,selectedEvent({...event,types:['kickoff']},record.preferences),selectedEvent(event,record.preferences),notificationEligibility(event,record).types.length>0];
     });
     if(choices.some(row=>row[1]||row[2])){
      console.info('Game choices [game,kickoff,score,eligible]',JSON.stringify(choices));
      if(process.env.VERCEL_ENV==='production'&&!observed&&typeof after==='function'){
       const subscriptionId=record.id; // Keep identifiers out of logs.
       after(async()=>{
        try{
         for(const [game,kickoff,score] of choices){
          if(!kickoff&&!score)continue;
          if(!await redis('SET','fd:v2:trace:'+subscriptionId+':'+game,'1','NX','EX',21600))continue;
          const history:string[]=await redis('LRANGE','fd:v06:audit:'+subscriptionId,0,199);
          const trace=history.map(line=>JSON.parse(line)).filter(x=>x.eventId?.startsWith('game:'+game+':')).slice(0,24)
           .map(x=>[x.at,x.eventId,x.kind,x.outcome,x.status,x.eligibility?.decisions?.map((d:{type:string;selected:boolean;activationPassed:boolean})=>[d.type,d.selected,d.activationPassed])]);
          const priorScores=history.map(line=>JSON.parse(line)).filter(x=>x.kind==='event-filtered'&&x.eventId?.startsWith('game:'+game+':score:')).slice(0,6);
          for(const x of priorScores){
           const teams=feed.games.find(g=>g.id===game)?.teams.map(t=>t.id)??[];
           const matches=(x.following?.items??[]).filter((f:{duration:string;gameId?:string;id:string})=>f.duration==='game'?f.gameId===game:teams.includes(f.id));
           console.info('Score filter evidence',JSON.stringify({event:x.eventId,at:x.eventObservedAt,saved:x.settingsSavedAt,enabled:x.following?.enabled,defaultScore:x.gameAlerts?.following?.scoring,favoriteScore:x.gameAlerts?.favorites?.scoring,favoriteMatch:x.favoriteTeamIds?.length,scopeSince:x.gameAccess?.['following:scoring'],matches:matches.map((f:import('../../../lib/alerts').TemporaryFollow)=>[f.kind,f.alerts?.scoring,f.createdAt,f.expiresAt,x.kickoffAccess?.follows?.[f.kind+':'+f.id],x.kickoffAccess?.followTypes?.[f.kind+':'+f.id+':scoring']])}));
          }
          console.info('Recent game delivery history',JSON.stringify(trace));
         }
        }catch{console.warn('Game history unavailable');}
       });
      }
     }
    }
    if(!record.pulseNewsReady){
     // Authenticated receipts/reports from these shipped builds prove this device
     // runs the same news-capable selection code, without changing its preferences.
     const report=JSON.parse(await redis('GET',`fd:v06:device-report:${record.id}`)||'null');
     const audit=await redis('LRANGE',`fd:v06:audit:${record.id}`,0,199);
     const builds=new Set(['portal-ready-20261227','game-push-diag-20261031','pulse-renewal-20261130','push-storage-retry-20261201']);
     const proof=report?.subscriptionKeysMatch===true&&report?.workerEvidence?.settingsPresent===true&&builds.has(report?.workerEvidence?.workerBuild)||audit.some((raw:string)=>{const entry=JSON.parse(raw);return entry.kind==='browser-displayed'&&builds.has(entry.workerBuild);});
     if(proof)provenNewsWorkers.add(record.id.slice(0,12));
    }
    if(!record.pulseNewsReady&&provenNewsWorkers.has(record.id.slice(0,12))){
     const ready={...record,pulseNewsReady:true};
     const changed=await redis('EVAL',"if redis.call('hget',KEYS[1],ARGV[1]) == ARGV[2] then redis.call('hset',KEYS[1],ARGV[1],ARGV[3]); return 1 else return 0 end",1,SUBS,record.id,JSON.stringify(record),JSON.stringify(ready));
     if(changed){record=ready;await deliveryAudit(record.id,{kind:'news-worker-readiness-recovered',runId,evidence:'prior-real-news-display'});}
     else pulseReadinessAudited=false;
    }
    for(const observation of kickoffObservations(prior,feed,record,observedAt)){
     const {previous,current}=observation;
     if(!periodicAudit&&previous?.status===current?.status&&previous?.providerStatus===current?.providerStatus&&!events.some(event=>event.id===`game:${observation.gameId}:kickoff`))continue;
     if(!await appendKickoffAudit(record.id,observation.gameId,{kind:'kickoff-observed',runId,...context,...observation,recovery:recovery?.decisions[observation.gameId]??null}))auditHealthy=false;}
    for(const event of events){
     if(((event as RetryAlert).retryAt??0)>Date.now())continue;
     const isNews = event.id.startsWith('pulse-news:');
     if(isNews && Date.now()-startedAt>45_000){newsSummary.deferred++;continue;}
     if(isNews && event.expiresAt!<=Date.now())continue;
     if(isNews && !selectedEvent(event,record.preferences)){newsSummary.filtered++;continue;}
     // Re-read immediately before delivery so settings/unsubscribe take effect.
     const current=await loadSubscription(record.id);if(!current)continue;
     if(isNews&&(!current.pulseNewsReady||(event.types.includes('newsTransfer')&&!current.portalWorkerReady))){newsSummary.awaitingWorker++;continue;}
     if(event.types.every(t=>t.startsWith('pulse'))&&!current.preferences.pulse?.enabled)continue;
     const deliveryId=current.deliveryId??current.id;
     const eligibility=notificationEligibility(event,current);let types=eligibility.types;
     if(!types.length||!selectedEvent({...event,types},current.preferences)){if(isNews)newsSummary.filtered++;await deliveryAudit(current.id,{kind:'event-filtered',eventId:event.id,runId,favoriteTeamIds:current.preferences.favorites.filter(t=>event.teamIds.includes(t.id)).map(t=>t.id),eventObservedAt:event.observedAt,eligibility,settingsSavedAt:current.updatedAt,gameAlerts:current.preferences.gameAlerts,gameAccess:current.gameAccess,kickoffAccess:current.kickoffAccess,following:current.preferences.following,typeSince:current.typeSince});continue;}
     // Discovery budgets never suppress a separately opted-in favorite/follow alert.
     const national=nationalSelected({...event,types},current.preferences);
     const legacy=selectedEvent({...event,types}, {...current.preferences,pulse:undefined});
     const pulseBudgetKey=`fd:v08:pulse-budget:${deliveryId}`;let pulseBudget:PulseBudget=[];
     if(national&&!legacy){
      try{const raw=await redis('GET',pulseBudgetKey);pulseBudget=raw?JSON.parse(raw):[];if(!current.preferences.pulse||!pulseBudgetAllows(types,/^game:(\d+):/.exec(event.id)?.[1],current.preferences.pulse,pulseBudget,Date.now())){await deliveryAudit(current.id,{kind:'pulse-rate-limited',runId,eventId:event.id});continue;}}
      catch{await deliveryAudit(current.id,{kind:'pulse-budget-unavailable',runId,eventId:event.id});continue;}
     }
     const optionalLive=types.some(t=>['halftime','close','upsetWatch'].includes(t));
     const gameKey=/^game:(\d+):/.exec(event.id)?.[1];const recentKey=`fd:v07:last-live:${deliveryId}:${gameKey}`;
     const budgetKey=`fd:v07:live-budget:${deliveryId}`;
     if(optionalLive){
      const last=Number(await redis('GET',recentKey)||0),rawBudget=await redis('GET',budgetKey);const budget=(rawBudget?JSON.parse(rawBudget):[]) as number[];
      if((gameAlertRate({...event,types})>0&&Date.now()-last<gameAlertRate({...event,types}))||budget.filter(at=>at>Date.now()-900000).length>=6){await deliveryAudit(current.id,{kind:'rate-limited',runId,eventId:event.id,types});continue;}
     }
     const effective=national&&!legacy&&event.pulseContent?{...event,...event.pulseContent}:event;
     const {ttl,urgency}=pushDeliveryPolicy({...effective,types},Date.now());if(ttl<=0)continue;
     const newsBudgetKey = newsKey(deliveryId,event.id);
     const newsLimit=event.types.includes('newsTransfer')?6:2;
     const newsBudget = isNews ? Number(await redis('GET',newsBudgetKey).catch(()=>Infinity)||0) : 0;
     if(isNews && newsBudget>=newsLimit){newsSummary.rateLimited++;continue;}
     const claim=`fd:v05:sent:${deliveryId}:${event.id}`;
     if(!await redis('SET',claim,'claimed','NX','EX',isNews?14*86400:60*60*24*400)){if(isNews)newsSummary.duplicates++;await redis('INCR','fd:v05:duplicates-suppressed');await deliveryAudit(current.id,{kind:'duplicate-suppressed',runId,eventId:event.id});continue;}
     let deliveryStage='receipt-storage',newsBudgetReserved=false;
     try {
      if(isNews){await redis('EVAL',"local count=redis.call('INCR',KEYS[1]); if count==1 then redis.call('EXPIRE',KEYS[1],ARGV[1]) end; return count",1,newsBudgetKey,21600);newsBudgetReserved=true;}
      const receipt=randomBytes(32).toString('hex');
      const outcomeKey=`fd:v09:outcome:${tokenHash(receipt)}`;
      await redis('SET',`fd:v05:receipt:${tokenHash(receipt)}`,JSON.stringify({id:current.id,kind:'event',eventId:event.id,types,outcomeKey}),'EX',ttl+3600);
      if(optionalLive){await redis('SET',recentKey,String(Date.now()),'EX',3600);const priorBudget=await redis('GET',budgetKey);const times=(priorBudget?JSON.parse(priorBudget):[]) as number[];await redis('SET',budgetKey,JSON.stringify([...times.filter(at=>at>Date.now()-900000),Date.now()]),'EX',1800);}
      if(national&&!legacy)await redis('SET',pulseBudgetKey,JSON.stringify([...pulseBudget.filter(b=>b.at>Date.now()-86400000),{at:Date.now(),types,gameId:gameKey}].slice(-100)),'EX',2*86400);
      deliveryStage='provider-send';
      const title=types.includes('pulseFinal')?'Confirmed Major Upset':types.includes('pulseUpset')?'Upset Watch':types.includes('pulseClose')?'Close Game Discovery':types.includes('pulseInteresting')?'Interesting Live Game':types.includes('confirmedUpset')?'Confirmed Upset · Final':types.includes('upsetWatch')?'Upset Watch':types.includes('close')?'Close game':types.includes('halftime')?'Halftime score':types.includes('scoring')?'Scoring update':types.includes('final')&&!types.includes('upset')?'Final score':event.title;
      const {cfpRanks: _,retryCount: _retry,retryAt: _retryAt,...personalized}=personalizeCfpEdition(effective,current.preferences) as RetryAlert;
      const payload={...personalized,title,types,receipt};
      try{await recordNotification(deliveryId,payload);}catch{auditHealthy=false;await deliveryAudit(current.id,{kind:'history-unavailable',eventId:event.id,runId});}
      await deliveryAudit(current.id,{kind:'provider-send-attempt',scoreboardSource:feed.sourceFetch?.scoreboard??null,eventId:event.id,runId,types,ttl,urgency,expiresAt:effective.expiresAt??null,favoriteTeamIds:current.preferences.favorites.filter(t=>event.teamIds.includes(t.id)).map(t=>t.id),myTeams:current.preferences.myTeams,favoriteChoices:current.preferences.gameAlerts?.favorites});
      const providerResponse=await webpush.sendNotification(current.subscription,JSON.stringify(payload),{TTL:ttl,urgency,timeout:5000});sent++;if(isNews)newsSummary.sent++;deliveryStage='acceptance-storage';
      pendingPushes.push({id:current.id,eventId:event.id,key:outcomeKey,at:Date.now(),checkAt:Date.now()+60000,expiresAt:Date.now()+Math.max(ttl*1000,3600000),event:{...effective,types,expiresAt:effective.expiresAt??Date.now()+ttl*1000}});
      await deliveryAudit(current.id,{kind:'provider-accepted',status:providerResponse?.statusCode??null,runId,settingsSavedAt:current.updatedAt,eligibility,eventId:event.id,types,eventObservedAt:event.observedAt,following:current.preferences.following});
      for(const type of types)await redis('HSET','fd:v05:accepted-types',type,JSON.stringify({eventId:event.id,at:new Date().toISOString()}));
     }catch(error){
      failed++;if(isNews)newsSummary.failed++;
      const status=(error as {statusCode?:number}).statusCode;
      await deliveryAudit(current.id,{kind:'delivery-failed',stage:deliveryStage,runId,eventId:event.id,status:status??null});
      if(status===404||status===410){await redis('HDEL',SUBS,record.id);break;}
      if(safePushRetry(deliveryStage,status)&&((event as RetryAlert).retryCount??0)<2){
       await redis('DEL',claim);
       if(newsBudgetReserved)await redis('EVAL',"local count=tonumber(redis.call('GET',KEYS[1]) or '0'); if count>0 then return redis.call('DECR',KEYS[1]) end; return 0",1,newsBudgetKey);
       const retry={...event,retryAt:pushRetryAt(error,Date.now()),expiresAt:event.expiresAt??Date.now()+300000,retryCount:((event as RetryAlert).retryCount??0)+1};
       if(retry.expiresAt>Date.now()&&!retryEvents.some(e=>e.id===retry.id))retryEvents.push(retry);
      }
      // Keep the claim on timeout/unknown outcome or acceptance-storage failure.
      // Provider acceptance is never retried solely because telemetry is absent.
     }
    }
    const follows=record.preferences.following;
    if(!follows?.items.length||remainingFollows(record.preferences,feed.games).length===follows.items.length)continue;
    const latest=await loadSubscription(record.id);
    if(latest?.preferences.following){
     const items=remainingFollows(latest.preferences,feed.games);
     if(items.length!==latest.preferences.following.items.length){
      const updated={...latest,preferences:{...latest.preferences,following:{...latest.preferences.following,items}}};
      // Compare-and-set: cleanup must never overwrite a simultaneous unfollow,
      // preference update, or deleted subscription.
      const archived=await deliveryAudit(record.id,{kind:'follow-cleanup-snapshot',previousFollowing:latest.preferences.following,following:updated.preferences.following});
      if(!archived)continue; // Keep the server record when its history cannot be retained.
      const changed=await redis('EVAL',"if redis.call('hget',KEYS[1],ARGV[1]) == ARGV[2] then return redis.call('hset',KEYS[1],ARGV[1],ARGV[3]) else return 0 end",1,SUBS,record.id,JSON.stringify(latest),JSON.stringify(updated));
      if(changed)await deliveryAudit(record.id,{kind:'follows-ended',reason:'confirmed-final-or-expired',previousFollowing:latest.preferences.following,following:updated.preferences.following});
     }
    }
   }
   if(scanned>1000)throw Error('Audience needs a dedicated delivery queue');
  }while(cursor!=='0');
  stage='save-baseline';
  await redis('SET','fd:v05:baseline',JSON.stringify(feed),'EX',60*60*24*14);
  await redis('SET','fd:v05:heartbeat',String(Date.now()),'EX',420);
  if(recordDetailedRun||!auditHealthy||failed||backgroundTests.sent||backgroundTests.failed)await schedulerAudit({kind:'run-completed',...context,sent,failed,events:events.length,scanned,durationMs:Date.now()-startedAt});
  let resumeSync:unknown;
  if(resumeCapture){try{const {publishReleasedResumes}=await import('../../../lib/playoff/resume-production');resumeSync=await publishReleasedResumes(resumeCapture.batch,previousRun?.resumeSync,startedAt);}catch{resumeSync={status:'failed',at:Date.now()};}}
  await redis('SET','fd:v05:last-check',JSON.stringify({at:new Date().toISOString(),runId,sent,failed,pulseNews:newsSummary,pulseReadinessAudited,pendingPushes:pendingPushes.slice(-50),deliveryHealth,retryEvents:retryEvents.slice(0,50),backgroundTests,events:events.length,diagnosticsHealthy:auditHealthy,...(resumeCapture?{resumeSync}:{})}),'EX',86400);
  if(observed)observed(feed);
  else if(process.env.VERCEL_ENV==='production'&&watched.size&&typeof after==='function'){
   const targets=nearby.filter(g=>watched.has(g.id));
   console.info('Game watch started',JSON.stringify({ids:[...watched]}));
   after(()=>watchGames(request,startedAt,targets));
  }
  return json({sent,failed,backgroundTests,events:events.length,baseline:!previous},failed||backgroundTests.failed?502:200);
 }catch{await schedulerAudit({kind:'run-failed',stage,durationMs:Date.now()-startedAt});return json({error:'Background check did not complete. No unverified alerts were issued.'},503);}
 finally{if(locked)try{await redis('EVAL',"if redis.call('get',KEYS[1]) == ARGV[1] then return redis.call('del',KEYS[1]) else return 0 end",1,lock,owner);}catch{}}
}

// Explicitly requested device tests use the same scheduled invocation and push
// transport, but never enter the real scores, rankings, or news event stream.
async function deliverBackgroundTests() {
 let cursor='0',scanned=0,sent=0,failed=0;
 do {
  const [next,items]=await redis('HSCAN','fd:v05:background-tests',cursor,'COUNT',100);cursor=next;
  for(let i=0;i<items.length;i+=2){
   if(++scanned>1000)throw Error('Too many pending tests');
   const id=items[i];const job=JSON.parse(items[i+1]);const now=Date.now();
   if(job.dueAt>now)continue;
   if(!await redis('HDEL','fd:v05:background-tests',id))continue;
   if(job.expiresAt<now)continue;
   const sub=await loadSubscription(id);if(!sub||!hasAlerts(sub.preferences))continue;
   if(job.event?.types?.includes('newsTransfer')&&!sub.portalWorkerReady)continue;
   if(job.event&&(!notificationEligibility(job.event,sub).types.length||!selectedEvent(job.event,sub.preferences)))continue;
   if(!await redis('SET',`fd:v05:sent:${id}:${job.eventId}`,'claimed','NX','EX',86400))continue;
   await redis('SET',`fd:v05:receipt:${tokenHash(job.receipt)}`,JSON.stringify({id,kind:job.event?.types?.includes('newsTransfer')?'portal-test':job.event?'pulse-test':'background',eventId:job.eventId}),'EX',300);
   try{
    const providerResponse=await webpush.sendNotification(sub.subscription,JSON.stringify(job.event?{...job.event,receipt:job.receipt}:{id:job.eventId,test:true,types:[],teamIds:[],title:'Fourth Down · Background test',body:'The scheduled check sent this test. This is not a game or breaking-news alert.',url:'/#alerts',receipt:job.receipt}),{TTL:300,urgency:'normal',timeout:5000});sent++;
    if(job.event){await appendDeliveryAudit(id,{kind:'provider-accepted',eventId:job.eventId,test:true,status:providerResponse?.statusCode??null});console.info('Pulse test provider accepted',JSON.stringify({deviceAlias:id.slice(0,12),eventId:job.eventId,status:providerResponse?.statusCode??null}));}
   }catch(error){
    if([404,410].includes((error as {statusCode:number}).statusCode))await redis('HDEL',SUBS,id);
    // A failed device test must not interrupt real game/news processing.
    // Do not retry an ambiguous response and risk duplicate tests.
    failed++;if(job.event)await appendDeliveryAudit(id,{kind:'delivery-failed',eventId:job.eventId,test:true,status:(error as {statusCode?:number}).statusCode??null});
   }
  }
 }while(cursor!=='0');
 return {sent,failed};
}
