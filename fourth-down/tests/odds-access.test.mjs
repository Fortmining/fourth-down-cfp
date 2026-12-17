import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import ts from 'typescript';
function route(enabled=true, miss=false){
 const compiled=ts.transpile(readFileSync(new URL('../app/api/private/odds/route.ts',import.meta.url),'utf8'),{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022});
 const calls=[];
 const dependencies={
  '../../../lib/private-odds-auth':{privateOddsEnabled:()=>enabled},
  '../../../lib/odds-matching':{easternGameDate:()=> '2026-12-05'},
  '../../../lib/the-odds-api-store':{readOddsApiGame:async(id)=>{calls.push(id);return {provider:'The Odds API',quotes:miss?[]:[{startsAt:'2026-12-05T18:00Z',american:'-110'}]};}},
 };
 const exports={};new Function('require','exports',compiled)(name=>{assert.ok(dependencies[name],`unexpected dependency: ${name}`);return dependencies[name];},exports);
 return {GET:exports.GET,calls};
}
const req=q=>new Request('https://example.test/api/private/odds?'+q);
test('public per-game display only reads new namespace and refuses unrelated date',async()=>{
 const {GET,calls}=route();const r=await GET(req('date=2026-12-05&game=123'));assert.equal((await r.json()).quotes[0].american,'-110');assert.equal(r.headers.get('cache-control'),'private, no-store');
 assert.deepEqual((await (await GET(req('date=2026-12-06&game=123'))).json()).quotes,[]);assert.deepEqual(calls,['123','123']);
});
test('no bulk reads, probes, or provider calls on repeated cache miss',async()=>{
 const {GET,calls}=route(true,true);for(const q of ['date=2026-12-05','probe=cache','game=x&date=2026-12-05'])assert.equal((await GET(req(q))).status,400);
 for(let i=0;i<2;i++)assert.deepEqual((await (await GET(req('date=2026-12-05&game=123'))).json()).quotes,[]);
 assert.deepEqual(calls,['123','123']);assert.equal((await route(false).GET(req('date=2026-12-05&game=123'))).status,404);
});
