import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import ts from 'typescript';
const power=JSON.parse(readFileSync(new URL('../app/data/power-rankings-2026.json',import.meta.url)));
const heisman=JSON.parse(readFileSync(new URL('../app/data/heisman-race-2026.json',import.meta.url)));
const ids=new Set(power.latest.teams.map(t=>t.id));
const compiled=ts.transpile(readFileSync(new URL('../app/lib/insights-reader.ts',import.meta.url),'utf8'),{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022});const out={};
new Function('require','exports',compiled)(name=>name==='next/cache'?{unstable_cache:f=>f}:name==='./cfbd-http-reader'?{readerConfig:()=>({enabled:false})}:name==='./pulse-teams'?{isPulseTeam:id=>ids.has(id)}:name.includes('power-rankings')?power:name.includes('heisman-race')?heisman:{},out);
test('published Power Rankings have every FBS identity exactly once, correct movement and complete rank permutations',()=>{
 assert.equal(power.latest.teams.length,138);assert.equal(out.validInsights(power,'power'),true);
 for(let i=0;i<power.snapshots.length;i++){
  const s=power.snapshots[i];assert.deepEqual(s.teams.map(t=>t.rank).sort((a,b)=>a-b),Array.from({length:138},(_,j)=>j+1));assert.equal(s.teams.length,s.epaGames?138:0);
  assert.ok(Date.parse(s.through)<Date.parse(s.asOf));
  if(i){const previous=new Map(power.snapshots[i-1].teams.map(t=>[t.id,t.rank]));for(const row of s.teams)assert.equal(row.movement,previous.get(row.id)-row.rank);}
 }
 assert.equal(power.backtest.trainingSeason,2024);assert.equal(power.backtest.validationSeason,2025);assert.equal(power.backtest.holdoutSeason,2026);assert.ok(power.backtest.holdout.games>400);
 assert.ok(power.backtest.holdout.mae<power.backtest.baselines.homeOnly.mae);
});
test('Heisman snapshots use ten unique athlete identities and genuine pre-cutoff game performances',()=>{
 assert.equal(out.validInsights(heisman,'heisman'),true);assert.equal(heisman.officialAnnouncement,null);
 for(const s of heisman.snapshots){assert.equal(s.contenders.length,10);for(const p of s.contenders){assert.ok(ids.has(p.teamId));assert.ok(p.recent.every(g=>Date.parse(g.date)<Date.parse(s.asOf)));assert.match(p.headshot||'',new RegExp('/'+p.id+'\\.png$'));assert.ok(Object.values(p.stats).every(Number.isFinite));}}
});
test('private refresh validation rejects partial FBS tables, mismatched models and future-dated snapshots',()=>{
 for(const mutate of [p=>p.latest.teams.pop(),p=>p.model='unverified-model',p=>p.generatedAt='2099-01-01',p=>p.latest.teams[0].rating=null]){const p=structuredClone(power);mutate(p);assert.equal(out.validInsights(p,'power'),false);}
});
