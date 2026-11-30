'use client';
import {useEffect,useState} from 'react';
import type {PlayerRoster} from '../lib/player-identities';
const requests=new Map<string,Promise<PlayerRoster|null>>();
export default function usePlayerRoster(team:string){
 const [loaded,setLoaded]=useState<{team:string;roster:PlayerRoster|null}|null>(null);
 useEffect(()=>{
  if(!team)return;
  let cancelled=false;
  if(!requests.has(team))requests.set(team,fetch('/api/player-images/'+encodeURIComponent(team),{signal:AbortSignal.timeout(10000)})
   .then(async response=>response.ok?await response.json():null)
   .then((value:PlayerRoster|null)=>value&&Array.isArray(value.players)?value:null)
   .catch(()=>{requests.delete(team);return null;}));
  requests.get(team)!.then(roster=>{if(!cancelled)setLoaded({team,roster});});
  return ()=>{cancelled=true;};
 },[team]);
 return loaded?.team===team?loaded.roster:null;
}
