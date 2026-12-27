import {pulseNewsEnabled,pulseNewsTypes,type PulseNewsType} from './pulse-news-preferences';
import { createHash, timingSafeEqual } from 'node:crypto';
import type { PushSubscription } from 'web-push';
import { pulseTypes,followsType,extraGameTypes,normalizePreferences, type AlertPreferences, type AlertType } from './alerts';
import type {KickoffAccess} from './kickoff-recovery';
export const SUBS='fd:v05:subscriptions';
export type SavedSubscription={id:string;deliveryId?:string;pulseNewsReady?:boolean;portalWorkerReady?:boolean;tokenHash:string;subscription:PushSubscription;preferences:AlertPreferences;typeSince:Partial<Record<AlertType,number>>;updatedAt:number;kickoffAccess?:KickoffAccess;gameAccess?:Record<string,number>};
const onPreview = () => process.env.VERCEL_ENV === 'preview';
const isolatedPreview = () => onPreview() && process.env.FOURTH_DOWN_PULSE_NEWS_PUSH === 'isolated-preview-v1';
const storageUrl=()=>onPreview()?isolatedPreview()?process.env.PULSE_PREVIEW_REDIS_URL:undefined:process.env.UPSTASH_REDIS_REST_URL || process.env.KV_REST_API_URL;
const storageToken=()=>onPreview()?isolatedPreview()?process.env.PULSE_PREVIEW_REDIS_TOKEN:undefined:process.env.UPSTASH_REDIS_REST_TOKEN || process.env.KV_REST_API_TOKEN;
const dispatchSecret=()=>onPreview()?isolatedPreview()?process.env.PULSE_PREVIEW_DISPATCH_SECRET:undefined:process.env.CRON_SECRET;
export function pushConfigured() {return !!storageUrl() && !!storageToken() && !!dispatchSecret() && ['VAPID_PUBLIC_KEY','VAPID_PRIVATE_KEY','VAPID_SUBJECT'].every(key=>!!process.env[key]);}

