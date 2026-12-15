import {oddsFailureCode,ODDS_MONTHLY_ATTEMPTS,usableThrough} from './postseason-odds.ts';
import {therundownProvider,inspectRundown} from './therundown-odds.ts';
import {easternOffset} from './odds-matching.ts';
import type {OddsProvider,OddsSnapshot} from './odds-provider';
const scope='fd:{private-odds-v1}';
export function cacheFailure(status:number,error:unknown){
 const message=typeof error==='string'?error:'';
 const reason=status===401||/wrongpass|unauthorized|unauthenticated|invalid (password|token)/i.test(message)?'authentication rejected':/noperm|readonly|read.only|permission|not allowed/i.test(message)?'command permission denied':status===429||/quota|limit exceeded|too many/i.test(message)?'service quota reached':status===404?'service endpoint not found':'command rejected';
 return `Private odds cache unavailable (HTTP ${status}: ${reason})`;
}
export async function oddsRedis(...command:(string|number)[]){const url=process.env.ODDS_PILOT_REDIS_URL,token=process.env.ODDS_PILOT_REDIS_TOKEN;
 if(!url||!token)throw Error('Private odds requires the existing Redis cache');
 try{if(new URL(url).protocol!=='https:')throw Error();}catch{throw Error('Private odds cache requires an HTTPS REST URL');}
 if(/[\r\n]/.test(token))throw Error('Private odds cache token contains a line break');
 let r:Response;
 try{r=await fetch(url,{method:'POST',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},body:JSON.stringify(command),cache:'no-store',signal:AbortSignal.timeout(4000)});}catch(error){throw Error(error instanceof Error&&error.name==='TimeoutError'?'Private odds cache connection timed out':'Private odds cache connection failed');}
 const body=await r.json().catch(()=>null);if(!r.ok||!body||body.error)throw Error(cacheFailure(r.status,body?.error));return body.result;
}
/** Authenticated cache-only write/read/delete proof. No provider call or quota reset. */
export async function probePrivateOddsCache(){
 const nonce=crypto.randomUUID(),key=scope+':probe:'+nonce;
 const result=await oddsRedis('EVAL',"redis.call('SET',KEYS[1],ARGV[1],'EX',30);local value=redis.call('GET',KEYS[1]);redis.call('DEL',KEYS[1]);return value",1,key,nonce);
 if(result!==nonce)throw Error('Private cache probe did not round-trip');
 return {cacheProbe:'passed',operations:['write','read','delete'],providerCalled:false};
}
const budgetScope=scope+':three-day-et-v2';
/** Preserve the existing quota namespace and counters. One date attempt per UTC
 * day, at most three/day and ten/month; 5,000-point reservation per attempt. No resets.
 * Auto-capture only on an authenticated pregame cache miss/stale read or daily cron.
 * Each price retains its own capture time: refresh never extends older prices past 24h.
 */
