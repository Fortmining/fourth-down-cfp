import {test} from 'node:test';import assert from 'node:assert/strict';import {normalizeGameProbability} from '../app/lib/game-probability.ts';
const competition={competitors:[{homeAway:'away',team:{id:'2633'}},{homeAway:'home',team:{id:'238'}}]},ids=new Set(['1','2']);
test('supplied home model keeps zero, ties, identity, corrections and associated play order',()=>{
 const result=normalizeGameProbability([{playId:'1',homeWinPercentage:0,tiePercentage:0},{playId:'2',homeWinPercentage:.6,tiePercentage:.1},{playId:'2',homeWinPercentage:.65,tiePercentage:.1}],competition,ids)!;
 assert.equal(result.homeTeamId,'238');assert.equal(result.awayTeamId,'2633');assert.equal(result.points[0].away,1);assert.equal(result.points[1].home,.65);assert.ok(Math.abs(result.points[1].away-.25)<1e-8);assert.equal(result.points.length,2);
});
test('unsupported percentages, unmatched plays, malformed tie values and ambiguous home teams stay absent',()=>{
 for(const value of [NaN,Infinity,-.1,1.1,'0.5',null])assert.equal(normalizeGameProbability([{playId:'1',homeWinPercentage:value}],competition,ids),null);
 assert.equal(normalizeGameProbability([{playId:'unknown',homeWinPercentage:.5}],competition,ids),null);
 assert.equal(normalizeGameProbability([{playId:'1',homeWinPercentage:.8,tiePercentage:.3}],competition,ids),null);
 assert.equal(normalizeGameProbability([{playId:'1',homeWinPercentage:.5}],{competitors:[competition.competitors[1],competition.competitors[1]]},ids),null);
});
