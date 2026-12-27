import {unstable_cache} from 'next/cache';
import catalog from '../data/player-image-catalog-2026.json';
import {playerIndex} from './players-reader';
import {readPublishedPortal} from './public-portal-news';
import {newsPacket} from './news-pulse-service';
import type {NewsPacket} from './news-pulse';
import {redis} from './push-store';
import {portalRoster,reducePortal,currentMoves,portalAlerts,visibleChanges,type Stream} from './portal-stream';

const key='fd:pulse-news:v1:portal-observations';
const scheduled=()=>process.env.VERCEL_ENV==='production'||process.env.FOURTH_DOWN_PULSE_NEWS_PUSH==='isolated-preview-v1';
type Checkpoint={at:number;stream:Stream};

async function roster(){
  const live=await playerIndex().catch(()=>null);
  const teams=catalog.teams as Record<string,{players:{espnId:string;name:string;position?:string|null}[]}>;
  const usable=live&&live.season===catalog.season&&Date.parse(live.capturedAt)>=Date.parse(catalog.capturedAt);
  const players=usable?live.players.filter(p=>Object.hasOwn(teams,p.teamId)):[];
  const present=new Set(players.map(p=>p.teamId));
  const fallback=Object.entries(teams).flatMap(([teamId,t])=>present.has(teamId)?[]:
    t.players.map(({espnId,name,position})=>({espnId,name,position,teamId})));
  return portalRoster([...players,...fallback],catalog.season);
}
async function checkpoint():Promise<Checkpoint|null>{
  if(!scheduled())return null;
  const raw=await redis('GET',key);
  if(!raw)return null;
  const saved=JSON.parse(raw) as Checkpoint;
  if(!Number.isSafeInteger(saved.at)||!Array.isArray(saved.stream?.changes))throw Error('Invalid portal checkpoint');
  return saved;
}

// Only the existing dispatch job may write. Reads from the public route never
// enqueue an alert. The dispatcher's lease serializes refreshes and its delivery
// claims suppress repeated sends while a report is inside the retry window.
export async function refreshPortal(packet:NewsPacket,now:number){
  if(!scheduled()||packet.mode!=='live')return null;
  const [previous,index]=await Promise.all([checkpoint(),roster()]);
  if(previous&&previous.at>=now)return null;
  const stream=reducePortal(previous?.stream??null,packet,index,now);
  if(!stream.feeds)return null;
  const saved=await redis('SET',key,JSON.stringify({at:now,stream}),'EX',180*86400);
  if(saved!=='OK')throw Error('Portal checkpoint unavailable');
  return {events:portalAlerts(stream.changes,now),
    health:{checkedAt:stream.checkedAt,feeds:stream.feeds,healthy:stream.healthy,programs:stream.programs,
      partial:stream.partial,players:currentMoves(stream.changes).length}};
}

const readUpdates=unstable_cache(async()=>{
  const stored=await checkpoint().catch(()=>null);
  const recent=!!stored&&stored.at<=Date.now()&&Date.now()-stored.at<25*60000;
  let stream=stored?.stream;
  let publicSources;
  if(!recent){
    // Preview and installations without a recent collector use the existing
    // shared news cache. Never request one feed per program or call CFBD here.
    try{
      const [packet,index]=await Promise.all([newsPacket(),roster()]);
      const published=packet.mode==='unavailable'?await readPublishedPortal():null;
      publicSources=published?.sources;
      stream=reducePortal(stream??null,published?.packet??packet,index,Date.now(),publicSources);
    }catch{if(!stream)throw Error('No portal reports available');}
  }
  if(!stream)throw Error('No portal reports available');
  const {changes,...coverage}=stream;
  return {...coverage,scheduled:recent,moves:currentMoves(visibleChanges(changes,Date.now(),publicSources))};
},['fd-portal-reports-v1'],{revalidate:240});
export async function portalUpdates(){return readUpdates();}
