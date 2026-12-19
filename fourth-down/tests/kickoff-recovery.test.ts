import {test} from 'node:test';import assert from 'node:assert/strict';
import {recoverKickoffs,eligibleRecoveredKickoff,kickoffAccessTimes,KICKOFF_WINDOW_MS} from '../app/lib/kickoff-recovery.ts';
import {defaultAlertPreferences,type AlertFeed,type AlertGame} from '../app/lib/alerts.ts';
import type {SavedSubscription} from '../app/lib/push-store.ts';
const start=Date.now(),game=(status='pre',extra:Partial<AlertGame>={}):AlertGame=>({id:'123',name:'One at Two',date:new Date(start).toISOString(),status,providerStatus:status==='in'?'STATUS_IN_PROGRESS':'STATUS_SCHEDULED',period:status==='in'?1:0,clock:status==='in'?840:0,teams:[{id:'1',name:'One',score:'0'},{id:'2',name:'Two',score:'0'}],...extra});
const feed=(at:number,games:AlertGame[]):AlertFeed=>({season:2026,updatedAt:new Date(at).toISOString(),games,polls:[],scoreboardAvailable:true});
const initial=()=>recoverKickoffs(null,feed(start-3600000,[game()]),null,start-3600000).memory;
test('durable witness recovers a skipped poll and missing intermediate games with the original event identity',()=>{
 const missing=recoverKickoffs(null,feed(start+120000,[]),initial(),start+120000);
 const recovered=recoverKickoffs(feed(start+120000,[]),feed(start+480000,[game('in')]),missing.memory,start+480000);
 assert.equal(recovered.events.length,1);assert.equal(recovered.events[0].id,'game:123:kickoff');assert.equal(recovered.events[0].eligibilityAt,start);assert.equal(recovered.events[0].expiresAt,start+KICKOFF_WINDOW_MS);
});
test('unsupported intermediate ESPN state and premature live status do not consume recovery',()=>{
 for(const intermediate of [game('in',{providerStatus:'STATUS_UNKNOWN'}),game('in',{clock:900}),game('in',{clock:0,period:0})]){
  const first=recoverKickoffs(null,feed(start-1000,[intermediate]),initial(),start-1000);assert.equal(first.events.length,0);
  const next=recoverKickoffs(null,feed(start+240000,[game('in')]),first.memory,start+240000);assert.equal(next.events.length,1);assert.equal(next.events[0].eligibilityAt,start-1000);
 }
});
test('rejects stale/future feeds, expired windows, unknown clocks, halftime, overtime and invalid or shifted timestamps',()=>{
 for(const [now,g,offset] of [[start+KICKOFF_WINDOW_MS,game('in'),0],[start+240000,game('in',{period:2}),0],[start+240000,game('in',{period:5}),0],[start+240000,game('in',{clock:undefined}),0],[start+240000,game('in',{clock:900}),0],[start+240000,game('in',{date:'invalid'}),0],[start+240000,game('in',{date:new Date(start+240000).toISOString()}),0],[start+240000,game('in'),-90001],[start+240000,game('in'),30001]] as [number,AlertGame,number][]){const result=recoverKickoffs(null,feed(now+offset,[g]),initial(),now);assert.equal(result.events.length,0,JSON.stringify([now,g,offset]));}
 assert.equal(recoverKickoffs(null,feed(start+1000,[game('in',{clock:100})]),initial(),start+1000).decisions['123'].reason,'clock-ahead-of-wall-time');
});
test('does not invent a witness on cold start or reuse identity across teams, seasons or final-to-live regressions',()=>{
 assert.equal(recoverKickoffs(null,feed(start+240000,[game('in')]),null,start+240000).events.length,0);
 const changed=game('in',{teams:[{id:'3',name:'Other'},{id:'2',name:'Two'}]});assert.equal(recoverKickoffs(null,feed(start+240000,[changed]),initial(),start+240000).events.length,0);
 assert.equal(recoverKickoffs(null,{...feed(start+240000,[game('in')]),season:2027},initial(),start+240000).events.length,0);
 const ended=recoverKickoffs(null,feed(start+100000,[game('post',{providerStatus:'STATUS_FINAL',completed:true})]),initial(),start+100000);
 assert.equal(recoverKickoffs(null,feed(start+240000,[game('in')]),ended.memory,start+240000).events.length,0);
});
function subscription(at:number):SavedSubscription{const p=defaultAlertPreferences();p.following={enabled:true,items:[{kind:'game',id:'123',gameId:'123',name:'One',duration:'game',createdAt:start-3600000,expiresAt:start+86400000}]};return {id:'a',tokenHash:'test',subscription:{endpoint:'test',keys:{auth:'',p256dh:''}},preferences:p,updatedAt:at,typeSince:{halftime:at,close:at,upsetWatch:at,confirmedUpset:at,scoring:at,kickoff:at,final:at,ap:at,coaches:at,cfp:at,upset:at,development:at},kickoffAccess:kickoffAccessTimes(null,p,at)};}
test('authoritative server timing rejects late-created, backdated, late-enabled follows and new favorites',()=>{
 const e=recoverKickoffs(null,feed(start+480000,[game('in')]),initial(),start+480000).events[0];
 assert.equal(eligibleRecoveredKickoff(e,subscription(start-3600000),start+480000),true);
 const late=subscription(start+1000);assert.equal(eligibleRecoveredKickoff(e,late,start+480000),false,'client backdating cannot override server save');
 const edited=subscription(start-3600000);edited.preferences.following!.items[0].createdAt=start+1;assert.equal(eligibleRecoveredKickoff(e,edited,start+480000),false);
 const disabled=subscription(start-3600000);disabled.preferences.following!.enabled=false;const on=structuredClone(disabled.preferences);on.following!.enabled=true;disabled.kickoffAccess=kickoffAccessTimes(disabled,on,start+1);disabled.preferences=on;assert.equal(eligibleRecoveredKickoff(e,disabled,start+480000),false);
 assert.equal(eligibleRecoveredKickoff(e,subscription(start-3600000),start+KICKOFF_WINDOW_MS),false);
});
test('unrelated settings preserve per-route activation and removing/readding a follow resets its server timing',()=>{
 const s=subscription(start-3600000),p=structuredClone(s.preferences);p.breaking.ap=true;assert.deepEqual(kickoffAccessTimes(s,p,start+1000),s.kickoffAccess);
 const off={...s,preferences:{...s.preferences,following:{enabled:true,items:[]}}};assert.equal(kickoffAccessTimes(off,p,start+1000).follows['game:123'],start+1000);
});

