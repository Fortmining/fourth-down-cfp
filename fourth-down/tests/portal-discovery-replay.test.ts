// Controlled replay through the real admission gate, fetch bounds, RSS parser and checkpoint.
// Every player, headline and response here is synthetic; no network is used.
import test from 'node:test';
import assert from 'node:assert/strict';

process.env.NEXT_PUBLIC_FOURTH_DOWN_PULSE_RSS='headlines-v1';
const {activeRssSources,pulseSource}=await import('../app/lib/pulse-source-registry.ts');
const {fetchSourceFeed,parseNewsFeed}=await import('../app/lib/news-pulse-ingestion.ts');
const {classify,rosterIndex}=await import('../app/lib/portal-discovery.ts');
const {openStore,pending,runSource,statusFor,acknowledge}=await import('../scripts/transfer-portal-v2/discovery-store.ts');

const index=rosterIndex([{espnId:'1',name:'Alex Stone',teamId:'10'},{espnId:'2',name:'Sam Reed',teamId:'10'},{espnId:'3',name:'Max Vale Jr.',teamId:'20'}]);
const espn=pulseSource('espn-ncf')!;
const T0=Date.parse('2026-12-20T00:00:00Z'),H=3600000;
const item=(slug:string,title:string,hours:number,host='www.espn.com')=>`<item><title>${title}</title><link>https://${host}/college-football/story/_/id/${slug}</link><pubDate>${new Date(T0+hours*H).toUTCString()}</pubDate></item>`;
const rss=(...items:string[])=>`<?xml version="1.0"?><rss version="2.0"><channel><title>t</title>${items.join('')}</channel></rss>`;
const reply=(body:string,status=200,headers:Record<string,string>={})=>(async()=>new Response(body,{status,headers:{'content-type':'application/rss+xml',...headers}})) as typeof fetch;
const read=(fetcher:typeof fetch,now:number)=>async()=>parseNewsFeed(await fetchSourceFeed(espn,fetcher),espn.id,now).map(i=>({sourceId:espn.id,url:i.url,title:i.title,teaser:i.summary,publishedAt:i.publishedAt!,updatedAt:i.updatedAt,teamIds:i.teamIds}));

test('admission: only enabled registry feeds; unlicensed trackers are never requested',async()=>{
 const sources=activeRssSources();
 assert.ok(sources.length);
 for(const s of sources){assert.equal(s.availability,'enabled',s.id);assert.equal(new URL(s.endpoint!).protocol,'https:',s.id);}
 assert.doesNotMatch(sources.map(s=>s.endpoint).join(' '),/rockytopinsider|on3\.com|247sports|scoutszn|recruitsignal|rivals\.com/i);
 let calls=0;const spy=(async()=>{calls++;return new Response('');}) as typeof fetch;
 await assert.rejects(fetchSourceFeed({...espn,endpoint:'https://www.rockytopinsider.com/feed/'},spy),/not permission-cleared/);
 await assert.rejects(fetchSourceFeed({...espn,id:'unlisted'},spy),/not permission-cleared/);
 assert.equal(calls,0);
 await assert.rejects(fetchSourceFeed(espn,reply('',302,{location:'https://example.com/x'})),/HTTP 302/);
});

test('replay: dated feed snapshots yield one candidate per new claim, with corrections kept',async()=>{
 const db=openStore(':memory:');
 const step=(body:string,hours:number)=>runSource(db,espn,read(reply(body),T0+hours*H),index,T0+hours*H);
 const old=item('1','Alex Stone to enter the transfer portal',-2);
 assert.equal((await step(rss(old),0)).status,'ok');
 assert.equal(pending(db).length,0,'silent baseline');
 const next=item('2','Sam Reed and Max Vale Jr. plan to enter transfer portal',1);
 const foreign=item('3','Sam Reed to enter the transfer portal',1,'example.com');
 assert.equal((await step(rss(old,next,foreign),2)).status,'ok');
 assert.deepEqual(pending(db).map(r=>[r.playerId,r.kind,r.published]),[['3','intent',false]],'cross-host item dropped');
 assert.equal(db.prepare('SELECT count(*) n FROM review').get()!.n,1,'first name of a pair goes to review');
 acknowledge(db,pending(db)[0].seq);
 await step(rss(old,next),3);assert.equal(pending(db).length,0,'repeat is suppressed');
 await step(rss(item('1','Alex Stone will not enter the transfer portal',-2)),4);
 assert.deepEqual(pending(db).map(r=>r.kind),['disputed']);
 assert.equal(statusFor(db,'1',2027),'conflicted');
 await step(rss(old),5);assert.equal(statusFor(db,'1',2027),'intent-candidate','reverted correction is followed');
 assert.equal(db.prepare('SELECT count(*) n FROM evidence WHERE playerId=?').get('1')!.n,3,'history retained');
 assert.equal((await step('<rss><!DOCTYPE x></rss>',6)).status,'failed');
});

test('a matched claim is not also queued for review',()=>{
 assert.deepEqual(classify({title:'Alex Stone to enter transfer portal',teamIds:[]},index).unresolved,[]);
});

test('identity: missing suffix or shortened name is reviewed, never guessed',()=>{
 for(const title of ['Max Vale plans to enter transfer portal','A. Stone plans to enter transfer portal']){
  const r=classify({title,teamIds:['20']},index);
  assert.deepEqual(r.claims,[],title);assert.equal(r.unresolved[0].reason,'unmatched-claim',title);
 }
});
