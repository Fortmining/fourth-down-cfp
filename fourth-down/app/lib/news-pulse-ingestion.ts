import {privateRssReviewEnabled,sportsRss,publicSportsRssEnabled,readableSourcePermission} from './pulse-rss-policy.ts';
import {rssMetadataPrefix} from './news-rss-prefix.ts';
import {pulseReleaseEnabled} from './pulse-release.ts';
import {createHash} from 'node:crypto';
import {pulseTeams,matchFbsPrograms,categorizeFootball,footballConferences} from './pulse-teams.ts';
import {pulseSource,activeRssSources,readableRssSources,type PulseSource} from './pulse-source-registry.ts';
import {newsSources,normalizeNews,reconcileNews,type Candidate,type MatchTeam,type NewsItem,type NewsPacket} from './news-pulse.ts';
import seed from '../data/news-permitted-seed.json' with {type:'json'};
export const NEWS_LIMITS={feedBytes:128*1024,items:100,retentionDays:180,refreshSeconds:600,sources:10,timeoutMs:5000,retries:0};
export const ARMY_FEED='https://www.army.mil/rss/static/0.xml';
export function newsLiveEnabled(env:Record<string,string|undefined>=process.env){return publicSportsRssEnabled(env)||privateRssReviewEnabled(env)||pulseReleaseEnabled(env)||(env.VERCEL_ENV==='preview'&&env.FOURTH_DOWN_NEWS_PILOT==='protected-preview-v1'&&env.FOURTH_DOWN_NEWS_LIVE==='permitted-v1');}
export const newsMatchTeams:MatchTeam[]=pulseTeams.map(t=>({id:t.id,name:t.name,aliases:[t.name]}));
// A deliberately small, non-expanding XML reader. No DTDs, external entities,
// HTML execution, arbitrary endpoints, unbounded trees or redirected requests.
type Xml={name:string;text:string;children:Xml[];attrs:Record<string,string>};
function decode(s:string){return s.replace(/&([^;\s]+);/g,(_,e:string)=>{const values:Record<string,string>={amp:'&',lt:'<',gt:'>',quot:'"',apos:"'"};if(values[e])return values[e];const n=e.startsWith('#x')?parseInt(e.slice(2),16):/^#\d+$/.test(e)?Number(e.slice(1)):NaN;if(!Number.isInteger(n)||n<32||n>0x10ffff||(n>=0xd800&&n<=0xdfff))throw Error('Unsupported XML entity');return String.fromCodePoint(n);});}
function xml(input:string,maxBytes=NEWS_LIMITS.feedBytes){if(maxBytes>512*1024||new TextEncoder().encode(input).length>maxBytes||/<!DOCTYPE|<!ENTITY/i.test(input))throw Error('Unsafe or oversized feed');const root:Xml={name:'root',text:'',children:[],attrs:{}},stack=[root];let count=0;
 for(const match of input.matchAll(/<!\[CDATA\[[\s\S]*?\]\]>|<!--[\s\S]*?-->|<\?[\s\S]*?\?>|<[^>]*>|[^<]+/g)){if(++count>20000||stack.length>24)throw Error('Feed complexity limit');const token=match[0];if(token.startsWith('<?')||token.startsWith('<!--'))continue;if(token.startsWith('<![CDATA[')){stack.at(-1)!.text+=token.slice(9,-3);continue;}if(token.startsWith('</')){const name=token.slice(2,-1).trim();if(stack.length===1||stack.pop()!.name!==name)throw Error('Unbalanced XML');}else if(token.startsWith('<')){const m=token.match(/^<([\w:.-]+)([\s\S]*?)\/?\s*>$/);if(!m)throw Error('Unsupported XML');const attrs:Record<string,string>={};for(const a of m[2].matchAll(/([\w:.-]+)\s*=\s*(['"])(.*?)\2/g))attrs[a[1]]=decode(a[3]);const node:Xml={name:m[1],text:'',children:[],attrs};stack.at(-1)!.children.push(node);if(!token.endsWith('/>'))stack.push(node);}else stack.at(-1)!.text+=decode(token);}
 if(stack.length!==1)throw Error('Unbalanced XML');return root;
}
const local=(n:Xml)=>n.name.split(':').at(-1)!;
const child=(n:Xml,name:string)=>n.children.find(c=>local(c)===name);
const text=(n:Xml|undefined):string=>n?n.text+n.children.map(text).join(''):'';
const plain=(value:string,max:number)=>value.replace(/<(script|style)\b[^>]*>[\s\S]*?<\/\1\s*>/gi,' ').replace(/<[^>]*>/g,' ').replace(/&(?:nbsp|amp|quot|apos|lt|gt);/g,x=>({'&nbsp;':' ','&amp;':'&','&quot;':'"','&apos;':"'",'&lt;':' ','&gt;':' '}[x]||' ')).replace(/\s+/g,' ').trim().slice(0,max);
// Yahoo supplies its article photo inside RSS content:encoded, not media:thumbnail.
// Read only image attributes from the supplied feed; never retain or render the body.
function yahooFeedPhoto(node:Xml,hosts:readonly string[]){
 const html=text(child(node,'encoded')).replace(/<!--[\s\S]*?-->|<(script|style)\b[^>]*>[\s\S]*?<\/\1\s*>/gi,'');
 for(const [index,match] of [...html.matchAll(/<img\b[^>]{0,4096}>/gi)].entries()){
  if(index>=20)break;
  const attrs:Record<string,string>={};
  for(const a of match[0].matchAll(/([\w:-]+)\s*=\s*(['"])(.*?)\2/g))attrs[a[1].toLowerCase()]=a[3];
  if(!attrs.src||/subscribe|advertis|tracking|\blogo\b/i.test(attrs.alt||'')||['width','height'].some(key=>/^\d+$/.test(attrs[key]||'')&&Number(attrs[key])<48))continue;
  try{const url=new URL(decode(attrs.src));if(url.protocol==='https:'&&!url.username&&!url.password&&!url.port&&hosts.includes(url.hostname)&&url.pathname.startsWith('/en/'))return url.href;}catch{}
 }
}
function sourceDate(value:string){const n=Date.parse(value.replace(/\bEDT$/, '-0400').replace(/\bEST$/, '-0500'));return Number.isFinite(n)?new Date(n).toISOString():null;}
export function parseNewsFeed(input:string,sourceId:string,now:number):NewsItem[]{
 const source=pulseSource(sourceId);if(!source||!(readableSourcePermission(source.permission)||(source.permission==='private-review'&&privateRssReviewEnabled()))||source.adapter!=='rss'||source.availability!=='enabled')throw Error('Source not permission-cleared');const tree=xml(input,source.maxBytes);const document=tree.children[0];const container=local(document)==='rss'?child(document,'channel'):local(document)==='feed'?document:undefined;if(!container)throw Error('Unsupported feed');
 const entries=container.children.filter(n=>['item','entry'].includes(local(n)));if(entries.length>NEWS_LIMITS.items)throw Error('Feed item limit');
 return entries.flatMap(n=>{const yahoo=sourceId==='yahoo-cfb',rawTitle=text(child(n,'title')),rawBody=text(child(n,'description')||child(n,'summary')),title=yahoo?rawTitle:plain(rawTitle,250),body=yahoo?(rawBody.length<=500&&!/[<>\x00-\x1f]/.test(rawBody)?rawBody:''):plain(rawBody,280),link=n.children.find(c=>local(c)==='link'&&(!c.attrs.rel||c.attrs.rel==='alternate'))||child(n,'link');const url=link?.attrs.href||text(link).trim();let target:URL;try{target=new URL(url);}catch{return [];}const resourceId=sourceId==='army-news'?target.pathname.match(/^\/article\/(\d+)\//)?.[1]:target.pathname.split('/').filter(Boolean).at(-1);const id=sourceId==='army-news'?resourceId:'url-'+createHash('sha256').update(url).digest('hex').slice(0,32);
  const publishedAt=sourceDate(text(child(n,'pubDate')||child(n,'published'))),updatedAt=sourceDate(text(child(n,'updated')))||publishedAt;
  if(!id||!resourceId||!publishedAt||!updatedAt||now-Date.parse(publishedAt)>NEWS_LIMITS.retentionDays*86400000||Date.parse(publishedAt)>now)return [];
  if(!sportsRss(sourceId)&&!source.metadataPrefix&&sourceId!=='kff-news'&&/copyright|all rights reserved|used with permission/i.test(body))return [];
  const matched=source.competition==='fcs'?{teamIds:[] as string[],matchEvidence:[] as string[]}:matchFbsPrograms(title,source.scope==='college-football'?source.teamIds:[],sportsRss(sourceId)&&source.competition==='fbs');
  const collegeContext=source.scope==='college-football'||/college football|ncaa football|\bfbs\b|\bCFP (rankings?|committee|playoff)|College Football Playoff/i.test(title)||(matched.teamIds.length>0&&/football|gameday/i.test(title+' '+body));
  if(!collegeContext||/high school|intramural|soccer|\bNFL\b/i.test(title))return [];
  const category=categorizeFootball(title,true,matched.teamIds.length),byline=plain(text(child(n,'creator')||child(n,'author')),160),publisher=yahoo?plain(text(child(n,'source')||child(n,'publisher')),160):'',credit=[publisher,byline].filter(Boolean).join(' · ')||source.name;
  if(source.metadataPrefix&&credit===source.name)return []; // Syndication requires an actual author byline.
  const media=n.children.flatMap(c=>[c,...c.children]).find(c=>local(c)==='thumbnail'&&c.attrs.url)||n.children.find(c=>local(c)==='enclosure'&&/^image\//.test(c.attrs.type||''));
  let previewImage:Candidate['image'];
  const feedPhoto=media?.attrs.url||(yahoo?yahooFeedPhoto(n,source.imageHosts||[]):undefined);
  if(source.feedPreview&&feedPhoto)try{const image=new URL(feedPhoto);if(image.protocol==='https:'&&!image.username&&!image.password&&!image.port&&source.imageHosts?.includes(image.hostname))previewImage={url:image.href,contentUrl:url,verifiedAt:new Date(now).toISOString(),permission:'feed-thumbnail',attribution:source.name};}catch{}
  if(previewImage){const full=n.children.flatMap(c=>[c,...c.children]).find(c=>local(c)==='content'&&/^image\//.test(c.attrs.type||'')&&c.attrs.url);if(full)try{const u=new URL(full.attrs.url);if(u.protocol==='https:'&&!u.username&&!u.password&&!u.port&&source.imageHosts?.includes(u.hostname))previewImage.previewUrl=u.href;}catch{}}
  const candidate:Candidate={id,sourceId,title,url,kind:sportsRss(sourceId)&&target.pathname.startsWith('/video/')?'video':sportsRss(sourceId)&&/prediction|projection|power rankings|opinion|analysis/i.test(title)?'analysis':category==='game-highlights'?'highlight':category==='recap'?'recap':'news',contentCategory:category,...(source.competition?{competition:source.competition}:{}),...(source.permission==='private-review'?{privateReview:true}:{}),conferenceIds:footballConferences(title,matched.teamIds),publishedAt,updatedAt,observedAt:new Date(now).toISOString(),...(source.feedPreview&&body?{summary:body}:sportsRss(sourceId)||source.metadataPrefix||sourceId==='kff-news'?{}:{summary:body}),...(previewImage?{image:previewImage}:{}),classification:{category:'routine',evidence:'Permitted college-football feed metadata; no breaking designation supplied.'},football:true,teamIds:matched.teamIds,national:matched.teamIds.length===0,credit,contentEvidence:{url,resourceId,resourceType:target.pathname.startsWith('/video/')?'video':'article',verifiedAt:new Date(now).toISOString()}};
  const item=normalizeNews(candidate,newsMatchTeams,[],now,false,true);return item?[{...item,matchEvidence:matched.matchEvidence}]:[];
 });
}
export function capturedNews(now:number){const rows=parseNewsFeed(seed.armyXml,'army-news',Date.parse(seed.verifiedAt));const videos=seed.videos.flatMap(c=>{const item=normalizeNews(c as Candidate,newsMatchTeams,[],now,false,true);return item?[item]:[];});return reconcileNews([],rows.concat(videos)).filter(i=>now-Date.parse(i.publishedAt||i.publishedDate||i.updatedAt)<=NEWS_LIMITS.retentionDays*86400000);}
const sourceBackoff=new WeakMap<typeof fetch,Map<string,number>>();
export async function fetchArmyFeed(fetcher:typeof fetch=fetch):Promise<string>{return fetchSourceFeed(pulseSource('army-news')!,fetcher);}
export async function fetchSourceFeed(source:PulseSource,fetcher:typeof fetch=fetch):Promise<string>{
 if(!readableRssSources().some(s=>s.id===source.id&&s.endpoint===source.endpoint)||!source.endpoint)throw Error('Source not permission-cleared');
 let backoff=sourceBackoff.get(fetcher);if(!backoff){backoff=new Map();sourceBackoff.set(fetcher,backoff);}const backoffKey=source.id;if(Date.now()<(backoff.get(backoffKey)||0))throw Error('Source backoff active');
 const controller=new AbortController(),timeout=setTimeout(()=>controller.abort(),NEWS_LIMITS.timeoutMs);try{const response=await fetcher(source.endpoint,{redirect:'manual',signal:controller.signal,headers:{Accept:'application/rss+xml, application/xml, text/xml','User-Agent':'FourthDown-Pulse-Development/1.0 (official RSS; no article crawling)'},cache:'no-store'});
  if(!response.ok||!/(xml|rss)/i.test(response.headers.get('content-type')||'')){const at=Date.now(),retry=response.headers.get('retry-after');if(response.status===403)backoff.set(backoffKey,Infinity);else if(response.status===429||retry){const delay=retry&&/^\d+$/.test(retry)?Number(retry)*1000:retry?Date.parse(retry)-at:3600000;backoff.set(backoffKey,at+Math.max(600000,Number.isFinite(delay)?delay:3600000));}await response.body?.cancel();throw Error(!response.ok?'Source HTTP '+response.status:'Unsupported source content type');}return source.metadataPrefix?await rssMetadataPrefix(response,source.maxBytes,10):await boundedNewsText(response,source.maxBytes);
 }finally{clearTimeout(timeout);}
}
export type SourceRead={items:NewsItem[];observedAt:string;captured?:boolean;error?:string};
export type NewsAdapter={id:string;read:(now:number)=>Promise<NewsItem[]|SourceRead>};
export function permittedAdapters(fetcher:typeof fetch=fetch):NewsAdapter[]{
 const rss=readableRssSources().filter(source=>!(pulseReleaseEnabled()||publicSportsRssEnabled())||source.id!=='kff-news').map(source=>({id:source.id,read:async(now:number)=>({items:parseNewsFeed(await fetchSourceFeed(source,fetcher),source.id,now),observedAt:new Date(now).toISOString()})}));
 return privateRssReviewEnabled()?rss:[...rss,{id:'dvids-editorial',read:async(now:number)=>({items:capturedNews(now).filter(i=>i.sourceId==='dvids-editorial'),observedAt:seed.verifiedAt,captured:true})}];
}
async function boundedReads(adapters:NewsAdapter[],now:number){if(adapters.length>NEWS_LIMITS.sources)throw Error('Source count budget');const out:PromiseSettledResult<NewsItem[]|SourceRead>[]=new Array(adapters.length);let next=0;await Promise.all(Array.from({length:Math.min(2,adapters.length)},async()=>{for(;;){const k=next++;if(k>=adapters.length)return;try{out[k]={status:'fulfilled',value:await adapters[k].read(now)};}catch(reason){out[k]={status:'rejected',reason};}}}));return out;}
export async function ingestNews(now:number,previous:NewsItem[]=[],adapters=permittedAdapters()):Promise<NewsPacket>{
 const results=await boundedReads(adapters,now),rows:NewsItem[]=[],freshness:NonNullable<NewsPacket['freshness']>=[];let live=false;
 results.forEach((r,k)=>{const source=pulseSource(adapters[k].id);if(r.status==='fulfilled'){const value=Array.isArray(r.value)?{items:r.value,observedAt:new Date(now).toISOString(),captured:source?.adapter==='curated'}:r.value;if(value.error){freshness.push({sourceId:adapters[k].id,status:'unavailable',observedAt:value.observedAt,lastSuccessAt:null,message:value.error+'. Cached source failure; no immediate retry.'});return;}rows.push(...value.items);if(!value.captured)live=true;freshness.push({sourceId:adapters[k].id,status:value.captured?'editorially verified capture':'checked',observedAt:value.observedAt,lastSuccessAt:value.captured?null:value.observedAt,relevantItems:value.items.length,retrievedItemIds:value.items.map(i=>i.id),message:value.captured?'Individually verified editorial selection, not an automatic video feed.':source?.permission==='private-review'?'Private RSS review checked; public-display rights are not cleared.':source?.permission==='owner-authorized'?'Publisher RSS metadata checked; original headlines and links preserved.':'Permitted feed checked; unrelated content withheld.'});}else {const reason=r.reason instanceof Error&&(/^(Source HTTP \d{3}|Unsupported source content type|Feed size limit|Feed item limit|Feed complexity limit|Unsafe or oversized feed|Unbalanced XML|Unsupported XML|Unsupported XML entity|Source backoff active)$/.test(r.reason.message))?r.reason.message:'Source network, timeout or parsing failure';freshness.push({sourceId:adapters[k].id,status:'unavailable',observedAt:new Date(now).toISOString(),lastSuccessAt:null,message:reason+'. Previous captures retain original dates; no immediate retry.'});}});
 const baseline=previous.length?previous:privateRssReviewEnabled()?[]:capturedNews(now);const items=reconcileNews(baseline,rows).filter(i=>now-Date.parse(i.publishedAt||i.publishedDate||i.updatedAt)<=NEWS_LIMITS.retentionDays*86400000);
 return {version:1,mode:privateRssReviewEnabled()&&!publicSportsRssEnabled()?'review':live?'live':'captured',evaluatedAt:new Date(now).toISOString(),items,sources:newsSources,pushDelivery:false,freshness};
}
export async function boundedNewsText(response:Response,maxBytes=NEWS_LIMITS.feedBytes):Promise<string>{if(maxBytes>256*1024)throw Error('Feed size limit');if(Number(response.headers.get('content-length'))>maxBytes){await response.body?.cancel();throw Error('Feed size limit');}if(!response.body)throw Error('Empty feed');const reader=response.body.getReader(),decoder=new TextDecoder('utf-8',{fatal:true});let bytes=0,result='';try{for(;;){const next=await reader.read();if(next.done)break;bytes+=next.value.byteLength;if(bytes>maxBytes)throw Error('Feed size limit');result+=decoder.decode(next.value,{stream:true});}return result+decoder.decode();}finally{await reader.cancel();}}

export function safeSourceFailure(error:unknown){if(error instanceof Error&&/^(Source HTTP \d{3}|Unsupported source content type|Feed size limit|Feed item limit|Feed complexity limit|Unsafe or oversized feed|Unbalanced XML|Unsupported XML|Unsupported XML entity|Source backoff active)$/.test(error.message))return error.message;return 'Source network, timeout or parsing failure';}
