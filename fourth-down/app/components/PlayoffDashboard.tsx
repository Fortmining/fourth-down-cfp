'use client';
import {useEffect,useState} from 'react';
import Link from 'next/link';
import AppFrame from './AppFrame';
import PlayoffNavigation from './PlayoffNavigation';
import PlayoffRace from './PlayoffRace';
import ConnectedBracket from './ConnectedBracket';
import AccessibleDialog from './AccessibleDialog';
import {useLiveFeed} from './useTrackerData';
import {conferenceLabel,referenceField,CFP_2026_PROTOCOL} from '../lib/playoff-outlook';
import {pulseTeams} from '../lib/pulse-teams';
import officialManifest from '../data/official-playoff-2026.json';
import {verifiedOfficialField,officialResults,mergeOfficialGames,type OfficialField} from '../lib/official-playoff';
import type {Game} from '../lib/tracker-types';
import type {BracketPicks} from '../lib/bracket-predictor';
import {displayRecord} from '../lib/playoff/record-view';
const officialField=officialManifest as OfficialField;
export default function PlayoffDashboard(){
 const {data,busy,error}=useLiveFeed();const hasOfficial=verifiedOfficialField(officialField);const [showInfo,setShowInfo]=useState(false);const [selectedMode,setMode]=useState<'projected'|'official'|'whatif'|null>(null),[picks,setPicks]=useState<BracketPicks>({});
 const poll=data?.polls.find(p=>p.id==='cfp'&&p.teams.length===25)??data?.polls.find(p=>p.id===data.defaultRankingSource&&p.teams.length===25);
 const conferences=Object.fromEntries(pulseTeams.map(t=>[t.id,conferenceLabel(t.conference)]));
 const champions=Object.fromEntries(['ACC','Big Ten','Big 12','SEC'].map(c=>[c,[...(poll?.teams||[])].sort((a,b)=>a.rank-b.rank).find(t=>conferences[t.teamId]===c)?.teamId||'']));
 const field=referenceField(poll,conferences,{champions,eligibilityAssumed:true,reserveUnknownRepresentative:true});
 const mode=selectedMode??(hasOfficial?'official':'projected');
 const [archivedGames,setArchivedGames]=useState<Record<string,Game>>({});
 // Reuse the existing feed cadence, with one cached, postseason-scoped source.
 useEffect(()=>{
  if(!hasOfficial)return;const control=new AbortController();
  void (async()=>{try{
   const r=await fetch('/api/playoffs/results',{signal:AbortSignal.any([control.signal,AbortSignal.timeout(8000)])});
   if(!r.ok)return;const {games}=await r.json();
   if(!control.signal.aborted&&Array.isArray(games))setArchivedGames(old=>({...old,...Object.fromEntries(games.filter((g:Game)=>g.completed===true&&g.status==='post').map((g:Game)=>[g.id,g]))}));
  }catch{ /* Keep existing verified finals on temporary failure. */ }})();
  return()=>control.abort();
 },[hasOfficial,data?.updatedAt]);
 const officialGames=mergeOfficialGames(officialField,Object.values(archivedGames),data?.games||[]);
 const {picks:officialPicks,finals}=officialResults(officialField,officialGames);
 const teams=field.teams.map(t=>({...t,logo:poll?.teams.find(p=>p.teamId===t.id)?.logo,record:displayRecord(t.id,data?.currentRecords)||poll?.teams.find(p=>p.teamId===t.id)?.record}));
 return <AppFrame compact title="Playoff bracket" eyebrow="COLLEGE FOOTBALL PLAYOFF"><PlayoffNavigation/><details className="fdRace"><summary>Team outlook &amp; projections</summary><PlayoffRace feed={data} field={field} anchor={poll?.name} official={hasOfficial?officialField:undefined}/></details><div className="playoffContent"><div className="playoffMain"><div className="playoffMode" role="group" aria-label="Bracket view">{(['official','projected','whatif'] as const).map(m=><button key={m} aria-pressed={m===mode} onClick={()=>setMode(m)}>{m==='whatif'?'What-If Simulator':m==='official'?'Official':'Projected'}</button>)}{mode==='whatif'&&<button onClick={()=>setPicks({})}>Reset picks</button>}</div>{error&&<p role="status">{error}</p>}{mode==='official'?<>{hasOfficial?<><p className="playoffIntro"><b>{Object.keys(finals).length} of 11 games final</b> · Winners advance automatically after verified final scores.</p><ConnectedBracket teams={officialField.teams} picks={officialPicks} finals={finals}/><a href={officialField.sourceUrl!} target="_blank" rel="noopener noreferrer">Official CFP field ↗</a></>:<><p className="playoffIntro">The official 2026 field is scheduled for Selection Day, December 6. Published weekly rankings are not a seeded bracket. No official qualifiers or playoff winners are assumed.</p><ConnectedBracket teams={[]}/><a href="https://collegefootballplayoff.com/news/2026/11/2/cfp-sc-101" target="_blank" rel="noopener noreferrer">CFP selection timetable ↗</a></>}</>:<><p className="playoffIntro">{mode==='whatif'?'Tap a matchup to pick a winner. Reset clears your simulation.':'Poll-based illustration · conditional seeds, not the official field.'}</p><button className="bracketInfoButton" onClick={()=>setShowInfo(true)} aria-label="About projected seeds">ⓘ About these seeds</button>{showInfo&&<AccessibleDialog label="About projected seeds" onClose={()=>setShowInfo(false)}><button onClick={()=>setShowInfo(false)} aria-label="Close projection information">×</button><h2>Projected, not official</h2><p>Poll-based seeds assume the highest-ranked Power Four teams win their conferences, plus a required six-conference representative. Eligibility is assumed; this is not a committee forecast.</p><p>{field.reason}</p></AccessibleDialog>}<p className="snapshotLabel">{poll?`${poll.name} · ${poll.date?.slice(0,10)||'Date unavailable'}`:busy?'Loading published poll…':'A complete published poll is unavailable.'} · <a href={CFP_2026_PROTOCOL} target="_blank" rel="noopener noreferrer">Selection rules ↗</a></p>{field.status==='withheld'&&<p role="status">{field.reason}</p>}<ConnectedBracket key={mode} teams={teams} provisional picks={mode==='whatif'?picks:{}} onPick={mode==='whatif'?setPicks:undefined}/><Link className="routeLink" href="/scenarios">Change conference champions & regular-season outcomes →</Link></>}</div>
 <section className="playoffTop12"><div className="sectionHeading"><h2>{poll?.id==='cfp'?'Official Top 12':'Published poll · Top 12'}</h2><Link href="/rankings">Full Top 25 →</Link></div><p className="snapshotLabel">{poll?.name||'Published poll unavailable'}{poll?.date?' · '+poll.date.slice(0,10):''} · Poll positions, separate from bracket seeds.</p><ol>{poll?.teams.slice(0,12).map(t=><li key={t.teamId}><b>#{t.rank}</b><Link href={'/team/'+t.teamId}>{t.name}</Link></li>)}</ol></section></div></AppFrame>;
}
