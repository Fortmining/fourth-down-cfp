import {unstable_cache} from 'next/cache';
import {readerConfig} from './cfbd-http-reader';
import catalog from '../data/player-image-catalog-2026.json';
import type {PlayerRoster} from './player-identities';
import type {SearchPlayer} from './player-search';
export const playerSnapshot=unstable_cache(async(key:string)=>{
 const cfg=readerConfig();if(!cfg.enabled||!cfg.clientId||!cfg.clientSecret||!cfg.bearer)return null;
 try{
  const r=await fetch('https://cfbd.fortmedia.cc/v1/teams/0?players='+encodeURIComponent(key),{headers:{'CF-Access-Client-Id':cfg.clientId,'CF-Access-Client-Secret':cfg.clientSecret,Authorization:'Bearer '+cfg.bearer,Accept:'application/json'},redirect:'error',cache:'no-store',signal:AbortSignal.timeout(10000)});
  if(!r.ok||!r.headers.get('content-type')?.includes('application/json'))return null;
  const reader=r.body!.getReader(),chunks:Uint8Array[]=[];let size=0;
  try{for(;;){const c=await reader.read();if(c.done)break;size+=c.value.length;if(size>8*1024*1024)throw Error('oversize');chunks.push(c.value);}}finally{await reader.cancel();}
  const p=JSON.parse(Buffer.concat(chunks).toString());
  if(p.season!==2026||!Number.isFinite(Date.parse(p.capturedAt))||Date.parse(p.capturedAt)>Date.now()+60000)return null;
  if(key!=='coverage'&&(!Array.isArray(p.players)||p.players.length>(key==='index'?25000:250)||!p.players.every((a:{espnId:string;name:string})=>/^[1-9]\d{0,11}$/.test(a.espnId)&&typeof a.name==='string'&&a.name.length<160)))return null;
  return p;
 }catch{return null;}
},['verified-player-snapshots-v1'],{revalidate:900});
export async function playerRoster(team:string):Promise<PlayerRoster|null>{
 const live=await playerSnapshot(team);if(live)return live;
 const t=(catalog.teams as Record<string,{source:string;players:PlayerRoster['players']}>)[team];
 return t?{season:catalog.season,capturedAt:catalog.capturedAt,source:t.source,players:t.players,officialIds:team==='2633'?catalog.tennesseeOfficialIds:{}}:null;
}
export async function playerIndex(){return await playerSnapshot('index') as {season:number;capturedAt:string;players:SearchPlayer[]}|null;}
