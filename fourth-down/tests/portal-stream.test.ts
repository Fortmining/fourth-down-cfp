import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
import {defaultAlertPreferences,selectedEvent} from '../app/lib/alerts.ts';
import {pulseTeams} from '../app/lib/pulse-teams.ts';
import {buildBoard,seasons} from '../app/lib/portal-board.ts';
import type {NewsItem,NewsPacket} from '../app/lib/news-pulse.ts';

process.env.NEXT_PUBLIC_FOURTH_DOWN_PULSE_RSS='headlines-v1';
const {parseNewsFeed}=await import('../app/lib/news-pulse-ingestion.ts');
const {portalRoster,reducePortal,currentMoves,portalAlerts}=await import('../app/lib/portal-stream.ts');
const {pulseNewsEvents}=await import('../app/lib/pulse-news-alerts.ts');
const now=Date.parse('2026-12-28T18:00:00Z');
const stamp=new Date(now-60000).toISOString();
const roster=portalRoster(pulseTeams.map((t,i)=>({teamId:t.id,espnId:String(700000+i),name:'Alex Example',position:'RB'})),2026);
const title='Tennessee Volunteers RB Alex Example plans to enter the transfer portal';
function article(headline=title,id='one',at=stamp){
 const rss='<rss><channel><item><author>Test Sports</author><title><![CDATA['+headline+']]></title><link>https://sports.yahoo.com/college-football/articles/'+id+'.html</link><pubDate>'+at+'</pubDate></item></channel></rss>';
 const [item]=parseNewsFeed(rss,'yahoo-cfb',now);
 assert.ok(item,headline);
 return item;
}
const packet=(...items:NewsItem[]):NewsPacket=>({version:1,mode:'live',items,evaluatedAt:stamp,sources:[],pushDelivery:false,
  freshness:[{sourceId:'yahoo-cfb',observedAt:stamp,lastSuccessAt:stamp,status:'checked',message:''}]});
const stream=(...items:NewsItem[])=>reducePortal(null,packet(...items),roster,now);

test('national feed to program, board and opt-in alert for each FBS program',()=>{
 const catalog=JSON.parse(readFileSync('app/data/player-image-catalog-2026.json','utf8'));
 const real=portalRoster(pulseTeams.flatMap(t=>catalog.teams[t.id].players.map((p:{espnId:string;name:string})=>({...p,teamId:t.id}))),catalog.season);
 assert.equal(real.programs,138);
 const batch=stream(...pulseTeams.map(t=>article(t.name+' RB Alex Example plans to enter the transfer portal','id-'+t.id)));
 const updates=currentMoves(batch.changes);
 const events=portalAlerts(batch.changes,now);
 assert.equal(events.length,138,pulseTeams.filter(t=>!events.some(e=>e.teamIds.includes(t.id))).map(t=>t.name).join(', '));
 for(const t of pulseTeams){
   const event=events.find(e=>e.teamIds[0]===t.id)!;
   assert.deepEqual(event.teamIds,[t.id]);
   assert.ok(event.url.startsWith('/transfers?team='+t.id+'&athlete='));
   const prefs=defaultAlertPreferences();
   prefs.favorites=[{id:t.id,name:t.name}];
   assert.equal(selectedEvent(event,prefs),false);
   prefs.pulseNews!.transferPortal=true;
   assert.equal(selectedEvent(event,prefs),true);
   prefs.favorites=[];
   assert.equal(selectedEvent(event,prefs),false);
   assert.ok(seasons(t.id,undefined,null,[],updates).includes(2027));
   assert.equal(buildBoard(t.id,2027,undefined,null,[],updates).counts.Announced,t.id==='2633'?14:1);
 }
});
test('new item after a serialized checkpoint, syndication, entry, withdrawal, retraction and aging',()=>{
 const initial=stream(),plan=article();
 const first=reducePortal(JSON.parse(JSON.stringify(initial)),packet(plan),roster,now);
 const second=reducePortal(JSON.parse(JSON.stringify(first)),packet(article(title,'two')),roster,now);
 assert.equal(currentMoves(second.changes).length,1);
 const events=portalAlerts(first.changes,now);
 assert.equal(events.length,1);
 assert.deepEqual(portalAlerts(second.changes,now),events);
 assert.equal(portalAlerts(second.changes,now+7200000).length,0);
 const enter=article(title.replace('plans to enter','enters'),'entry',new Date(now-40000).toISOString());
 const entered=reducePortal(second,packet(enter),roster,now);
 assert.deepEqual(pulseNewsEvents(packet(enter),now,[],new Set(),[],undefined,true),[]);
 assert.deepEqual(currentMoves(entered.changes).map(c=>c.kind),['entered']);
 assert.notEqual(portalAlerts(entered.changes,now)[0].id,events[0].id);
 const exit=article(title.replace('plans to enter','withdraws from'),'exit',new Date(now-20000).toISOString());
 const out=reducePortal(entered,packet(exit),roster,now);
 assert.deepEqual(currentMoves(out.changes).map(c=>c.kind),['withdrawn']);
 const board=buildBoard('2633',2027,undefined,null,[],currentMoves(out.changes));
 assert.equal(board.counts.Withdrawn,1);
 assert.equal(board.counts.Announced,13);
 assert.equal(reducePortal(first,packet({...plan,state:'retracted'}),roster,now).changes.length,0);
 assert.equal(reducePortal(first,packet({...plan,state:'corrected',title:'A different story'}),roster,now).changes.length,0);
 assert.equal(reducePortal(first,packet(),roster,now).changes.length,1);
 assert.equal(reducePortal(first,packet(),roster,now+181*86400000).changes.length,0);
});
test('no speculative, denied, private, misattributed, ambiguous or fixture push',()=>{
 const item=article();
 for(const alt of [{title:'Former '+title},{title:title.replace('plans to','could')},{title:title.replace('plans to','would')},
   {title:title.replace('plans to','will not')},{title:title+'?'},{teamIds:['2633','61']},{teamIds:[]},{state:'retracted' as const},
   {fixture:true},{privateReview:true},{sourceId:'unapproved'},{url:'https://example.org/test'},{kind:'video' as const}]){
   const changes=stream({...item,...alt}).changes;
   assert.equal(portalAlerts(changes,now).length,0,JSON.stringify(alt));
 }
 const ambiguous=portalRoster(['1','2'].map(espnId=>({teamId:'2633',name:'Alex Example',espnId})),2026);
 assert.equal(reducePortal(null,packet(item),ambiguous,now).changes.length,0);
 assert.equal(reducePortal(null,{...packet(item),mode:'fixtures'},roster,now).changes.length,0);
});
test('reviewed announcements do not alert twice or double count, and a denial suppresses the prior intent',()=>{
 const index=portalRoster([{teamId:'2633',name:'Chaz Coleman',espnId:'99'}],2026);
 const report=article(title.replace('Alex Example','Chaz Coleman'));
 const first=reducePortal(null,packet(report),index,now);
 assert.equal(first.changes.length,1);
 assert.equal(portalAlerts(first.changes,now).length,0);
 assert.equal(buildBoard('2633',2027,undefined,null,[],first.changes).counts.Announced,13);
 const denial=article(report.title.replace('plans to','will not'),'denial',new Date(now).toISOString());
 const next=reducePortal(first,packet(denial),index,now);
 assert.equal(buildBoard('2633',2027,undefined,null,[],currentMoves(next.changes)).counts.Announced,12);
 assert.equal(portalAlerts(next.changes,now).length,0);
});
test('installed alert worker eligibility matches server opt-in and team targeting',()=>{
 const sw=readFileSync('public/alerts-sw.js','utf8');
 const message=portalAlerts(stream(article()).changes,now)[0];
 const prefs=defaultAlertPreferences();
 const selected=()=>runInNewContext(sw+'\nselected(message,prefs)',{self:{addEventListener(){}},message,prefs});
 prefs.favorites=[{id:'2633',name:'Tennessee'}];
 assert.equal(selected(),false);
 prefs.pulseNews!.transferPortal=true;
 assert.equal(selected(),true);
 prefs.favorites=[{id:'61',name:'Georgia'}];
 assert.equal(selected(),false);
});

