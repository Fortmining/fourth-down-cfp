'use client';
import {useState,type CSSProperties} from 'react';
import Link from 'next/link';
import {Search} from 'lucide-react';
import useFanPreferences from './useFanPreferences';
import TeamMark from './TeamMark';
import {filterPrograms,leagues,teamsByLeague} from '../lib/program-directory';
import '@fontsource/barlow-condensed/latin-700.css';
import './program-grid.css';

export default function ProgramGrid({onSelect}:{onSelect?:(id:string)=>void}){
 const [query,setQuery]=useState(''),[league,setLeague]=useState('');
 const {preferences}=useFanPreferences();
 const saved=preferences.favorites.filter(f=>teamsByLeague.some(t=>t.id===f.id));
 const teams=filterPrograms(query,league);
 return <div className="fdPrograms">
   {saved.length>0&&<nav className="fdSavedTeams" aria-label="Favorites">{saved.map(t=><a key={t.id} href={onSelect?'?team='+t.id:'/team/'+t.id}
     onClick={e=>{if(onSelect&&!e.metaKey&&!e.ctrlKey&&!e.shiftKey&&!e.altKey){e.preventDefault();onSelect(t.id);}}}>
     <TeamMark name={t.name} logo={'https://a.espncdn.com/i/teamlogos/ncaa/500/'+t.id+'.png'}/>{t.name}
   </a>)}</nav>}
   <div className="fdPickerTitle"><h2>Pick your team</h2><span role="status">{teams.length} programs</span></div>
   <div className="fdFind">
    <label><Search size={17} aria-hidden="true"/><input type="search" aria-label={onSelect?'Search programs':'Search teams'} placeholder={'Search '+teamsByLeague.length+' teams'} value={query} onChange={e=>setQuery(e.target.value)}/></label>
    <select aria-label="Conference" value={league} onChange={e=>setLeague(e.target.value)}>
      <option value="">All leagues</option>{leagues.map(l=><option key={l}>{l}</option>)}
    </select>
   </div>
   {!teams.length&&<div className="fanEmpty"><p>No matching programs.</p><button type="button" onClick={()=>{setLeague('');setQuery('');}}>Clear filters</button></div>}
   {leagues.map(title=>{
     const group=teams.filter(t=>t.league===title);
     if(!group.length)return null;
     return <section className="fdLeague" key={title} aria-label={title}>
       <h3>{title}</h3>
       <div className={onSelect?'fdTiles':'fdTiles teamDirectory'}>
         {group.map(t=>{
           const identity=<><TeamMark name={t.name} logo={'https://a.espncdn.com/i/teamlogos/ncaa/500/'+t.id+'.png'}/><span><b>{t.school}</b><small>{t.nickname}</small></span></>;
           const style={'--school':t.accent} as CSSProperties;
           return onSelect?<button type="button" key={t.id} className="fdTile" style={style} aria-label={t.name} onClick={()=>onSelect(t.id)}>{identity}</button>:
             <article key={t.id} style={style}>
               <Link prefetch={false} className="fdTile directoryIdentity" aria-label={t.name} href={'/team/'+t.id}>{identity}</Link>
               <nav aria-label={t.name+' destinations'}>
                <Link prefetch={false} href={'/team/'+t.id}>Team center</Link>
                <Link prefetch={false} href={'/recruiting?team='+t.id}>Recruiting</Link>
                <Link prefetch={false} href={'/transfers?team='+t.id}>Portal</Link>
               </nav>
             </article>;
         })}
       </div>
     </section>;
   })}
 </div>;
}
