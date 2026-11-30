'use client';
import {useState} from 'react';
import Artwork from './PlayerArtwork';
import AccessibleDialog from './AccessibleDialog';
import type {PlayerRoster,RosterPlayer} from '../lib/player-identities';
import styles from './PlayerStatsPanel.module.css';
export default function PlayerRosterPanel({roster,logo}:{roster:PlayerRoster|null;logo?:string}){
 const [expanded,setExpanded]=useState(false),[selected,setSelected]=useState<RosterPlayer|null>(null);
 if(!roster)return null;
 return <details className={styles.panel} onToggle={event=>{if(!event.currentTarget.open)setSelected(null);}}>
  <summary>{roster.season} player roster · {roster.players.length} players</summary>
  <p className={styles.source}><a href={roster.source}>ESPN roster</a> · Captured {new Date(roster.capturedAt).toLocaleDateString('en-US')}</p>
  <div className={styles.cards}>{(expanded?roster.players:roster.players.slice(0,12)).map(player=><button type="button" className={styles.card} key={player.espnId} onClick={()=>setSelected(player)}>
   <Artwork player={player} logo={logo}/><span className={styles.identity}><b>{player.name}</b><small>{player.jersey&&`#${player.jersey} `}{player.position}</small></span><span aria-hidden="true">↗</span>
  </button>)}</div>
  {roster.players.length>12&&<button type="button" aria-expanded={expanded} onClick={()=>setExpanded(!expanded)}>{expanded?'Show fewer players':`All ${roster.players.length} roster players`}</button>}
  {selected&&<AccessibleDialog label={selected.name+' roster profile'} className={styles.dialog} onClose={()=>setSelected(null)}><div className={styles.profileTop}><Artwork player={selected} logo={logo}/><div><h2>{selected.name}</h2><p>{selected.jersey&&`#${selected.jersey} `}{selected.position}</p></div><button type="button" aria-label="Close roster profile" onClick={()=>setSelected(null)}>×</button></div><p className={styles.source}>{roster.season} roster · Captured {new Date(roster.capturedAt).toLocaleDateString('en-US')}</p><a href={'https://www.espn.com/college-football/player/_/id/'+selected.espnId} target="_blank" rel="noreferrer">Player bio ↗</a></AccessibleDialog>}
 </details>;
}