const previewCommands = new Set(['GET','SET','DEL','EXPIRE','INCR','HGET','HSET','HSETNX','HGETALL','HDEL','HSCAN','LPUSH','LRANGE','LREM','LTRIM','GETDEL']);
function storageCommand(command:(string|number)[]) {
 if(!onPreview())return command;
 const [operation]=command;
 const script=operation==='EVAL';
 const count=script?Number(command[2]):1;
 if((!script&&!previewCommands.has(String(operation)))||!Number.isInteger(count)||count<1)throw Error('Unsupported Preview Redis command');
 const firstKey=script?3:1;
 const keys=command.slice(firstKey,firstKey+count);
 if(keys.length!==count||keys.some(key=>typeof key!=='string'||!key.startsWith('fd:')))throw Error('Unsupported Preview Redis key');
 return [...command.slice(0,firstKey),...keys.map(key=>'fd-preview:pulse85:'+key),...command.slice(firstKey+count)];
}
export async function redis(...command:(string|number)[]) {
 const base=storageUrl();
 if(!base || !base.startsWith('https://') || !storageToken())throw Error('Storage unavailable');
 const r=await fetch(base,{method:'POST',headers:{Authorization:`Bearer ${storageToken()}`,'Content-Type':'application/json'},body:JSON.stringify(storageCommand(command)),cache:'no-store',signal:AbortSignal.timeout(5000)});
 if(!r.ok)throw Error('Storage unavailable');
 const data=await r.json();if(data.error)throw Error('Storage unavailable');return data.result;
}
export function tokenHash(token:string) {return createHash('sha256').update(token).digest('hex');}
export function sameToken(token:string,hash:string) {const a=Buffer.from(tokenHash(token)),b=Buffer.from(hash);return a.length===b.length&&timingSafeEqual(a,b);}
export function validPushSubscription(s:unknown):s is PushSubscription {
 try {
  const x=s as PushSubscription;const u=new URL(x.endpoint);
  const host=u.hostname;
  const allowed=host==='fcm.googleapis.com'||host==='updates.push.services.mozilla.com'||host.endsWith('.push.services.mozilla.com')||host==='web.push.apple.com'||host.endsWith('.notify.windows.com');
  return allowed && u.protocol==='https:' && !u.username && !u.password && !u.port && !u.hash && x.endpoint.length<2000 &&
   typeof x.keys?.auth==='string'&&/^[A-Za-z0-9_-]{22}$/.test(x.keys.auth)&&typeof x.keys.p256dh==='string'&&/^[A-Za-z0-9_-]{87}$/.test(x.keys.p256dh);
 }catch{return false;}
}
export function typeFlags(p:AlertPreferences):Record<AlertType,boolean> {
 const extra=Object.fromEntries(extraGameTypes.map(type=>[type,!!(p.myTeams.enabled&&p.favorites.length&&p.gameAlerts?.favorites[type])||!!(p.following?.enabled&&p.following.items.some(f=>f.expiresAt>Date.now()&&followsType(p,f,type)))])) as Record<typeof extraGameTypes[number],boolean>;
 return {...Object.fromEntries(pulseNewsTypes.map(t=>[t,pulseNewsEnabled(t,p.pulseNews)])) as Record<PulseNewsType,boolean>,...Object.fromEntries(pulseTypes.map(t=>[t,p.pulse?.enabled===true&&p.pulse.categories[t]===true])) as Record<typeof pulseTypes[number],boolean>,...extra,kickoff:!!(p.following?.enabled&&p.following.items.some(f=>f.expiresAt>Date.now()&&followsType(p,f,'kickoff')))||p.myTeams.enabled&&p.favorites.length>0&&p.myTeams.kickoff,final:!!(p.following?.enabled&&p.following.items.some(f=>f.expiresAt>Date.now()&&followsType(p,f,'final')))||p.myTeams.enabled&&p.favorites.length>0&&p.myTeams.final,
 upset:p.breaking.enabled&&p.breaking.upsets,development:p.breaking.enabled&&p.breaking.developments,
 ap:(p.breaking.enabled&&p.breaking.ap)||(p.pulse?.enabled===true&&p.pulse.rankings.ap===true),coaches:(p.breaking.enabled&&p.breaking.coaches)||(p.pulse?.enabled===true&&p.pulse.rankings.coaches===true),cfp:(p.breaking.enabled&&p.breaking.cfp)||(p.pulse?.enabled===true&&p.pulse.rankings.cfp===true)};
}
export function activationTimes(old:SavedSubscription|null,p:AlertPreferences,now:number):Record<AlertType,number> {
 const flags=typeFlags(p),before=old?typeFlags(old.preferences):null;
 const favoriteChange=!!old&&JSON.stringify(old.preferences.favorites.map(t=>t.id).sort())!==JSON.stringify(p.favorites.map(t=>t.id).sort());
 return Object.fromEntries((Object.keys(flags) as AlertType[]).map(type=>[type,flags[type]&&before?.[type]&&!(favoriteChange&&(type==='kickoff'||type==='final'))?old!.typeSince[type]??now:now])) as Record<AlertType,number>;
}
export async function loadSubscription(id:string):Promise<SavedSubscription|null> {const value=await redis('HGET',SUBS,id);return value?JSON.parse(value):null;}
export function safePreferences(value:unknown) {return normalizePreferences(value);}

export function cronAuthorized(request:Request) {const a=Buffer.from(request.headers.get('authorization')||'');const b=Buffer.from(`Bearer ${dispatchSecret()||''}`);return !!dispatchSecret()&&a.length===b.length&&timingSafeEqual(a,b);}

