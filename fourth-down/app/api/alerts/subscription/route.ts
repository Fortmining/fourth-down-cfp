import {remainingFollows,type AlertFeed} from '../../../lib/alerts';
import { NextResponse } from 'next/server';
import { randomBytes,createHash } from 'node:crypto';
import { appendDeliveryAudit,activationTimes,loadSubscription,pushConfigured,redis,sameToken,safePreferences,SUBS,tokenHash,validPushSubscription } from '../../../lib/push-store';
import {gameAccessTimes} from '../../../lib/game-alerts';
import {kickoffAccessTimes} from '../../../lib/kickoff-recovery';
export const dynamic='force-dynamic';
const reply=(body:unknown,status=200)=>NextResponse.json(body,{status,headers:{'Cache-Control':'no-store'}});
export async function POST(request:Request) {
 if(request.headers.get('origin')!==new URL(request.url).origin)return reply({error:'Origin rejected'},403);
 if(!pushConfigured())return reply({error:'Background alerts are not available yet.'},503);
 try {
  const text=await request.text();if(text.length>32_000)return reply({error:'Request too large'},413);
  const data=JSON.parse(text);const {action,id,token}=data;
  if(!['create','update','delete','following','verify','repair','worker-ready'].includes(action))return reply({error:'Invalid action'},400);
  // Mutations use a random per-browser capability; no public subscription lookup.
  let old=null;
  if(action!=='create'){
   if(typeof id!=='string'||!/^\w{64}$/.test(id)||typeof token!=='string'||!/^[a-f0-9]{64}$/.test(token))return reply({error:'Invalid subscription'},400);
   old=await loadSubscription(id);
   if(!old){return action==='delete'?reply({ok:true}):reply({error:'Subscription expired; enable alerts again.'},404);}
   if(!sameToken(token,old.tokenHash))return reply({error:'Not authorized'},403);
  }
  if(action==='verify')return reply({ok:true,following:old!.preferences.following,preferences:old!.preferences});
  if(action==='delete'){await appendDeliveryAudit(id,{kind:'unsubscribed',following:old?.preferences.following});await redis('HDEL',SUBS,id);return reply({ok:true});}
  if(action==='worker-ready'&&old){
   if(data.pulseNewsVersion!==1)return reply({error:'Unsupported news worker'},400);
   if(old.pulseNewsReady&&(old.portalWorkerReady||data.portalVersion!==1))return reply({ok:true});
   const record={...old,pulseNewsReady:true,...(data.portalVersion===1?{portalWorkerReady:true}:{})};
   const changed=await redis('EVAL',"if redis.call('hget',KEYS[1],ARGV[1]) == ARGV[2] then redis.call('hset',KEYS[1],ARGV[1],ARGV[3]); return 1 else return 0 end",1,SUBS,id,JSON.stringify(old),JSON.stringify(record));
   return changed?reply({ok:true}):reply({error:'Device changed; retry worker confirmation'},409);
  }
  if(action==='repair'&&old){
   if(!validPushSubscription(data.subscription)||typeof data.renewalToken!=='string'||!/^[a-f0-9]{64}$/.test(data.renewalToken))return reply({error:'Invalid renewal'},400);
   const newId=tokenHash(data.subscription.endpoint),newToken=data.renewalToken;
   // Preserve all choices, activation times, follows and duplicate/rate-limit
   // identities. A renewal is transport repair, never a settings reset.
   const record={...old,id:newId,deliveryId:old.deliveryId??old.id,subscription:data.subscription,tokenHash:tokenHash(newToken)};
   const changed=await redis('EVAL',`-- repair-subscription
if redis.call('hget',KEYS[1],ARGV[1]) ~= ARGV[3] then return 0 end
if ARGV[1] ~= ARGV[2] and redis.call('hexists',KEYS[1],ARGV[2]) == 1 then return -1 end
redis.call('hset',KEYS[1],ARGV[2],ARGV[4])
if ARGV[1] ~= ARGV[2] then redis.call('hdel',KEYS[1],ARGV[1]) end
return 1`,1,SUBS,id,newId,JSON.stringify(old),JSON.stringify(record));
   if(changed!==1)return reply({error:changed===-1?'The new subscription already has saved controls. Nothing was replaced.':'Settings changed during renewal. Retry without changing your choices.'},409);
   await appendDeliveryAudit(newId,{kind:'subscription-renewed',previousDeviceAlias:id.slice(0,12),choicesPreserved:true});
   console.info('Pulse device renewed',JSON.stringify({deviceAlias:newId.slice(0,12),previousDeviceAlias:id.slice(0,12),choicesPreserved:true}));
   return reply({ok:true,id:newId,token:newToken,preferences:record.preferences});
  }
  if(action==='update'&&old&&!data.subscription)data.subscription=old.subscription;
  if(action==='following'&&old){data.subscription=old.subscription;data.preferences={...old.preferences,following:data.following};}
  if(!validPushSubscription(data.subscription))return reply({error:'Invalid push endpoint'},400);
  if(old&&old.subscription.endpoint!==data.subscription.endpoint)return reply({error:'Subscription mismatch'},400);
  const preferences=safePreferences(data.preferences);const now=Date.now();
  const baseline=await redis('GET','fd:v05:baseline');
  if(preferences.following)preferences.following.items=remainingFollows(preferences,baseline?(JSON.parse(baseline) as AlertFeed).games:[],now);
  const newId=createHash('sha256').update(data.subscription.endpoint).digest('hex');
  const newToken=action==='create'?randomBytes(32).toString('hex'):token;
  if(action==='create'){
   const heartbeat=await redis('GET','fd:v05:heartbeat');if(!heartbeat||now-Number(heartbeat)>360_000)return reply({error:'Background checks are unavailable. Please try later.'},503);
   // Never replace another browser's capability for the same endpoint.
   const existing=await loadSubscription(newId);if(existing)return reply({error:'Existing subscription needs its saved controls. Unsubscribe in browser settings and retry.'},409);
   const ip=request.headers.get('x-forwarded-for')?.split(',')[0]||'unknown';
   const rateKey=`fd:v05:rate:${tokenHash(ip)}:${Math.floor(now/3600000)}`;
   const count=await redis('INCR',rateKey);if(count===1)await redis('EXPIRE',rateKey,3600);
   if(count>10)return reply({error:'Please try again later.'},429);
  }
  const record={...(old?.deliveryId?{deliveryId:old.deliveryId}:{}),...(old?.pulseNewsReady?{pulseNewsReady:true}:{}),...(old?.portalWorkerReady?{portalWorkerReady:true}:{}),id:newId,tokenHash:tokenHash(newToken),subscription:data.subscription,preferences,gameAccess:gameAccessTimes(old,preferences,now),kickoffAccess:kickoffAccessTimes(old,preferences,now),typeSince:activationTimes(old,preferences,now),updatedAt:now};
  const encoded=JSON.stringify(record);
  if(action==='create'){
   const created=await redis('HSETNX',SUBS,newId,encoded);if(!created)return reply({error:'Subscription already exists'},409);
  }else {const saved=await redis('EVAL',"if redis.call('hget',KEYS[1],ARGV[1]) == ARGV[2] then redis.call('hset',KEYS[1],ARGV[1],ARGV[3]); return 1 else return 0 end",1,SUBS,id,JSON.stringify(old),encoded);if(!saved)return reply({error:'Settings changed elsewhere. Retry to save your changes.'},409);}
  await appendDeliveryAudit(newId,{kind:'settings-saved',serverSavedAt:now,typeSince:record.typeSince,gameAlerts:preferences.gameAlerts,gameAccess:record.gameAccess,kickoffAccess:record.kickoffAccess,following:preferences.following,previousFollowing:old?.preferences.following,favorites:preferences.favorites.map(t=>t.id),myTeams:preferences.myTeams,breaking:preferences.breaking});
  return reply({ok:true,id:newId,token:newToken,preferences});
 }catch{return reply({error:'Could not save alert settings. Nothing has been confirmed; try again.'},503);}
}
