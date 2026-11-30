import assert from 'node:assert/strict';
import {test} from 'node:test';
import {createSimulation,runCounts} from '../app/lib/bracket-lab-simulation.ts';
const seeds=Array.from({length:12},(_,index)=>String(index+1));
const ratings=Object.fromEntries(seeds.map((team,index)=>[team,0.9-index/20]));

test('each run count preserves round totals, byes and pair denominators',()=>{
 for(const runs of runCounts){
  const sim=createSimulation({seeds,ratings,runs,seed:2026});
  assert.equal(sim.step(1000),1000);
  sim.step(runs);
  const {completed,totals,pairs}=sim.result();
  assert.equal(completed,runs);
  for(const [round,slots] of [['quarterfinal',8],['semifinal',4],['final',2],['champion',1]] as const){
   assert.equal(Object.values(totals).reduce((sum,row)=>sum+row[round],0),runs*slots);
  }
  assert.equal(totals['4'].quarterfinal,runs);
  assert.equal(pairs.reduce((sum,pair)=>sum+pair.meetings,0),runs*11);
  assert.ok(pairs.every(pair=>pair.aWins<=pair.meetings));
 }
});

test('seeded run is reproducible across batch boundaries, rejects invalid fields',()=>{
 const input={seeds,ratings,runs:1000,seed:2026};
 const a=createSimulation(input),b=createSimulation(input);
 a.step(1000);
 b.step(200);
 b.step(800);
 assert.deepEqual(a.result(),b.result());
 assert.throws(()=>createSimulation({...input,seeds:[...seeds.slice(1),seeds[1]]}));
 assert.throws(()=>createSimulation({...input,ratings:{}}));
 assert.throws(()=>createSimulation({...input,runs:2}));
});
