import {test} from 'node:test';
import assert from 'node:assert/strict';
import {defaultAlertPreferences,selectedEvent} from '../app/lib/alerts.ts';
import type {NewsItem,NewsPacket} from '../app/lib/news-pulse.ts';
import {pulseNewsEvents} from '../app/lib/pulse-news-alerts.ts';
import {parseSecAvailability} from '../app/lib/sec-availability.ts';

const now = Date.parse('2026-11-28T23:30:00Z');
const article = (sourceId: string, title: string): NewsItem => ({
  id:sourceId+'-fixture',sourceId,sourceName:sourceId,kind:'news',football:true,teamIds:['2633'], title,
  clusterId:'item:'+sourceId,matchEvidence:[],url:'https://example.com/article',
  publishedAt:'2026-11-28T23:00:00Z',updatedAt:'2026-11-28T23:00:00Z',
  contentEvidence:{url:'https://example.com/article',resourceId:'fixture',resourceType:'article',verifiedAt:'2026-11-28T23:00:00Z'},
});
const packet = (items: NewsItem[]): NewsPacket => ({
  version:1,mode:'live',items,sources:[],pushDelivery:false,evaluatedAt:new Date(now).toISOString(),
});
const report = (status: string,postedTime='17:10:00') => parseSecAvailability({'10003628':{
  conferenceTimeZone:'CT',publishDate:'2026-11-28',postedTime,
  games:[{teamName:'Tennessee',rows:[{name:'RB #18 Example Runner',status,exemptStatus:'NonExempt'}]}],
}},now);

test('Tennessee availability matches two publishers and one official report, and meaningful status changes have independent IDs',()=>{
  const espn=article('espn-ncf','Tennessee RB Example Runner ruled out with ankle injury');
  const yahoo=article('yahoo-cfb','Tennessee running back Example Runner will miss game with ankle injury');
  const reported=pulseNewsEvents(packet([espn,yahoo]),now);
  const verified=pulseNewsEvents(packet([espn,yahoo]),now,report('Out'));
  assert.equal(reported.length,1);
  assert.equal(verified.length,1);
  assert.match(reported[0].body,/Reported player availability/);
  assert.match(verified[0].body,/Official SEC availability/);
  assert.equal(verified[0].url,'/team/2633#availability');
  assert.equal(reported[0].id,verified[0].id);
  assert.notEqual(pulseNewsEvents(packet([espn]),now,report('Available'))[0].id,verified[0].id);
  const preferences=defaultAlertPreferences();
  assert.equal(selectedEvent(verified[0],preferences),false);
  preferences.favorites=[{id:'2633',name:'Tennessee'}];
  assert.equal(selectedEvent(verified[0],preferences),true);
  preferences.pulseNews!.playerAvailability=false;
  assert.equal(selectedEvent(verified[0],preferences),false);
});

test('portal stories stay out of breaking news, rumors stay quiet, and qualifying news opens an in-app article',()=>{
  const articles=[
    article('espn-ncf','Tennessee RB Example Runner enters transfer portal'),
    article('fox-cfb','Tennessee RB Example Runner could miss game with ankle injury'),
    article('ncaa-fbs','Tennessee fires Alex Example as head coach'),
    article('yahoo-cfb','College Football Playoff approves expanded format'),
  ];
  const events=pulseNewsEvents(packet(articles),now);
  const preferences=defaultAlertPreferences();
  preferences.favorites=[{id:'2633',name:'Tennessee'}];
  assert.deepEqual(events.map(event=>event.types[0]),['newsRecruiting','newsTeam','newsNational']);
  assert.deepEqual(events.filter(event=>selectedEvent(event,preferences)).map(event=>event.types[0]),['newsTeam','newsNational']);
  assert.equal(events[1].url,'/pulse/story/ncaa-fbs/ncaa-fbs-fixture');
  assert.deepEqual(pulseNewsEvents(packet(articles),now+3*3600_000),[]);
});

test('official rows preserve Chicago publication time and skip unsupported rows',()=>{
  assert.deepEqual(report('Out'),[{teamId:'2633',player:'Example Runner',matchup:'10003628',status:'out',publishedAt:Date.parse('2026-11-28T23:10:00Z')}]);
  assert.deepEqual(report('Exempt'),[]);
  assert.deepEqual(report('Out','19:00:00'),[]);
});

test('an official SEC report can alert on a sourced yardage leader without a publisher story',()=>{
  const leaders=new Set(['2633:examplerunner']);
  const out=report('Out');
  assert.equal(pulseNewsEvents(packet([]),now,out,leaders).length,1);
  assert.equal(pulseNewsEvents(packet([]),now,report('Available'),leaders).length,0);
  assert.equal(pulseNewsEvents(packet([]),now,report('Available'),leaders,out).length,1);
});


test('historical Brandon report qualified after ingestion, not before publication or after expiry',()=>{
 const published='2026-11-30T16:19:17.000Z',ingested=Date.parse('2026-11-30T16:30:32.920Z');
 const item={...article('yahoo-cfb','Tennessee QB Faizon Brandon out for season, CFP with knee injury'),publishedAt:published,updatedAt:published,observedAt:new Date(ingested).toISOString(),credit:'The Tennessean'};
 const events=pulseNewsEvents(packet([item]),ingested);assert.equal(events.length,1);assert.deepEqual(events[0].teamIds,['2633']);assert.deepEqual(events[0].types,['newsAvailability']);assert.equal(events[0].observedAt,Date.parse(published));
 assert.deepEqual(pulseNewsEvents(packet([item]),Date.parse(published)-1),[]);assert.deepEqual(pulseNewsEvents(packet([item]),Date.parse(published)+2*3600_000),[]);
 assert.deepEqual(pulseNewsEvents(packet([{...item,state:'conflicted'}]),ingested),[]);
});
