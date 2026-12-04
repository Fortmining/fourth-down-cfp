'use client';

import {useState} from 'react';
import BracketLabResults from './BracketLabResults';
import BracketPowerContext from './BracketPowerContext';
import AccessibleDialog from './AccessibleDialog';
import ConnectedBracket, {type BracketTeam} from './ConnectedBracket';
import {cleanBracketPicks,type BracketPicks} from '../lib/bracket-predictor';
import {importField,placeTeam} from '../lib/bracket-lab';
import {pulseTeams} from '../lib/pulse-teams';
import {applyEligibility} from '../lib/playoff/eligibility';
import {eligibilityEvidence2026} from '../data/playoff-eligibility-2026';
import styles from './BracketLab.module.css';

type ScenarioTeam = {id:string;overall:string|null;after?:string|null};
type Draft = {seeds:string[];picks:BracketPicks;source:string;records:Record<string,string|null|undefined>};

export default function BracketLab({projection,scenario,teamId,teams,scenarioTeams,scenarioLabel,asOf}:{
  projection:BracketTeam[]; scenario:BracketTeam[]; teamId:string;
  teams:ScenarioTeam[]; scenarioTeams:ScenarioTeam[]; scenarioLabel:string; asOf:string;
}) {
  const eligible = applyEligibility(pulseTeams.filter(team=>team.division==='fbs').map(team=>({...team,eligible:null})),
    eligibilityEvidence2026,2026,asOf).teams.filter(team=>team.eligible!==false);
  const byId = new Map(eligible.map(team=>[team.id,team]));
  const [draft,setDraft] = useState<Draft|null>(null);
  const [slot,setSlot] = useState<number|null>(null);
  const [query,setQuery] = useState('');
  const [page,setPage] = useState(0);
  const selected = byId.get(teamId);
  const search = query.trim().toLowerCase();
  const matching = eligible.filter(team=>team.name.toLowerCase().includes(search)).sort((a,b)=>
    Number(b.id===teamId)-Number(a.id===teamId)||a.name.localeCompare(b.name));
  const slots = draft?.seeds??[];
  const seeded = slots.flatMap((id,index)=>{
    const team = byId.get(id);
    return team ? [{id,name:team.name,seed:index+1,record:draft?.records[id]??undefined}] : [];
  });

  function start(field:BracketTeam[],source:string,records:ScenarioTeam[]) {
    setDraft({seeds:importField(field,new Set(byId.keys())),picks:{},source,
      records:Object.fromEntries(records.map(team=>[team.id,team.after??team.overall]))});
  }

  function assign(id:string) {
    if (slot===null) return;
    setDraft(current=>{
      if (!current) return current;
      const seeds = placeTeam(current.seeds,slot,id);
      return {...current,seeds,picks:cleanBracketPicks(seeds,current.picks)};
    });
    setSlot(null);
  }

  return <section id="bracket-lab" aria-labelledby="bracket-lab-title" className={styles.lab}>
    <h2 id="bracket-lab-title">CFP Bracket Lab</h2>
    <p>Custom bracket · 2026 rules{selected?` · Exploring ${selected.name}`:''}</p>
    <BracketPowerContext teamIds={seeded.length?seeded.map(t=>t.id):[teamId]}/>
    <div className={styles.actions}>
      <button disabled={!projection.length} onClick={()=>start(projection,'Fourth Down projection',teams)}>Use projection</button>
      <button disabled={!scenario.length} onClick={()=>start(scenario,scenarioLabel,scenarioTeams)}>Import What-If</button>
      <button onClick={()=>start([],'Empty field',teams)}>Start empty</button>
    </div>
    {draft&&<>
      <p role="status">{seeded.length}/12 teams · Started from {draft.source}</p>
      <div className={styles.seeds} aria-label="Assign seeds">
        {slots.map((id,index)=><button key={index} onClick={()=>{setQuery('');setPage(0);setSlot(index);}}>
          <b>{index+1}</b><span>{byId.get(id)?.name??'Choose team'}</span>
        </button>)}
      </div>
      <p>Seeds 1–4 receive byes. Seeds 5–8 host the first round. Eligibility is assumed where verification is pending.</p>
      <ConnectedBracket teams={seeded} picks={draft.picks} onPick={picks=>setDraft({...draft,picks})} custom/>
      <BracketLabResults key={slots.join(',')} seeds={slots} teamId={teamId}
        names={Object.fromEntries(eligible.map(team=>[team.id,team.name]))}/>
    </>}
    {slot!==null&&<AccessibleDialog label={`Choose team for seed ${slot+1}`} onClose={()=>setSlot(null)}>
      <h3>Seed {slot+1}</h3>
      <label>Search FBS teams<input type="search" value={query} onChange={event=>{setQuery(event.target.value);setPage(0);}} /></label>
      <div className={styles.options}>{matching.slice(page*8,page*8+8).map(team=>{
        const seed = slots.indexOf(team.id)+1;
        return <button key={team.id} onClick={()=>assign(team.id)}>{team.name}{seed>0&&seed!==slot+1?` · Swap seed ${seed}`:''}</button>;
      })}</div>
      {!matching.length&&<p>No teams match.</p>}
      <BracketPowerContext teamIds={seeded.length?seeded.map(t=>t.id):[teamId]}/>
    <div className={styles.actions}>
        <button disabled={page===0} onClick={()=>setPage(page-1)}>Previous</button>
        <button disabled={(page+1)*8>=matching.length} onClick={()=>setPage(page+1)}>More teams</button>
        <button disabled={!slots[slot]} onClick={()=>assign('')}>Clear seed</button>
        <button onClick={()=>setSlot(null)}>Done</button>
      </div>
    </AccessibleDialog>}
  </section>;
}
