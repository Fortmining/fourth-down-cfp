import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {defaultAlertPreferences} from '../app/lib/alerts.ts';
import {homeSlate} from '../app/lib/home-slate.ts';
import {officialResults,type OfficialField} from '../app/lib/official-playoff.ts';
import {playoffGames,resolveSlot} from '../app/lib/bracket-predictor.ts';
import type {Game} from '../app/lib/tracker-types';

const field=JSON.parse(readFileSync(new URL('../app/data/official-playoff-2026.json',import.meta.url),'utf8')) as OfficialField;
const first=field.archivedFinals![0];
const now=Date.parse('2027-01-28T00:00Z');

test('a selected favorite has priority, with schedule fallback and authoritative live scores',()=>{
 const prefs=defaultAlertPreferences();
 const team=first.teams[0];
 prefs.favorites=[{id:team.id,name:team.name}];
 const elsewhere={...field.archivedFinals![1],status:'in',completed:false};
 const next={...first,id:'900',status:'pre',detail:'Scheduled',completed:false,date:'2027-01-29T20:00Z'};
 const live={...next,status:'in',detail:'Third quarter'};
 assert.equal(homeSlate([elsewhere,first],prefs,team.id,[],now,[next]).game,next);
 assert.equal(homeSlate([elsewhere,first,live],prefs,team.id,[],now,[next]).game,live);
 assert.equal(homeSlate([elsewhere,first],prefs,'',[],now).game,elsewhere);
 assert.equal(homeSlate([elsewhere],prefs,team.id,[],now).game,undefined);
});

test('temporary follows expire and the featured game is not duplicated',()=>{
 const prefs=defaultAlertPreferences();
 const other=field.archivedFinals![1];
 prefs.following={enabled:true,items:[{id:other.id,kind:'game',name:other.name,duration:'game',gameId:other.id,createdAt:now-100,expiresAt:now+100}]};
 const selection=(t:number)=>homeSlate([first,other],prefs,first.teams[0].id,[],t);
 assert.deepEqual(selection(now).watched,[other]);
 assert.deepEqual(selection(now).around,[]);
 assert.deepEqual(selection(now+100).watched,[]);
 assert.deepEqual(selection(now+100).around,[other]);
});

test('official bracket advances verified winners through all 11 games, withholding live results',()=>{
 const games=[...field.archivedFinals!];
 const seeds=field.teams.slice().sort((a,b)=>a.seed-b.seed).map(t=>t.id);
 for(const round of playoffGames.slice(4)){
  const {picks}=officialResults(field,games,now);
  const a=resolveSlot(round.a,seeds,picks),b=resolveSlot(round.b,seeds,picks);
  assert.ok(a&&b&&a!==b);
  const final:Game={...first,id:field.gameIds[round.id],date:'2027-01-01T12:00:00Z',teams:[
   {...first.teams[0],id:a,score:'23',winner:false},
   {...first.teams[1],id:b,score:'24',winner:true}
  ]};
  assert.equal(officialResults(field,[...games,{...final,status:'in',completed:false}],now).picks[round.id],undefined);
  games.push(final);
  assert.equal(officialResults(field,games,now).picks[round.id],b);
 }
 assert.equal(Object.keys(officialResults(field,games,now).picks).length,11);
});
