'use client';
import './game-odds.css';
import {useEffect,useState} from 'react';
import type {OddsSnapshot} from '../lib/odds-provider';
import {easternGameDate} from '../lib/odds-matching';
type Game={id:string;date:string;status:string;name:string};
const preferred=['draftkings','fanduel','betmgm'];
const priority=(book:string)=>preferred.includes(book)?preferred.indexOf(book):preferred.length;
const labels:Record<string,string>={draftkings:'DraftKings',fanduel:'FanDuel',betmgm:'BetMGM',betrivers:'BetRivers',betonlineag:'BetOnline',lowvig:'LowVig',bovada:'Bovada',betus:'BetUS'};
const bookLabel=(id:string)=>labels[id]??id;
export default function PrivateOdds({game,compact=false}:{compact?:boolean;game?:Game}){
 const [packet,setPacket]=useState<OddsSnapshot|null>(null),[message,setMessage]=useState('Loading odds…'),[book,setBook]=useState('draftkings');
 const [clock,setClock]=useState(0);
 const id=game?.id,date=game?easternGameDate(game.date):'';
 useEffect(()=>{
  setPacket(null);setMessage('Loading odds…');
  if(!id)return;const controller=new AbortController();let active=true;
  async function load(){try{
   const r=await fetch('/api/private/odds?'+new URLSearchParams({date,game:id!}),{cache:'no-store',signal:controller.signal}),body=await r.json();
   if(!active)return;
   if(!r.ok)throw Error('Pregame odds unavailable. No earlier prices are reconstructed.');
   setClock(Date.now());setPacket(body);setMessage(body.quotes?.length?'':'No pregame prices are available for this game.');
  }catch(error){if(active&&!controller.signal.aborted){setMessage(error instanceof Error?error.message:'Odds temporarily unavailable.');}}}
  void load();return()=>{active=false;controller.abort();};
 },[id,date]);
 useEffect(()=>{
  if(!packet?.quotes?.length)return;
  const deadlines=packet.quotes.map(q=>Date.parse(q.capturedAt??'')+86400000).filter(t=>t>clock);
  const next=Math.min(...deadlines);if(!Number.isFinite(next))return;
  const timer=window.setTimeout(()=>setClock(Date.now()),Math.max(1,next-Date.now()));
  return()=>window.clearTimeout(timer);
 },[packet,clock]);
 const quotes=(packet?.quotes||[]).filter(q=>Date.parse(q.capturedAt??'')+86400000>clock),expired=!!packet?.quotes?.length&&!quotes.length,books=[...new Set(quotes.map(q=>q.book))].sort((a,b)=>priority(a)-priority(b)||a.localeCompare(b)),selected=books.includes(book)?book:books[0],visible=quotes.filter(q=>q.book===selected);
 const selections=[...new Set(visible.filter(q=>q.market!=='total').map(q=>q.participant))];
 const show=(participant:string,market:'moneyline'|'spread')=>{const q=visible.find(q=>q.participant===participant&&q.market===market);return q?`${q.line? q.line+' ':''}${q.american}`:'—';};
 const totals=visible.filter(q=>q.market==='total');
 const captures=[...new Set(visible.flatMap(q=>q.capturedAt?[q.capturedAt]:[]))].sort().map(t=>new Date(t).toLocaleString(undefined,{month:'short',day:'numeric',hour:'numeric',minute:'2-digit',timeZoneName:'short'}));
 const updated=visible.length?new Date(Math.max(...visible.map(q=>Date.parse(q.updatedAt)))).toLocaleString(undefined,{month:'short',day:'numeric',hour:'numeric',minute:'2-digit',timeZoneName:'short'}):'';
 if(compact){
   if(!game||!visible.length)return null;
   const favorite=visible.find(q=>q.market==='spread'&&Number(q.line)<0);
   const total=totals.find(q=>q.line!=null);
   if(!favorite&&!total)return null;
   return <div className="fdOddsLine">
     <a href={'/game/'+game.id+'#private-game-odds'}>{favorite&&<b>{favorite.participant} {favorite.line}</b>}
     {total&&<span>O/U {total.line}</span>}<span>{bookLabel(selected)} ↗</span></a>
     <small>Pregame · {captures.at(-1)} · <a href="https://the-odds-api.com" target="_blank" rel="noopener noreferrer">The Odds API</a></small>
   </div>;
 }
 return <section className="gameOdds" aria-label="Odds"><div className="gameOddsHeader"><h2>Odds</h2>{quotes.length>0&&<label>Book <select aria-label="Sportsbook" value={selected} onChange={e=>setBook(e.target.value)}>{books.map(b=><option key={b} value={b}>{bookLabel(b)}</option>)}</select></label>}</div>
 {quotes.length>0?<>{visible.length?<><table><thead><tr><th>Team</th><th>Moneyline</th><th>Spread</th></tr></thead><tbody>{selections.map(p=><tr key={p}><th scope="row">{p}</th><td>{show(p,'moneyline')}</td><td>{show(p,'spread')}</td></tr>)}</tbody></table><div className="gameOddsTotal"><strong>Total</strong> {totals.length?totals.map(q=>`${q.participant} ${q.line} (${q.american})`).join(' · '):'Unavailable'}</div><p className="gameOddsNote">Provider update (latest shown): {updated}</p></>:<p>No captured prices from {selected}.</p>}<p className="gameOddsNote">Pregame snapshot{captures.length>0&&` · Captured ${captures.join(' / ')}`}</p></>:<p role="status" className="gameOddsNote">{expired?'Previously displayed pregame prices have expired.':message}</p>}
 <a className="gameOddsSource" href="https://the-odds-api.com" target="_blank" rel="noopener noreferrer">Data provided by The Odds API</a></section>;
}
