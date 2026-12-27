'use client';
import {useEffect,useMemo,useState} from 'react';
import useFanPreferences from './useFanPreferences';
import usePortalUpdates from './usePortalUpdates';
import {reviews} from '../lib/portal-reports';
import {portalYear} from '../lib/roster-cycle';
import {keyOf} from '../lib/portal-board';
import PositionMoves from './PositionMoves';
import {filterTransfers,transferStatus,type NationalPortal as Data,type TransferFilters,type TransferRecord} from '../lib/portal-national';
import {pulseTeams,pulseConferences} from '../lib/pulse-teams';

const PAGE=50;
const names=new Map(pulseTeams.map(t=>[t.id,t.name]));
const day=(value:string)=>value?value.slice(0,10):'Date unavailable';

export default function NationalPortal({onTeam}:{onTeam:(id:string,year:number)=>void}){
  const updates=usePortalUpdates();
  const [data,setData]=useState<Data|null>(null),[state,setState]=useState<'loading'|'ready'|'error'>('loading'),[attempt,setAttempt]=useState(0);
  const [filters,setFilters]=useState<TransferFilters>({query:'',position:'',destination:''});
  const {preferences,ready}=useFanPreferences();
  const [conference,setConference]=useState(''),[cycle,setCycle]=useState(0),[limit,setLimit]=useState(PAGE),[player,setPlayer]=useState('');
  useEffect(()=>{setPlayer(new URLSearchParams(location.search).get('player')??'');},[]);
  useEffect(()=>{
    const controller=new AbortController();setState('loading');
    fetch('/api/transfers',{signal:AbortSignal.any([controller.signal,AbortSignal.timeout(28000)])})
      .then(async r=>{const body=await r.json();if(!r.ok||!body.available)throw Error();return body as Data;})
      .then(body=>{if(!controller.signal.aborted){setData(body);setState('ready');}})
      .catch(()=>{if(!controller.signal.aborted)setState('error');});
    return ()=>controller.abort();
  },[attempt]);
  const positions=useMemo(()=>[...new Set([...(data?.records??[]),...updates.moves,...reviews.flatMap(r=>r.reports)].map(r=>r.position||'Unlisted'))].sort(),[data,updates.moves]);
  const year=cycle||portalYear();
  const years=[...new Set([portalYear(),...(data?.cycles??[]),...reviews.map(r=>r.year),...updates.moves.filter(r=>r.kind!=='disputed').map(r=>r.year)])].sort((a,b)=>b-a);
  const matches=useMemo(()=>filterTransfers((data?.records??[]).filter(r=>r.year===year),filters,
    conference?new Set(pulseTeams.filter(t=>t.conference===conference).map(t=>t.id)):undefined),[data,filters,conference,year]);
  function set(next:Partial<TransferFilters>){setFilters(f=>({...f,...next}));setLimit(PAGE);}
  function open(name:string){
    setPlayer(name);const url=new URL(location.href);
    if(name)url.searchParams.set('player',name);else url.searchParams.delete('player');
    history.replaceState(history.state,'',url);
    if(name)scrollTo(0,0);
  }
  const identity=(team:string,year:number,name:string)=>[team,year,keyOf(name)].join(':');
  const providerNames=new Set((data?.records??[]).map(r=>identity(r.originId||'',r.year,r.name)));
  const latest=new Map(updates.moves.map(r=>[identity(r.team,r.year,r.name),r]));
  const baseline=reviews.flatMap(group=>group.reports.filter(r=>{
    const move=latest.get(identity(group.team,group.year,r.name));
    return !move||(move.kind==='disputed'&&new Date(move.at).toISOString().slice(0,10)<group.asOf);
  }).map(r=>({...r,team:group.team,year:group.year,kind:'intent' as const})));
  const reports=[...updates.moves,...baseline].filter(r=>{
    if(r.kind==='disputed'||r.year!==year||filters.destination==='listed')return false;
    if(conference&&!pulseTeams.some(t=>t.id===r.team&&t.conference===conference))return false;
    if(filters.position&&(r.position||'Unlisted')!==filters.position)return false;
    if(providerNames.has(identity(r.team,r.year,r.name)))return false;
    return filters.query.toLowerCase().trim().split(/\s+/).every(term=>[r.name,r.position,names.get(r.team)].join(' ').toLowerCase().includes(term));
  });
  const announced=<><p className="personnelPreviewNote">{updates.label} · <a href="/settings#portal-alerts">Portal alerts →</a></p>
    {reports.length>0&&<details className="fdMatches" open={!!filters.query.trim()}>
    <summary>{reports.every(r=>r.kind==='intent')?'Reported plans':'Portal reports'} · {reports.length}</summary>
    {reports.map(r=><button type="button" key={[r.team,r.year,r.name,'playerId' in r?r.playerId:''].join(':')} onClick={()=>onTeam(r.team,r.year)}>
      <b>{r.name} · {r.position}</b> <span>{r.kind==='intent'?'Announced':r.kind==='withdrawn'?'Withdrawn':'Reported entry'} · {r.year} · {names.get(r.team)} →</span>
    </button>)}
  </details>}</>;
  if(state==='loading')return <section className="newsEmpty scoutingPanel" aria-label="National transfer records"><p role="status">Loading national transfer records…</p>{announced}</section>;
  if(state==='error'||!data)return <section className="newsEmpty scoutingPanel" aria-label="National transfer records"><p role="status">National transfer records are unavailable right now. Choose a program to try its team records.</p><button type="button" className="portalAction" onClick={()=>setAttempt(a=>a+1)}>Try again</button><label>Search announcements<input type="search" value={filters.query} onChange={e=>set({query:e.target.value})}/></label>{announced}</section>;
  const c=data.coverage,coverage=data.byYear?.[year];
  const yearTeams=data.teams.filter(t=>t.year===year).length;
  const yearRows=data.records.filter(t=>t.year===year).length;
  const school=(r:TransferRecord,side:'origin'|'destination')=>{
    const id=r[side==='origin'?'originId':'destinationId'],label=r[side];
    if(!label)return <span>Destination undisclosed</span>;
    return id&&names.has(id)?<button type="button" className="portalLink" onClick={()=>onTeam(id,r.year)}>{label}</button>:<span>{label}</span>;
  };
  const row=(r:TransferRecord,i:number)=><article key={i}><div>
    <h4><button type="button" className="portalLink" onClick={()=>open(r.name)}>{r.name}</button> <small>{r.position||'Position unlisted'}</small></h4>
    <p>{school(r,'origin')} <span aria-label="to">→</span> {school(r,'destination')}</p>
    <small className="statusTag">{transferStatus(r)} · {r.year} cycle · {day(r.date)}</small></div></article>;
  const timeline=player?data.records.filter(r=>r.name===player).sort((a,b)=>a.date.localeCompare(b.date)):[];
  const followed=ready?preferences.favorites.filter(t=>names.has(t.id)):[];
  const turnover=data.teams.filter(t=>t.year===year).sort((a,b)=>(b.incoming+b.outgoing)-(a.incoming+a.outgoing)).slice(0,10);
  return <section className="newsEmpty scoutingPanel" aria-label="National transfer records">
    <h2>National transfer records · {year}</h2>
    <p className="personnelPreviewNote">{yearTeams?
      <>{yearTeams} of {c.programs} programs with {year} provider records · {yearRows.toLocaleString()} distinct moves.
        {!!coverage?.partial&&' '+coverage.partial+' programs have partial lists.'}
        {!!coverage?.lastKnown&&year===portalYear()&&' '+coverage.lastKnown+' programs have older records.'}
      </>:'Awaiting '+year+' provider data. Reported announcements appear separately.'}</p>
    {data.refreshFailed&&<p role="status">The latest refresh failed. These are previously retrieved records, not a current update.</p>}
    <details><summary>Sources and status definitions</summary><p className="personnelPreviewNote">Status shows what the provider reported. Enrollment is not tracked. A withdrawal is shown only where a full list carries the provider’s explicit value; no label does not mean a player is still in the portal. Player and class grades are not offered because no evaluation has passed independent validation.</p></details>
    {followed.length>0&&!player&&<div role="region" aria-label="Your teams in the portal"><h3>Your teams</h3>{followed.map(f=>{
      const counts=data.teams.find(t=>t.team===f.id&&t.year===year),mine=data.records.filter(r=>r.year===year&&(r.originId===f.id||r.destinationId===f.id)),incoming=mine.filter(r=>r.destinationId===f.id),outgoing=mine.filter(r=>r.originId===f.id);
      const latest=mine.slice(0,3);
      return <details key={f.id}><summary>{names.get(f.id)}{counts?` · ${counts.incoming} in · ${counts.outgoing} out`:' · counts unavailable'}</summary>
        {counts&&<PositionMoves incoming={incoming} outgoing={outgoing} totalIn={counts.incoming} totalOut={counts.outgoing}/>}
        <div className="transferRows">{latest.map(row)}</div>
        <button type="button" className="portalAction" onClick={()=>onTeam(f.id,year)}>Open {names.get(f.id)} records</button></details>;
    })}</div>}
    <p className="personnelPreviewNote">Provider · <a href="https://collegefootballdata.com/">CollegeFootballData API</a>.</p>
    {player&&<div className="portalPlayer" aria-label={'Records for '+player} role="region"><h3>{player}</h3>
      <p className="personnelPreviewNote">{timeline.length} supplied record{timeline.length===1?'':'s'} with this name, oldest first. A shared name does not prove the same person, and other moves may be missing.</p>
      <div className="transferRows">{timeline.map(row)}</div><button type="button" className="portalAction" onClick={()=>open('')}>Close player</button></div>}
    <div className="portalFilters">
      <label>Search<input type="search" value={filters.query} onChange={e=>set({query:e.target.value})} placeholder="Player, position, or school"/></label>
      {years.length>1&&<label>Cycle<select value={year} onChange={e=>{setCycle(Number(e.target.value));setLimit(PAGE);}}>{years.map(y=><option key={y}>{y}</option>)}</select></label>}
      <label>Position<select value={filters.position} onChange={e=>set({position:e.target.value})}><option value="">All positions</option>{positions.map(p=><option key={p}>{p}</option>)}</select></label>
      <label>Conference<select value={conference} onChange={e=>{setConference(e.target.value);setLimit(PAGE);}}><option value="">All conferences</option>{pulseConferences.map(p=><option key={p}>{p}</option>)}</select></label>
      <label>Destination<select value={filters.destination} onChange={e=>set({destination:e.target.value as TransferFilters['destination']})}><option value="">Any</option><option value="listed">Destination listed</option><option value="undisclosed">Undisclosed</option></select></label>
    </div>
    {announced}
    {yearTeams>0&&<p role="status">{matches.length.toLocaleString()} matching provider records</p>}
    <div className="transferRows">{matches.slice(0,limit).map(row)}</div>
    {matches.length>limit&&<button type="button" className="portalAction" onClick={()=>setLimit(l=>l+PAGE)}>Show more</button>}
    {turnover.length>0&&<details><summary>Most reported movement by program</summary>
      <p className="personnelPreviewNote">Provider counts, including records not individually listed. Only loaded programs are ranked.</p>
      <ul>{turnover.map(t=><li key={t.team}><button type="button" className="portalLink" onClick={()=>onTeam(t.team,year)}>{names.get(t.team)}</button> · {t.incoming} in · {t.outgoing} out</li>)}</ul></details>}
  </section>;
}
