'use client';
import {useEffect,useState} from 'react';
import type {PlayerRoster} from '../lib/player-identities';
const requests=new Map<string,{at:number;request:Promise<PlayerRoster|null>}>();
export default function usePlayerRoster(team:string){
 const [loaded,setLoaded]=useState<{team:string;roster:PlayerRoster|null}|null>(null);
 useEffect(()=>{
  if(!team)return;
  let cancelled=false;
  const refresh=()=>{
  if(!requests.has(team)||Date.now()-requests.get(team)!.at>15*60*1000)requests.set(team,{at:Date.now(),request:fetch('/api/player-images/'+encodeURIComponent(team),{signal:AbortSignal.timeout(10000)})
   .then(async response=>response.ok?await response.json():null)
   .then((value:PlayerRoster|null)=>value&&Array.isArray(value.players)?value:null)
   .catch(()=>{requests.delete(team);return null;})});
  requests.get(team)!.request.then(roster=>{if(!cancelled)setLoaded({team,roster});});
  };refresh();
  const interval=setInterval(refresh,15*60*1000);
  const visible=()=>{if(document.visibilityState==='visible')refresh();};document.addEventListener('visibilitychange',visible);
  return ()=>{cancelled=true;clearInterval(interval);document.removeEventListener('visibilitychange',visible);};
 },[team]);
 return loaded?.team===team?loaded.roster:null;
}
