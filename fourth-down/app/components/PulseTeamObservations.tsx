'use client';
import {recruitingYear} from '../lib/roster-cycle';
import {useState} from 'react';
import Link from 'next/link';
import PlayerArtwork from './PlayerArtwork';
import PlayerRosterPanel from './PlayerRosterPanel';
import usePlayerRoster from './usePlayerRoster';
import {identifyStatsPlayers} from '../lib/player-identities';
import PortalBoard from './PortalBoard';
import TeamTransferHistory from './TeamTransferHistory';
import PlayerStatsPanel from './PlayerStatsPanel';
import {playerEdition,playerGroup} from '../lib/player-stats-view';
import type {NewsAudience} from '../lib/news-pulse';
import {pulseTeams} from '../lib/pulse-teams';
import PositionMoves from './PositionMoves';
import {transferStatus} from '../lib/portal-national';

import {useTeamObservation,type Data,type Edition} from './useTeamObservation';
export {useTeamObservation};
function Credit({row}:{row:Edition<unknown>}) {
 return <small>{row.year} · <a href={row.source.includes('cfbfastR')?'https://github.com/sportsdataverse/cfbfastR-data/tree/d48ef3c6a28c003e00c79d3fab4b998eb7869638/rosters':'https://collegefootballdata.com/'}>{row.source}</a> · Observed {new Date(row.observedAt*1000).toLocaleDateString()}
  {!row.inLatest&&' · Last known record; absent from latest dataset'}</small>;
}
export default function PulseTeamObservations({desk,team,setTeam,audience,hideTeamPicker=false}:{desk:string;team:string;setTeam:(id:string)=>void;audience:NewsAudience;hideTeamPicker?:boolean}){
 const now=Date.now();
 const followed=audience.following?.items.find(f=>f.kind==='team'&&f.createdAt<=now&&f.expiresAt>now);
 const selected=team||audience.favorites[0]?.id||followed?.id||'';
 const [opponent,setOpponent]=useState('');
 const [transferQuery,setTransferQuery]=useState('');
 const terms=transferQuery.toLowerCase().trim().split(/\s+/).filter(Boolean);
 const primary=useTeamObservation(selected);
 const roster=usePlayerRoster(desk==='team'?selected:'');
 const stats=identifyStatsPlayers(roster?.statistics??playerEdition(selected,primary?.data?.playerStats),roster);
 const comparison=useTeamObservation(desk==='team'&&opponent!==selected?opponent:'');
 const cls=recruitingYear();
 const source=primary?.data;
 const data=source&&{...source,recruits:source.recruits?.year===cls?source.recruits:undefined,
   classRank:source.classRank?.year===cls?source.classRank:undefined};
 const recruiting=desk==='signing'||desk==='recruiting';
 const available=recruiting?data?.recruits:desk==='portal'?data?.transfers:data?.analytics||data?.roster||data?.teamStats||data?.playerStats;
 const panel=<section className="newsEmpty scoutingPanel" aria-label="Team observations">
  <h2>{recruiting?cls+' recruiting class':desk==='portal'?(data?.transfers?.year||'')+' provider summary':'Team scouting'}</h2>
  {!hideTeamPicker&&<label>{recruiting?'Recruiting team':desk==='portal'?'Portal team':'Scouting team'} <select value={selected} onChange={event=>setTeam(event.target.value)}>
    <option value="">Choose a team</option>{pulseTeams.map(t=><option key={t.id} value={t.id}>{t.name}</option>)}
  </select></label>}
  {primary?.stale&&<p role="status">Showing the last verified team records while updates are unavailable. Check each observation date below.</p>}
  {selected&&!available&&<p role="status">{!primary?'Loading team records…':recruiting?'Awaiting '+cls+' recruiting data.':'No sourced edition available for this team and view.'}</p>}
  {recruiting&&data?.recruits&&<><p>{data.recruits.value.reported} reported commitments · {data.recruits.year}.</p><p className="personnelPreviewNote">Player preview · {data.recruits.value.prospects.length} supplied records. This preview is not the full class. Official signings appear in the separate confirmed-signing timeline.</p>
   <div className="prospectGrid">{data.recruits.value.prospects.map(p=><article className="prospectCard" key={p.id}><span className="statusTag">Reported commitment</span><div className="prospectIdentity"><span className="playerAvatar" aria-hidden="true">{p.name.split(' ').slice(0,2).map(n=>n[0]).join('')}</span><div><h3>{p.name}</h3><small>{p.position||'Position unlisted'}</small></div></div><div className="prospectMetrics"><span>{p.stars?`${p.stars} ★`:'Stars unavailable'}</span><span>{p.rank?`No. ${p.rank} recruit`:'Rank unavailable'}</span></div></article>)}</div><Credit row={data.recruits}/></>}
  {recruiting&&selected&&data?.recruits&&!data.classRank?.value.rank&&<p>Class ranking is currently unavailable{data?.recruits?.year?` for ${data.recruits.year}`:''}. Reported commitments remain separate from official signings.</p>}
  {recruiting&&data?.classRank?.value.rank&&<p>Class ranking · No. {data.classRank.value.rank} <Credit row={data.classRank}/></p>}
  {desk==='portal'&&data?.transfers&&now-data.transfers.observedAt*1000>36*3600000&&<p role="status">Transfer data is stale. These are the last sourced records, not a current portal update.</p>}
  {desk==='portal'&&data?.transfers&&<><PositionMoves incoming={data.transfers.value.incoming.examples} outgoing={data.transfers.value.outgoing.examples} totalIn={data.transfers.value.incoming.count} totalOut={data.transfers.value.outgoing.count}/><label>Search supplied team records <input type="search" value={transferQuery} onChange={e=>setTransferQuery(e.target.value)} placeholder="Player, position, or school" /></label>{(['incoming','outgoing'] as const).map(key=>{
   const group=data.transfers!.value[key];const matches=group.examples.filter(p=>{const text=[p.name,p.position,p.origin,p.destination].join(' ').toLowerCase();return terms.every(t=>text.includes(t));});return <div key={key}><h3>{key==='incoming'?'Reported destinations':'Reported departures'} · {group.count}</h3>
    {group.positions&&<p>{positionSummary(group.positions)}</p>}
    <p className="personnelPreviewNote">{group.examples.length===group.count?`${group.examples.length} available records`:`Showing ${group.examples.length} of ${group.count} records supplied by the current feed.`}</p>{terms.length>0&&<p role="status">{matches.length} matches in supplied records</p>}<div className="transferRows">{matches.map((p,i)=><article key={i}><span className="playerAvatar" aria-hidden="true">{p.name.split(' ').slice(0,2).map(n=>n[0]).join('')}</span><div><h4><a className="portalLink" href={'/transfers?player='+encodeURIComponent(p.name)}>{p.name}</a> <small>{p.position||'Position unlisted'}</small></h4><p>{p.origin} <span aria-label="to">→</span> {p.destination||'Destination undisclosed'}</p><small className="statusTag">{transferStatus(p)} · {p.date?p.date.slice(0,10):'Date unavailable'}</small></div></article>)}</div></div>;
  })}<p>Reported transfer records. An indicated destination is not proof of enrollment. Arrivals are not confirmed here. A withdrawal is shown only when a full list carries the provider’s explicit value.</p><Credit row={data.transfers}/><TeamTransferHistory key={selected} team={selected}/></>}
  {desk==='team'&&data?.roster&&<><p>{data.roster.value.listed} players listed on the roster</p>
    <p>{Object.entries(data.roster.value.positions).sort((a,b)=>b[1]-a[1]).map(([p,n])=>p+' '+n).join(' · ')}</p><Credit row={data.roster}/></>}
  {desk==='team'&&selected&&<label>Compare with <select value={opponent===selected?'':opponent} onChange={event=>setOpponent(event.target.value)}>
    <option value="">Choose an opponent</option>{pulseTeams.filter(t=>t.id!==selected).map(t=><option key={t.id} value={t.id}>{t.name}</option>)}
  </select></label>}
  {desk==='team'&&(data?.analytics||data?.teamStats||(opponent&&opponent!==selected))&&
    <div className="newsPulseGrid">
      <StatLine team={selected} data={data}/>
      {opponent&&opponent!==selected&&<StatLine team={opponent} data={comparison?.data}/>}
    </div>}
  {desk==='team'&&selected&&primary&&!data?.playerStats&&<p>Season yardage leaders are currently unavailable. Roster and team statistics remain available where shown.</p>}
  {desk==='team'&&stats&&<details><summary>Season yardage leaders</summary>
    <ul>{['Passing','Rushing','Receiving'].flatMap(group=>playerGroup(stats.players,group).slice(0,3).map(({player,metrics})=>
      <li key={group+':'+player.id}><PlayerArtwork player={player} logo={selected?`https://a.espncdn.com/i/teamlogos/ncaa/500/${selected}.png`:undefined}/>{player.name} · {metrics[0].value.toLocaleString()} {metrics[0].label.toLowerCase()}</li>))}</ul>
    <small>{stats.season} · <a href={stats.source}>Statistics source</a> · {stats.through??'Game cutoff unavailable'}</small></details>}
 </section>;
 if(desk!=='portal'||!hideTeamPicker||!selected)return panel;
 return <>
  <PortalBoard key={selected} team={selected} edition={data?.transfers} stale={primary?.stale} loading={!primary}/>
  <details key={'source-'+selected} className="fdProvider"><summary>{data?.transfers?.year} provider totals &amp; history</summary>{panel}</details>
 </>;
}

