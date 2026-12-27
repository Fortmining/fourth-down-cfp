import {classify,cycleOf,rosterIndex,type RosterPlayer,type Claim} from './portal-discovery.ts';
import {activeRssSources} from './pulse-source-registry.ts';
import {newsUrl,type NewsPacket} from './news-pulse.ts';
import {isPulseTeam,pulseTeamNames,school,matchFbsPrograms} from './pulse-teams.ts';
import {reviews,type Credit} from './portal-reports.ts';
import type {AlertEvent} from './alerts.ts';

export type Change={
  team:string;year:number;playerId:string;name:string;position:string;kind:Claim['kind'];
  at:number;updated:number;source:Credit;sourceId:string;document:string;
};
export type Stream={changes:Change[];checkedAt:number;programs:number;healthy:number;feeds:number;partial:boolean};
type Player=RosterPlayer & {position?:string|null};
const hour=3600_000,day=24*hour;
const playerKey=(c:Change)=>[c.year,c.team,c.playerId].join(':');
const fold=(name:string)=>name.toLowerCase().replace(/[^a-z0-9]/g,'');
const clean=(s:string)=>s.replace(/[’‘]/g,"'").replace(/&#(?:0*39|x27);|&apos;/gi,"'")
  .replace(/\b(Jr|Sr)\./gi,'$1').replace(/\s+/g,' ').trim();
// Normalize wording only inside the matcher. The linked source remains intact.
const claimText=(text:string)=>text
  .replace(/\b(?:has )?(?:announced|announces|confirms) (?:that )?he (?:will|plans to) (?:be entering|enter) (?:the )?(?:NCAA )?transfer portal\b/gi,'plans to enter the transfer portal')
  .replace(/\b(?:has )?(?:put|placed) his name (?:in|into) (?:the )?(?:NCAA )?transfer portal\b/gi,'entered the transfer portal')
  .replace(/\b(?:plans (?:a )?transfer portal (?:move|entry)|(?:is set to|to|will|plans to) hit (?:the )?(?:NCAA )?transfer portal|(?:has )?(?:announced|announces|declares) (?:his )?(?:plans|intentions?|intent) to enter (?:the )?(?:NCAA )?transfer portal)\b/gi,'plans to enter the transfer portal');
const approved=()=>new Map(activeRssSources().filter(s=>s.scope==='college-football'&&s.competition!=='fcs').map(s=>[s.id,s]));
const validSource=(c:Change,sources:ReturnType<typeof approved>)=>{
  const source=sources.get(c.sourceId);
  return !!source&&!!newsUrl(c.source.url,source)&&isPulseTeam(c.team);
};

export function portalRoster(players:Player[],season:number){
  const roster=players.filter(p=>isPulseTeam(p.teamId)&&/^[1-9]\d{0,11}$/.test(p.espnId)&&p.name&&p.name.length<130);
  const index=rosterIndex(roster.map(p=>({...p,name:clean(p.name)})));
  // One roster identity is required even when two players share a family name.
  const byId=new Map(roster.map(p=>[p.teamId+':'+p.espnId,p]));
  return {season,index,byId,programs:new Set(roster.map(p=>p.teamId)).size};
}

export function reducePortal(old:Stream|null,packet:NewsPacket,roster:ReturnType<typeof portalRoster>,now:number,sources=approved()):Stream{
  const eligible=packet.mode==='live'||packet.mode==='captured';
  const health=new Set((packet.freshness??[]).filter(f=>{
    const t=Date.parse(f.lastSuccessAt||'');
    return eligible&&f.sourceId&&sources.has(f.sourceId)&&f.status!=='unavailable'&&t<=now&&now-t<2*hour;
  }).map(f=>f.sourceId));
  // Keep earlier evidence when a feed drops an article from its front page.
  const evidence=new Map<string,Change>();
  const key=(c:Change)=>c.document+':'+playerKey(c);
  const seen=new Map((old?.changes??[]).map(c=>[c.document,c.updated]));
  for(const c of old?.changes??[])if(c.at>=now-180*day&&validSource(c,sources))evidence.set(key(c),c);
  if(eligible)for(const item of packet.items){
    const source=sources.get(item.sourceId);
    if(!source||item.fixture||item.privateReview||item.competition==='fcs'||!item.football)continue;
    const document=item.sourceId+':'+item.id;
    const updated=Date.parse(item.updatedAt);
    if(!Number.isFinite(updated)||updated>now||(seen.get(document)??0)>updated)continue;
    if(item.state==='retracted'||item.state==='conflicted'||item.state==='corrected'||(seen.get(document)??updated)<updated){
      for(const [k,c] of evidence)if(c.document===document&&updated>=c.updated)evidence.delete(k);
      if(item.state==='retracted'||item.state==='conflicted')continue;
    }
    const at=Date.parse(item.publishedAt||'');
    if(!Number.isFinite(at)||at>now||now-at>180*day||item.kind!=='news'||
      item.contentEvidence?.resourceType!=='article'||!newsUrl(item.url,source)||newsUrl(item.contentEvidence.url,source)!==newsUrl(item.url,source))continue;
    const year=cycleOf(item.publishedAt!);
    if(year<roster.season||year>roster.season+1)continue;
    const title=clean(item.title),teaser=clean(item.summary||'');
    if(!/\btransfer portal\b/i.test(title+' '+teaser)||/\b(?:if|might|may|could|expected to|rumou?r\w*|allegedly|considering|speculat\w*|prediction\w*|potential|possibly|hypothetical|watch list|hoax|fake)\b|\?/i.test(title))continue;
    if(/\b(?:would|expected to|considering|allegedly|prediction|possibly|potentially)\b/i.test(title+' '+teaser))continue;
    const tags=[...new Set([...source.teamIds,...item.teamIds])];
    const teams=tags.length?tags:matchFbsPrograms(teaser,[],true).teamIds;
    if(teams.some(team=>!isPulseTeam(team)))continue;
    // Split a national roundup only if each reported school is independently
    // named in a separate clause. Never inherit another sentence's affiliation.
    let scopes=[{title,teaser,teamIds:teams}];
    if(teams.length>1){
      if(source.teamIds.length||teams.length>6)continue;
      scopes=[title,teaser].flatMap(part=>part.split(/;|(?<=[.!?])\s+(?=[A-Z])/)).flatMap(line=>{
        if(!/\btransfer portal\b/i.test(line))return [];
        const ids=matchFbsPrograms(line,[],true).teamIds;
        return ids.length===1&&teams.includes(ids[0])?[{title:line,teaser:'',teamIds:ids}]:[];
      });
      if(new Set(scopes.map(scope=>scope.teamIds[0])).size!==teams.length)continue;
    }
    for(const scope of scopes)for(const claim of classify({
      title:claimText(scope.title),teaser:claimText(scope.teaser),teamIds:scope.teamIds
    },roster.index).claims){
      if(scope.teamIds.length){
        if(claim.teamId!==scope.teamIds[0])continue;
      }else{
        // The general news tagger deliberately skips ambiguous initials such as
        // USC. Require a globally unique roster match AND its exact school code.
        const code=school(pulseTeamNames[claim.teamId]);
        if(!/^[A-Z]{3,6}$/.test(code)||!title.split(/[^A-Za-z]+/).includes(code))continue;
      }
      if(claim.kind==='intent'||claim.kind==='entered'){
        if(/\b(?:denies|denied|never|won't|isn't|will not|not entering|no plans|untrue|retract\w*)\b/i.test(title+' '+teaser))continue;
      }
      const player=roster.byId.get(claim.teamId+':'+claim.playerId);
      if(!player)continue;
      const c:Change={team:claim.teamId,year,playerId:claim.playerId,name:player.name,position:player.position||'',
        kind:claim.kind,at,updated,document,sourceId:item.sourceId,source:{publisher:item.credit||source.name,url:item.url}};
      if((evidence.get(key(c))?.updated??0)<=updated)evidence.set(key(c),c);
    }
  }
  const changes=[...evidence.values()].sort((a,b)=>b.at-a.at||b.updated-a.updated);
  const more=changes.length>4000;
  const checkedAt=Math.max(old?.checkedAt||0,...(packet.freshness??[]).filter(f=>f.sourceId&&health.has(f.sourceId)).map(f=>Date.parse(f.lastSuccessAt!)||0));
  return {changes:changes.slice(0,4000),checkedAt,programs:roster.programs,healthy:health.size,feeds:sources.size,
    partial:more||!health.size||health.size<sources.size||roster.programs<Object.keys(pulseTeamNames).length};
}

// Use one status per player. Repeated articles don't reset the first publication
// time for an alert. A later plan cannot undo a withdrawal or an actual entry.
export function currentMoves(list:Change[]){
  const players=new Map<string,Change>();
  for(const c of [...list].sort((a,b)=>a.at-b.at||a.updated-b.updated)){
    const prev=players.get(playerKey(c));
    if(prev?.kind===c.kind)continue;
    if(prev&&c.kind==='intent'&&prev.kind!=='intent')continue;
    if(prev?.kind==='withdrawn'&&c.kind==='entered')continue;
    players.set(playerKey(c),c);
  }
  return [...players.values()].sort((a,b)=>b.at-a.at);
}

export function visibleChanges(list:Change[],now:number,sources=approved()){
  return list.filter(c=>c.at>=now-180*day&&c.at<=now&&validSource(c,sources));
}

export function portalAlerts(current:Change[],now:number):AlertEvent[]{
  const events:AlertEvent[]=[];
  for(const c of currentMoves(current)){
    const id=playerKey(c)+':'+c.kind;
    if(c.kind==='disputed'||c.at<=now-2*hour||c.at>now)continue;
    if(c.kind==='intent'&&reviews.some(r=>r.team===c.team&&r.year===c.year&&r.reports.some(p=>fold(p.name)===fold(c.name))))continue;
    const action={intent:'plans to enter the transfer portal',entered:'reportedly entered the transfer portal',withdrawn:'reportedly withdrew from the transfer portal'}[c.kind];
    events.push({id:'pulse-news:portal:'+id,types:['newsTransfer'],teamIds:[c.team],title:school(pulseTeamNames[c.team])+' · Transfer portal',
      body:c.name+' '+action+'. '+c.source.publisher,url:'/transfers?team='+c.team+'&athlete='+c.playerId,
      observedAt:c.at,expiresAt:c.at+2*hour});
  }
  return events;
}
