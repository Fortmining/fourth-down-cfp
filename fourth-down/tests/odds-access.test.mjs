import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import ts from 'typescript';

function route(enabled=true, miss=false, admin=false){
 const source=readFileSync(new URL('../app/api/private/odds/route.ts',import.meta.url),'utf8');
 const compiled=ts.transpile(source,{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022});
 const calls=[];
 const dependencies={
  '../../../lib/postseason-odds':{oddsFailureCode:()=> 'cache-miss'},
  'next/server':{NextResponse:{json:(body,init)=>Response.json(body,init)}},
  '../../../lib/private-odds-auth':{privateOddsEnabled:()=>enabled},
  '../../../lib/odds-device-auth':{oddsAdmin:()=>admin},
  '../../../lib/team-detail':{espnTeamSource:async()=>({header:{id:'123',season:{year:2026},competitions:[{date:'2026-12-05T18:00:00Z'}]}}),normalizeTeamGame:()=>({date:'2026-12-05T18:00:00Z',status:'pre'})},
  '../../../lib/odds-matching':{easternGameDate:()=> '2026-12-05',matchOddsEvent:()=>({status:'matched',event:{id:'event'}})},
  '../../../lib/private-odds-cache':{privateOddsSnapshot:async(...args)=>{calls.push(args);assert.equal(args[2],true);if(miss)throw Error('Pregame odds were not captured for this game.');return {cached:true,provider:'fixture',observedAt:'2026-12-03T12:00:00Z',delaySeconds:300,events:[{id:'event'}],quotes:[{eventId:'event',american:'-110'}]};},probePrivateOddsCache:()=>{throw Error('admin only');}},
 };
 const exports={};new Function('require','exports',compiled)(name=>{assert.ok(dependencies[name],`unexpected dependency: ${name}`);return dependencies[name];},exports);
 return {GET:exports.GET,calls};
}
test('a new device without cookies or authorization can read matched game odds',async()=>{
 const {GET,calls}=route();const response=await GET(new Request('https://example.test/api/private/odds?date=2026-12-05&game=123'));
 assert.equal(response.status,200);assert.equal((await response.json()).quotes[0].american,'-110');assert.equal(response.headers.get('set-cookie'),null);assert.equal(calls.length,1);
});
test('device-free access preserves feature disable and admin-only bulk/probe boundaries',async()=>{
 assert.equal((await route(false).GET(new Request('https://example.test/api/private/odds?date=2026-12-05&game=123'))).status,404);
 const {GET,calls}=route();for(const query of ['date=2026-12-05','probe=cache','date=bad&game=123'])assert.equal((await GET(new Request('https://example.test/api/private/odds?'+query))).status,400);
 assert.equal(calls.length,0);
});

test('reloading an uncached game and reading admin bulk odds never enable capture',async()=>{
 const {GET,calls}=route(true,true,true);
 for(const query of ['date=2026-12-05&game=123','date=2026-12-05&game=123','date=2026-12-05'])assert.equal((await GET(new Request('https://example.test/api/private/odds?'+query))).status,503);
 assert.deepEqual(calls.map(args=>args[2]),[true,true,true]);
});
