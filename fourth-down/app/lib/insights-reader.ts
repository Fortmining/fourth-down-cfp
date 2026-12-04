import {unstable_cache} from 'next/cache';
import {readerConfig} from './cfbd-http-reader';
import {isPulseTeam} from './pulse-teams';
import power from '../data/power-rankings-2026.json';
import heisman from '../data/heisman-race-2026.json';
import type {PowerData,HeismanData} from './insights-types';
const baseline={power:power as PowerData,heisman:heisman as HeismanData};
export function validInsights(input:unknown,kind:'power'|'heisman',now=Date.now()):boolean{
 if(!input||typeof input!=='object')return false;
 const p=input as PowerData&HeismanData;
 if(p.version!==1||p.season!==2026||p.model!==`fd-${kind==='power'?'power':'heisman'}-1`||!Number.isFinite(Date.parse(p.generatedAt))||Date.parse(p.generatedAt)>now+60000||!Array.isArray(p.snapshots)||!p.snapshots.length||p.snapshots.length>24||!p.latest||!p.snapshots.some(s=>s.asOf===p.latest.asOf))return false;
 return [...p.snapshots,p.latest].every(s=>{
  if(!Number.isFinite(Date.parse(s.asOf))||Date.parse(s.asOf)>now+60000||!Number.isFinite(Date.parse(s.through))||Date.parse(s.through)>Date.parse(s.asOf))return false;
  if(kind==='power'){
   const rows=(s as PowerData['latest']).teams;
   return Array.isArray(rows)&&rows.length===138&&new Set(rows.map(t=>t.id)).size===138&&new Set(rows.map(t=>t.rank)).size===138&&rows.every(t=>isPulseTeam(t.id)&&Number.isInteger(t.rank)&&t.rank>=1&&t.rank<=138&&Number.isFinite(t.rating)&&Number.isFinite(t.offenseEPA)&&Number.isFinite(t.defenseEPA)&&/^\d+-\d+$/.test(t.record));
  }
  const rows=(s as HeismanData['latest']).contenders;
  return Array.isArray(rows)&&rows.length===10&&new Set(rows.map(t=>t.id)).size===10&&rows.every((t,i)=>/^\d{1,12}$/.test(t.id)&&isPulseTeam(t.teamId)&&t.rank===i+1&&Number.isFinite(t.score)&&typeof t.name==='string'&&t.name.length<160&&Object.values(t.stats).every(Number.isFinite));
 });
}
const load=unstable_cache(async(kind:'power'|'heisman')=>{
 const fallback=baseline[kind],cfg=readerConfig();if(!cfg.enabled||!cfg.clientId||!cfg.clientSecret||!cfg.bearer)return {...fallback,refreshStatus:'bundled snapshot'};
 try{
  const r=await fetch('https://cfbd.fortmedia.cc/v1/teams/0',{headers:{'CF-Access-Client-Id':cfg.clientId,'CF-Access-Client-Secret':cfg.clientSecret,Authorization:'Bearer '+cfg.bearer,Accept:'application/json'},redirect:'error',cache:'no-store',signal:AbortSignal.timeout(5000)});
  if(!r.ok||!r.headers.get('content-type')?.includes('application/json'))throw Error();
  const reader=r.body!.getReader();let bytes=0;const chunks:Uint8Array[]=[];
  try{for(;;){const chunk=await reader.read();if(chunk.done)break;bytes+=chunk.value.length;if(bytes>2*1024*1024)throw Error();chunks.push(chunk.value);}}finally{await reader.cancel();}
  const p=JSON.parse(Buffer.concat(chunks).toString('utf8'))[kind];
  if(!validInsights(p,kind)||Date.parse(p.generatedAt)<Date.parse(fallback.generatedAt))throw Error();
  return {...p,refreshStatus:'scheduled data snapshot'};
 }catch{return {...fallback,refreshStatus:'last bundled snapshot; scheduled refresh unavailable'};}
},['fourth-down-insights-v2-national'],{revalidate:3600});
export async function powerRankings(){return await load('power') as PowerData&{refreshStatus:string};}
export async function heismanRace(){return await load('heisman') as HeismanData&{refreshStatus:string};}
