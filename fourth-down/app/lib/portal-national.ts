import type {Snapshot} from './portal-provider.ts';
import type {TransferHistory} from './transfer-history-client';

/** Union of the bounded per-team transfer summaries. Counts come from the provider
 * summary; individual records are only those the summaries actually supply. */
export type TransferRecord={year:number;name:string;position:string;origin:string;destination:string;date:string;originId?:string;destinationId?:string;withdrawn?:true};
type Group={count:number;examples:{name:string;position:string;origin:string;destination:string;date:string;withdrawn?:true}[]};
export type TeamTransfers={team:string;year:number;observedAt:number;inLatest:boolean;stale:boolean;historical?:boolean;incoming:Group;outgoing:Group};
export type NationalPortal={
  cycles:number[];records:TransferRecord[];teams:{team:string;year:number;incoming:number;outgoing:number}[];
  coverage:{programs:number;loaded:number;missing:string[];truncatedTeams:number;staleTeams:number;complete:boolean};
  oldestObservedAt:number|null;
  byYear?:Record<number,{programs:number;partial:number;lastKnown:number;oldest:number|null}>;
  classes?:{team:string;year:number;reported:number;observedAt:number;current:boolean}[];
  /** The latest refresh returned nothing; these are the previous records. */
  refreshFailed?:boolean;
};

/** A total outage keeps the previous records, labelled, instead of blanking them. */
export function retainLastGood(previous:NationalPortal|undefined,next:NationalPortal):NationalPortal {
  if(next.coverage.loaded||!previous?.coverage.loaded)return next;
  return {...previous,refreshFailed:true,coverage:{...previous.coverage,complete:false}};
}

/** Descriptive only: a destination is a report, never proof of enrollment. */
export const transferStatus=(r:{destination:string;withdrawn?:true})=>r.withdrawn?'Listed by provider as withdrawn':r.destination?'Reported destination':'Departure reported, destination undisclosed';

/** Listed moves by position. Not a rating; lists can be shorter than provider counts. */
export function positionMoves(incoming:{position:string}[],outgoing:{position:string}[]){
  const rows=new Map<string,{position:string;incoming:number;outgoing:number}>();
  for(const [side,list] of [['incoming',incoming],['outgoing',outgoing]] as const)for(const p of list){
    const position=p.position||'Unlisted',row=rows.get(position)??{position,incoming:0,outgoing:0};
    row[side]++;rows.set(position,row);
  }
  return [...rows.values()].sort((a,b)=>(b.incoming+b.outgoing)-(a.incoming+a.outgoing)||a.position.localeCompare(b.position));
}

/** Replace a bounded summary with the full published list, and add earlier cycles.
 * An older history never replaces the current summary. */
export function withHistory(summary:TeamTransfers,history:TransferHistory|null):TeamTransfers[] {
  if(!history)return [summary];
  const rows=history.cycles.map(c=>{
    const group=(direction:'incoming'|'outgoing')=>({count:c[direction],
      examples:history.records.filter(r=>r.year===c.year&&r.direction===direction)});
    return {team:summary.team,year:c.year,observedAt:c.observedAt,inLatest:c.inLatest,stale:false,
      historical:c.year<summary.year,incoming:group('incoming'),outgoing:group('outgoing')};
  });
  const current=rows.find(r=>r.year===summary.year&&r.observedAt>=summary.observedAt);
  return [current?{...current,stale:summary.stale}:summary,...rows.filter(r=>r.year!==summary.year)];
}

// The sealed current publication can arrive ahead of a cached summary or
// while a team page is unavailable. Preserve every other observed season.
export function includeSnapshot(loaded:TeamTransfers[],snapshot:Snapshot|null){
  if(!snapshot)return loaded;
  const fresh=new Map<string,TeamTransfers>();
  for(const {team,direction,...record} of snapshot.records){
    let row=fresh.get(team);
    if(!row){
      row={team,year:snapshot.year,observedAt:snapshot.observedAt,inLatest:true,stale:false,
        incoming:{count:0,examples:[]},outgoing:{count:0,examples:[]}};
      fresh.set(team,row);
    }
    row[direction].examples.push(record);
    row[direction].count++;
  }
  const result:TeamTransfers[]=[];
  for(const row of loaded){
    const next=fresh.get(row.team);
    if(row.year===snapshot.year&&next){
      if(row.observedAt<=next.observedAt)continue;
      fresh.delete(row.team);
    }
    result.push(row.year<snapshot.year?{...row,historical:true}:row);
  }
  return result.concat([...fresh.values()]);
}

