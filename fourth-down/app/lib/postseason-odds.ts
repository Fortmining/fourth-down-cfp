import {easternGameDate} from './odds-matching.ts';
type Game={id:string;cfp?:boolean;date:string;status:string;kickoffTbd?:boolean;teams:{name:string;homeAway?:string}[]};
// One hour of margin below the existing 24-hour price retention limit.
export const ODDS_MONTHLY_ATTEMPTS=20;
const advanceMs=23*3600000;
export function oddsCaptureDate(games:Game[],now=Date.now(),cfpIds:ReadonlySet<string>=new Set(),preferAdvance=false){
 const dates=new Map<string,{cfp:boolean;first:number;count:number}>();
 const today=easternGameDate(new Date(now).toISOString());
 for(const g of games){
  const kickoff=Date.parse(g?.date);
  if(g?.status!=='pre'||g.kickoffTbd||!(kickoff>now)||!Array.isArray(g.teams)||!['home','away'].every(side=>g.teams.some(t=>t?.homeAway===side&&typeof t.name==='string'&&t.name.trim()&&!/^tbd$/i.test(t.name.trim()))))continue;
  const date=easternGameDate(g.date);if(preferAdvance&&date===today)continue;
  if(date!==today&&kickoff-now>advanceMs)continue;
  const prior=dates.get(date);dates.set(date,{cfp:!!prior?.cfp||g.cfp===true||cfpIds.has(g.id),first:Math.min(prior?.first??Infinity,kickoff),count:(prior?.count??0)+1});
 }
 return [...dates].sort(([ad,a],[bd,b])=>Number(b.cfp)-Number(a.cfp)||(preferAdvance?-1:1)*(Number(bd===today)-Number(ad===today))||a.first-b.first||b.count-a.count||ad.localeCompare(bd))[0]?.[0]??null;
}
export function oddsCoverageThrough(games:Game[],date:string,now:number){
 return games.reduce((last,g)=>{
  const kickoff=Date.parse(g?.date);
  return g?.status==='pre'&&!g.kickoffTbd&&kickoff>now&&easternGameDate(g.date)===date&&Array.isArray(g.teams)&&['home','away'].every(side=>g.teams.some(t=>t?.homeAway===side&&typeof t.name==='string'&&t.name.trim()&&!/^tbd$/i.test(t.name.trim())))?Math.max(last,kickoff):last;
 },0);
}
export function usableThrough(capturedAt:string,through:number){
 return !through||Date.parse(capturedAt)+86400000>through;
}
export function cfpSlotsToProtect(games:Game[],selectedDate:string,now:number,cfpIds:ReadonlySet<string>){
 const month=new Date(now).toISOString().slice(0,7), dates=new Set<string>();
 for(const game of games){
  if(game?.status!=='pre'||!(Date.parse(game.date)>now)||!(game.cfp===true||cfpIds.has(game.id)))continue;
  const date=easternGameDate(game.date);
  if(date===selectedDate)return 0; // The selected date itself serves a CFP game.
  if(date>selectedDate&&date.startsWith(month))dates.add(date);
 }
 return Math.min(ODDS_MONTHLY_ATTEMPTS,dates.size);
}
export function oddsFailureCode(error:unknown){
 const m=error instanceof Error?error.message:'';
 if(/^capture-denied:(provider-reserve|date-attempt|daily-limit|monthly-limit|cfp-slots-protected)$/.test(m))return m;
 if(m==='Pregame odds were not captured for this game.')return 'cache-miss';
 if(/^Private odds cache|^Private odds requires/.test(m))return 'cache-error';
 if(/^Odds provider|^Provider /.test(m))return 'provider-error';
 if(m==='Odds capture is temporarily unavailable')return 'provider-not-configured';
 return 'source-or-unexpected-error';
}
