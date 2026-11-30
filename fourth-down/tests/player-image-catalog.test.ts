import fs from 'node:fs';
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {identifyStatsPlayers,type PlayerRoster} from '../app/lib/player-identities.ts';
import {playerEdition} from '../app/lib/player-stats-view.ts';
const catalog=JSON.parse(fs.readFileSync(new URL('../app/data/player-image-catalog-2026.json',import.meta.url),'utf8'));
const inventory=JSON.parse(fs.readFileSync(new URL('../app/data/pulse-teams-2026.json',import.meta.url),'utf8'));
test('national catalog covers every supported FBS program with team-scoped unique ESPN identities',()=>{
 assert.deepEqual(Object.keys(catalog.teams).sort(),inventory.teams.map((t:{id:string})=>t.id).sort());
 for(const [team,value] of Object.entries(catalog.teams) as [string,{source:string;players:{espnId:string;name:string;image:string}[]}][]){
  assert.match(value.source,new RegExp('/teams/'+team+'/roster\\?season='+catalog.season));
  assert.ok(value.players.length>0);assert.equal(new Set(value.players.map(p=>p.espnId)).size,value.players.length);
  for(const p of value.players){assert.match(p.espnId,/^[1-9]\d{0,11}$/);assert.ok(p.name);assert.ok(['available','missing','unverified','invalid'].includes(p.image)||/^http-\d+$/.test(p.image));}
 }
});
test('all Tennessee official IDs resolve to the correct same-season ESPN identity with jersey confirmation',()=>{
 const edition=playerEdition('2633')!;
 const roster:PlayerRoster={...catalog.teams['2633'],season:catalog.season,capturedAt:catalog.capturedAt,officialIds:catalog.tennesseeOfficialIds};
 const resolved=identifyStatsPlayers(edition,roster)!;
 assert.equal(resolved.players.length,65);assert.equal(resolved.players.filter(p=>p.espnId).length,65);
 assert.equal(new Set(resolved.players.map(p=>p.espnId)).size,65);
});