export function buildNationalPortal(programs:string[],loaded:TeamTransfers[],now=Date.now()):NationalPortal {
  const records=new Map<string,TransferRecord>();
  const byYear:NonNullable<NationalPortal['byYear']>={};
  const teams:NationalPortal['teams']=[];
  const truncatedTeams=new Set<string>(),staleTeams=new Set<string>();
  for(const row of loaded){
    // An earlier cycle is not expected to refresh, so age does not make it stale.
    if(!row.historical&&(row.stale||!row.inLatest||now-row.observedAt*1000>36*3600000))staleTeams.add(row.team);
    const metrics=byYear[row.year]??={programs:0,partial:0,lastKnown:0,oldest:null};
    metrics.programs++;
    metrics.oldest=Math.min(metrics.oldest??row.observedAt,row.observedAt);
    if(!row.inLatest||row.stale||(!row.historical&&now-row.observedAt*1000>36*3600000))metrics.lastKnown++;
    if(row.incoming.examples.length<row.incoming.count||row.outgoing.examples.length<row.outgoing.count){
      truncatedTeams.add(row.team);metrics.partial++;
    }
    teams.push({team:row.team,year:row.year,incoming:row.incoming.count,outgoing:row.outgoing.count});
    for(const side of ['incoming','outgoing'] as const)for(const p of row[side].examples){
      const key=JSON.stringify([row.year,p.name,p.origin,p.destination,p.date,p.position]);
      const record=records.get(key)??{year:row.year,name:p.name,position:p.position,origin:p.origin,destination:p.destination,date:p.date};
      if(p.withdrawn)record.withdrawn=true;
      // The owning summary identifies its side; school names are never fuzzy matched.
      record[side==='incoming'?'destinationId':'originId']=row.team;
      records.set(key,record);
    }
  }
  // A school identified by any summary is identified on every record naming it.
  const ids=new Map<string,string>();
  for(const r of records.values()){
    if(r.originId)ids.set(r.origin,r.originId);
    if(r.destinationId)ids.set(r.destination,r.destinationId);
  }
  for(const r of records.values()){r.originId??=ids.get(r.origin);r.destinationId??=ids.get(r.destination);}
  const have=new Set(loaded.map(r=>r.team));
  const missing=programs.filter(id=>!have.has(id));
  return {
    cycles:[...new Set(loaded.map(r=>r.year))].sort((a,b)=>b-a),
    records:[...records.values()].sort((a,b)=>b.date.localeCompare(a.date)||a.name.localeCompare(b.name)),
    teams,byYear,
    coverage:{programs:programs.length,loaded:have.size,missing,truncatedTeams:truncatedTeams.size,staleTeams:staleTeams.size,
      complete:!missing.length&&!truncatedTeams.size&&!staleTeams.size},
    oldestObservedAt:loaded.some(r=>!r.historical)?Math.min(...loaded.filter(r=>!r.historical).map(r=>r.observedAt)):null,
  };
}

export type TransferFilters={query:string;position:string;destination:''|'listed'|'undisclosed'};
export function filterTransfers(records:TransferRecord[],f:TransferFilters,conferenceTeams?:Set<string>){
  const fold=(s:string)=>s.normalize('NFKD').replace(/[\u0300-\u036f]/g,'').toLowerCase();
  const terms=fold(f.query).split(/\s+/).filter(Boolean);
  return records.filter(r=>{
    if(f.position&&(r.position||'Unlisted')!==f.position)return false;
    if(f.destination==='listed'&&!r.destination)return false;
    if(f.destination==='undisclosed'&&r.destination)return false;
    if(conferenceTeams&&!conferenceTeams.has(r.originId??'')&&!conferenceTeams.has(r.destinationId??''))return false;
    const text=fold([r.name,r.position,r.origin,r.destination].join(' '));
    return terms.every(t=>text.includes(t));
  });
}
