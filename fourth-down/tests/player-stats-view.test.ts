import assert from 'node:assert/strict';
import {test} from 'node:test';
import {playerArtwork,playerEdition,playerGroup} from '../app/lib/player-stats-view.ts';

test('Tennessee cards and profiles share the official dated edition and exact player identity',()=>{
 const edition=playerEdition('2633')!;
 const cards=playerGroup(edition.players,'Passing');
 const george=cards.find(({player})=>player.name==='George MacIntyre')!;
 const profile=edition.players.find(player=>player.id===george.player.id)!;
 assert.equal(george.metrics,profile.groups.Passing);
 assert.equal(george.metrics[0].value,1206);
 assert.equal(profile.jersey,'12');
 assert.equal(cards.find(({player})=>player.name==='Faizon Brandon')?.metrics[0].value,732);
 assert.equal(playerGroup(edition.players,'Defense').length,59);
 assert.match(edition.through!,/Vanderbilt/);
});

test('CFBD keeps stable player identities across groups and has no invented defense totals',()=>{
 const edition=playerEdition('2',{year:2026,observedAt:1795529843,value:{leaders:[
  {id:'1',name:'First Player',category:'passing',yards:1041},
  {id:'2',name:'Second Player',category:'passing',yards:732},
  {id:'2',name:'Second Player',category:'rushing',yards:307},
 ]}})!;
 assert.equal(edition.players.length,2);
 assert.equal(playerGroup(edition.players,'Rushing')[0].player.groups.Passing?.[0].value,732);
 assert.equal(playerGroup(edition.players,'Defense').length,0);
 assert.equal(edition.through,undefined);
});

test('artwork uses verified identities, then team art and initials',()=>{
 const george=playerEdition('2633')!.players.find(player=>player.name==='George MacIntyre')!;
 assert.deepEqual(playerArtwork(george,'team.svg'),['team.svg']);
 assert.deepEqual(playerArtwork(george),[]);
 assert.deepEqual(playerArtwork({...george,espnId:'123456'},'team.svg'),['https://a.espncdn.com/i/headshots/college-football/players/full/123456.png','team.svg']);
});
