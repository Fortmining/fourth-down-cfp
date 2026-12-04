import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
process.env.NEXT_PUBLIC_FOURTH_DOWN_PULSE_RSS='headlines-v1';
const {parseNewsFeed}=await import('../app/lib/news-pulse-ingestion.ts');
const {pulseNewsEvents}=await import('../app/lib/pulse-news-alerts.ts');
const {defaultAlertPreferences,selectedEvent}=await import('../app/lib/alerts.ts');
const now=Date.parse('2026-12-04T21:00:00Z');
const items=parseNewsFeed(readFileSync(new URL('./fixtures/pulse-tennessee-20261204.xml',import.meta.url),'utf8'),'official-tennessee',now);
const packet={version:1 as const,mode:'live' as const,items,sources:[],pushDelivery:false as const,evaluatedAt:new Date(now).toISOString()};
test('Heupel December 3 USA Today / All-SEC announcement survives official feed ingestion, school matching and dispatch classification',()=>{
 const story=items.find(i=>i.url.includes('heupel-named-george-munger'));assert.ok(story);assert.deepEqual(story.teamIds,['2633']);assert.equal(story.summary,undefined);
 const events=pulseNewsEvents(packet,now);const event=events.find(e=>e.title===story.title);assert.ok(event);assert.deepEqual(event.types,['newsTeam']);assert.ok(event.expiresAt!>now);
 const p={...defaultAlertPreferences(),favorites:[{id:'2633',name:'Tennessee Volunteers'}]};assert.equal(selectedEvent(event,p),true);assert.equal(selectedEvent(event,{...p,pulseNews:{teamNews:false,playerAvailability:true,rosterRecruiting:false,nationalNews:true}}),false);
 assert.equal(pulseNewsEvents({...packet,items:[story,story]},now).filter(e=>e.title===story.title).length,1);
});
test('confirmed awards, All-Conference selections and Heisman finalists classify; predictions and stale stories stay quiet',()=>{
 const base=items.find(i=>i.url.includes('heupel-named-george-munger'))!;
 for(const title of ['Tennessee Player Named SEC Player of the Year','Tennessee Announces All-SEC Selections','Heisman Trophy Finalists Announced']){
  const events=pulseNewsEvents({...packet,items:[{...base,title}]},now);assert.equal(events.length,1,title);
 }
 for(const title of ['Could Tennessee Win Coach of the Year?','Heisman predictions: who might win?'])assert.equal(pulseNewsEvents({...packet,items:[{...base,title}]},now).length,0);
 assert.equal(pulseNewsEvents({...packet,items:[{...base,publishedAt:'2026-11-30T12:00:00Z'}]},now).length,0);
});
