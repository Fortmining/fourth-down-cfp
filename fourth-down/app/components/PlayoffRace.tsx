'use client';

import {useEffect,useState} from 'react';
import Link from 'next/link';
import {pulseTeams} from '../lib/pulse-teams';
import type {Feed} from '../lib/tracker-types';
import type {referenceField} from '../lib/playoff-outlook';
import type {SharedResumeDisplay} from '../lib/playoff/resume-pipeline';
import type {OfficialField} from '../lib/official-playoff';
import {nextRaceGame,publishedCfp} from '../lib/playoff/race';
import {gameScenarios} from '../lib/game-scenarios';
import {displayRecord} from '../lib/playoff/record-view';
import useFanPreferences from './useFanPreferences';
import styles from './PlayoffRace.module.css';

const teams = [...pulseTeams].sort((a,b)=>a.name.localeCompare(b.name));
const date = (value: string) => new Date(value).toLocaleDateString('en-US',{month:'short',day:'numeric',timeZone:'UTC'});

export default function PlayoffRace({feed,field,anchor,official}:{
  feed:Feed|null;field:ReturnType<typeof referenceField>;anchor?:string;official?:OfficialField;
}) {
  const [selection,setSelection] = useState('');
  const [packet,setPacket] = useState<(SharedResumeDisplay&{pendingSourceReconciliation?:boolean})|null>();
  const {preferences} = useFanPreferences();
  const now = Date.now();
  const poll = publishedCfp(feed?.polls??[],feed?.season??null,now);
  const favorite = preferences.favorites.find(team=>teams.some(option=>option.id===team.id));
  const team = teams.find(option=>option.id===(selection||favorite?.id||poll?.teams.find(row=>row.rank===1)?.teamId))??teams[0];

  useEffect(()=>{
    const controller = new AbortController();
    fetch('/api/resumes',{signal:AbortSignal.any([controller.signal,AbortSignal.timeout(10000)])})
      .then(response=>response.ok?response.json():null)
      .then(value=>{if(!controller.signal.aborted)setPacket(value);})
      .catch(()=>{if(!controller.signal.aborted)setPacket(null);});
    return ()=>controller.abort();
  },[]);

  const view = packet?.view?.season===feed?.season ? packet?.view : null;
  const resume = view?.rows.find(row=>row.id===team.id);
  const record = displayRecord(team.id,feed?.currentRecords);
  const rank = poll?.teams.find(row=>row.teamId===team.id)?.rank;
  const seed = field.teams.find(row=>row.id===team.id);
  const officialSeed = official?.teams.find(row=>row.id===team.id);
  const game = nextRaceGame(team.id,feed?.games??[],resume?.remaining??[],now);
  const scenario = view&&game&&!packet?.pendingSourceReconciliation ? gameScenarios(view,game.id,now) : null;
  const outcomes = scenario?.status==='available'&&Date.parse(scenario.date)===Date.parse(game!.date)
    ? scenario.outcomes.flatMap(outcome=>outcome.rows.filter(row=>row.id===team.id))
    : [];
  const bestWin = resume?.wins.filter(win=>win.opponentStrength!==null).sort((a,b)=>b.opponentStrength!-a.opponentStrength!)[0];

  return <section className={styles.panel} aria-labelledby="race-heading">
    <div className={styles.header}>
      <h2 id="race-heading">Playoff Race</h2>
      <label>Team<select value={team.id} onChange={event=>setSelection(event.target.value)}>
        {teams.map(option=><option key={option.id} value={option.id}>{option.name}</option>)}
      </select></label>
    </div>
    <div className={styles.grid} aria-live="polite">
      <div><h3>Official CFP</h3>
        <strong>{poll?(rank? `No. ${rank}`:'Unranked'):'Rankings unavailable'}</strong>
        {poll?.date&&<p>Published {date(poll.date)}</p>}
        {official&&<p>{officialSeed?`Official seed ${officialSeed.seed}`:'Outside the published field'}</p>}
      </div>
      <div><h3>Fourth Down projection</h3>
        <strong>{seed?`Projected seed ${seed.seed}`:field.status==='conditional'?'Outside projected field':'Projection unavailable'}</strong>
        {field.status==='conditional'&&<p>{seed?`${seed.reason} · ` : ''}{anchor} bracket illustration.</p>}
        {record&&<p>{record} overall{resume?.resumePosition!=null?` · Résumé No. ${resume.resumePosition}`:''}</p>}
        {bestWin&&view&&<p>Top win by opponent strength: <Link href={`/game/${bestWin.gameId}`}>{bestWin.opponent} {bestWin.score}</Link> · {new Date(view.at).toLocaleDateString("en-US",{month:"short",day:"numeric",timeZone:"America/New_York"})} snapshot</p>}
        {!resume&&<p>{packet===undefined?'Loading résumé evidence…':'Résumé evidence unavailable.'}</p>}
      </div>
      <div><h3>{game?.live?'Game in progress':'Next game'}</h3>
        {game?<><Link href={`/game/${game.id}`}>{game.opponent}</Link>
          {!game.live&&<p>{date(game.date)}{game.tbd?' · Kickoff TBD':''}</p>}
          {outcomes.length>0&&<p>What If · {outcomes.map(outcome=>`${outcome.outcome}: ${outcome.after}`).sort().reverse().join(' · ')}</p>}
          <p>{(game.conference||scenario?.status==='available'&&scenario.conferenceGame)?'The result also changes the conference record. ':''}The result changes résumé evidence. CFP selection effects are undetermined.</p>
        </>:<p>No remaining matchup is listed in the available schedule.</p>}
        <Link href={`/scenarios?team=${team.id}`} prefetch={false}>Explore What-If outcomes →</Link>
      </div>
    </div>
  </section>;
}
