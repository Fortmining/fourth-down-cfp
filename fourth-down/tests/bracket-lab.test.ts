import assert from 'node:assert/strict';
import {test} from 'node:test';
import {importField,placeTeam} from '../app/lib/bracket-lab.ts';
import {cleanBracketPicks,playoffGames} from '../app/lib/bracket-predictor.ts';

test('imports 12 slots without duplicates, unknown qualifiers, or invalid seeds',()=>{
 const seeds=importField([{id:'tenn',seed:5},{id:'tenn',seed:6},{id:'tbd',seed:12},{id:'tex',seed:0}],new Set(['tenn','tex']));
 assert.equal(seeds.length,12);
 assert.deepEqual(seeds.filter(Boolean),['tenn']);
 assert.equal(seeds[4],'tenn');
});

test('placing, swapping and clearing teams preserves one slot per team and clears invalid paths',()=>{
 const seeds=Array.from({length:12},(_,i)=>String(i+1));
 const moved=placeTeam(seeds,0,'5');
 assert.equal(moved[0],'5');
 assert.equal(moved[4],'1');
 assert.equal(new Set(moved).size,12);
 const picks={r1a:'5',qf2:'5',r1b:'8'};
 assert.deepEqual(cleanBracketPicks(moved,picks),{r1b:'8'});
 assert.equal(placeTeam(moved,0,'')[0],'');
 assert.equal(placeTeam(placeTeam(moved,0,''),0,'12')[11],'');
});

test('2026 opening-round winners feed the fixed bye slots',()=>{
 for(const [host,visitor,bye] of [[5,12,4],[8,9,1],[6,11,3],[7,10,2]]){
  const game=playoffGames.find(g=>g.round===0&&'seed' in g.a&&g.a.seed===host)!;
  assert.ok('home' in game&&game.home);
  assert.ok('seed' in game.b&&game.b.seed===visitor);
  assert.ok(playoffGames.some(g=>g.round===1&&'seed' in g.a&&g.a.seed===bye&&'w' in g.b&&g.b.w===game.id));
 }
});
