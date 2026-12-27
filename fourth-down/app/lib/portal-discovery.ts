// Candidate-only portal discovery. Pure functions: no network, storage or publishing.
// Input is publisher-supplied feed metadata; every output still needs review.
export type Kind='intent'|'entered'|'withdrawn'|'disputed'|'superseded';
export type RosterPlayer={espnId:string;name:string;teamId:string};
export type FeedDoc={sourceId:string;url:string;title:string;teaser?:string;publishedAt:string;updatedAt:string;teamIds:string[]};
export type Claim={playerId:string;teamId:string;name:string;kind:Exclude<Kind,'superseded'>};
export type Unresolved={name:string;reason:'ambiguous-identity'|'unmatched-claim'};
export type Evidence={seq:number;sourceId:string;url:string;playerId:string;kind:Kind;updatedAt:string};

const fold=(s:string)=>s.normalize('NFKD').replace(/[\u0300-\u036f]/g,'').replace(/[’‘]/g,"'").toLowerCase();
export function rosterIndex(players:RosterPlayer[]){
 const index=new Map<string,RosterPlayer[]>();
 for(const p of players){const key=fold(p.name).trim();if(!/\s/.test(key))continue;const rows=index.get(key)||[];if(!rows.some(r=>r.espnId===p.espnId))rows.push(p);index.set(key,rows);}
 return index;
}

const PORTAL='(?:the\\s+)?(?:ncaa\\s+)?(?:college football\\s+)?(?:transfer\\s+)?portal';
// Order matters: withdrawal and dispute are tested before positive claims.
const PATTERNS:[Claim['kind'],string][]=[
 ['withdrawn',`(?:has\\s+)?(?:withdraws?|withdrawn|withdrew|removes? (?:his )?name|removed (?:his )?name|pulls? (?:his )?name|pulled (?:his )?name)\\s+(?:his name\\s+)?from\\s+${PORTAL}`],
 ['disputed',`(?:(?:will|does) not|won't|is not|isn't|denies (?:plans?|reports? (?:that )?(?:he )?(?:will|would))(?: to)?)\\s+(?:be\\s+)?(?:enter(?:ing)?)\\s+${PORTAL}`],
 ['intent',`(?:(?:reportedly\\s+)?(?:will|would)(?: be)? enter(?:ing)?|(?:plans?|planning|intends?|expected|set)(?: on)? (?:to enter|entering)|to enter|(?:is\\s+)?(?:reportedly\\s+)?entering|has announced (?:that )?(?:he will be entering|his intent(?:ion)? to enter)|announces? (?:his )?(?:intent(?:ion)?|plans?) to enter|has announced that he will be entering)\\s+${PORTAL}`],
 ['entered',`(?:has\\s+)?(?:officially\\s+)?(?:enters?|entered)\\s+${PORTAL}`],
];
const HEDGE=/\b(?:if|may|might|could|rumou?r\w*|fake|hoax|speculat\w*)\b|\?\s*$/i;
// "Former five-star" is a recruiting description, not a former program.
const FORMER=/\bformer\b(?!\s+(?:(?:five|four|three|\d)-star|blue-chip))/;
const NEGATED=/\b(?:not|never|denies|denied|won't|isn't|retract\w*)\b/i;

