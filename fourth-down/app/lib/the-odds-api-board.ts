import type {OddsQuote} from './odds-provider';
// Offline adapter candidate. No network, infrastructure or credentials here.
const aliases:Record<string,string>={appalachianstatemountaineers:'appstatemountaineers'};
const team=(s:unknown)=>{const k=String(s??'').normalize('NFKD').toLowerCase().replace(/[^a-z0-9]/g,'');return aliases[k]??k;};
const markets:Record<string,OddsQuote['market']>={h2h:'moneyline',spreads:'spread',totals:'total'};
export type BoardGame={id:string;name:string;date:string;status:string;kickoffTbd?:boolean;teams:{id:string;name:string;homeAway?:string}[]};
type Market={key:string;last_update?:string;outcomes:{name:string;price:number;point?:number}[]};
export type BoardEvent={sport_key:string;commence_time:string;home_team:string;away_team:string;bookmakers?:{key:string;last_update?:string;markets?:Market[]}[]};
export function normalizeBoard(games:BoardGame[],events:BoardEvent[],capturedAt:string){
 const now=Date.parse(capturedAt);if(!Number.isFinite(now))throw Error('Invalid capture time');
 const result:{quotes:OddsQuote[];outcomes:Record<string,string>}={quotes:[],outcomes:{}};
 for(const g of games){
  const home=g.teams?.find(t=>t.homeAway==='home'),away=g.teams?.find(t=>t.homeAway==='away'),kickoff=Date.parse(g.date);
  if(g.status!=='pre'||!(kickoff>now)||g.kickoffTbd||!home||!away||[home,away].some(t=>!team(t.name)||team(t.name)==='tbd')){result.outcomes[g.id]='not-pregame';continue;}
  const candidates=events.filter(e=>e.sport_key==='americanfootball_ncaaf'&&Date.parse(e.commence_time)>now&&Math.abs(Date.parse(e.commence_time)-kickoff)<=900000&&team(e.home_team)===team(home.name)&&team(e.away_team)===team(away.name));
  if(candidates.length!==1){result.outcomes[g.id]=candidates.length?'ambiguous':'unmatched';continue;}
  const before=result.quotes.length;
  for(const b of candidates[0].bookmakers??[])for(const m of b.markets??[]){
   const market=markets[m.key],updatedAt=m.last_update??b.last_update,updated=Date.parse(updatedAt??'');
   if(!market||typeof b.key!=='string'||!Number.isFinite(updated)||updated>now||!Array.isArray(m.outcomes)||m.outcomes.length!==2)continue;
   const pair=m.outcomes.map(o=>{
    const t=[home,away].find(t=>team(t.name)===team(o.name));
    if(!Number.isInteger(o.price)||Math.abs(o.price)<100||(market!=='moneyline'&&!Number.isFinite(o.point))||(market==='total'?!['Over','Under'].includes(o.name):!t))return null;
    return {eventId:String(g.id),eventName:g.name,startsAt:g.date,market,participant:t?.name??o.name,participantId:String(t?.id??o.name),line:market==='moneyline'?null:String(o.point),book:b.key,american:`${o.price>0?'+':''}${o.price}`,updatedAt:updatedAt!,capturedAt};
   });
   const valid=pair.filter(q=>q!==null);
   if(valid.length===2&&new Set(valid.map(q=>q.participantId)).size===2)result.quotes.push(...valid);
  }
  result.outcomes[g.id]=result.quotes.length>before?'priced':'matched-no-prices';
 }
 return result;
}
