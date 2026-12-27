import {createHash} from 'node:crypto';
import {readerConfig} from './cfbd-http-reader.ts';
import {isPulseTeam,pulseTeamNames,school} from './pulse-teams.ts';
import type {AlertEvent} from './alerts.ts';
import type {Change} from './portal-stream.ts';
import type {HistoryRecord} from './transfer-history-client.ts';

type Row=HistoryRecord & {team:string};
export type Snapshot={year:number;observedAt:number;programs:number;version:1;records:Row[]};
type Pending={event:AlertEvent;key:string;status:string};
export type ProviderState={
  year:number;at:number;teams:number;rows:number;ambiguous:number;
  known:Record<string,string>;pending:Pending[];
};
const hour=3600000;
const max=4*1024*1024;
const fold=(s:string)=>s.normalize('NFKD').toLowerCase().replace(/[^a-z0-9]/g,'');
const hash=(s:string)=>createHash('sha256').update(s).digest('hex').slice(0,24);
const keyFor=(year:number,team:string,name:string,side='outgoing')=>hash([year,team,side,fold(name)].join('/'));
const yearOf=(now:number)=>{
  const t=new Date(now);return t.getUTCFullYear()+Number(t.getUTCMonth()===11);
};
function validRow(row:Row,year:number){
  return row&&Object.keys(row).every(k=>['name','position','origin','destination','direction','year','date','withdrawn','team'].includes(k))&&
    row.year===year&&isPulseTeam(row.team)&&[row.name,row.position,row.origin,row.destination,row.date].every(
      s=>typeof s==='string'&&s.length<=160&&!/[\u0000-\u001f\u007f]/.test(s))&&
    !!row.name.trim()&&!!row.origin.trim()&&(row.direction==='outgoing'||(row.direction==='incoming'&&!!row.destination.trim()))&&
    (row.withdrawn===undefined||row.withdrawn===true);
}
export function decodePortal(raw:string,now:number):Snapshot|null{
  if(Buffer.byteLength(raw)>max)return null;
  try{
    const s=JSON.parse(raw) as Snapshot;
    if(!s||s.version!==1||s.programs!==138||Object.keys(s).length!==5||s.year!==yearOf(now)||
      !Number.isSafeInteger(s.observedAt)||s.observedAt*1000>now||s.observedAt*1000<now-36*hour||
      !Array.isArray(s.records)||!s.records.length||s.records.length>24000||
      !s.records.every(r=>validRow(r,s.year)))return null;
    return s;
  }catch{return null;}
}

// One authenticated read of already published facts, never a paid provider request.
export async function readPortalSnapshot(now:number,request:typeof fetch=fetch,env:NodeJS.ProcessEnv=process.env){
  const cfg=readerConfig(env);
  if(!cfg.enabled||![cfg.clientId,cfg.clientSecret,cfg.bearer].every(v=>v.length<=1024&&/^[\x21-\x7e]+$/.test(v)))return null;
  try{
    const r=await request('https://cfbd.fortmedia.cc/v1/teams/0?portal=current',{redirect:'error',cache:'no-store',
      headers:{'CF-Access-Client-Id':cfg.clientId,'CF-Access-Client-Secret':cfg.clientSecret,
        Authorization:'Bearer '+cfg.bearer,Accept:'application/json','User-Agent':'FourthDownPulseReader/1.0'},
      signal:AbortSignal.timeout(4000)});
    if(!r.ok||!r.body||Number(r.headers.get('content-length')||0)>max)return null;
    const chunks:Uint8Array[]=[];
    let size=0;
    const reader=r.body.getReader();
    for(;;){
      const {done,value}=await reader.read();
      if(done)break;
      size+=value.byteLength;
      if(size>max){await reader.cancel();return null;}
      chunks.push(value);
    }
    return decodePortal(Buffer.concat(chunks).toString('utf8'),now);
  }catch{return null;}
}

export function advanceProvider(previous:ProviderState|undefined,snapshot:Snapshot|null,now:number):ProviderState|undefined{
  if(!snapshot||snapshot.year!==yearOf(now)||snapshot.observedAt*1000<= (previous?.at??0))return previous;
  const {year,records}=snapshot,at=snapshot.observedAt*1000;
  const prior=previous?.year===year?previous:undefined;
  // First observation, rollover and recovery after a long collection gap seed silently.
  const live=!!prior&&at-prior.at<=36*hour&&now-at<2*hour;
  const known={...prior?.known};
  const unique=new Map<string,Row|null>();
  const pending:Pending[]=[];
  for(const r of records){
    const id=keyFor(year,r.team,r.name,r.direction);
    unique.set(id,unique.has(id)?null:r);
  }
  let ambiguous=0;
  for(const [key,r] of unique){
    if(!r){known[key]='ambiguous';ambiguous++;continue;}
    const status=r.withdrawn?'withdrawn':r.destination?'destination-'+hash(fold(r.destination)):'listed';
    const last=known[key];
    // Absence, an empty destination or a correction to the date never proves a withdrawal.
    if(last?.startsWith('destination-')&&status==='listed')continue;
    known[key]=status;
    if(!live||last===status||last==='ambiguous'||last==='withdrawn'||!/\S+\s+\S+/.test(r.name))continue;
    const team=school(pulseTeamNames[r.team]);
    const update=r.withdrawn?'withdrawal reported':r.direction==='incoming'?'reported move from '+r.origin:
      r.destination?'reported move to '+r.destination:'new portal listing';
    pending.push({key,status,event:{
      id:'pulse-news:portal:cfbd:'+key+':'+status,types:['newsTransfer'],teamIds:[r.team],
      title:team+' · Transfer portal',body:r.name+' · '+update+' · CollegeFootballData',
      url:'/transfers?team='+r.team+'&portalPlayer='+encodeURIComponent(r.name)+'&cycle='+year,
      observedAt:at,expiresAt:at+2*hour
    }});
  }
  return {year,at,teams:new Set(records.map(r=>r.team)).size,rows:records.length,ambiguous,known,pending};
}

export function portalDelivery(state:ProviderState|undefined,moves:Change[],now:number){
  if(!state||state.year!==yearOf(now)||now-state.at>36*hour)return {reports:moves,provider:[] as AlertEvent[]};
  const pending=new Map(state.pending.map(p=>[p.key,p.status]));
  const evidence=new Map(moves.map(c=>[keyFor(c.year,c.team,c.name),c.kind]));
  const reports=moves.filter(c=>{
    const key=keyFor(c.year,c.team,c.name);
    const status=state.known[key];
    if((c.kind==='entered'&&pending.get(key)==='listed')||(c.kind==='withdrawn'&&pending.get(key)==='withdrawn'))return true;
    return !status||(c.kind==='withdrawn'&&status!=='withdrawn'&&status!=='ambiguous');
  });
  const provider=state.pending.filter(p=>{
    if(p.event.expiresAt!<=now)return false;
    const kind=evidence.get(p.key);
    if(kind==='disputed'||kind==='withdrawn')return false;
    return !(kind==='entered'&&p.status==='listed');
  }).map(p=>p.event);
  return {reports,provider};
}
