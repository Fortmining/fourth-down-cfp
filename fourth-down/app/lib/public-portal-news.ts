import {pulseSources} from './pulse-source-registry.ts';
import {newsUrl,type NewsPacket,type NewsItem} from './news-pulse.ts';
import {isPulseTeam} from './pulse-teams.ts';

// A read-only Preview may display the metadata Fourth Down already publishes.
// Check the production source and our local host list independently. Do not
// activate local adapters, use production storage or enqueue Preview alerts.
export function publishedPortalPacket(data:unknown,now:number){
  const packet=data as NewsPacket;
  if(packet?.version!==1||packet.mode!=='live'||packet.pushDelivery!==false||
    !Array.isArray(packet.sources)||!Array.isArray(packet.items)||packet.items.length>1000||
    !Array.isArray(packet.freshness)||!Number.isFinite(Date.parse(packet.evaluatedAt)))return null;
  const sources=new Map(pulseSources.filter(s=>s.scope==='college-football'&&s.competition==='fbs'&&
    s.adapter==='rss'&&s.metadataOnly&&s.endpoint&&s.availability!=='blocked'&&
    packet.sources.some(p=>p?.id===s.id&&p.name===s.name&&p.connected===true&&
      (p.permission==='granted'||p.permission==='owner-authorized'))).map(s=>[s.id,s]));
  if(!sources.size)return null;
  const items=packet.items.filter((i:NewsItem)=>{
    const src=sources.get(i?.sourceId);
    if(!src||i.sourceName!==src.name||i.privateReview||i.fixture||i.football!==true||
      i.kind!=='news'||typeof i.id!=='string'||!/^[a-zA-Z0-9_-]{1,100}$/.test(i.id)||
      typeof i.url!=='string'||i.url.length>2048||!newsUrl(i.url,src)||
      i.contentEvidence?.resourceType!=='article'||newsUrl(i.contentEvidence.url,src)!==newsUrl(i.url,src)||
      !(Date.parse(i.contentEvidence.verifiedAt)<=now)||!Array.isArray(i.teamIds)||!i.teamIds.every(isPulseTeam)||
      ![undefined,'published','corrected','conflicted','retracted'].includes(i.state))return false;
    return [i.title,i.summary??'',i.credit??''].every((v,k)=>typeof v==='string'&&v.length<=[250,500,200][k]&&!/[<>\x00-\x1f]/.test(v));
  });
  const freshness=packet.freshness.filter(f=>f?.sourceId&&sources.has(f.sourceId)&&f.status==='checked'&&
    typeof f.lastSuccessAt==='string'&&Date.parse(f.lastSuccessAt)<=now);
  return {packet:{...packet,items,freshness},sources};
}

export async function readPublishedPortal(request:typeof fetch=fetch){
  if(process.env.VERCEL_ENV!=='preview'||process.env.FOURTH_DOWN_PULSE_NEWS_PUSH==='isolated-preview-v1')return null;
  const res=await request('https://fourth-down-cfp.vercel.app/api/news-pulse',{
    redirect:'error',credentials:'omit',cache:'no-store',signal:AbortSignal.timeout(6500)
  });
  if(!res.ok||!res.headers.get('content-type')?.includes('application/json'))return null;
  const raw=await res.text();
  if(raw.length>5*1024*1024)return null;
  return publishedPortalPacket(JSON.parse(raw),Date.now());
}
