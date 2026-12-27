import test from 'node:test';
import assert from 'node:assert/strict';
import {buildNationalPortal,includeSnapshot,filterTransfers} from '../app/lib/portal-national.ts';
import {previewPublicRead,readPublicTeam} from '../app/lib/public-team-view.ts';

const move={year:2026,name:'A Player',position:'QB',origin:'Alpha',destination:'Beta',date:'2026-01-02T00:00:00Z'};
const none={count:0,examples:[]};
const now=2_000_000_000_000,observedAt=now/1000-60;
const team=(id:string,extra:object)=>({team:id,year:2026,observedAt,inLatest:true,stale:false,incoming:none,outgoing:none,...extra});

test('both sides of one move become one linked record',()=>{
  const data=buildNationalPortal(['1','2'],[team('1',{outgoing:{count:1,examples:[move]}}),team('2',{incoming:{count:1,examples:[move]}})],now);
  assert.equal(data.records.length,1);
  assert.deepEqual([data.records[0].originId,data.records[0].destinationId],['1','2']);
  assert.equal(data.coverage.complete,true);
});
test('truncated, missing and stale summaries are never labelled complete',()=>{
  const data=buildNationalPortal(['1','2'],[team('1',{observedAt:observedAt-48*3600,outgoing:{count:21,examples:[move]}})],now);
  assert.deepEqual([data.coverage.complete,data.coverage.truncatedTeams,data.coverage.staleTeams,data.coverage.missing],[false,1,1,['2']]);
  assert.equal(data.teams[0].outgoing,21);
});
test('national search and filters',()=>{
  const rows=[{...move,originId:'1'},{...move,name:'José Other',position:'',destination:''}];
  const base={query:'',position:'',destination:'' as const};
  assert.equal(filterTransfers(rows,{...base,query:'jose'}).length,1);
  assert.equal(filterTransfers(rows,{...base,position:'Unlisted'}).length,1);
  assert.equal(filterTransfers(rows,{...base,destination:'undisclosed'}).length,1);
  assert.equal(filterTransfers(rows,base,new Set(['1'])).length,1);
  assert.equal(filterTransfers(rows,base,new Set(['9'])).length,0);
});
test('public read is Preview-only, unconfigured-only, and schema checked',async()=>{
  assert.equal(previewPublicRead({VERCEL_ENV:'preview'}),true);
  assert.equal(previewPublicRead({VERCEL_ENV:'production'}),false);
  assert.equal(previewPublicRead({VERCEL_ENV:'preview',PULSE_CFBD_READ:'approved-v1'}),false);
  const bad=await readPublicTeam('333',(async()=>Response.json({view:{version:1,team:'2',datasets:{}}})) as typeof fetch);
  assert.equal(bad.view,null);
});

test('current snapshot supplements 2026 history without duplicates and cannot replace fresher data',()=>{
 const prior=team('2',{outgoing:{count:40,examples:[move]}});
 const published={version:1 as const,programs:138,year:2027,observedAt,records:[
   {...move,year:2027,team:'2',direction:'outgoing' as const},
   {...move,year:2027,team:'145',direction:'incoming' as const}]};
 const rows=includeSnapshot([prior,{...prior,year:2027}],published);
 const national=buildNationalPortal(['2','145'],rows,now);
 assert.deepEqual(national.cycles,[2027,2026]);
 assert.equal(national.byYear?.[2026].partial,1);
 assert.equal(national.byYear?.[2027].partial,0);
 assert.equal(national.byYear?.[2027].programs,2);
 assert.equal(national.records.length,2);
 assert.equal(national.records.find(r=>r.year===2027)?.destinationId,'145');
 const newer={...prior,observedAt:observedAt+1,year:2027};
 assert.equal(includeSnapshot([newer],published).find(r=>r.team==='2'),newer);
 assert.deepEqual(includeSnapshot([prior],null),[prior]);
});
