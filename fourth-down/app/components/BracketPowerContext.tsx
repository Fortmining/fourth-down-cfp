'use client';
import {useEffect,useState} from 'react';
import type {PowerTeam} from '../lib/insights-types';
export default function BracketPowerContext({teamIds}:{teamIds:string[]}){
 const [open,setOpen]=useState(false),[rows,setRows]=useState<PowerTeam[]|null>(null),[through,setThrough]=useState(''),[failed,setFailed]=useState(false);
 useEffect(()=>{if(!open||rows)return;const c=new AbortController();fetch('/api/power-rankings',{signal:c.signal}).then(async r=>{if(!r.ok)throw Error();return r.json();}).then(p=>{setRows(p.latest.teams);setThrough(p.latest.through);}).catch(()=>{if(!c.signal.aborted)setFailed(true);});return()=>c.abort();},[open,rows]);
 const selected=(rows||[]).filter(t=>teamIds.includes(t.id));
 return <details onToggle={e=>setOpen(e.currentTarget.open)}><summary>Power Rankings matchup context</summary><p>Independent strength estimates · {through?'Games through '+new Date(through).toLocaleDateString():failed?'Unavailable':'Loading…'}. These add context; Bracket Lab win probabilities retain their existing model.</p>{selected.length>0&&<div style={{overflowX:'auto'}}><table><caption>National positions for this bracket</caption><thead><tr><th>Team</th><th>Overall</th><th>Offense</th><th>Defense</th></tr></thead><tbody>{selected.map(t=><tr key={t.id}><th scope="row">{t.name}</th><td>{t.rank}</td><td>{t.offenseRank}</td><td>{t.defenseRank}</td></tr>)}</tbody></table></div>}<a href="/power-rankings">Full rankings & validation →</a></details>;
}
