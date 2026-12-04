import assert from 'node:assert/strict';
import {test} from 'node:test';
import {authorizedPlayerImage,espnHeadshotUrl,playerImageSources,type ImagePermissions} from '../app/lib/player-images.ts';
import {identifyStatsPlayers,type PlayerRoster} from '../app/lib/player-identities.ts';
const grant={url:espnHeadshotUrl('123')!,permissionUrl:'https://example.org/permission',rightsHolder:'Example rights holder',reviewedAt:'2026-01-01',attribution:'Photo credit'};

test('confirmed ESPN identities use their exact athlete URL; malformed IDs cannot acquire a photo',()=>{
 assert.equal(authorizedPlayerImage('123'),null);
 assert.deepEqual(playerImageSources('123','team.svg'),[espnHeadshotUrl('123'),'team.svg']);
 assert.deepEqual(playerImageSources(undefined,'team.svg'),['team.svg']);
 assert.equal(espnHeadshotUrl('../123'),null);
 assert.equal(espnHeadshotUrl('123?anything'),null);
});
test('only documented current grants resolve; missing, expired and unsafe grants fail closed',()=>{
 const registry:ImagePermissions={'123':grant};
 assert.equal(authorizedPlayerImage('123',registry)?.url,grant.url);
 assert.deepEqual(playerImageSources('123','team.svg',registry),[grant.url,'team.svg']);
 for(const bad of [{permissionUrl:''},{rightsHolder:''},{reviewedAt:'invalid'},{expiresAt:'invalid'},{expiresAt:'2020-01-01'},{url:'javascript:alert(1)'},{url:espnHeadshotUrl('456')!}])assert.equal(authorizedPlayerImage('123',{'123':{...grant,...bad}}),null);
 assert.equal(authorizedPlayerImage('456',registry),null);
});
test('identity requires explicit ID and roster confirmation, never a name-only match',()=>{
 const roster:PlayerRoster={season:2026,capturedAt:'2026-11-30',source:'test',officialIds:{'school-1':'123'},players:[{espnId:'123',name:'First Player',jersey:'1',position:'QB'}]};
 const edition={season:2026,capturedAt:'2026-11-30',source:'test',players:[{id:'123',name:'First Player',groups:{}},{id:'school-1',name:'First Player',jersey:'1',groups:{}},{id:'other',name:'First Player',groups:{}},{id:'123',name:'Wrong Person',groups:{}},{id:'school-1',name:'First Player',jersey:'2',groups:{}}]};
 assert.deepEqual(identifyStatsPlayers(edition,roster)!.players.map(p=>p.espnId),['123','123',undefined,undefined,undefined]);
 assert.equal(identifyStatsPlayers({...edition,season:2025},roster)?.players[0].espnId,undefined);
});

test('confirmed CFBD IDs tolerate display-name aliases but cannot cross roster or season boundaries',()=>{
 const roster:PlayerRoster={season:2026,capturedAt:'2026-11-30',source:'test',officialIds:{},players:[{espnId:'123',name:'Giovanni Richardson',jersey:'1',position:'QB'}]};
 const edition={season:2026,capturedAt:'2026-11-30',source:'test',players:[{id:'123',idProvider:'cfbd' as const,name:'Gio Richardson',groups:{}},{id:'456',idProvider:'cfbd' as const,name:'Giovanni Richardson',groups:{}}]};
 assert.deepEqual(identifyStatsPlayers(edition,roster)!.players.map(p=>p.espnId),['123',undefined]);
 assert.equal(identifyStatsPlayers(edition,{...roster,season:2025})!.players[0].espnId,undefined);
});

test('official alternatives follow ESPN and precede the final logo',()=>{
 const official='https://images.sidearmdev.com/resize?url=https%3A%2F%2Futsports.com%2Fimages%2F2026%2Fplayer.jpg';
 assert.deepEqual(playerImageSources('123','team.svg',{},[official,espnHeadshotUrl('456')!,'http://unsafe/photo.jpg']),[espnHeadshotUrl('123'),official,'team.svg']);
});
