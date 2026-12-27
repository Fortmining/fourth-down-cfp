import type {AlertEvent,AlertFeed} from './alerts';
import {readHttpTeam} from './cfbd-http-reader';
import {refreshPortal} from './portal-stream-service';
import {newsPacket} from './news-pulse-service';
import {pulseNewsEvents,pulsePersonKey,type PulseClassification} from './pulse-news-alerts';
import {hasSecAvailability,readSecAvailability,type OfficialAvailability} from './sec-availability';
import {redis} from './push-store';

const KEY = 'fd:pulse-news:v1:';
// A changed classifier must run once after rollout even if the previous build
// still owns its refresh timer. The events and delivery identities stay shared.
const CHECK_KEY = KEY+'check:portal-v2';
type SecSnapshot = {rows: OfficialAvailability[]; previous: OfficialAvailability[]; leaders: string[]};

export async function loadPulseNewsAlerts(feed: AlertFeed, now: number): Promise<AlertEvent[]> {
  if (process.env.VERCEL_ENV !== 'production' && process.env.FOURTH_DOWN_PULSE_NEWS_PUSH !== 'isolated-preview-v1') return [];
  const cached = await redis('GET',KEY+'events');
  let failed=false;
  if (await redis('SET',CHECK_KEY,'1','NX','EX',600)) {
    try { return await refreshPulseNews(feed,now); }
    catch {
      failed=true;
      console.error('Pulse news pipeline refresh failed');
      const old=JSON.parse(await redis('GET',KEY+'health').catch(()=>null)||'null');
      await redis('SET',KEY+'health',JSON.stringify({...old,at:new Date().toISOString(),status:'refresh-failed'}),'EX',86400).catch(()=>{});
      await redis('DEL',CHECK_KEY).catch(()=>{});
    }
  }
  // Only the gated refresh writes new transfer events. Keep the usual
  // expiry, per-device worker readiness, opt-in and delivery claims on retries.
  const rows:(AlertEvent&{trackerUntil?:number})[]=cached?JSON.parse(cached):[];
  return rows.filter(event=>event.expiresAt!>now&&
    ((!event.id.startsWith('pulse-news:portal:')&&!event.types.includes('newsTransfer'))||
    (!failed&&!!event.trackerUntil&&event.trackerUntil>now))).map(({trackerUntil,...event})=>event);
}

async function refreshPulseNews(feed: AlertFeed, now: number) {
  const hasSecGame = feed.games.some(game=>{
    const kickoff = Date.parse(game.date);
    return kickoff >= now-5*3600_000 && kickoff <= now+72*3600_000 &&
      game.teams.length===2 && game.teams.every(team=>hasSecAvailability(team.id));
  });
  const packetPromise = newsPacket(true).catch(() => ({
    version:1,mode:'unavailable',evaluatedAt:new Date(now).toISOString(),items:[],sources:[],pushDelivery:false,
    freshness:[],
  } as import('./news-pulse').NewsPacket));
  const officialPromise = hasSecGame ? loadSecSnapshot(feed.season,now).catch(()=>null) : Promise.resolve(null);
  const [packet, official] = await Promise.all([packetPromise,officialPromise]);
  const classification:PulseClassification={input:0,rejected:{},events:0};
  const portal=await refreshPortal(packet,Math.max(now,Date.now())).catch(()=>{
    console.error('Portal refresh failed');
    return null;
  });
  const events = pulseNewsEvents(packet,now,official?.rows,new Set(official?.leaders),official?.previous,classification,portal?.automatic===true);
  if(portal?.automatic)events.push(...portal.events);
  classification.events=events.length;
  const trackerUntil=Math.min(now+600_000,(portal?.health.provider?.observedAt??now)+36*3600_000);
  const cache=events.map(e=>e.types.includes('newsTransfer')?{...e,trackerUntil}:e);
  await redis('SET',KEY+'events',JSON.stringify(cache),'EX',7200);
  const old=JSON.parse(await redis('GET',KEY+'health')||'null');
  const sources=(packet.freshness||[]).filter(source=>source.sourceId);
  const successful=sources.filter(source=>source.status==='checked'&&source.lastSuccessAt&&now-Date.parse(source.lastSuccessAt)<2*3600_000);
  const status=successful.length?(sources.some(source=>source.status==='unavailable')?'partial':'ok'):'source-unavailable';
  await redis('SET',KEY+'health',JSON.stringify({at:new Date(now).toISOString(),lastSuccessAt:successful.length?new Date(now).toISOString():old?.lastSuccessAt??null,status,mode:packet.mode,sources,portal:portal?.health??null,...classification}),'EX',7*86400);
  if(status==='source-unavailable')console.error('Pulse news source unavailable');
  return events;
}

async function loadSecSnapshot(season: number|null, now: number): Promise<SecSnapshot|null> {
  const stored = await redis('GET',KEY+'sec');
  const cached = stored ? JSON.parse(stored) as SecSnapshot : null;
  if (!await redis('SET',KEY+'sec-check','1','NX','EX',3600)) return cached;
  try {
    const rows = await readSecAvailability(now);
    const previous = cached?.rows || [];
    const teamIds = [...new Set(rows.filter(row=>row.status!=='available').map(row=>row.teamId))];
    const refreshed = new Set(rows.map(row=>row.teamId));
    const leaders = (await Promise.all(teamIds.map(team=>readLeaders(team,season)))).flat();
    const snapshot = {
      rows,
      previous: previous.filter(row=>refreshed.has(row.teamId) && row.status!=='available'),
      leaders:[...new Set([...leaders,...(cached?.leaders||[]).filter(id=>!teamIds.some(team=>id.startsWith(team+':')))])],
    };
    await redis('SET',KEY+'sec',JSON.stringify(snapshot),'EX',4*86400);
    return snapshot;
  } catch {
    console.warn('Pulse SEC availability source unavailable');
    return cached;
  }
}

async function readLeaders(team: string, season: number|null): Promise<string[]> {
  if (!season || process.env.PULSE_CFBD_READ!=='cloudflare-v1') return [];
  const cacheKey = KEY+'leaders:'+season+':'+team;
  const cached = await redis('GET',cacheKey);
  if (cached) return JSON.parse(cached);
  const result = await readHttpTeam(team);
  // readHttpTeam already validates dataset fields before returning the view.
  const datasets = result.view?.datasets as {playerStats?:{year:number;value:{leaders:{name:string;category:string;yards:number}[]}}}|undefined;
  const edition = datasets?.playerStats;
  const data = edition?.value;
  const leaders = new Map<string,string>();
  if (!result.stale && edition?.year===season && data) {
    for (const row of [...data.leaders].sort((a,b)=>b.yards-a.yards)) {
      if (row.yards>0 && !leaders.has(row.category)) leaders.set(row.category,team+':'+pulsePersonKey(row.name));
    }
  }
  const names = [...leaders.values()];
  await redis('SET',cacheKey,JSON.stringify(names),'EX',names.length?12*3600:3600);
  return names;
}
