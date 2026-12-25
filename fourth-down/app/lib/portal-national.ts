/** Union of the bounded per-team transfer summaries. Counts come from the provider
 * summary; individual records are only those the summaries actually supply. */
export type TransferRecord={name:string;position:string;origin:string;destination:string;date:string;originId?:string;destinationId?:string};
type Group={count:number;examples:{name:string;position:string;origin:string;destination:string;date:string}[]};
export type TeamTransfers={team:string;year:number;observedAt:number;inLatest:boolean;stale:boolean;incoming:Group;outgoing:Group};
export type NationalPortal={
  cycles:number[];records:TransferRecord[];teams:{team:string;incoming:number;outgoing:number}[];
  coverage:{programs:number;loaded:number;missing:string[];truncatedTeams:number;staleTeams:number;complete:boolean};
  oldestObservedAt:number|null;
  /** The latest refresh returned nothing; these are the previous records. */
  refreshFailed?:boolean;
};

/** A total outage keeps the previous records, labelled, instead of blanking them. */
export function retainLastGood(previous:NationalPortal|undefined,next:NationalPortal):NationalPortal {
  if(next.coverage.loaded||!previous?.coverage.loaded)return next;
  return {...previous,refreshFailed:true,coverage:{...previous.coverage,complete:false}};
}

/** Descriptive only: a destination is a report, never proof of enrollment. */
export const transferStatus=(r:{destination:string})=>r.destination?'Reported destination':'Departure reported, destination undisclosed';

/** Listed moves by position. Not a rating; lists can be shorter than provider counts. */
export function positionMoves(incoming:{position:string}[],outgoing:{position:string}[]){
  const rows=new Map<string,{position:string;incoming:number;outgoing:number}>();
  for(const [side,list] of [['incoming',incoming],['outgoing',outgoing]] as const)for(const p of list){
    const position=p.position||'Unlisted',row=rows.get(position)??{position,incoming:0,outgoing:0};
    row[side]++;rows.set(position,row);
  }
  return [...rows.values()].sort((a,b)=>(b.incoming+b.outgoing)-(a.incoming+a.outgoing)||a.position.localeCompare(b.position));
}

export function buildNationalPortal(programs:string[],loaded:TeamTransfers[],now=Date.now()):NationalPortal {
  const records=new Map<string,TransferRecord>();
  const teams:NationalPortal['teams']=[];
  let truncatedTeams=0,staleTeams=0;
  for(const row of loaded){
    if(row.stale||!row.inLatest||now-row.observedAt*1000>36*3600000)staleTeams++;
    if(row.incoming.examples.length<row.incoming.count||row.outgoing.examples.length<row.outgoing.count)truncatedTeams++;
    teams.push({team:row.team,incoming:row.incoming.count,outgoing:row.outgoing.count});
    for(const side of ['incoming','outgoing'] as const)for(const p of row[side].examples){
      const key=JSON.stringify([row.year,p.name,p.origin,p.destination,p.date,p.position]);
      const record=records.get(key)??{name:p.name,position:p.position,origin:p.origin,destination:p.destination,date:p.date};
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
    teams,
    coverage:{programs:programs.length,loaded:loaded.length,missing,truncatedTeams,staleTeams,
      complete:!missing.length&&!truncatedTeams&&!staleTeams},
    oldestObservedAt:loaded.length?Math.min(...loaded.map(r=>r.observedAt)):null,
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
