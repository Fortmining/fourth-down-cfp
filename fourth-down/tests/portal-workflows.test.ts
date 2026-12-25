import test from 'node:test';
import assert from 'node:assert/strict';
import {buildNationalPortal,positionMoves,retainLastGood,transferStatus} from '../app/lib/portal-national.ts';
import {pulseNewsEvents} from '../app/lib/pulse-news-alerts.ts';
import {pulseNewsEnabled} from '../app/lib/pulse-news-preferences.ts';

const move={name:'A Player',position:'QB',origin:'Alpha',destination:'Beta',date:'2026-01-02T00:00:00Z'};
const none={count:0,examples:[]};
const now=Date.parse('2026-12-20T12:00:00Z');
const loaded={team:'1',year:2026,observedAt:now/1000-60,inLatest:true,stale:false,incoming:none,outgoing:{count:1,examples:[move]}};

test('position moves count listed records without rating them',()=>{
  assert.deepEqual(positionMoves([move,{position:''}],[move]),
    [{position:'QB',incoming:1,outgoing:1},{position:'Unlisted',incoming:1,outgoing:0}]);
});
test('status never claims enrollment or withdrawal',()=>{
  assert.equal(transferStatus(move),'Reported destination');
  assert.equal(transferStatus({destination:''}),'Departure reported, destination undisclosed');
});
test('total outage retains labelled records and recovery clears the label',()=>{
  const good=buildNationalPortal(['1'],[loaded],now),down=buildNationalPortal(['1'],[],now);
  const held=retainLastGood(good,down);
  assert.deepEqual([held.records.length,held.refreshFailed,held.coverage.complete],[1,true,false]);
  assert.equal(retainLastGood(held,down).records.length,1);
  assert.equal(retainLastGood(held,good).refreshFailed,undefined);
  assert.equal(retainLastGood(undefined,down).records.length,0);
});
test('transfer records carry no grade or rating',()=>{
  const data=buildNationalPortal(['1'],[loaded],now);
  assert.doesNotMatch(JSON.stringify(data),/grade|rating|score|stars/i);
});

const story=(id:string,title:string)=>({id,sourceId:'espn-ncf',sourceName:'ESPN',title,url:'https://www.espn.com/college-football/story/_/id/'+id,
  publishedAt:new Date(now-60_000).toISOString(),teamIds:['2633'],kind:'news',contentEvidence:{resourceType:'article'},matchEvidence:[],state:'active'});
const events=(titles:string[])=>pulseNewsEvents({mode:'live',items:titles.map((t,i)=>story(String(i+1),t))} as any,now);

test('favorite-team Pulse: repeated portal reports make one opt-in event; speculation makes none',()=>{
  const title='Jordan Sample enters the transfer portal';
  const first=events([title,title]);
  assert.equal(first.length,1);
  assert.deepEqual([first[0].types,first[0].teamIds],[['newsRecruiting'],['2633']]);
  assert.equal(events([title])[0].id,first[0].id);
  assert.equal(events(['Jordan Sample could enter the transfer portal']).length,0);
  assert.equal(pulseNewsEnabled('newsRecruiting'),false);
});
