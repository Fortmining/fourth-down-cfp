import {isPulseNewsType} from '../../../lib/pulse-news-preferences';
import {sanitizeWorkerScope} from '../../../lib/worker-diagnostics';
import { NextResponse } from 'next/server';
import { appendDeliveryAudit,redis,tokenHash } from '../../../lib/push-store';
export async function POST(request:Request) {
 const json=(body:unknown,status=200)=>NextResponse.json(body,{status,headers:{'Cache-Control':'no-store'}});
 if(request.headers.get('origin')!==new URL(request.url).origin)return json({error:'Origin rejected'},403);
 try{
  const text=await request.text();if(text.length>2048)return json({error:'Invalid receipt'},400);
  const {receipt,workerVersion,workerBuild,platform,openClients,outcome:reportedOutcome,receivedAt,scope}=JSON.parse(text);
  const outcome=reportedOutcome??'displayed';
  if(!['received','displayed','expired','not-selected','duplicate','storage-failed','display-failed'].includes(outcome))return json({error:'Invalid outcome'},400);if(typeof receipt!=='string'||!/^[a-f0-9]{64}$/.test(receipt))return json({error:'Invalid receipt'},400);
  const stored=await redis(outcome==='received'?'GET':'GETDEL',`fd:v05:receipt:${tokenHash(receipt)}`);if(!stored)return json({error:'Receipt expired'},410);
  let id=stored,kind='immediate',eventId='',outcomeKey='',types:string[]=[];try{const parsed=JSON.parse(stored);id=parsed.id;kind=parsed.kind;eventId=parsed.eventId;types=parsed.types||[];outcomeKey=parsed.outcomeKey||'';}catch{}
  if(typeof id!=='string'||!/^[a-f0-9]{64}$/.test(id))return json({error:'Invalid receipt'},400);
  if(outcomeKey===`fd:v09:outcome:${tokenHash(receipt)}`)await redis('SET',outcomeKey,outcome,'EX',2*86400);
  const deviceEvidence={workerBuild:typeof workerBuild==='string'&&/^[a-z0-9-]{1,48}$/.test(workerBuild)?workerBuild:null,deviceAlias:id.slice(0,12),workerVersion:typeof workerVersion==='string'&&/^\d+\.\d+\.\d+$/.test(workerVersion)?workerVersion:null,platform:['ios','macos','other','unknown'].includes(platform)?platform:null,openClients:Number.isInteger(openClients)&&openClients>=0&&openClients<=1000?openClients:null};
  const workerScope=sanitizeWorkerScope(scope);
  await appendDeliveryAudit(id,{kind:outcome==='displayed'?'browser-displayed':outcome==='received'?'worker-received':outcome==='storage-failed'||outcome==='display-failed'?'worker-failed':'worker-suppressed',outcome,eventId:kind==='event'||kind==='pulse-test'||kind==='portal-test'?eventId:null,test:kind!=='event',receivedAt:Number.isFinite(receivedAt)&&receivedAt>0?receivedAt:null,scope:workerScope,...deviceEvidence});
  if(/^game:\d+:/.test(eventId))console.info('Game push receipt',JSON.stringify({eventId,outcome}));
  if(kind==='pulse-test'||types.some(isPulseNewsType))console.info('Pulse worker outcome',JSON.stringify({deviceAlias:id.slice(0,12),eventId,outcome,workerBuild:deviceEvidence.workerBuild,platform:deviceEvidence.platform,openClients:deviceEvidence.openClients}));
  if(kind==='portal-test'&&outcome!=='received'){
   const key='fd:portal:v1:test:'+id;
   const previous=await redis('GET',key);
   if(previous&&JSON.parse(previous).eventId===eventId){
    await redis('EVAL',"if redis.call('GET',KEYS[1])==ARGV[1] then return redis.call('SET',KEYS[1],ARGV[2],'EX',2592000) end; return 0",1,key,previous,JSON.stringify({eventId,status:outcome,at:Date.now()}));
   }
  }
  if(outcome!=='displayed')return json({ok:true,outcome});
  if(kind==='event'&&typeof eventId==='string')for(const type of types)if(isPulseNewsType(type)||['pulseUpset','pulseFinal','pulseClose','pulseInteresting','playoffShakeup','bubbleMovement','halftime','close','upsetWatch','confirmedUpset','scoring','kickoff','final','upset','development','ap','coaches','cfp'].includes(type))await redis('HSET','fd:v05:verified-types',type,JSON.stringify({eventId,at:new Date().toISOString(),...deviceEvidence}));
  if(kind==='pulse-test')await redis('SET',`fd:pulse-news:v1:test-display:${id}`,JSON.stringify({eventId,at:new Date().toISOString(),...deviceEvidence}),'EX',30*86400);
  if(kind==='background')await redis('SET','fd:v05:last-background-delivery',String(Date.now()),'EX',60*60*24*30);
  await redis('SET',`fd:v05:delivery:${id}`,String(Date.now()),'EX',60*60*24*30);
  await redis('SET','fd:v05:last-verified-delivery',String(Date.now()),'EX',60*60*24*30);
  return json({ok:true});
 }catch{return json({error:'Could not record receipt'},503);}
}
