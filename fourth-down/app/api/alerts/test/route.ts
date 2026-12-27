import { NextResponse } from 'next/server';
import { randomBytes } from 'node:crypto';
import webpush from 'web-push';
import {pulseNewsEnabled} from '../../../lib/pulse-news-preferences';
import { hasAlerts } from '../../../lib/alerts';
import { loadSubscription,pushConfigured,redis,sameToken,tokenHash } from '../../../lib/push-store';
export const dynamic='force-dynamic';
export async function POST(request:Request) {
 const json=(body:unknown,status=200)=>NextResponse.json(body,{status,headers:{'Cache-Control':'no-store'}});
 if(request.headers.get('origin')!==new URL(request.url).origin)return json({error:'Origin rejected'},403);
 if(!pushConfigured())return json({error:'Delivery is unavailable'},503);
 try{
  const text=await request.text();if(text.length>1000)return json({error:'Request too large'},413);
  const {id,token,mode}=JSON.parse(text);
  if(mode!==undefined&&!['background','pulse','portal','portal-status'].includes(mode))return json({error:'Invalid test mode'},400);
  if(typeof id!=='string'||!/^\w{64}$/.test(id)||typeof token!=='string'||!/^[a-f0-9]{64}$/.test(token))return json({error:'Invalid subscription'},400);
  const sub=await loadSubscription(id);
  if(!sub||!sameToken(token,sub.tokenHash))return json({error:'Not authorized'},403);
  if(mode==='portal-status'){
   const raw=await redis('GET','fd:portal:v1:test:'+id);
   const result=raw?JSON.parse(raw):null;
   if(!result)return json({message:'No transfer test recorded for this device.'});
   const time=new Date(result.at).toLocaleString('en-US',{timeZone:'America/New_York',month:'short',day:'numeric',hour:'numeric',minute:'2-digit'});
   const label=result.status==='displayed'?'Notification displayed':result.status==='queued'?(Date.now()-result.at>600000?'No display receipt received':'Waiting for the scheduled test'):'Display unconfirmed ('+result.status+')';
   return json({message:label+' · '+time+' ET'});
  }
  if(!hasAlerts(sub.preferences))return json({error:'Select and save alert settings first'},400);
  if(mode==='background'||mode==='pulse'||mode==='portal'){const heartbeat=await redis('GET','fd:v05:heartbeat');if(!heartbeat||Date.now()-Number(heartbeat)>360_000)return json({error:'Scheduled checks are unavailable. Try again later.'},503);}
  if(mode==='pulse'&&!sub.pulseNewsReady)return json({error:'The news worker has not confirmed readiness. Reopen the current installed app and retry.'},409);
  if(mode==='pulse'&&(!sub.preferences.favorites.length||!pulseNewsEnabled('newsAvailability',sub.preferences.pulseNews)))return json({error:'Save a favorite team and enable Injuries and player availability first.'},400);
  if(mode==='portal'&&(!sub.portalWorkerReady||!sub.preferences.favorites.length||!pulseNewsEnabled('newsTransfer',sub.preferences.pulseNews)))return json({error:'Save a favorite and the tracker choice, then reopen the app before testing.'},409);
  if(!await redis('SET',`fd:v05:test-rate:${id}`,'1','NX','EX',60))return json({error:'Wait a minute before another test'},429);
  const receipt=randomBytes(32).toString('hex');const eventId=`${mode==='portal'?'portal-test':mode==='pulse'?'pulse-test':'test'}:${randomBytes(16).toString('hex')}`;
  if(mode==='background'||mode==='pulse'||mode==='portal'){
   const now=Date.now();const queued=await redis('HSETNX','fd:v05:background-tests',id,JSON.stringify({eventId,receipt,dueAt:now+60_000,expiresAt:now+600_000,...(mode==='portal'?{event:{id:eventId,types:['newsTransfer'],teamIds:[sub.preferences.favorites[0].id],title:'Fourth Down · Transfer test',body:sub.preferences.favorites[0].name+' · Test only. No player move.',url:'/settings#portal-alerts',observedAt:now,expiresAt:now+600_000,deliveryTest:true}}:mode==='pulse'?{event:{id:eventId,types:['newsAvailability'],teamIds:[sub.preferences.favorites[0].id],title:'Pulse · Injury alert delivery test',body:sub.preferences.favorites[0].name+' · This is a test, not an injury report.',url:'/settings#alerts',observedAt:now,expiresAt:now+600_000,deliveryTest:true}}:{})}));
   if(!queued)return json({error:'A background test is already queued for this device. Close the app and wait for the scheduled check.'},409);
   if(mode==='portal'){
    await redis('SET','fd:portal:v1:test:'+id,JSON.stringify({eventId,at:now,status:'queued'}),'EX',30*86400);
    return json({ok:true,message:'Transfer test queued. Lock this device for 1–5 minutes, then tap Check test result.'});
   }
   return json({ok:true,message:mode==='pulse'?'Pulse test queued. Lock your phone now. Look for “Pulse · Injury alert delivery test” within five minutes. This tests your saved injury-alert settings and scheduled delivery; it is not a real injury report.':'Background test queued. Close Fourth Down or lock your phone now. The scheduled check should send a clearly labeled test in about 1–5 minutes.'});
  }
  await redis('SET',`fd:v05:receipt:${tokenHash(receipt)}`,JSON.stringify({id,kind:'immediate'}),'EX',300);
  webpush.setVapidDetails(process.env.VAPID_SUBJECT!,process.env.VAPID_PUBLIC_KEY!,process.env.VAPID_PRIVATE_KEY!);
  await webpush.sendNotification(sub.subscription,JSON.stringify({id:eventId,test:true,types:[],teamIds:[],title:'Fourth Down · Test notification',body:'This is a delivery test, not a game or breaking-news alert.',url:'/#alerts',receipt}),{TTL:300,urgency:'normal',timeout:5000});
  return json({ok:true,message:'Test sent to the push provider. Check this device for the notification; provider acceptance alone does not confirm display.'});
 }catch{return json({error:'Could not confirm test delivery. Check permission and try again later.'},503);}
}