export function retainedSnapshot(stored:OddsSnapshot,now=Date.now()):OddsSnapshot{
 if(stored.source){const parsed=inspectRundown(stored.source,Date.parse(stored.observedAt),{scheduledOnly:true,mainOnly:true});stored={...stored,quotes:parsed.quotes,events:parsed.events};}
 const quotes=stored.quotes.map(q=>({...q,capturedAt:q.capturedAt||stored.observedAt})).filter(q=>{
  const at=Date.parse(q.capturedAt);return Number.isFinite(at)&&at<=now&&now-at<86400000&&at<Date.parse(q.startsAt);
 });
 const {source:unused,...safe}=stored;void unused;
 return {...safe,quotes};
}
export function mergeOddsSnapshots(previous:OddsSnapshot|null,next:OddsSnapshot):OddsSnapshot{
 const current=retainedSnapshot(next),old=previous?retainedSnapshot(previous):null;
 const replaced=new Set(current.quotes.map(q=>q.eventId));
 const events=new Map((old?.events||[]).map(e=>[e.id,e]));
 for(const event of current.events||[])if(!events.has(event.id)||replaced.has(event.id))events.set(event.id,event);
 return {...current,quotes:[...(old?.quotes||[]).filter(q=>!replaced.has(q.eventId)),...current.quotes],events:[...events.values()],expiresAt:new Date(Date.parse(next.observedAt)+86400000).toISOString()};
}
export function oddsRefreshDue(date:string,observedAt:string,now=Date.now()){
 // Preserve an existing advance capture until the game-date 9 AM refresh. Otherwise
 // a Friday-night UTC rollover could spend Saturday's only date attempt too early.
 const morning=Date.parse(date+'T00:00:00Z')+(easternOffset(date)+9*60)*60000;
 return now>=morning&&now-Date.parse(observedAt)>=6*3600000;
}
export async function privateOddsSnapshot(date:string,provider:OddsProvider=therundownProvider,cachedOnly=false,reusePricedSnapshot=false,protectMonthlySlots=0,coverageThrough=0){
 const dateAt=Date.parse(date+'T00:00:00Z');
 if(!/^\d{4}-\d{2}-\d{2}$/.test(date)||!Number.isFinite(dateAt)||new Date(dateAt).toISOString().slice(0,10)!==date)throw Error('Invalid game date');
 const key=budgetScope+':'+provider.id+':'+date,cached=await oddsRedis('GET',key);
 const priorStored=cached?retainedSnapshot(JSON.parse(cached) as OddsSnapshot):null;
 let previous=priorStored;
 // Old captures live in separate expiring keys. A new capture cannot prolong their storage.
 if(previous?.previousSnapshotKey){const older=await oddsRedis('GET',previous.previousSnapshotKey);if(older)previous=mergeOddsSnapshots(retainedSnapshot(JSON.parse(older)),previous);}
 if(previous&&(cachedOnly||(reusePricedSnapshot&&previous.quotes.length>0&&usableThrough(priorStored?.observedAt??previous.observedAt,coverageThrough))||!oddsRefreshDue(date,previous.observedAt)))return {...previous,cached:true};
 if(cachedOnly)throw Error('Pregame odds were not captured for this game.');
 if(Date.parse(date+'T00:00:00Z')+(easternOffset(date)+1440)*60000<=Date.now()){
  if(previous)return {...previous,cached:true};throw Error('Pregame odds were not captured for this game.');
 }
 if(provider.id==='therundown'&&!(process.env.THERUNDOWN_API_KEY||process.env.rundown))throw Error('Odds capture is temporarily unavailable');
 const now=new Date().toISOString(),day=budgetScope+':day:'+now.slice(0,10),month=budgetScope+':month:'+now.slice(0,7),attempt=day+':date:'+date,remainingKey=budgetScope+':provider-remaining';
 const granted=await oddsRedis('EVAL',`local available=redis.call('GET',KEYS[4]);if available and tonumber(available)<5000 then return -1 end
 if redis.call('EXISTS',KEYS[1])==1 then return -2 end
 if tonumber(redis.call('GET',KEYS[2]) or '0')>=3 then return -3 end
 local used=tonumber(redis.call('GET',KEYS[3]) or '0');local cap=tonumber(ARGV[2]);if used>=cap then return -4 end
 if cap-used<=tonumber(ARGV[1]) then return -5 end
 redis.call('SET',KEYS[1],'1','EX',172800)
 redis.call('INCR',KEYS[2]);redis.call('EXPIRE',KEYS[2],172800)
 redis.call('INCR',KEYS[3]);redis.call('EXPIRE',KEYS[3],2764800)
 redis.call('INCRBY',KEYS[5],5000);redis.call('EXPIRE',KEYS[5],172800)
 return 1`,5,attempt,day,month,remainingKey,day+':reserved',protectMonthlySlots,ODDS_MONTHLY_ATTEMPTS);
 if(granted!==1){const reason=({'-1':'provider-reserve','-2':'date-attempt','-3':'daily-limit','-4':'monthly-limit','-5':'cfp-slots-protected'} as Record<string,string>)[String(granted)];if(previous){console.info('Odds capture fallback',{date,code:reason?'capture-denied:'+reason:'reservation-unavailable'});return {...previous,cached:true};}throw Error(reason?'capture-denied:'+reason:'Unexpected reservation response');}
 try{
 const snapshot=await provider.fetchPregame(date);
 const received=Date.now(),utcReset=Date.parse(now.slice(0,10)+'T00:00:00Z')+86400000;
 console.info('Odds provider usage',{date,datapoints:snapshot.datapoints,dailyRemaining:snapshot.remaining,monthlyRemaining:snapshot.monthlyRemaining??null,keySource:provider.id==='therundown'?(process.env.THERUNDOWN_API_KEY?'canonical':'legacy'):'other'});
 if(snapshot.datapoints===null)throw Error('Provider omitted usage accounting; capture stopped');
 const archiveKey=priorStored?key+':capture:'+Date.parse(priorStored.observedAt):key+':unused';
 const archiveTtl=priorStored?Math.max(0,Math.floor((Date.parse(priorStored.observedAt)+86400000-Date.now())/1000)):0;
 const stored={...retainedSnapshot(snapshot),expiresAt:new Date(Date.parse(snapshot.observedAt)+86400000).toISOString(),...(archiveTtl>0?{previousSnapshotKey:archiveKey}:{})};
 // Raw provider payload is discarded. Price-level retention is also checked on every read.
 await oddsRedis('EVAL',`redis.call('INCRBY',KEYS[1],ARGV[1]);redis.call('EXPIRE',KEYS[1],2764800);if tonumber(ARGV[4])>0 then redis.call('SET',KEYS[4],ARGV[5],'EX',ARGV[4]) end;redis.call('SET',KEYS[2],ARGV[2],'EX',ARGV[6]);if ARGV[3]~='' and tonumber(ARGV[7])>0 then redis.call('SET',KEYS[3],ARGV[3],'EX',ARGV[7]) end;return 1`,4,month+':actual',key,remainingKey,archiveKey,snapshot.datapoints,JSON.stringify(stored),snapshot.remaining??'',archiveTtl,JSON.stringify(priorStored),Math.max(1,Math.floor((Date.parse(snapshot.observedAt)+86400000-Date.now())/1000)),Math.max(0,Math.floor((utcReset-received)/1000)));
 return {...mergeOddsSnapshots(previous,stored),cached:false};
 }catch(error){if(previous){console.warn('Odds refresh fell back to cached prices',{date,code:oddsFailureCode(error)});return {...previous,cached:true};}throw error;}
}
