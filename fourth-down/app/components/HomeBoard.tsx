'use client';
import {useEffect,useState,type CSSProperties} from 'react';
import Link from 'next/link';
import {ArrowRight,ChevronRight,RefreshCw,Trophy,Star,Plus,Medal,Newspaper,ArrowRightLeft,GraduationCap} from 'lucide-react';
import {teamsByLeague} from '../lib/program-directory';
import {homeSlate} from '../lib/home-slate';
import type {Feed,Game} from '../lib/tracker-types';
import type {TeamDetail} from '../lib/team-detail';
import {displayRecord} from '../lib/playoff/record-view';
import {watchClock} from '../lib/watchlist';
import {portalYear,recruitingYear} from '../lib/roster-cycle';
import {buildBoard} from '../lib/portal-board';
import {NEWS_PILOT_UI} from '../lib/news-pulse';
import useFanPreferences from './useFanPreferences';
import {useTeamObservation} from './useTeamObservation';
import usePortalUpdates from './usePortalUpdates';
import PrivateOdds from './PrivateOdds';
import {NewsPulsePanel} from './NewsPulse';
import TeamMark from './TeamMark';
import ScoreTicker from './ScoreTicker';
import GameCard from './CompactGameCard';

const school=(id:string)=>teamsByLeague.find(t=>t.id===id);
const art=(id:string)=>'https://a.espncdn.com/i/teamlogos/ncaa/500/'+id+'.png';

function useSchedule(id:string,updatedAt?:string){
 const [schedule,setSchedule]=useState<{team:string;games:Game[]}>();
 useEffect(()=>{
   if(!id)return;
   const controller=new AbortController();
   fetch('/api/teams/'+id,{signal:AbortSignal.any([controller.signal,AbortSignal.timeout(15000)])})
    .then(r=>r.ok?r.json():null).then((result:TeamDetail|null)=>{
      if(controller.signal.aborted||result?.id!==id||!result.scheduleAvailable||!Array.isArray(result.games))return;
      const games=result.games.map(g=>({...g,teams:g.teams.map(t=>({...t,homeAway:t.homeAway??'',record:''}))}));
      setSchedule({team:id,games});
    }).catch(()=>{});
   return()=>controller.abort();
 },[id,updatedAt]);
 return schedule?.team===id?schedule.games:[];
}

