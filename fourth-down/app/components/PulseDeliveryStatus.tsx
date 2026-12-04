'use client';
import {useEffect,useState} from 'react';
export default function PulseDeliveryStatus(){
 const [health,setHealth]=useState<{lastSuccessfulNewsCheckAt?:string;newsCheckStatus?:string;deliveryVerifiedAt?:string}|null>(null);
 useEffect(()=>{const c=new AbortController();fetch('/api/alerts/config',{signal:c.signal,cache:'no-store'}).then(r=>r.ok?r.json():null).then(setHealth).catch(()=>{});return()=>c.abort();},[]);
 return <details className="pulseDeliveryStatus"><summary>News check & delivery status</summary><p>Last successful scheduled news check: {health?.lastSuccessfulNewsCheckAt?new Date(health.lastSuccessfulNewsCheckAt).toLocaleString():'Not yet confirmed'}.</p><p>Sources: {health?.newsCheckStatus==='ok'?'Responding':health?.newsCheckStatus==='partial'?'Some sources unavailable; other sources are updating':health?.newsCheckStatus||'Checking'}.</p><p>Latest browser display receipt across subscribed devices: {health?.deliveryVerifiedAt?new Date(health.deliveryVerifiedAt).toLocaleString():'Not yet confirmed'}. This is a delivery receipt, not proof that an OS banner was seen.</p><a href="/settings#alerts">Your notification preferences →</a></details>;
}
