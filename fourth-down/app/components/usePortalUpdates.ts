'use client';
import {useEffect,useState} from 'react';
import type {Change,Stream} from '../lib/portal-stream';

type Reports=Omit<Stream,'changes'>&{moves:Change[];scheduled:boolean;automatic?:boolean};
const initial:Reports={checkedAt:0,programs:0,healthy:0,feeds:0,partial:true,scheduled:false,moves:[]};

export default function usePortalUpdates(){
  const [reports,setReports]=useState(initial);
  const [pending,setPending]=useState(true);
  useEffect(()=>{
    const controller=new AbortController();
    let reading=false;
    async function refresh(){
      if(reading||document.hidden)return;
      reading=true;
      try{
        const signal=AbortSignal.any([controller.signal,AbortSignal.timeout(18000)]);
        const res=await fetch('/api/transfers/updates',{signal});
        if(!res.ok)throw Error();
        const body:Reports=await res.json();
        if(!Array.isArray(body.moves))throw Error();
        if(!controller.signal.aborted)setReports(prev=>body.checkedAt<prev.checkedAt?
          {...prev,healthy:0,partial:true,scheduled:false}:body);
      }catch{
        if(!controller.signal.aborted)setReports(prev=>({...prev,healthy:0,partial:true,scheduled:false}));
      }finally{
        reading=false;
        if(!controller.signal.aborted)setPending(false);
      }
    }
    void refresh();
    const timer=window.setInterval(refresh,300000);
    document.addEventListener('visibilitychange',refresh);
    return ()=>{controller.abort();window.clearInterval(timer);document.removeEventListener('visibilitychange',refresh);};
  },[]);
  const updated=reports.checkedAt?new Date(reports.checkedAt).toLocaleString('en-US',{month:'short',day:'numeric',hour:'numeric',minute:'2-digit'}):'';
  const label=pending?'Checking announcements…':!reports.healthy||Date.now()-reports.checkedAt>7200000?
    (updated?'Last feed check · '+updated:'Announcement feeds unavailable'):
    (reports.partial?'Partial feeds':'Feeds checked')+' · '+updated;
  return {...reports,pending,label};
}
