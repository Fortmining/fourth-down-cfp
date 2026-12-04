'use client';
import {useState} from 'react';
import {authorizedPlayerImage,playerImageSources} from '../lib/player-images';
import styles from './PlayerStatsPanel.module.css';

export default function PlayerArtwork({player,logo,hero=false}:{player:{name:string;espnId?:string;headshots?:string[];imageStatus?:string};logo?:string;hero?:boolean}) {
 const [failed,setFailed]=useState<string[]>([]);
 const source=playerImageSources(player.espnId,logo,undefined,player.headshots||[],player.imageStatus==='duplicate-image'||player.imageStatus==='missing').find(url=>!failed.includes(url));
 const permission=authorizedPlayerImage(player.espnId);
 return <span className={styles.artwork+(hero?' '+styles.heroArtwork:'')} data-player-id={player.espnId||''}>
  <span className={styles.art} aria-hidden="true">{source?
   <img src={source} alt="" data-player-headshot={source!==logo?'true':'false'} width={hero?140:48} height={hero?102:48} loading="lazy" decoding="async" referrerPolicy="no-referrer" onError={()=>setFailed(previous=>previous.includes(source)?previous:[...previous,source])}/>:
   player.name.split(/\s+/).slice(0,2).map(part=>part[0]).join('')}</span>
  {source===permission?.url&&permission?.attribution&&<span className={styles.imageCredit} title={permission.permissionUrl}>{permission.attribution}</span>}
 </span>;
}
