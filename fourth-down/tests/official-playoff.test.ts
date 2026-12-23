import test from 'node:test';
import assert from 'node:assert/strict';
import {verifiedOfficialField,officialAdvancement,type OfficialField} from '../app/lib/official-playoff.ts';
import type {Game} from '../app/lib/tracker-types';
const now=Date.parse('2026-12-30T00:00:00Z'),field:OfficialField={season:2026,publishedAt:'2026-12-06T17:00:00Z',verifiedAt:'2026-12-06T18:00:00Z',sourceUrl:'https://collegefootballplayoff.com/test-fixture-not-a-real-field',teams:Array.from({length:12},(_,i)=>({id:String(i+1),seed:i+1,name:'Test '+(i+1)})),gameIds:{r1a:'101',qf2:'102'}};
const first:Game={id:'101',date:'2026-12-20T17:00:00Z',status:'post',completed:true,providerStatus:'STATUS_FINAL',name:'Synthetic test only',detail:'Final',broadcast:'',teams:[{id:'5',name:'Test 5',score:'14',winner:false,homeAway:'home',record:''},{id:'12',name:'Test 12',score:'21',winner:true,homeAway:'away',record:''}]};
test('official field requires a dated verified CFP publication and twelve unique sourced seeds',()=>{assert.equal(verifiedOfficialField(field,now),true);for(const bad of [{...field,publishedAt:null},{...field,sourceUrl:'https://example.com/'},{...field,teams:field.teams.slice(1)},{...field,teams:field.teams.map(t=>({...t,seed:1}))}]){assert.equal(verifiedOfficialField(bad,now),false);assert.deepEqual(officialAdvancement(bad,[first],now),{});}});
test('only a matching verified final advances; live, tied, mismatched or contradictory results never advance',()=>{assert.deepEqual(officialAdvancement(field,[first],now),{r1a:'12'});for(const bad of [{...first,status:'in'},{...first,completed:false},{...first,providerStatus:'STATUS_CANCELED'},{...first,id:'999'},{...first,date:'2027-01-01T00:00:00Z'},{...first,teams:first.teams.map(t=>({...t,score:'14'}))},{...first,teams:first.teams.map(t=>({...t,winner:false}))}])assert.deepEqual(officialAdvancement(field,[bad],now),{});const qf={...first,id:'102',teams:[{...first.teams[0],id:'4'},{...first.teams[1]}]};assert.deepEqual(officialAdvancement(field,[qf],now),{});assert.deepEqual(officialAdvancement(field,[first,qf],now),{r1a:'12',qf2:'12'});assert.deepEqual(officialAdvancement(field,[first,first],now),{});});

test('reviewed field advances all four first round winners after the live feed rolls over',async()=>{
 const {readFileSync}=await import('node:fs');const manifest=JSON.parse(readFileSync(new URL('../app/data/official-playoff-2026.json',import.meta.url),'utf8')) as OfficialField;
 const {mergeOfficialGames,officialResults}=await import('../app/lib/official-playoff.ts');
 assert.equal(Object.keys(manifest.gameIds).length,11);
 const old=manifest.archivedFinals![0];
 const stale={...old,status:'pre',completed:false};
 const result=officialResults(manifest,mergeOfficialGames(manifest,[],[stale]),now);
 assert.deepEqual(result.picks,{r1a:'251',r1b:'252',r1c:'2294',r1d:'2390'});
 assert.equal(result.finals.r1b.teams.find(t=>t.id==='252')?.score,'31');
 for(const slot of ['qf1','qf2','qf3','qf4'])assert.equal(result.finals[slot],undefined);
 const extra={...old,id:manifest.gameIds.qf2,date:'2026-12-29T17:00Z',providerStatus:'STATUS_FINAL_OT',teams:[{...old.teams[0],id:'154',winner:false,score:'21'},{...old.teams[1],id:'251',winner:true,score:'24'}]};
 assert.equal(officialResults(manifest,[...Object.values(result.finals),extra],now).picks.qf2,'251');
});
