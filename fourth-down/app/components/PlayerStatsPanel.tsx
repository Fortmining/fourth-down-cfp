'use client';

import {useState} from 'react';
import AccessibleDialog from './AccessibleDialog';
import {playerArtwork,playerGroup,type PlayerStatEdition,type StatsPlayer} from '../lib/player-stats-view';
import styles from './PlayerStatsPanel.module.css';

const groupNames=['Passing','Rushing','Receiving','Defense'];
function date(value:string) {
 return new Date(value).toLocaleString('en-US',{month:'short',day:'numeric',hour:'numeric',minute:'2-digit',timeZoneName:'short'});
}

function Artwork({player,logo}:{player:StatsPlayer;logo?:string}) {
 const [failed,setFailed]=useState<string[]>([]);
 const source=playerArtwork(player,logo).find(url=>!failed.includes(url));
 return <span className={styles.art} aria-hidden="true">{source?
  <img src={source} alt="" width={48} height={48} loading="lazy" onError={()=>setFailed(previous=>[...previous,source])}/>:
  player.name.split(/\s+/).slice(0,2).map(part=>part[0]).join('')}</span>;
}

export default function PlayerStatsPanel({edition,logo,refreshAt,stale,loading}:{
 edition:PlayerStatEdition|null;logo?:string;refreshAt?:string;stale?:boolean;loading:boolean;
}) {
 const [group,setGroup]=useState('');
 const [selected,setSelected]=useState<string|null>(null);
 const [expanded,setExpanded]=useState(false);
 const players=edition?.players??[];
 const groups=groupNames.filter(name=>players.some(player=>player.groups[name]?.length));
 const active=groups.includes(group)?group:groups[0];
 const ranked=active?playerGroup(players,active):[];
 const profile=players.find(player=>player.id===selected);
 return <section id="players" className={styles.panel} aria-labelledby="players-title">
  <h2 id="players-title">Player statistics</h2>
  {edition&&<>
   <p className={styles.source}>{edition.season} season · <a href={edition.source}>{edition.through?'Tennessee Athletics':'CollegeFootballData'}</a></p>
   <p className={styles.source}>Through {edition.through??'game cutoff unavailable'} · Last successful source capture {date(edition.capturedAt)}{refreshAt&&` · Mirror verified ${date(refreshAt)}`}</p>
  </>}
  {stale&&<p role="status">Showing saved statistics while the mirror is unavailable.</p>}
  <div className={styles.groups} role="group" aria-label="Stat category">
   {groups.map(name=><button key={name} type="button" aria-pressed={active===name} onClick={()=>{setGroup(name);setExpanded(false);}}>{name}</button>)}
  </div>
  <div className={styles.cards}>{(expanded?ranked:ranked.slice(0,8)).map(({player,metrics})=><button type="button" className={styles.card} key={player.id} onClick={()=>setSelected(player.id)}>
   <Artwork player={player} logo={logo}/>
   <span className={styles.identity}><b>{player.name}</b>{(player.position||player.jersey)&&<small>{player.jersey&&`#${player.jersey} `}{player.position}</small>}</span>
   <span className={styles.primary}><strong>{metrics[0].value.toLocaleString('en-US')}</strong><small>{metrics[0].label}</small>{metrics[1]&&<small>{metrics[1].value.toLocaleString('en-US')} {metrics[1].label}</small>}</span>
  </button>)}</div>
  {ranked.length>8&&<button type="button" onClick={()=>setExpanded(!expanded)} aria-expanded={expanded}>{expanded?'Show leaders':`All ${ranked.length} players`}</button>}
  {!ranked.length&&<p role="status">{loading?'Loading player statistics…':'Player statistics unavailable.'}</p>}
  {profile&&<AccessibleDialog label={profile.name+' player statistics'} className={styles.dialog} onClose={()=>setSelected(null)}>
   <div className={styles.profileTop}>
    <Artwork player={profile} logo={logo}/>
    <div><h2>{profile.name}</h2>{(profile.position||profile.jersey)&&<p>{profile.jersey&&`#${profile.jersey} `}{profile.position}</p>}</div>
    <button type="button" onClick={()=>setSelected(null)} aria-label="Close player profile">×</button>
   </div>
   {Object.entries(profile.groups).sort(([a],[b])=>Number(b===active)-Number(a===active)).map(([name,metrics])=><section className={styles.statGroup} key={name}>
    <h3>{name}</h3>
    <dl>{metrics?.map(metric=><div key={metric.label}><dt>{metric.label}</dt><dd>{metric.value.toLocaleString('en-US')}</dd></div>)}</dl>
   </section>)}
   <p className={styles.source}>{edition?.season} season{edition?.through&&` · Through ${edition.through}`}</p>
   {profile.profileUrl&&<a href={profile.profileUrl} target="_blank" rel="noreferrer">Official player bio ↗</a>}
  </AccessibleDialog>}
 </section>;
}
