import {portalYear} from './roster-cycle';
import {advanceProvider,readPortalSnapshot,portalDelivery,type ProviderState} from './portal-provider';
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
type Checkpoint={at:number;stream:Stream;provider?:ProviderState;since?:number;accepted?:boolean;automaticSince?:number};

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
  if(!scheduled())return null;
  const [previous,index,snapshot]=await Promise.all([checkpoint(),roster(),readPortalSnapshot(now)]);
  if(previous&&previous.at>=now)return null;
  const live=packet.mode==='live';
  const stream=reducePortal(previous?.stream??null,live?packet:{...packet,mode:'unavailable',items:[]},index,now);
  const provider=advanceProvider(previous?.provider,snapshot,now);
  const accepted=!!snapshot&&provider?.at===snapshot.observedAt*1000;
  // Start RSS once a live feed has actually been observed. Never page through
  // old reports when a deployment starts or when the first feed reconnects.
  const since=previous?.since??(live&&stream.healthy?now:undefined);
  // Arm only on a validated, sealed, current-cycle observation and a complete
  // matching index. First activation and recovery never replay the backlog.
  const ready=accepted&&stream.programs===138&&provider?.year===portalYear(now);
  const continuous=previous?.provider?.year===provider?.year&&previous?.accepted&&now-previous.at<36*3600000;
  const automaticSince=ready?(continuous?previous?.automaticSince??now:now):undefined;
  const saved=await redis('SET',key,JSON.stringify({at:now,stream,provider,since,accepted,automaticSince}),'EX',180*86400);
  if(saved!=='OK')throw Error('Portal checkpoint unavailable');
  const moves=currentMoves(stream.changes);
  const delivery=portalDelivery(provider,moves,now);
  const isolated=process.env.VERCEL_ENV!=='production';
  const automatic=isolated||automaticSince!==undefined;
  const candidates=[...portalAlerts(delivery.reports.filter(c=>c.year===portalYear(now)),now)
    .filter(e=>since!==undefined&&e.observedAt>since),...delivery.provider];
  return {automatic,events:candidates.filter(e=>isolated||(automaticSince!==undefined&&e.observedAt>automaticSince)),
    health:{automatic,checkedAt:stream.checkedAt,feeds:stream.feeds,healthy:stream.healthy,programs:stream.programs,
      partial:stream.partial,players:moves.length,provider:summary(provider,accepted)}};
}

function summary(p:ProviderState|undefined,accepted=false){
  return p?{year:p.year,observedAt:p.at,teamsWithRecords:p.teams,teamRows:p.rows,
    ambiguous:p.ambiguous,current:accepted&&Date.now()-p.at<36*3600000}:null;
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
  const automatic=process.env.VERCEL_ENV==='production'&&recent&&stored?.automaticSince!==undefined&&
    stored.accepted===true&&stored.provider?.year===portalYear()&&Date.now()-stored.provider.at<36*3600000;
  return {...coverage,automatic,provider:summary(stored?.provider,recent&&stored?.accepted),scheduled:recent,moves:currentMoves(visibleChanges(changes,Date.now(),publicSources))};
},['fd-portal-reports-v2'],{revalidate:240});
export async function portalUpdates(){return readUpdates();}
