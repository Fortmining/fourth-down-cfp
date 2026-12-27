'use client';
import {useEffect,useState} from 'react';
import {ChevronDown,Search,Share,ChevronRight,X} from 'lucide-react';
import usePortalUpdates from './usePortalUpdates';
import {portalYear} from '../lib/roster-cycle';
import {buildBoard,seasons,type Edition,type Lane} from '../lib/portal-board';
import {loadTransferHistory,type TransferHistory} from '../lib/transfer-history-client';
import {currentFootballEvents,ingestFootballEvents,type FootballEvent} from '../lib/pulse-events';
import {officialFootballEvents} from '../lib/pulse-official-events';
import '@fontsource/barlow-condensed/latin-700.css';
import './portal-board.css';

const signed=(n:number)=>n>0?'+'+n:n<0?'−'+Math.abs(n):'0';
const date=(value:string)=>new Date(value+'T12:00:00Z').toLocaleDateString('en-US',{month:'short',day:'numeric',year:'numeric',timeZone:'UTC'});
const lanes:Lane[]=['Incoming','Announced','Outgoing','Withdrawn'];

export default function PortalBoard({team,edition,stale,loading}:{team:string;edition?:Edition;stale?:boolean;loading:boolean}){
  const reports=usePortalUpdates();
  const [target,setTarget]=useState('');
  const [portalPlayer,setPortalPlayer]=useState('');
  useEffect(()=>{
    const params=new URLSearchParams(location.search);
    const linked=params.get('team')===team;
    setTarget(linked?params.get('athlete')||'':'');
    setPortalPlayer(linked?params.get('portalPlayer')||'':'');
    setCycle(linked?Number(params.get('cycle'))||0:0);
    setSelected(null);
  },[team]);
  const focus=reports.moves.find(m=>m.team===team&&m.playerId===target);
  const focusId=focus?.playerId;
  useEffect(()=>{
    if(!focusId)return;
    const card=document.getElementById('athlete-'+focusId);
    if(card instanceof HTMLDetailsElement){card.open=true;card.scrollIntoView({block:'center'});}
  },[focusId]);
  const [events,setEvents]=useState<readonly FootballEvent[]>(officialFootballEvents);
  const [lists,setLists]=useState<TransferHistory|null>(null);
  const [pending,setPending]=useState(true);
  const [cycle,setCycle]=useState(0);
  const [selected,setSelected]=useState<Lane|null>(null);
  const [query,setQuery]=useState('');
  const [search,setSearch]=useState(false);
  const [notice,setNotice]=useState('');
  useEffect(()=>{
    const controller=new AbortController();
    let reading=false;
    const refresh=async()=>{
      if(reading||document.hidden)return;
      reading=true;
      const signal=AbortSignal.any([controller.signal,AbortSignal.timeout(18000)]);
      const history=loadTransferHistory(team,async(id,page)=>{
        const res=await fetch('/api/transfers/'+id+'?page='+page,{signal});
        if(!res.ok)return null;
        const body=await res.json();
        return body.available&&body.team===team&&body.page===page?body:null;
      }).catch(()=>null);
      const updates=fetch('/api/news-pulse/events',{signal}).then(async res=>{
        if(!res.ok)return null;
        const body=await res.json();
        return Array.isArray(body.events)?currentFootballEvents(ingestFootballEvents([],body.events)):null;
      }).catch(()=>null);
      const list=await history;
      if(!controller.signal.aborted){
        if(list)setLists(list);
        setPending(false);
      }
      const checked=await updates;
      if(!controller.signal.aborted&&checked)setEvents(checked);
      reading=false;
    };
    void refresh();
    const timer=window.setInterval(refresh,600000);
    document.addEventListener('visibilitychange',refresh);
    return ()=>{controller.abort();window.clearInterval(timer);document.removeEventListener('visibilitychange',refresh);};
  },[team]);
  useEffect(()=>{
    if(!portalPlayer||selected||pending)return;
    const row=document.getElementById('linked-portal-player');
    if(row instanceof HTMLDetailsElement){row.open=true;row.scrollIntoView({block:'center'});}
  },[lists,portalPlayer,selected,pending,edition]);
  const years=seasons(team,edition,lists,events,reports.moves);
  const active=portalYear();
  const year=years.includes(cycle)?cycle:focus&&years.includes(focus.year)?focus.year:active;
  const {review,rows,counts,additions,losses,net,partial,provider,totals}=buildBoard(team,year,edition,lists,events,reports.moves);
  const waiting=!provider&&!rows.length&&!review;
  const previous=years.find(y=>y<year);
  const tabCount=(l:Lane)=>totals&&(l==='Incoming'||l==='Outgoing')?totals[l]:counts[l];
  const tabs=lanes.filter(l=>l==='Incoming'||tabCount(l)||counts[l]||(l==='Outgoing'&&!counts.Announced));
  function changeSeason(next:number){
    setPortalPlayer('');setTarget('');setCycle(next);setSelected(null);setQuery('');setSearch(false);
    const url=new URL(location.href);
    url.searchParams.set('team',team);
    url.searchParams.delete('athlete');url.searchParams.delete('portalPlayer');
    url.searchParams.set('cycle',String(next));
    window.history.replaceState(window.history.state,'',url);
  }
  const byName=portalPlayer?rows.filter(r=>r.name===portalPlayer):[];
  const focused=target?rows.find(r=>r.athlete===target):byName.length===1?byName[0]:undefined;
  const lane=selected&&tabs.includes(selected)?selected:focused?.lane??(counts.Announced?'Announced':tabCount('Outgoing')?'Outgoing':counts.Incoming?'Incoming':counts.Withdrawn?'Withdrawn':'Incoming');
  const words=query.trim().toLowerCase().split(/\s+/);
  const matches=rows.filter(r=>r.lane===lane&&words.every(s=>[r.name,r.detail,r.position,r.status].join(' ').toLowerCase().includes(s)));
  const projected=!partial&&counts.Announced>0;
  const checkedAt=provider&&new Date(provider.observedAt*1000).toLocaleDateString('en-US',{month:'short',day:'numeric',year:'numeric'});
  const outdated=provider&&year===active&&(!provider.inLatest||(provider===edition&&stale)||Date.now()-provider.observedAt*1000>36*3600000);
  const byPosition=new Map<string,number>();
  for(const row of rows)if(row.lane!=='Withdrawn'){
    const p=row.position||'Other';
    byPosition.set(p,(byPosition.get(p)??0)+(row.lane==='Incoming'?1:-1));
  }
  async function share(){
    try{
      if(navigator.share)await navigator.share({title:'Fourth Down · Transfer Portal',url:location.href});
      else{await navigator.clipboard.writeText(location.href);setNotice('Team link copied');}
    }catch(e){if((e as Error).name!=='AbortError')setNotice('Copy the team link from your address bar.');}
  }
  return <div className="fdBoard">
    <section className="fdCard" aria-label="Roster turnover">
      <div className="fdBar">
        {years.length>1&&<select value={year} aria-label="Portal season" onChange={e=>changeSeason(Number(e.target.value))}>{years.map(y=><option key={y}>{y}</option>)}</select>}
        <h2>{years.length===1?year+' ':''}Roster turnover</h2>
        <button type="button" aria-label="Share team portal" onClick={share}><Share size={17}/></button>
      </div>
      {notice&&<small role="status">{notice}</small>}
      {waiting?<div className="fdWaiting" role="status">
        <h3>{loading||pending||reports.pending?'Checking '+year+' records…':'Awaiting '+year+' data'}</h3>
        <p>New transfer reports will appear here automatically.</p>
        {previous&&<button type="button" onClick={()=>changeSeason(previous)}>View {previous} history →</button>}
      </div>:<>
      <div className="fdTotals">
        <div><h3>{partial?'Outgoing':'Lost'}</h3><strong className="fdRed">{signed(-losses)}</strong>
          {projected&&<p>Announced <b>{counts.Announced}</b></p>}
          {!partial&&(!projected||counts.Outgoing>0)&&<p>Portal <b>{counts.Outgoing}</b></p>}
          {!partial&&!!review?.draft.length&&<p>NFL draft <b>{review.draft.length}</b></p>}
        </div>
        <div><h3>{partial?'Incoming':'Added'}</h3><strong className="fdGreen">{signed(additions)}</strong>
          {!partial&&review?.signees&&<p>Signees <b>{review.signees.count}</b></p>}
          {!partial&&<p>Incoming <b>{counts.Incoming}</b></p>}
        </div>
        <div className="fdNet"><h3>Net</h3><strong className={net<0?'fdRed':net>0?'fdGreen':''}>{signed(net)}</strong><span>{partial?'Reported moves':projected?'Projected players':'Tracked players'}</span></div>
      </div>
      {partial&&<small>Provider totals include every reported move. Withdrawals may be included. Additional reports are shown separately.</small>}
      <details className="fdBreakdown" key={year}>
        <summary><ChevronRight size={16}/>{partial?'Positions in this list':'Losses & additions by position'}</summary>
        <p>Portal players listed here{projected?', including announced plans':''}. Withdrawals are excluded.</p>
        <div>{[...byPosition].sort(([a],[b])=>a.localeCompare(b)).map(([p,n])=><span key={p}>{p} <b className={n<0?'fdRed':n>0?'fdGreen':''}>{signed(n)}</b></span>)}</div>
        {review?.draft.map(d=><p key={d.name}>NFL draft · <a href={d.source.url}>{d.name} ↗</a></p>)}
        {review?.signees&&<p>Recruiting · <a href={review.signees.source.url}>{review.signees.count} signees ↗</a></p>}
        {!partial&&<p>Eligibility losses and unreported moves are excluded.</p>}
      </details></>}
    </section>
    <section className="fdCard" aria-label="Transfer tracker">
      {waiting?<div className="fdBar"><h2>{year} portal</h2></div>:<>
      <div className="fdSwitch">
        <h2>{year} portal</h2>
        <div role="group" aria-label="Player movement">{tabs.map(t=><button key={t} type="button" aria-pressed={lane===t} onClick={()=>{setTarget('');setSelected(t);setQuery('');}}>{t} · {tabCount(t)}</button>)}</div>
      </div>
      <div className="fdMeta">
        <span>{lane==='Announced'?'Reported plans to enter':lane==='Incoming'?'Reported destinations and confirmed arrivals':lane==='Withdrawn'?'Reported withdrawals':'Reported departures'}</span>
        <button type="button" aria-label={search?'Close search':'Search portal players'} aria-expanded={search} onClick={()=>{setQuery('');setSearch(!search);}}>{search?<X size={18}/>:<Search size={17}/>}</button>
      </div>
      </>}
      <div className="fdStream"><span>{reports.label}</span><a href="/settings#portal-alerts">Portal alerts →</a></div>
      {!waiting&&<>
      {search&&<input aria-label="Search this list" type="search" autoFocus value={query} onChange={e=>setQuery(e.target.value)} placeholder="Player, position or school"/>}
      {partial&&<small role="status">Partial list · {counts[lane]} names available in this tab. Search covers the names shown.</small>}
      {outdated&&<small role="status">Last known provider records · {checkedAt}</small>}
      {!matches.length&&<p role="status" className="fdBlank">{query?'No matches in this list.':!provider&&pending?'Checking team records…':!provider?'No incoming players in the reviewed reports. The full feed for this cycle is unavailable.':'No '+lane.toLowerCase()+' players in these records.'}</p>}
      {matches.map((r,i)=><details className="fdPlayer" id={portalPlayer&&focused===r?'linked-portal-player':r.athlete?'athlete-'+r.athlete:undefined} key={[year,lane,r.name,i].join(':')}>
        <summary>
          <span className="fdBadge">{r.report&&<small>#{r.report.jersey}</small>}{r.position||'—'}</span>
          <span className="fdIdentity"><b>{r.name}</b><span>{r.detail}</span><em data-lane={lane}>{r.status}</em></span>
          <ChevronDown size={16}/>
        </summary>
        <div>
          {r.report&&review&&<p>Plans to enter the portal. Entry and destination remain unconfirmed. {r.report.bio&&<>Jersey from spring practice. </>} <a href={r.report.bio||review.roster}>Roster bio ↗</a></p>}
          <p>{r.date&&r.date+' · '}<a href={r.source.url}>{r.source.publisher} ↗</a>{!r.report&&r.lane!=='Announced'&&<> · <a href={'/transfers?player='+encodeURIComponent(r.name)}>Player history →</a></>}</p>
        </div>
      </details>)}
      </>}
      <footer>{reports.programs>0&&<>Feed reports are matched against {reports.programs} team rosters. Some announcements may be missing. </>}{review&&<>Announcements reviewed {date(review.asOf)}. </>}{waiting?null:provider?'Provider records observed '+checkedAt+'.':!pending&&'Full provider list unavailable.'}</footer>
    </section>
  </div>;
}
