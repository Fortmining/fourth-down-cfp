import {oddsRedis} from './odds-redis.ts';
import {normalizeBoard,type BoardGame,type BoardEvent} from './the-odds-api-board.ts';
import type {OddsQuote} from './odds-provider';
const prefix='fd:{odds-api-v1}:';
const ttl=86400;
const samePrice=(q:OddsQuote)=>[q.market,q.participant,q.participantId,q.line,q.book,q.american,q.updatedAt];
export function packBoard(games:BoardGame[],events:BoardEvent[],at:string){
 const {quotes,outcomes}=normalizeBoard(games,events,at), byId=new Map<string,OddsQuote[]>();
 for(const q of quotes){const rows=byId.get(q.eventId)||[];rows.push(q);byId.set(q.eventId,rows);}
 return {outcomes,rows:[...byId].map(([id,rows])=>({id,startsAt:rows[0].startsAt,eventName:rows[0].eventName,capturedAt:at,prices:rows.map(samePrice).sort((a,b)=>JSON.stringify(a).localeCompare(JSON.stringify(b)))}))};
}
export async function readOddsApiGame(id:string){
 const raw=await oddsRedis('GET',prefix+'game:'+id);
 if(typeof raw!=='string')return {provider:'The Odds API',quotes:[]};
 const p=JSON.parse(raw),at=Date.parse(p.capturedAt);
 if(!Number.isFinite(at)||at+ttl*1000<=Date.now()||!Array.isArray(p.prices))return {provider:'The Odds API',quotes:[]};
 return {provider:'The Odds API',observedAt:p.capturedAt,expiresAt:new Date(at+ttl*1000).toISOString(),quotes:p.prices.map(([market,participant,participantId,line,book,american,updatedAt]:string[])=>({eventId:id,eventName:p.eventName,startsAt:p.startsAt,market,participant,participantId,line,book,american,updatedAt,capturedAt:p.capturedAt}))};
}
const reserve=`if redis.call('EXISTS',KEYS[1])==1 then return 0 end
 if tonumber(redis.call('GET',KEYS[2]) or '500')<3 then return -1 end
 redis.call('SET',KEYS[1],'1','EX',172800);return 1`;
export const commitOddsBoard=`local written=0;local count=#KEYS
 for i=1,count do
  local next=cjson.decode(ARGV[i]);local old=redis.call('GET',KEYS[i]);local replace=true
  if old then
   local ok,p=pcall(cjson.decode,old)
   if ok and type(p)=='table' and type(p.capturedAt)=='string' and p.capturedAt>ARGV[count+1] and p.startsAt==next.startsAt and p.eventName==next.eventName and cjson.encode(p.prices)==cjson.encode(next.prices) then replace=false end
  end
  if replace then redis.call('SET',KEYS[i],ARGV[i],'EX',86400);written=written+1 end
 end
 return written`;
const count=(s:string|null)=>s!==null&&/^\d+$/.test(s)&&Number.isSafeInteger(Number(s))?Number(s):null;
export async function captureOddsApiBoard(games:BoardGame[],now:Date){
 const key=process.env.THE_ODDS_API_KEY;
 if(!key||!/^[A-Za-z0-9_-]{16,128}$/.test(key))return {code:'provider-not-configured'};
 const stamp=now.toISOString(),slot=prefix+'tick:'+stamp.slice(0,13),remainingKey=prefix+'remaining:'+stamp.slice(0,7);
 const allowed=await oddsRedis('EVAL',reserve,2,slot,remainingKey);
 if(allowed!==1)return {code:allowed===0?'cache-reused':'credit-headroom-insufficient'};
 let response:Response;
 try{const query=new URLSearchParams({apiKey:key,regions:'us',markets:'h2h,spreads,totals',oddsFormat:'american',commenceTimeFrom:stamp.replace(/\.\d+Z$/,'Z')});response=await fetch('https://api.the-odds-api.com/v4/sports/americanfootball_ncaaf/odds?'+query,{cache:'no-store',redirect:'error',signal:AbortSignal.timeout(12000)});}catch{return {code:'provider-error'};}
 const last=count(response.headers.get('x-requests-last')),used=count(response.headers.get('x-requests-used')),remaining=count(response.headers.get('x-requests-remaining'));
 console.info('Odds API usage',{status:response.status,last,used,remaining});
 // A dedicated Free key is assumed; observed quota is authoritative for the month.
 if(remaining!==null)await oddsRedis('SET',remainingKey,String(remaining),'EX',32*86400);
 if(!response.ok){await response.body?.cancel();return {code:'provider-error'};}
 if(last===null||used===null||remaining===null||last>3){await response.body?.cancel();return {code:'credit-accounting-unexpected'};}
 const body=await response.json();if(!Array.isArray(body)||body.length>250)return {code:'provider-response-invalid'};
 const {rows,outcomes}=packBoard(games,body,new Date().toISOString());
 const counts=Object.values(outcomes).reduce<Record<string,number>>((acc,v)=>(acc[v]=(acc[v]??0)+1,acc),{});
 const payload=rows.map(row=>JSON.stringify(row));
 if(payload.length>150||Buffer.byteLength(JSON.stringify(payload))>750000)return {code:'cache-payload-too-large'};
 const written=rows.length?await oddsRedis('EVAL',commitOddsBoard,rows.length,...rows.map(r=>prefix+'game:'+r.id),...payload,new Date(now.getTime()-(now.getUTCHours()===14?14:8)*3600000).toISOString()):0;
 console.info('Odds API cache outcome',{matched:rows.length,written,counts});
 return {code:rows.length?(written?'captured':'cache-reused'):'empty-priced-response',written};
}
