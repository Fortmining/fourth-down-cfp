import {portalYear} from './roster-cycle.ts';
import type {Change} from './portal-stream.ts';
import type {FootballEvent} from './pulse-events.ts';
import type {TeamTransfers} from './portal-national.ts';
import type {TransferHistory} from './transfer-history-client.ts';
import {reviews, type Report, type Credit} from './portal-reports.ts';

export type Lane = 'Incoming'|'Announced'|'Outgoing'|'Withdrawn';
export type Row = {
  name:string; position:string; lane:Lane; status:string; detail:string; source:Credit;
  date:string; report?:Report; athlete?:string;
};
export type Edition = Pick<TeamTransfers,'year'|'observedAt'|'inLatest'> & {
  value:Pick<TeamTransfers,'incoming'|'outgoing'>;
};
export const keyOf=(s:string)=>s.normalize('NFKD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^a-z0-9]/g,'');
const cfbd={publisher:'CollegeFootballData',url:'https://collegefootballdata.com/'};
export function seasons(team:string, edition:Edition|undefined, history:TransferHistory|null, events:readonly FootballEvent[],moves:readonly Change[]=[],now=Date.now()){
  return [...new Set([
    portalYear(now),
    ...moves.filter(m=>m.team===team&&m.kind!=='disputed').map(m=>m.year),
    ...reviews.filter(r=>r.team===team).map(r=>r.year),
    ...(edition?[edition.year]:[]),
    ...(history?.team===team?history.cycles.map(c=>c.year):[]),
    ...events.filter(e=>e.kind==='arrival'&&(e.school.id===team||e.from?.id===team)).map(e=>e.season)
  ])].sort((a,b)=>b-a);
}

export function buildBoard(team:string,year:number,edition:Edition|undefined,history:TransferHistory|null,events:readonly FootballEvent[],moves:readonly Change[]=[]){
  const review=reviews.find(r=>r.team===team&&r.year===year);
  const summary=edition?.year===year?edition:undefined;
  const cycle=history?.team===team?history.cycles.find(c=>c.year===year):undefined;
  const full=cycle&&(!summary||cycle.observedAt>=summary.observedAt)?cycle:undefined;
  const provider=full??summary;
  const rows:Row[]=[];
  let partial=false;
  for(const direction of ['incoming','outgoing'] as const){
    const group=summary?.value[direction];
    const listed=full?history!.records.filter(r=>r.year===year&&r.direction===direction):group?.examples??[];
    if(listed.length<(full?.[direction]??group?.count??0))partial=true;
    for(const r of listed){
      const incoming=direction==='incoming';
      rows.push({
        name:r.name,position:r.position,lane:r.withdrawn?'Withdrawn':incoming?'Incoming':'Outgoing',
        status:r.withdrawn?'Withdrawn':r.destination?'Reported destination':'Reported departure',
        detail:r.withdrawn?'Withdrawal reported':incoming?(r.origin?'From '+r.origin:'Origin unlisted'):(r.destination?'To '+r.destination:'Destination pending'),
        source:cfbd,date:r.date?.slice(0,10)||''
      });
    }
  }

  // Promote a unique, same-direction match only. An announced intention is
  // superseded by a reported transfer or withdrawal for that player.
  const matching=(name:string,lane:Lane)=>rows.filter(r=>keyOf(r.name)===keyOf(name)&&(r.lane===lane||r.lane==='Withdrawn'));
  const official=events.filter(e=>e.status==='active'&&e.season===year&&e.kind==='arrival'&&
    e.source.verification==='official'&&(e.school.id===team||e.from?.id===team));
  for(const e of official){
    const incoming=e.school.id===team, lane=incoming?'Incoming':'Outgoing';
    const m=matching(e.player.name,lane);
    const row:Row={name:e.player.name,position:e.player.position,lane,source:e.source,
      date:e.eventDate.slice(0,e.precision==='day'?10:7),status:'Confirmed arrival',
      detail:incoming?(e.from?'From '+e.from.name:'On roster'):'At '+e.school.name};
    if(!m.length)rows.push(row);
    else if(m.length===1&&m[0].lane===lane&&m[0].detail===row.detail.replace(/^At /,'To '))Object.assign(m[0],row);
  }
  const updates=moves.filter(c=>c.year===year&&c.team===team);
  const replaced=new Set<string>();
  const fresh:Row[]=[];
  for(const move of updates){
    const nameKey=keyOf(move.name);
    const m=matching(move.name,'Outgoing');
    if(m.length>1)continue;
    if(m.length===1)m[0].athlete=move.playerId;
    const day=new Date(move.at).toISOString().slice(0,10);
    if(move.kind==='disputed'){
      if(!review||day>=review.asOf)replaced.add(nameKey);
      continue;
    }
    const withdrawal=move.kind==='withdrawn';
    const planned=move.kind==='intent';
    const reviewed=review?.reports.find(r=>keyOf(r.name)===nameKey);
    if(planned&&reviewed)continue;
    const row:Row={name:move.name,position:move.position,athlete:move.playerId,
      lane:withdrawal?'Withdrawn':planned?'Announced':'Outgoing',date:day,
      status:withdrawal?'Withdrawn':planned?'Announced':'Reported entry',
      detail:withdrawal?'Withdrawal reported':planned?'Plans to enter the portal':'Destination pending',
      source:move.source};
    if(!m.length)fresh.push(row);
    else if(withdrawal&&m[0].lane!=='Withdrawn'&&m[0].status!=='Confirmed arrival'&&
      (!m[0].date||day>=m[0].date))Object.assign(m[0],row);
    replaced.add(nameKey);
  }
  rows.unshift(...fresh);
  for(const report of review?.reports??[]){
    if(replaced.has(keyOf(report.name)))continue;
    if(matching(report.name,'Outgoing').length)continue;
    rows.push({name:report.name,position:report.position,lane:'Announced',status:'Announced',
      detail:report.yearInSchool+' · '+report.height+' · '+report.pounds+' lb',report,source:report.source,date:''});
  }
  const counts={Incoming:0,Announced:0,Outgoing:0,Withdrawn:0};
  for(const row of rows)counts[row.lane]++;
  // With a truncated list we cannot match every withdrawal, announcement or
  // official arrival against the missing names. Show the raw provider totals
  // separately and never add unmatched reports to those totals.
  const totals=partial?{
    Incoming:full?.incoming??summary!.value.incoming.count,
    Outgoing:full?.outgoing??summary!.value.outgoing.count
  }:null;
  const losses=totals?.Outgoing??(counts.Outgoing+counts.Announced+(review?.draft.length??0));
  const additions=totals?.Incoming??(counts.Incoming+(review?.signees?.count??0));
  return {review,rows,counts,losses,additions,net:additions-losses,provider,partial,totals};
}