test('Preview accepts only already public metadata and locally validated article links',async()=>{
 const {publishedPortalPacket}=await import('../app/lib/public-portal-news.ts');
 const {pulseSources}=await import('../app/lib/pulse-source-registry.ts');
 const {visibleChanges}=await import('../app/lib/portal-stream.ts');
 const item=article();
 const source=pulseSources.find(s=>s.id===item.sourceId)!;
 const data={...packet(item),sources:[source]};
 const read=publishedPortalPacket(data,now)!;
 const changes=reducePortal(null,read.packet,roster,now,read.sources).changes;
 assert.equal(visibleChanges(changes,now,read.sources).length,1);
 assert.equal(publishedPortalPacket({...data,mode:'review'},now),null);
 assert.equal(publishedPortalPacket({...data,sources:[{...source,connected:false}]},now),null);
 assert.equal(publishedPortalPacket({...data,sources:[{...source,permission:'pending'}]},now),null);
 for(const alt of [{url:'https://example.com/story'},{fixture:true},{privateReview:true},{teamIds:['-1']}]){
   assert.equal(publishedPortalPacket({...data,items:[{...item,...alt}]},now)!.packet.items.length,0);
 }
});

test('alternative intent wording needs roster and program evidence even when the general tagger abstains',()=>{
 const roster=portalRoster([{teamId:'30',name:'Alex Example',espnId:'34'}],2026);
 for(const verb of ['plans transfer portal move','will hit the transfer portal','announces his intentions to enter the NCAA transfer portal']){
   const item=article('USC loses linebacker as Alex Example '+verb);
   const parse=(i:NewsItem)=>reducePortal(null,packet(i),roster,now).changes;
   assert.equal(parse(item)[0]?.kind,'intent');
   assert.equal(parse({...item,teamIds:[],title:'Alex Example '+verb}).length,0);
   assert.equal(parse({...item,teamIds:['2633']}).length,0);
   assert.equal(parse({...item,teamIds:[],title:'Alex Example '+verb,summary:'USC Trojans football roster update'})[0]?.team,'30');
   const ambiguous=portalRoster(['30','2579'].map(teamId=>({teamId,name:'Alex Example',espnId:teamId})),2026);
   assert.equal(reducePortal(null,packet({...item,teamIds:[]}),ambiguous,now).changes.length,0);
 }
});

test('national roundup binds separate claims to the school in each clause',()=>{
 const headline='Tennessee Volunteers RB Alex Example confirms he will enter the transfer portal; Georgia Bulldogs RB Alex Example has put his name into the transfer portal';
 const stories=stream(article(headline));
 assert.deepEqual(stories.changes.map(c=>[c.team,c.kind]),[['2633','intent'],['61','entered']]);
 assert.equal(stream(article('Georgia Bulldogs and Tennessee Volunteers RB Alex Example enters the transfer portal')).changes.length,0);
});