export function classify(doc:Pick<FeedDoc,'title'|'teaser'|'teamIds'>,index:Map<string,RosterPlayer[]>){
 const claims=new Map<string,Claim>(),unresolved=new Map<string,Unresolved>();
 const full=`${doc.title}${/[.!?]$/.test(doc.title)?'':'.'} ${doc.teaser||''}`.slice(0,2000);
 const hasPortal=/\btransfer portal\b/i.test(full);
 for(const raw of full.split('[…]')[0].split(/(?<=[.!?])\s+(?=[A-Z"“])|;/)){
  const sentence=fold(raw.replace(/^After [^,]{1,160},\s*/i,''));
  if(!/\bportal\b/.test(sentence)||(!hasPortal&&!/\btransfer\b/.test(sentence))||HEDGE.test(sentence))continue;
  for(const [kind,pattern] of PATTERNS){
   if((kind==='intent'||kind==='entered')&&NEGATED.test(sentence))continue;
   const match=new RegExp(`(?<![\\w'-])${pattern}(?![\\w-])`,'i').exec(sentence);
   if(!match)continue;
   // The claim binds only to the name immediately before it.
   const words=sentence.slice(0,match.index).replace(/\s+(?:has|is|also|officially|reportedly|now)\s*$/,'').trim().split(/\s+/);
   const beforeText=words.join(' ');
   let named=false;
   for(let n=Math.min(5,words.length);n>=2;n--){
    const name=words.slice(-n).join(' ');let rows=index.get(name);if(!rows)continue;
    named=true;
    // "former X" describes someone already gone from the rostered program.
    if(FORMER.test(beforeText.slice(Math.max(0,beforeText.length-name.length-40))))break;
    if(rows.length>1&&doc.teamIds.length)rows=rows.filter(r=>doc.teamIds.includes(r.teamId));
    if(rows.length!==1){unresolved.set(name,{name,reason:'ambiguous-identity'});break;}
    // "X and Y plan to enter": only Y binds, so a reviewer must see the sentence for X.
    if(/(?:\band|&)$/.test(words.slice(0,-n).join(' ')))unresolved.set(sentence,{name:sentence.slice(0,200),reason:'unmatched-claim'});
    const p=rows[0];if(!claims.has(p.espnId))claims.set(p.espnId,{playerId:p.espnId,teamId:p.teamId,name:p.name,kind});
    break;
   }
   // Surname-only or unrostered subjects go to a reviewer, never to a guess.
   if(!named&&!FORMER.test(beforeText))unresolved.set(sentence,{name:sentence.slice(0,200),reason:'unmatched-claim'});
   // One reading per sentence: "to enter" must not be re-read as a bare "enter".
   break;
  }
 }
 return {claims:[...claims.values()],unresolved:[...unresolved.values()]};
}

export function cycleOf(iso:string){const d=new Date(iso);return d.getUTCFullYear()+(d.getUTCMonth()>=7?1:0);}

/** Current review state for one player and cycle. Corrections never erase history. */
export function reviewStatus(rows:Evidence[]){
 // Latest word from each article; then the latest articles decide.
 const perDoc=new Map<string,Evidence>();
 for(const r of [...rows].sort((a,b)=>a.seq-b.seq))perDoc.set(`${r.sourceId} ${r.url}`,r);
 const live=[...perDoc.values()].filter(r=>r.kind!=='superseded').sort((a,b)=>a.updatedAt.localeCompare(b.updatedAt)||a.seq-b.seq);
 if(!live.length)return 'correction-review';
 const withdrawn=live.findLast(r=>r.kind==='withdrawn');
 const positive=live.findLast(r=>r.kind==='intent'||r.kind==='entered');
 if(live.some(r=>r.kind==='disputed'))return 'conflicted';
 if(withdrawn)return positive&&positive.updatedAt>withdrawn.updatedAt?'conflicted':'withdrawn-candidate';
 return live.some(r=>r.kind==='entered')?'entered-candidate':'intent-candidate';
}

export function coverage(teams:{id:string;name:string}[],sources:{id:string;teamIds:string[]}[],players:RosterPlayer[],health:Record<string,string>){
 const national=sources.filter(s=>!s.teamIds.length);
 const rows=teams.map(t=>{const direct=sources.filter(s=>s.teamIds.includes(t.id));return {teamId:t.id,name:t.name,rosterPlayers:players.filter(p=>p.teamId===t.id).length,directSources:direct.map(s=>s.id),healthyDirectSources:direct.filter(s=>health[s.id]==='ok').map(s=>s.id)};});
 return {programs:rows.length,withRoster:rows.filter(r=>r.rosterPlayers).length,withDirectSource:rows.filter(r=>r.directSources.length).length,withHealthyDirectSource:rows.filter(r=>r.healthyDirectSources.length).length,nationalOnly:rows.filter(r=>!r.directSources.length).length,nationalSources:national.map(s=>s.id),healthyNationalSources:national.filter(s=>health[s.id]==='ok').map(s=>s.id),teams:rows};
}
