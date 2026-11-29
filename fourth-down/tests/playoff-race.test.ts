import assert from 'node:assert/strict';
import {test} from 'node:test';
import {nextRaceGame,publishedCfp} from '../app/lib/playoff/race.ts';
import type {Game} from '../app/lib/tracker-types.ts';
import type {Poll} from '../app/lib/rankings.ts';

const now=Date.parse('2026-11-28T22:00:00Z');
const date='2026-11-29T01:00:00Z';
const poll={id:'cfp',season:2026,status:'available',date:'2026-11-24T00:00:00Z',
  teams:Array.from({length:25},(_,index)=>({teamId:String(index+1),rank:index+1}))} as Poll;

test('CFP edition is distinct from fallback polls and requires a complete dated edition',()=>{
  assert.equal(publishedCfp([poll],2026,now),poll);
  assert.equal(publishedCfp([{...poll,id:'ap'}],2026,now),undefined);
  assert.equal(publishedCfp([{...poll,date:null}],2026,now),undefined);
  assert.equal(publishedCfp([{...poll,teams:poll.teams.slice(1)}],2026,now),undefined);
  assert.equal(publishedCfp([poll],2025,now),undefined);
});

const scheduled={gameId:'1',date,opponent:'Opponent',opponentId:'2',conferenceGame:true};
const game={id:'1',date,status:'post',completed:true,teams:[{id:'2633',name:'Tennessee'},{id:'2',name:'Opponent'}]} as Game;

test('live games take priority and a newer final suppresses a scheduled snapshot row',()=>{
  assert.equal(nextRaceGame('2633',[],[scheduled],now)?.conference,true);
  assert.equal(nextRaceGame('2633',[game],[scheduled],now),undefined);
  assert.equal(nextRaceGame('2633',[{...game,completed:false,status:'in'}],[scheduled],now)?.live,true);
  assert.equal(nextRaceGame('2633',[],[{...scheduled,date:'2026-11-27'}],now),undefined);
  assert.equal(nextRaceGame('2633',[],[],now),undefined);
});