function Matchup({game,feed,odds,team}:{game:Game;feed:Feed|null;odds:boolean;team:string}){
 const live=game.status==='in',post=game.status==='post';
 const poll=feed?.polls.find(p=>p.id===feed.defaultRankingSource);
 const date=new Date(game.date);
 const when=date.toLocaleDateString(undefined,{weekday:'short',month:'short',day:'numeric',...(game.kickoffTbd?{timeZone:'UTC'}:{})});
 const clock=live?watchClock(game)||game.detail:post?game.detail||'Final':game.kickoffTbd?'Time TBD':
   date.toLocaleTimeString(undefined,{hour:'numeric',minute:'2-digit'});
 const style={'--side-a':school(game.teams[0].id)?.accent??'#508fd9','--side-b':school(game.teams[1].id)?.accent??'#7083ab'} as CSSProperties;
 return <article className="fdMatch" style={style} aria-label={game.name}>
   <div className="fdMatchTop"><b className={live?'fdLive':''}>{live?'● Live':post?'Final':team?'Next game':'Featured game'}</b>
    <span>{when}{game.broadcast?' · '+game.broadcast:''}</span></div>
   <div className="fdVersus">
     {game.teams.map((t,i)=>{
       const rank=poll?.teams.find(row=>row.teamId===t.id)?.rank;
       const record=displayRecord(t.id,feed?.currentRecords);
       return <Link key={t.id} href={'/team/'+t.id} prefetch={false} className={'fdSide fdSide'+i}>
        <TeamMark name={t.name} logo={t.logo||art(t.id)}/>
        <strong>{rank&&<em>#{rank} </em>}{school(t.id)?.school||t.name}</strong>
        <small>{[school(t.id)?.nickname,record].filter(Boolean).join(' · ')}</small>
       </Link>;
     })}
     <div className="fdMiddle">{live||post?<><b>{game.teams[0].score??'—'} – {game.teams[1].score??'—'}</b><small>{clock}</small></>:
        <><i>VS</i><b>{clock}</b>{!game.kickoffTbd&&<small>Local time</small>}</>}</div>
   </div>
   {odds&&!post&&<PrivateOdds key={game.id+game.date} game={game} compact/>}
   <div className="fdMatchBar">
    <Link href={'/game/'+game.id} prefetch={false}>Game Center <ArrowRight size={16}/></Link>
    {odds&&!post&&<a href={'/game/'+game.id+'#private-game-odds'}>Odds <ChevronRight size={15}/></a>}
    <Link href="/games" prefetch={false}>Schedule <ChevronRight size={15}/></Link>
   </div>
 </article>;
}

function Movement({id}:{id:string}){
 const observation=useTeamObservation(id),reports=usePortalUpdates();
 const cls=recruitingYear(),transfers=observation?.data?.transfers;
 const recruits=observation?.data?.recruits?.year===cls?observation.data.recruits:undefined;
 const year=portalYear();
 const board=year?buildBoard(id,year,transfers,null,[],reports.moves):null;
 const featured=board?.rows.filter(t=>t.lane!=='Withdrawn').sort((a,b)=>b.date.localeCompare(a.date)).slice(0,3)??[];
 return <section className="fdRosterBox" aria-label="Roster updates">
   <div>
    <Link className="fdSubhead" href={'/transfers?team='+id}><ArrowRightLeft size={18}/><h2>{year||''} Portal</h2><ChevronRight size={18}/></Link>
    {featured.map((row,i)=><Link key={i} className="fdMove" prefetch={false}
       href={'/transfers?team='+id+'&cycle='+year+'&portalPlayer='+encodeURIComponent(row.name)}>
       <span>{row.position||'—'}</span><b>{row.name}</b><small>{row.status}</small>
    </Link>)}
    {!featured.length&&<p>{!observation||reports.pending?'Loading transfers…':board?.provider?'View team records.':'Awaiting '+year+' data.'}</p>}
    {board?.review&&<small>Reports reviewed {board.review.asOf}</small>}
    {transfers?.year===year&&transfers&&<small>{observation?.stale||!transfers.inLatest?'Last known data':'CFBD'} · {new Date(transfers.observedAt*1000).toLocaleDateString()}</small>}
   </div>
   <div>
    <Link className="fdSubhead" href={'/recruiting?team='+id}><GraduationCap size={19}/><h2>{cls} Recruiting</h2><ChevronRight size={18}/></Link>
    {recruits?<><p><strong>{recruits.value.reported}</strong> reported commitments</p>
     {recruits.value.prospects.slice(0,2).map(p=><div key={p.id} className="fdMove">
       <span>{p.position||'—'}</span><b>{p.name}</b>{!!p.stars&&<small>{p.stars} ★</small>}
     </div>)}
     <small>{observation?.stale||!recruits.inLatest?'Last known data':'CFBD'} · {new Date(recruits.observedAt*1000).toLocaleDateString()}</small></>:
     <p>{observation?'Awaiting '+cls+' commitments.':'Loading commitments…'}</p>}
   </div>
 </section>;
}

export default function HomeBoard({feed,error,busy,refresh,privateOdds}:{feed:Feed|null;error:string;busy:boolean;refresh:()=>void;privateOdds:boolean}){
 const {preferences,ready}=useFanPreferences();
 const [picked,setPicked]=useState('');
 const favorites=preferences.favorites;
 const team=favorites.find(t=>t.id===picked)??favorites[0],id=team?.id??'';
 const poll=feed?.polls.find(p=>p.id===feed.defaultRankingSource&&p.teams.length);
 const ranking=poll?.teams.find(t=>t.teamId===id);
 const record=displayRecord(id,feed?.currentRecords);
 const games=feed?.games??[];
 const covered=games.some(g=>(g.status==='in'||g.status==='pre')&&g.teams.some(t=>t.id===id));
 const schedule=useSchedule(covered?'':id);
 const {game,watched,around}=homeSlate(games,preferences,id,poll?.teams.map(t=>t.teamId)??[],Date.now(),schedule);
 const stamp=feed?.updatedAt&&new Date(feed.updatedAt);
 return <div className="fdHome">
  <div className="fdTopline">
   <div><small>{team?'My teams':'College football'}</small>
    <h2>{team?school(id)?.school||team.name:'Game day'}{ranking&&<span>#{ranking.rank} {poll?.id.toUpperCase()}</span>}</h2>
    {team&&<Link prefetch={false} href={'/team/'+id}>{[school(id)?.nickname,school(id)?.league,record].filter(Boolean).join(' · ')} <ChevronRight size={14}/></Link>}
   </div>
   <button onClick={refresh} disabled={busy} aria-label="Refresh scores"><RefreshCw size={16}/>{busy?'Updating':stamp?'Scores '+stamp.toLocaleTimeString(undefined,{hour:'numeric',minute:'2-digit'}):'Refresh'}</button>
  </div>
  {ready&&<div className="fdFavorites" aria-label="My teams">
    {favorites.map(t=><button key={t.id} aria-pressed={id===t.id} onClick={()=>setPicked(t.id)}>
      <TeamMark logo={art(t.id)} name={t.name}/>{school(t.id)?.school||t.name}
    </button>)}
    <Link href="/settings#favorite-teams"><Plus size={17}/>{favorites.length?'Manage':'Add a favorite team'}</Link>
  </div>}
  {error&&<p role="status" className="teamWarning">{error}</p>}
  <div className="fdLead">
    <div>
     {game?<Matchup game={game} feed={feed} odds={privateOdds} team={id}/>:
      <div className="fdNoGame"><h2>{busy?'Loading games…':team?'Team schedule':'Scoreboard'}</h2>
       <Link href={team?'/team/'+id+'#schedule':'/games'}>{team?'View schedule and results':'Browse all games'} →</Link></div>}
     <nav className="fdQuick" aria-label="Quick links">
      <Link href="/playoffs"><Trophy/>Playoffs</Link><Link href="/rankings"><Medal/>Rankings</Link>
      <Link href={id?'/recruiting?team='+id:'/recruiting'}><GraduationCap/>Recruiting</Link>
      <Link href="/pulse"><Newspaper/>Pulse</Link>
     </nav>
    </div>
    {team?<Movement key={id} id={id}/>:<div className="fdWelcome">
       <Star/><h2>Follow your team</h2><p>Bring your scores, transfer reports and recruiting class together here.</p>
       <Link href="/teams">Explore all {teamsByLeague.length} teams <ArrowRight size={17}/></Link>
    </div>}
  </div>
  {!!watched.length&&feed&&<section className="homeSection">
    <div className="sectionHeading"><h2>Following</h2><Link href="/following">Watchlist <ChevronRight size={15}/></Link></div>
    <div className="featuredGames">{watched.slice(0,3).map(g=><GameCard key={g.id} feed={feed} game={g} privateOdds={privateOdds}/>)}</div>
  </section>}
  {!!games.length&&<ScoreTicker feed={feed} busy={busy}/>}
  <div className="fdHomeColumns">
    {NEWS_PILOT_UI&&<NewsPulsePanel teamId={id||undefined}/>}
    {feed&&!!around.length&&<section className="homeSection">
     <div className="sectionHeading"><h2>Around the FBS</h2><Link href="/games">All games <ArrowRight size={16}/></Link></div>
     <div className="featuredGames">{around.map(g=><GameCard key={g.id} feed={feed} game={g} privateOdds={privateOdds}/>)}</div>
    </section>}
  </div>
 </div>;
}
