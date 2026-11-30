'use client';

import {useEffect,useRef,useState} from 'react';
import rivalry from '../data/bracket-lab-rivalry-2026.json';
import {playoffGames} from '../lib/bracket-predictor';
import {placeTeam} from '../lib/bracket-lab';
import {runCounts,type SimulationResult} from '../lib/bracket-lab-simulation';
import styles from './BracketLab.module.css';

const examples=[
 ['Tennessee','9–2','26–12 win at Vanderbilt','10–2','https://utsports.com/sports/football/stats/2026/vanderbilt/boxscore/29986'],
 ['Alabama','9–2','23–30 loss to Auburn','9–3','https://auburntigers.com/news/2026/11/28/auburn-takes-down-no-6-alabama-30-23-to-win-iron-bowl'],
 ['Texas','9–2','16–6 win at Texas A&M','10–2','https://texaslonghorns.com/game-center/22505'],
];
const oddsEnabled=process.env.NEXT_PUBLIC_BRACKET_LAB_PROBABILITIES==='validated-v1';
const categories=['quarterfinal','semifinal','final','champion'] as const;
const headings=['Quarterfinal','Semifinal','Title game','Champion'];
const date=(at:string)=>new Date(at).toLocaleDateString('en-US',{month:'short',day:'numeric',year:'numeric',timeZone:'America/New_York'});

