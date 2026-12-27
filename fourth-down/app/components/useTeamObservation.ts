'use client';
import {useEffect,useState} from 'react';
export type Edition<T>={source:string;observedAt:number;year:number;inLatest:boolean;value:T};
type Prospect={id:string;name:string;position:string;stars:number|null;rank:number|null};
type Transfer={name:string;origin:string;destination:string;position:string;date:string};
type Group={count:number;examples:Transfer[];positions?:Record<string,number>};
export type Data={
 roster?:Edition<{listed:number;positions:Record<string,number>}>;
 recruits?:Edition<{reported:number;prospects:Prospect[]}>;
 classRank?:Edition<{rank?:number}>;
 transfers?:Edition<{incoming:Group;outgoing:Group}>;
 analytics?:Edition<Record<string,number>>;
 teamStats?:Edition<Record<string,number>>;
 playerStats?:Edition<{leaders:{id:string;name:string;category:string;yards:number}[]}>;

};
export function useTeamObservation(id:string){
 const [packet,setPacket]=useState<{id:string;data:Data|null;stale?:boolean;refreshAt?:string}|null>(null);
 useEffect(()=>{
   if(!id)return;
   const controller=new AbortController();
   fetch('/api/news-pulse/intelligence/'+encodeURIComponent(id),{signal:AbortSignal.any([controller.signal,AbortSignal.timeout(10000)])})
    .then(async response=>{if(!response.ok)throw Error();return response.json();})
    .then(result=>{if(!controller.signal.aborted)setPacket({id,data:result?.view?.datasets||null,stale:result?.stale===true,refreshAt:result?.lastSuccessfulRefresh});})
    .catch(()=>{if(!controller.signal.aborted)setPacket({id,data:null});});
   return ()=>controller.abort();
 },[id]);
 return id&&packet?.id===id?packet:null;
}

