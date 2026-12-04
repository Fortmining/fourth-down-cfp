import tennessee from '../data/tennessee-player-stats-2026.json' with {type:'json'};
import {playerImageSources} from './player-images.ts';
export type PlayerMetric = {label:string;value:number};
export type StatsPlayer = {id:string;name:string;idProvider?:'cfbd';position?:string|null;jersey?:string|null;profileUrl?:string;espnId?:string;headshots?:string[];imageStatus?:string;groups:Record<string,PlayerMetric[]|undefined>};
export type PlayerStatEdition = {season:number;through?:string;capturedAt:string;lastCheckedAt?:string;source:string;players:StatsPlayer[]};

export function normalizeCfbdLeaders(leaders:readonly {id:string;name:string;category:string;yards:number}[]):StatsPlayer[] {
 const players=new Map<string,StatsPlayer>();
 for(const row of leaders){
  const player:StatsPlayer=players.get(row.id)??{id:row.id,name:row.name,idProvider:'cfbd',groups:{}};
  const group={passing:'Passing',rushing:'Rushing',receiving:'Receiving'}[row.category];
  if(!group||!Number.isFinite(row.yards)||player.name!==row.name)continue;
  player.groups[group]=[{label:group+' yards',value:row.yards}];
  players.set(row.id,player);
 }
 return [...players.values()];
}

export function playerGroup(players:readonly StatsPlayer[],group:string) {
 return players.flatMap(player=>{
  const metrics=player.groups[group];
  return metrics?.length?[{player,metrics}]:[];
 }).sort((a,b)=>b.metrics[0].value-a.metrics[0].value||a.player.name.localeCompare(b.player.name));
}

export function playerArtwork(player:StatsPlayer,logo?:string) {
 return playerImageSources(player.espnId,logo);
}

export function playerEdition(team:string,mirror?:{year:number;observedAt:number;value:{leaders:{id:string;name:string;category:string;yards:number}[]}}):PlayerStatEdition|null {
 if(team===tennessee.team && (!mirror || mirror.year===tennessee.season))return tennessee;
 if(!mirror)return null;
 return {season:mirror.year,capturedAt:new Date(mirror.observedAt*1000).toISOString(),
  source:'https://collegefootballdata.com/',players:normalizeCfbdLeaders(mirror.value.leaders)};
}
