import {createHash} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import {join} from 'node:path';
import {readerConfig} from './cfbd-http-reader.ts';
import {isPulseTeam} from './pulse-teams.ts';
import {HISTORY_PAGE,type HistoryPage} from './transfer-history-client.ts';
export * from './transfer-history-client.ts';

const MAX_PAGES=240,PAGE_BYTES=512*1024,FILE_BYTES=4*1024*1024;
const count=(v:unknown)=>Number.isSafeInteger(v)&&(v as number)>=0;
const word=(v:unknown)=>typeof v==='string'&&v.length<=160;
const exact=(v:unknown,fields:Record<string,(x:unknown)=>boolean>)=>!!v&&typeof v==='object'&&!Array.isArray(v)
  &&Object.keys(v).length===Object.keys(fields).length
  &&Object.entries(fields).every(([k,check])=>Object.hasOwn(v,k)&&check((v as Record<string,unknown>)[k]));
const side=(v:unknown)=>v==='incoming'||v==='outgoing';
const list=(max:number,item:(x:unknown)=>boolean)=>(v:unknown)=>Array.isArray(v)&&v.length<=max&&v.every(item);

export function decodeHistoryPage(text:string,team:string,page:number):HistoryPage|null {
  if(Buffer.byteLength(text)>PAGE_BYTES)return null;
  let p:HistoryPage;
  try{p=JSON.parse(text);}catch{return null;}
  const ok=exact(p,{version:v=>v===1,team:v=>v===team,edition:v=>typeof v==='string'&&/^[0-9a-f]{64}$/.test(v),
    page:v=>v===page,pages:v=>count(v)&&(v as number)>=page&&(v as number)<=MAX_PAGES,total:count,
    cycles:list(6,c=>exact(c,{year:count,revision:count,observedAt:count,inLatest:v=>typeof v==='boolean',
      source:v=>v==='CollegeFootballData API'||v==='CFBD via cfbfastR annual roster export',incoming:count,outgoing:count})),
    records:list(HISTORY_PAGE,r=>{
      const {withdrawn,...rest}=(r??{}) as Record<string,unknown>;
      return (withdrawn===undefined||withdrawn===true)
        &&exact(rest,{year:count,direction:side,name:word,position:word,origin:word,destination:word,date:word});
    })});
  return ok?p:null;
}

async function localPage(dir:string,team:string,page:number):Promise<HistoryPage|null> {
  const body=await readFile(join(dir,'history-'+team+'.json'));
  if(body.length>FILE_BYTES)return null;
  const {records,...rest}=JSON.parse(body.toString('utf8'));
  if(!Array.isArray(records))return null;
  const pages=Math.max(1,Math.ceil(records.length/HISTORY_PAGE));
  if(page>pages)return null;
  return decodeHistoryPage(JSON.stringify({...rest,edition:createHash('sha256').update(body).digest('hex'),page,pages,
    total:records.length,records:records.slice((page-1)*HISTORY_PAGE,page*HISTORY_PAGE)}),team,page);
}

/** One page from the same private reader as team views. Null means unavailable,
 * including an older publisher (404); callers keep the bounded summary. The
 * command-metered Redis mirror and the anonymous production read carry no history. */
export async function readHistoryPage(team:string,page:number,request:typeof fetch=fetch,
  env:NodeJS.ProcessEnv=process.env):Promise<HistoryPage|null> {
  if(!isPulseTeam(team)||!Number.isInteger(page)||page<1||page>MAX_PAGES)return null;
  try{
    if(env.PULSE_CFBD_READ==='cloudflare-v1'){
      const cfg=readerConfig(env);
      if(![cfg.clientId,cfg.clientSecret,cfg.bearer].every(v=>v.length<=1024&&/^[\x21-\x7e]+$/.test(v)))return null;
      const res=await request('https://cfbd.fortmedia.cc/v1/teams/'+team+'?history='+page,{headers:{
        'CF-Access-Client-Id':cfg.clientId,'CF-Access-Client-Secret':cfg.clientSecret,Authorization:'Bearer '+cfg.bearer,
        Accept:'application/json','User-Agent':'FourthDownPulseReader/1.0'},redirect:'error',cache:'no-store',signal:AbortSignal.timeout(4000)});
      if(!res.ok||Number(res.headers.get('content-length')||0)>PAGE_BYTES)return null;
      return decodeHistoryPage(await res.text(),team,page);
    }
    const dir=env.PULSE_CFBD_VIEWS_DIR;
    return dir&&!env.VERCEL?await localPage(dir,team,page):null;
  }catch{return null;}
}
