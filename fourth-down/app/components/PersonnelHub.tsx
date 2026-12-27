'use client';
import Link from 'next/link';
import {useEffect,useState} from 'react';
import {Bell} from 'lucide-react';
import AppFrame from './AppFrame';
import TeamMark from './TeamMark';
import PulseTeamObservations from './PulseTeamObservations';
import NationalPortal from './NationalPortal';
import PulseEventTracker from './PulseEventTracker';
import ProgramGrid from './ProgramGrid';
import {pulseTeams} from '../lib/pulse-teams';
import type {NewsAudience} from '../lib/news-pulse';
import './news-pulse.css';

const audience:NewsAudience={favorites:[]};
export default function PersonnelHub({portal=false}:{portal?:boolean}){
 const [team,setTeam]=useState(''),[national,setNational]=useState(false);
 useEffect(()=>{
   function sync(){
     const params=new URLSearchParams(location.search);
     const id=params.get('team');
     setTeam(id&&pulseTeams.some(t=>t.id===id)?id:'');
     setNational(portal&&(params.has('player')||params.get('view')==='national'));
   }
   sync();
   window.addEventListener('popstate',sync);
   return ()=>window.removeEventListener('popstate',sync);
 },[portal]);
 function select(id:string,all=false,year?:number){
   setTeam(id);setNational(all);
   const url=new URL(location.href);
   if(id)url.searchParams.set('team',id);else url.searchParams.delete('team');
   if(all)url.searchParams.set('view','national');else url.searchParams.delete('view');
   url.searchParams.delete('portalPlayer');url.searchParams.delete('cycle');url.searchParams.delete('player');url.searchParams.delete('athlete');
   if(id&&year)url.searchParams.set('cycle',String(year));
   history.pushState(null,'',url);
   window.scrollTo({top:0,behavior:'instant'});
 }
 const selected=pulseTeams.find(t=>t.id===team);
 const desk=portal?'portal':'recruiting';
 return <AppFrame compact title={portal?'Transfer Portal':'Recruiting'} eyebrow="FOURTH DOWN"
   description={portal?'Track announced departures, destinations and arrivals.':'Explore commitments and confirmed signings.'}>
   <div className={'fdHub'+(selected?' portalProgram':'')}>
    <nav aria-label="Roster news" className="fdHubMenu">
      <Link prefetch={false} href={'/transfers'+(team?'?team='+team:'')} aria-current={portal?'page':undefined}>Transfers</Link>
      <Link prefetch={false} href={'/recruiting'+(team?'?team='+team:'')} aria-current={!portal?'page':undefined}>Recruiting</Link>
      <Link prefetch={false} href="/settings#portal-alerts"><Bell size={15}/> Alerts</Link>
    </nav>
    {selected?<div className="personnelContent">
      <header className="programHero">
        <TeamMark name={selected.name} logo={'https://a.espncdn.com/i/teamlogos/ncaa/500/'+team+'.png'}/>
        <div><p className="eyebrow">{selected.conference}</p><h2>{selected.name}</h2>
         <nav className="programDestinations" aria-label={selected.name+' destinations'}>
          <Link href={'/team/'+team}>Team center ↗</Link>

         </nav>
        </div>
        <button type="button" onClick={()=>select('')}>← All programs</button>
      </header>
      <PulseTeamObservations key={team} hideTeamPicker desk={desk} team={team} setTeam={select} audience={audience}/>
      {!portal&&<PulseEventTracker key={'recruiting'+team} desk="recruiting" team={team} audience={audience}/>}
    </div>:<>
      {portal&&<div className="fdScope" role="group" aria-label="Browse transfers">
        <button type="button" aria-pressed={!national} onClick={()=>select('')}>By team</button>
        <button type="button" aria-pressed={national} onClick={()=>select('',true)}>National search</button>
      </div>}
      {national?<NationalPortal onTeam={(id,year)=>select(id,false,year)}/>:<ProgramGrid onSelect={id=>select(id)}/>}
      {!portal&&<PulseEventTracker desk="recruiting" team="" audience={audience}/>}
    </>}
   </div>
 </AppFrame>;
}