// Fresh primary-source evidence permits a period-1 clock of 900 (or a missing clock) inside the unchanged window.
const traceAt=(now:number,extra:Record<string,unknown>={})=>({policy:'no-store',requestStartedAt:new Date(now-1500).toISOString(),responseReceivedAt:new Date(now-1000).toISOString(),bodyParsedAt:new Date(now-1000).toISOString(),status:200,ageSeconds:0,ok:true,...extra});
const traced=(now:number,games:AlertGame[],trace:Record<string,unknown>|undefined=traceAt(now),extra:Record<string,unknown>={}):AlertFeed=>({...feed(now,games),...(trace?{sourceFetch:{scoreboard:trace,rankings:trace}}:{}),...extra} as AlertFeed);
const at=start+240000;
test('fresh primary trace recovers a witnessed live period-1 game at clock 900 or with a missing clock',()=>{
 for(const clock of [900,undefined,null as unknown as undefined]){
  const r=recoverKickoffs(null,traced(at,[game('in',{clock})]),initial(),at);
  assert.equal(r.events.length,1,String(clock));assert.equal(r.decisions['123'].reason,'kickoff-recovered');
  assert.equal(r.events[0].id,'game:123:kickoff');assert.equal(r.events[0].eligibilityAt,start);assert.equal(r.events[0].expiresAt,start+KICKOFF_WINDOW_MS);
 }
});
test('trace boundaries are inclusive: parsed 90s ago, 30s in the future and age 30 or absent are accepted',()=>{
 const base=(extra:Record<string,unknown>)=>traceAt(at,extra);
 for(const trace of [base({bodyParsedAt:new Date(at-90000).toISOString()}),base({bodyParsedAt:new Date(at+30000).toISOString()}),base({ageSeconds:30}),base({ageSeconds:null}),(()=>{const t=base({});delete (t as Record<string,unknown>).ageSeconds;return t;})()]){
  assert.equal(recoverKickoffs(null,traced(at,[game('in',{clock:900})],trace),initial(),at).events.length,1,JSON.stringify(trace));
 }
});
test('clock 900 or missing clock stays rejected without fresh, successful no-store HTTP 200 scoreboard evidence',()=>{
 const stale=[{bodyParsedAt:new Date(at-90001).toISOString()},{bodyParsedAt:new Date(at+30001).toISOString()},{bodyParsedAt:undefined},{bodyParsedAt:'not-a-date'},{ageSeconds:31},{ok:false},{ok:undefined},{status:500},{status:204},{status:304},{status:undefined},{policy:'default'},{policy:undefined}];
 for(const clock of [900,undefined]){
  for(const override of stale){
   const r=recoverKickoffs(null,traced(at,[game('in',{clock})],traceAt(at,override)),initial(),at);
   assert.equal(r.events.length,0,JSON.stringify([clock,override]));assert.equal(r.decisions['123'].reason,'not-confirmed-first-quarter-progress');
  }
  assert.equal(recoverKickoffs(null,feed(at,[game('in',{clock})]),initial(),at).events.length,0,'no trace at all');
  assert.equal(recoverKickoffs(null,traced(at,[game('in',{clock})],traceAt(at),{scoreboardAvailable:false}),initial(),at).events.length,0,'scoreboard unavailable');
 }
});
test('stale evidence does not consume recovery and a later fresh trace still recovers the original event',()=>{
 const first=recoverKickoffs(null,traced(at,[game('in',{clock:900})],traceAt(at,{bodyParsedAt:new Date(at-120000).toISOString()})),initial(),at);assert.equal(first.events.length,0);
 const next=recoverKickoffs(null,traced(at+60000,[game('in',{clock:900})]),first.memory,at+60000);assert.equal(next.events.length,1);assert.equal(next.events[0].eligibilityAt,start);
});
test('the first-quarter clock exception needs an explicit period 1 and a valid clock',()=>{
 for(const period of [undefined,null as unknown as undefined,0,2,3,4,5,Number.NaN]){
  for(const clock of [900,undefined]){assert.equal(recoverKickoffs(null,traced(at,[game('in',{period,clock})]),initial(),at).events.length,0,JSON.stringify([period,clock]));}
 }
 for(const clock of [0,-1,-0.01,Number.NaN,Number.POSITIVE_INFINITY,901,'900' as unknown as number,'' as unknown as number]){
  const r=recoverKickoffs(null,traced(at,[game('in',{clock})]),initial(),at);assert.equal(r.events.length,0,String(clock));assert.equal(r.decisions['123'].reason,'not-confirmed-first-quarter-progress');
 }
});
test('the clock-900 exception never extends the fifteen-minute window or overrides other gates',()=>{
 const expired=start+KICKOFF_WINDOW_MS;
 assert.equal(recoverKickoffs(null,traced(expired,[game('in',{clock:900})]),initial(),expired).decisions['123'].reason,'kickoff-window-expired');
 assert.equal(recoverKickoffs(null,traced(expired-1,[game('in',{clock:900})]),initial(),expired-1).events.length,1,'last millisecond is still inside the window');
 assert.equal(recoverKickoffs(null,traced(expired+1000,[game('in',{clock:undefined})]),initial(),expired+1000).events.length,0);
 assert.equal(recoverKickoffs(null,traced(start-1000,[game('in',{clock:900})]),initial(),start-1000).decisions['123'].reason,'premature-live');
 assert.equal(recoverKickoffs(null,traced(at,[game('in',{clock:900,date:new Date(start+1000).toISOString()})]),initial(),at).events.length,0,'shifted schedule');
 assert.equal(recoverKickoffs(null,traced(at,[game('in',{clock:900,providerStatus:'STATUS_UNKNOWN'})]),initial(),at).events.length,0,'unsupported provider status');
 assert.equal(recoverKickoffs(null,traced(at,[game('in',{clock:900,completed:true})]),initial(),at).events.length,0,'completed');
 assert.equal(recoverKickoffs(null,traced(at,[game('post',{providerStatus:'STATUS_FINAL',completed:true,clock:900,period:1})]),initial(),at).events.length,0,'terminal');
 assert.equal(recoverKickoffs(null,traced(at,[game('in',{clock:900})]),null,at).events.length,0,'no prior witness');
 assert.equal(recoverKickoffs(null,traced(at,[game('in',{clock:900,teams:[{id:'3',name:'Other'},{id:'2',name:'Two'}]})]),initial(),at).events.length,0,'changed identity');
 for(const offset of [-90001,30001])assert.equal(recoverKickoffs(null,traced(at+offset,[game('in',{clock:900})],traceAt(at)),initial(),at).events.length,0,'stale or future feed '+offset);
});
test('normal advanced clocks recover as before, with or without a trace, and share the same event identity for dedup',()=>{
 for(const trace of [undefined,traceAt(at),traceAt(at,{bodyParsedAt:new Date(at-600000).toISOString(),ok:false,status:500})]){
  const r=recoverKickoffs(null,trace?traced(at,[game('in',{clock:840})],trace):feed(at,[game('in',{clock:840})]),initial(),at);assert.equal(r.events.length,1);assert.equal(r.events[0].id,'game:123:kickoff');
 }
 assert.equal(recoverKickoffs(null,traced(at,[game('in',{clock:100})]),initial(),at).decisions['123'].reason,'clock-ahead-of-wall-time');
 const early=recoverKickoffs(null,traced(at,[game('in',{clock:900})]),initial(),at);
 const later=recoverKickoffs(null,traced(at+60000,[game('in',{clock:840})]),early.memory,at+60000);
 assert.equal(early.events[0].id,later.events[0].id);assert.equal(early.events[0].eligibilityAt,later.events[0].eligibilityAt);assert.equal(early.events[0].expiresAt,later.events[0].expiresAt);
});
test('a recovered clock-900 kickoff keeps the server-timed follow eligibility rules',()=>{
 const e=recoverKickoffs(null,traced(at,[game('in',{clock:900})]),initial(),at).events[0];
 assert.equal(eligibleRecoveredKickoff(e,subscription(start-3600000),at),true);
 assert.equal(eligibleRecoveredKickoff(e,subscription(start+1000),at),false);
 assert.equal(eligibleRecoveredKickoff(e,subscription(start-3600000),start+KICKOFF_WINDOW_MS),false);
});
test('first live feed arriving after the eight-minute check is recoverable at the twelve-minute check',()=>{
 const scheduled=recoverKickoffs(null,feed(start+480000,[game()]),initial(),start+480000);const result=recoverKickoffs(null,feed(start+720000,[game('in',{clock:845})]),scheduled.memory,start+720000);assert.equal(result.events.length,1);assert.equal(result.events[0].expiresAt,start+900000);
});
