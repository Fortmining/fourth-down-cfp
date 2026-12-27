'use client';
import {useState} from 'react';
import {loadTransferHistory,type HistoryPage,type TransferHistory} from '../lib/transfer-history-client';

const PAGE=50;

async function readPage(team:string,page:number):Promise<HistoryPage|null> {
  try{
    const res=await fetch('/api/transfers/'+team+'?page='+page,{signal:AbortSignal.timeout(10000)});
    const body=await res.json();
    return res.ok&&body.available?body:null;
  }catch{return null;}
}

/** Full per-team lists on request, fetched page by page. */
export default function TeamTransferHistory({team}:{team:string}){
  const [data,setData]=useState<TransferHistory|null>(null),[state,setState]=useState<'idle'|'loading'|'error'>('idle');
  const [cycle,setCycle]=useState(0),[limit,setLimit]=useState(PAGE);
  async function load(){
    setState('loading');
    const result=await loadTransferHistory(team,readPage);
    setData(result);setState(result?'idle':'error');
  }
  if(!data)return <div><button type="button" className="portalAction" disabled={state==='loading'} onClick={load}>{state==='loading'?'Loading full lists…':'Load full lists and earlier cycles'}</button>
    {state==='error'&&<p role="status">Full lists are unavailable right now. The records above are unchanged.</p>}</div>;
  const year=cycle||data.cycles[0]?.year,counts=data.cycles.find(c=>c.year===year);
  const rows=data.records.filter(r=>r.year===year);
  return <div aria-label="Full transfer lists" role="region"><h3>Full transfer lists</h3>
    <label>Cycle <select value={year} onChange={e=>{setCycle(Number(e.target.value));setLimit(PAGE);}}>{data.cycles.map(c=><option key={c.year}>{c.year}</option>)}</select></label>
    {counts&&<p className="personnelPreviewNote">{counts.incoming} in · {counts.outgoing} out · {rows.length} records listed · Observed {new Date(counts.observedAt*1000).toLocaleDateString()}</p>}
    <div className="transferRows">{rows.slice(0,limit).map((p,i)=><article key={i}><div><h4>{p.name} <small>{p.position||'Position unlisted'}</small></h4><p>{p.origin} <span aria-label="to">→</span> {p.destination||'Destination undisclosed'}</p><small className="statusTag">{p.withdrawn?'Listed by provider as withdrawn':p.direction==='incoming'?'Reported destination':'Reported departure'} · {p.date?p.date.slice(0,10):'Date unavailable'}</small></div></article>)}</div>
    {rows.length>limit&&<button type="button" className="portalAction" onClick={()=>setLimit(l=>l+PAGE)}>Show more</button>}
  </div>;
}