const positionSummary=(positions:Record<string,number>)=>Object.entries(positions).sort((a,b)=>b[1]-a[1]).map(([p,n])=>p+' '+n).join(' · ');
const teamMetrics={totalYards:'Total yards',rushingYards:'Rushing yards',netPassingYards:'Net passing yards',turnovers:'Turnovers',interceptions:'Interceptions'};

function StatLine({team,data}:{team:string;data?:Data|null}){
 return <div><h3>{pulseTeams.find(row=>row.id===team)?.name||'Team'}</h3>
  {data?.analytics&&<><dl>{(['offense','defense'] as const).map(side=>{
   const rate=data.analytics!.value[side+'_successRate'];
   return <div key={side}><dt>{side==='offense'?'Offensive success rate':'Opponent success rate'}</dt>
    <dd>{typeof rate==='number'?(100*rate).toFixed(1)+'%':'Unavailable'}</dd></div>;
  })}</dl><Credit row={data.analytics}/></>}
  {data?.teamStats&&<><dl>{Object.entries(teamMetrics).flatMap(([key,label])=>{
    const value=data.teamStats!.value[key];
    return typeof value==='number'?[<div key={key}><dt>{label}</dt><dd>{value.toLocaleString()}</dd></div>]:[];
  })}</dl><Credit row={data.teamStats}/></>}
  {!data?.analytics&&!data?.teamStats&&<p>No comparable statistics available.</p>}
 </div>;
}

export function TeamPlayerLeaders({team,logo}:{team:string;logo?:string}){
 const packet=useTeamObservation(team);
 const roster=usePlayerRoster(team);
 const edition=identifyStatsPlayers(roster?.statistics??playerEdition(team,packet?.data?.playerStats),roster);
 return <><PlayerStatsPanel key={team} edition={edition} logo={logo} loading={!packet}
  stale={edition?.through?false:packet?.stale} refreshAt={edition?.through?undefined:packet?.refreshAt}/><PlayerRosterPanel key={team+':roster'} roster={roster} logo={logo}/></>;
}
