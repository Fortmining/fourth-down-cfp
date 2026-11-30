import test from 'node:test';
import assert from 'node:assert/strict';
process.env.NEXT_PUBLIC_FOURTH_DOWN_PULSE_RSS='headlines-v1';
const {parseNewsFeed,fetchSourceFeed}=await import('../app/lib/news-pulse-ingestion.ts');
const {pulseSource,activeRssSources}=await import('../app/lib/pulse-source-registry.ts');
const {newsUrl}=await import('../app/lib/news-pulse.ts');
const now=Date.parse('2026-11-28T03:00:00Z');
const title='Tennessee football: A complete Yahoo headline & analysis';
const summary='A publisher-supplied description. '+ 'Full description remains unchanged. '.repeat(10);
function feed(url='https://sports.yahoo.com/college-football/articles/tennessee-football-021100034.html',description=summary){return `<rss><channel><item><title><![CDATA[${title}]]></title><link>${url}</link><description><![CDATA[${description}]]></description><source>Original newsroom</source><pubDate>Sat, 28 Nov 2026 02:11:00 +0000</pubDate><content:encoded><![CDATA[<p>Full article must never appear</p>]]></content:encoded></item></channel></rss>`;}
test('Yahoo is permission-cleared under the existing release switch, with hourly bounded RSS access',()=>{const s=pulseSource('yahoo-cfb')!;assert.equal(s.permission,'granted');assert.ok(activeRssSources().includes(s));assert.equal(s.minimumPollMinutes,60);assert.equal(s.maxBytes,512*1024);assert.equal(s.metadataPrefix,true);});
test('Yahoo keeps exact feed headline, complete teaser, publisher credit and article URL; no body or invented image',()=>{const [item]=parseNewsFeed(feed(),'yahoo-cfb',now);assert.equal(item.title,title);assert.equal(item.summary,summary);assert.equal(item.credit,'Original newsroom');assert.equal(item.sourceName,'Yahoo Sports');assert.equal(item.image,undefined);assert.ok(!JSON.stringify(item).includes('Full article must never appear'));});
test('Yahoo rejects unrelated, off-host, credential and homepage destinations',()=>{for(const url of ['https://sports.yahoo.com/','https://sports.yahoo.com/high-school-sports/articles/football-123.html','https://sports.yahoo.com/betting/football-123.html','https://evil.test/college-football/articles/story-123.html','https://user@sports.yahoo.com/college-football/articles/story-123.html'])assert.equal(parseNewsFeed(feed(url),'yahoo-cfb',now).length,0,url);assert.equal(newsUrl('https://sports.yahoo.com/college-football/articles/story-123.html',pulseSource('yahoo-cfb')!), 'https://sports.yahoo.com/college-football/articles/story-123.html');});
test('oversize Yahoo descriptions are omitted instead of rewritten or truncated',()=>{assert.equal(parseNewsFeed(feed(undefined,'a'.repeat(501)),'yahoo-cfb',now)[0].summary,undefined);});
test('Yahoo reads the configured feed only, cancels after ten items, and refuses redirects',async()=>{const s=pulseSource('yahoo-cfb')!;const single=feed().match(/<item>[\s\S]*<\/item>/)![0];let cancelled=false;const body=new ReadableStream({start(c){c.enqueue(new TextEncoder().encode('<rss><channel>'+single.repeat(12)+'</channel></rss>'));},cancel(){cancelled=true;}});const result=await fetchSourceFeed(s,async(url,options)=>{assert.equal(url,s.endpoint);assert.equal(options?.redirect,'manual');return new Response(body,{headers:{'content-type':'application/xml'}});});assert.equal((result.match(/<item>/g)||[]).length,10);assert.equal(cancelled,true);await assert.rejects(()=>fetchSourceFeed(s,async()=>new Response('',{status:302,headers:{location:'https://evil.test'}})),/Source HTTP 302/);});

test('Yahoo feed photos reach article cards without retaining embedded article HTML',async()=>{
 const {newsCardImage}=await import('../app/lib/news-pulse-media.ts');
 const photo='https://media.zenfs.com/en/original_newsroom/photo.jpg';
 const body=`<p>Full article must never appear</p><figure><img src="${photo}"><figcaption>Photographer credit</figcaption></figure>`;
 const xml=feed().replace('<p>Full article must never appear</p>',body);
 const [item]=parseNewsFeed(xml,'yahoo-cfb',now);
 assert.equal(item.image?.url,photo);
 assert.equal(item.image?.contentUrl,item.url);
 assert.equal(item.image?.permission,'feed-thumbnail');
 assert.equal(newsCardImage(item,pulseSource('yahoo-cfb')!,now),photo);
 assert.ok(!JSON.stringify(item).includes('Full article must never appear'));
});

test('Yahoo skips untrusted, tiny and promotional feed images and keeps a real article photo',()=>{
 const photo='https://media.zenfs.com/en/original_newsroom/photo.jpg';
 const images=`<img src="https://evil.test/photo.jpg"><img src="https://media.zenfs.com/en/tracker.gif" width="1"><img src="https://media.zenfs.com/en/promo.jpg" alt="Click Above to Subscribe"><img src="${photo}">`;
 const xml=feed().replace('<p>Full article must never appear</p>',images);
 assert.equal(parseNewsFeed(xml,'yahoo-cfb',now)[0].image?.url,photo);
 for(const src of ['http://media.zenfs.com/en/photo.jpg','https://media.zenfs.com.evil.test/en/photo.jpg','https://user@media.zenfs.com/en/photo.jpg','https://media.zenfs.com:444/en/photo.jpg','data:image/png;base64,abc']){
  assert.equal(parseNewsFeed(feed().replace('<p>Full article must never appear</p>',`<img src="${src}">`),'yahoo-cfb',now)[0].image,undefined);
 }
});

test('adding a missing feed photo preserves archived story visibility, publication time and editorial conflicts',async()=>{
 const {reconcileNews,visibleNews}=await import('../app/lib/news-pulse.ts');
 const [old]=parseNewsFeed(feed(),'yahoo-cfb',now);
 const [enriched]=parseNewsFeed(feed().replace('<p>Full article must never appear</p>','<img src="https://media.zenfs.com/en/news/photo.jpg">'),'yahoo-cfb',now);
 const [updated]=reconcileNews([old],[enriched]);
 assert.equal(updated.image?.url,enriched.image?.url);
 assert.equal(updated.publishedAt,old.publishedAt);
 assert.equal(visibleNews([updated],now).length,1);
 assert.equal(reconcileNews([updated],[old])[0].image?.url,enriched.image?.url);
 assert.equal(reconcileNews([updated],[{...enriched,title:'Different editorial headline'}])[0].state,'conflicted');
});

test('encoded Yahoo headline punctuation is readable without changing the stored source headline',async()=>{
 const {newsDisplayText}=await import('../app/lib/news-pulse-media.ts');
 const title="Big Ten&#39;s Playoff Worthiness &amp; Tennessee&#x2019;s outlook";
 assert.equal(newsDisplayText(title),"Big Ten's Playoff Worthiness & Tennessee’s outlook");
 assert.equal(newsDisplayText('Invalid &#0; and &#xD800;'),'Invalid &#0; and &#xD800;');
});
