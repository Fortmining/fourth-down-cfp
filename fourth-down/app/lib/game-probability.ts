/** ESPN's supplied model values. No locally invented probabilities or EPA. */
export type ProbabilityPoint={playId:string;home:number;away:number;tie:number};
export type GameProbability={homeTeamId:string;awayTeamId:string;points:ProbabilityPoint[];source:'ESPN'};
export function normalizeGameProbability(raw:unknown,competition:unknown,playIds:ReadonlySet<string>):GameProbability|null{
 if(!competition||typeof competition!=='object')return null;
 const competitors=(competition as {competitors?:unknown}).competitors;
 if(!Array.isArray(competitors)||competitors.length!==2)return null;
 const homes=competitors.filter(t=>t?.homeAway==='home'),aways=competitors.filter(t=>t?.homeAway==='away');
 const home=String(homes[0]?.team?.id??''),away=String(aways[0]?.team?.id??'');
 if(homes.length!==1||aways.length!==1||!/^\d+$/.test(home)||!/^\d+$/.test(away)||home===away||!Array.isArray(raw))return null;
 const points=new Map<string,ProbabilityPoint>();
 for(const value of raw.slice(0,2000)){
  if(!value||typeof value!=='object')continue;
  const {playId,homeWinPercentage:home,tiePercentage:rawTie}=value;
  const tie=rawTie===undefined?0:rawTie;
  if(typeof playId!=='string'||!playIds.has(playId)||typeof home!=='number'||!Number.isFinite(home)||home<0||home>1||typeof tie!=='number'||!Number.isFinite(tie)||tie<0||home+tie>1)continue;
  points.set(playId,{playId,home,away:Math.max(0,1-home-tie),tie});
 }
 return points.size?{homeTeamId:home,awayTeamId:away,points:[...points.values()],source:'ESPN'}:null;
}