export default function BracketLabResults({seeds,names,teamId}:{seeds:string[];names:Record<string,string>;teamId:string}) {
 const [ratingDate,setRatingDate]=useState(1),[comparison,setComparison]=useState('field');
 const [runs,setRuns]=useState<number>(10000),[seed,setSeed]=useState('2026');
 const [progress,setProgress]=useState<number|null>(null),[error,setError]=useState('');
 const [result,setResult]=useState<SimulationResult|null>(null);
 const [sort,setSort]=useState<typeof categories[number]>('champion');
 const [game,setGame]=useState('r1a');
 const worker=useRef<Worker|null>(null);
 useEffect(()=>()=>worker.current?.terminate(),[]);
 const team=teamId&&names[teamId]?teamId:'2633';
 const snapshot=rivalry.snapshots[ratingDate];
 const ratingRows=rivalry.snapshots.map(s=>({date:date(s.at),rank:s.order.indexOf(team)+1,games:s.games}));
 const hasTeam=seeds.includes(team);
 const simulationSeeds=comparison==='field'||!hasTeam?seeds:placeTeam(seeds,Number(comparison)-1,team);
 const seedPaths=[4,5].map(seedNumber=>{
  const field=hasTeam?placeTeam(seeds,seedNumber-1,team):seeds;
  const opponent=seedNumber===5?names[field[11]]:null;
  return {seed:seedNumber,path:seedNumber===4?'Bye → quarterfinal vs. 5/12 winner':`Host No. 12${opponent?' '+opponent:''} → winner faces No. 4`};
 });
 function cancel(){
  worker.current?.terminate();
  worker.current=null;
  setProgress(null);
 }
 function run(){
  cancel();
  setResult(null);
  setError('');
  const job=new Worker(new URL('./bracket-lab.worker.ts',import.meta.url));
  worker.current=job;
  setProgress(0);
  job.onerror=()=>{setError('Simulation could not start.');cancel();};
  job.onmessage=({data})=>{
   if(worker.current!==job)return;
   if(data.error){setError(data.error);cancel();}
   else if(data.result){setResult(data.result);cancel();}
   else setProgress(data.completed);
  };
  job.postMessage({seeds:simulationSeeds,ratings:snapshot.ratings,runs,seed:Number(seed)});
 }
 const pct=(count:number)=>((count/(result?.completed??1))*100).toFixed(1)+'%';
 return <div className={styles.results}>
  <h3>Compare paths</h3>
  <div className={styles.compare}>
   <section aria-label="Compare seeds">
    <h4>{names[team]??'Tennessee'} at seeds 4 and 5</h4>
    <p>Same rating snapshot · {date(snapshot.at)}</p>
    {seedPaths.map(row=><p key={row.seed}><b>No. {row.seed}</b> · {row.path}</p>)}
   </section>
   <section aria-label="Compare dated ratings">
    <h4>Rivalry Week · fixed field</h4>
    <p>Seed {seeds.indexOf(team)+1||'—'} stays fixed. Positions below use the same opponent-adjusted Colley model.</p>
    {ratingRows.map(row=><p key={row.date}>{row.date} · {row.rank?`Rating rank No. ${row.rank}`:'Rating unavailable'} <small>({row.games} finals in model)</small></p>)}
    <p>The earlier ratings replay uses finals observed by the cutoff.</p>
   </section>
  </div>
  <label>Rating snapshot <select value={ratingDate} onChange={event=>{cancel();setResult(null);setRatingDate(Number(event.target.value));}}>
   {rivalry.snapshots.map((row,index)=><option key={row.at} value={index}>{row.label} · {date(row.at)}</option>)}
  </select></label>
  <details><summary>Verified Rivalry Week finals</summary>
   <ul>{examples.map(([name,before,score,after,url])=><li key={name}>
    <a href={url} target="_blank" rel="noreferrer">{name} · {score}</a> · {before} → {after}
   </li>)}</ul>
  </details>
  <h3>Simulation results and Championship Odds</h3>
  {!oddsEnabled?<p>Numerical probabilities are pending model validation.</p>:<>
   <p>Experimental model · estimates are conditional on the field and dated ratings.</p>
   <div className={styles.actions}>
    <label>Runs <select value={runs} disabled={progress!==null} onChange={e=>{setResult(null);setRuns(Number(e.target.value));}}>{runCounts.map(count=><option key={count} value={count}>{count.toLocaleString('en-US')}</option>)}</select></label>
    <label>Random seed <input type="number" min={0} max={4294967295} value={seed} disabled={progress!==null} onChange={e=>{setResult(null);setSeed(e.target.value);}}/></label>
    <label>Field <select value={comparison} disabled={progress!==null} onChange={e=>{setResult(null);setComparison(e.target.value);}}>
     <option value="field">Current bracket</option>
     <option value="4" disabled={!hasTeam}>{names[team]} at No. 4</option>
     <option value="5" disabled={!hasTeam}>{names[team]} at No. 5</option>
    </select></label>
   </div>
   <button onClick={run} disabled={progress!==null||simulationSeeds.filter(Boolean).length!==12||seed.trim()===''||!Number.isInteger(Number(seed))||Number(seed)<0||Number(seed)>4294967295}>Run simulation</button>
   {progress!==null&&<><progress aria-label="Simulation progress" max={runs} value={progress}/><button onClick={cancel}>Cancel simulation</button></>}
   {error&&<p role="alert">{error}</p>}
   {result&&<>
    <p>{result.completed.toLocaleString('en-US')} tournament runs</p>
    <label>Sort leaderboard <select value={sort} onChange={e=>setSort(e.target.value as typeof sort)}>{categories.map((key,index)=><option key={key} value={key}>{headings[index]}</option>)}</select></label>
    <div className={styles.table}><table><thead><tr><th scope="col">Team</th>{headings.map(label=><th scope="col" key={label}>{label}</th>)}</tr></thead>
     <tbody>{Object.entries(result.totals).sort((a,b)=>b[1][sort]-a[1][sort]).map(([id,row])=><tr key={id}><th scope="row">{names[id]}</th>{categories.map(key=><td key={key}>{pct(row[key])}</td>)}</tr>)}</tbody>
    </table></div>
    <label>Matchup <select value={game} onChange={e=>setGame(e.target.value)}>
     {playoffGames.map(g=><option key={g.id} value={g.id}>{g.label} · {g.id}</option>)}
    </select></label>
    <ul>{result.pairs.filter(pair=>pair.game===game).sort((a,b)=>b.meetings-a.meetings).map(pair=>
     <li key={pair.a+':'+pair.b}>{names[pair.a]} vs. {names[pair.b]} · met in {pct(pair.meetings)} of runs · {names[pair.a]} wins {(100*pair.aWins/pair.meetings).toFixed(1)}% when paired</li>)}</ul>
   </>}
  </>}
 </div>;
}