// Bounded, private audit history survives one-game cleanup. Never store push keys.
export async function appendDeliveryAudit(id:string,entry:Record<string,unknown>){
 const general=await appendPrivateAudit(`fd:v06:audit:${id}`,entry,200);
 const gameId=typeof entry.eventId==='string'?/^game:(\d{1,12}):/.exec(entry.eventId)?.[1]:undefined;
 const relevant=entry.kind!=='event-filtered'||(Array.isArray(entry.favoriteTeamIds)&&entry.favoriteTeamIds.length>0);
 const compact=Object.fromEntries(['scoreboardSource','kind','eventId','runId','types','ttl','urgency','expiresAt','favoriteTeamIds','myTeams','favoriteChoices','eligibility','settingsSavedAt','eventObservedAt','outcome','receivedAt','scope','deviceAlias','workerVersion','workerBuild','platform','openClients','test','stage','status'].filter(key=>entry[key]!==undefined).map(key=>[key,entry[key]]));
 const game=gameId&&relevant?await appendPrivateAudit(`fd:v083:game-delivery:${id}:${gameId}`,compact,300):true;
 return general&&game;
}
export const appendKickoffAudit=(id:string,gameId:string,entry:Record<string,unknown>)=>appendPrivateAudit(`fd:v06:kickoff:${id}:${gameId}`,entry,200);
export const appendSchedulerAudit=(entry:Record<string,unknown>)=>appendPrivateAudit('fd:v06:scheduler',entry,512);
export const AUDIT_ENTRY_BYTES=16*1024;
export function boundedAuditEntry(entry:Record<string,unknown>){
 const value={...entry,at:new Date().toISOString()},raw=JSON.stringify(value);
 if(Buffer.byteLength(raw,'utf8')<=AUDIT_ENTRY_BYTES)return raw;
 // Only diagnostic detail is omitted; subscription and delivery state is separate.
 const summary:Record<string,unknown>={at:value.at,detailOmitted:true,originalBytes:Buffer.byteLength(raw,'utf8')};
 for(const key of ['kind','runId','startedAt','gameId','eventId','stage','decision','sent','failed','events','scanned','durationMs','currentGameCount','previousGameCount','sourceFetch']){
  if(entry[key]!==undefined){const next={...summary,[key]:entry[key]};if(Buffer.byteLength(JSON.stringify(next),'utf8')<=AUDIT_ENTRY_BYTES-128)summary[key]=entry[key];}
 }
 if(Array.isArray(entry.games))summary.gameObservationCount=entry.games.length;
 return JSON.stringify(summary);
}
export const APPEND_AUDIT_SCRIPT=`
redis.call('LTRIM',KEYS[1],0,tonumber(ARGV[2])-2)
redis.call('LPUSH',KEYS[1],ARGV[1])
redis.call('EXPIRE',KEYS[1],ARGV[3])
return 1`;
async function appendPrivateAudit(key:string,entry:Record<string,unknown>,limit:number){
 try{
  // Standalone shrinking command recovers an oversized key before EVAL can access it.
  await redis('LTRIM',key,0,limit-2);
  await redis('EVAL',APPEND_AUDIT_SCRIPT,1,key,boundedAuditEntry(entry),limit,60*60*24*30);
  return true;
 }catch{console.warn('Notification audit write unavailable',JSON.stringify({kind:entry.kind,runId:entry.runId,gameId:entry.gameId,decision:entry.decision}));return false;}
}

// Opt-in independent publisher. Existing notification redis() remains unchanged.
export async function redisWithSignal(signal:AbortSignal,...command:(string|number)[]){
 const base=storageUrl();if(signal.aborted||!base||!base.startsWith('https://')||!storageToken())throw Error('Storage unavailable');
 const r=await fetch(base,{method:'POST',headers:{Authorization:`Bearer ${storageToken()}`,'Content-Type':'application/json'},body:JSON.stringify(storageCommand(command)),cache:'no-store',signal:AbortSignal.any([signal,AbortSignal.timeout(5000)])});
 if(!r.ok)throw Error('Storage unavailable');const data=await r.json();if(data.error)throw Error('Storage unavailable');return data.result;
}
