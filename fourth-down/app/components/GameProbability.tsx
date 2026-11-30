'use client';
import type {GameProbability as Probability} from '../lib/game-probability';
export default function GameProbability({data,teams,selected,onSelect}:{data:Probability;teams:{id:string;name:string}[];selected:string|null;onSelect:(id:string)=>void}){
 const index=selected?data.points.findIndex(p=>p.playId===selected):-1;
 const point=data.points[index<0?data.points.length-1:index];
 if(!point)return null;
 if(selected&&index<0)return <section className="gameProbability"><small>No ESPN probability supplied for the selected play.</small></section>;
 const home=teams.find(t=>t.id===data.homeTeamId)?.name,away=teams.find(t=>t.id===data.awayTeamId)?.name;
 if(!home||!away)return null;
 const active=index<0?data.points.length-1:index;const previous=data.points[active-1];const delta=previous?(point.home-previous.home)*100:null;
 const percent=(n:number)=>(n*100).toFixed(1)+'%';
 const chart=data.points.map((p,i)=>`${i*1000/Math.max(1,data.points.length-1)},${100-p.home*100}`).join(' ');
 return <section className="gameProbability" aria-label="ESPN win probability"><header><span className="eyebrow">{selected?'SELECTED PLAY':'WIN PROBABILITY'}</span><small>ESPN · last modeled play</small></header><div className="probabilityTeams"><span>{away}<b>{percent(point.away)}</b></span><span>{home}<b>{percent(point.home)}</b></span></div><div className="probabilityBar" role="img" aria-label={`${away} ${percent(point.away)}, ${home} ${percent(point.home)}${point.tie?', tie '+percent(point.tie):''}`}><span style={{width:percent(point.away)}}/><span style={{width:percent(point.home)}}/></div>{delta!==null&&<small>{home} {delta>=0?'+':''}{delta.toFixed(1)} percentage points since prior reported estimate</small>}{point.tie>0&&<small>Tie: {percent(point.tie)}</small>}<details><summary>Game flow · {data.points.length} reported plays</summary><svg viewBox="0 0 1000 120" role="img" aria-label={`${home} win probability throughout the game. Midline is 50 percent.`}><path d="M0 50H1000" className="probabilityMidline"/><polyline points={chart} fill="none"/><circle cx={(index<0?data.points.length-1:index)*1000/Math.max(1,data.points.length-1)} cy={100-point.home*100} r="5"/></svg><label>Replay a reported play<input aria-label="Replay by win probability" type="range" min={0} max={data.points.length-1} value={index<0?data.points.length-1:index} onChange={e=>onSelect(data.points[Number(e.target.value)].playId)}/></label><p>Provider model estimates for reported plays. Movement is the change between reported win-probability estimates (WPA), not a CFP projection. Missing values stay absent.</p></details></section>;
}
