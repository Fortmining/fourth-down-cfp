import type {PlayerStatEdition,StatsPlayer} from './player-stats-view.ts';
export type RosterPlayer={espnId:string;name:string;jersey:string|null;position:string|null};
export type PlayerRoster={season:number;capturedAt:string;source:string;players:RosterPlayer[];officialIds:Record<string,string>};
const fold=(value:string)=>value.toLowerCase().replace(/[^a-z0-9]/g,'');
export function identifyStatsPlayers(edition:PlayerStatEdition|null,roster:PlayerRoster|null):PlayerStatEdition|null {
 if(!edition||!roster||edition.season!==roster.season)return edition;
 const byId=new Map(roster.players.map(p=>[p.espnId,p]));
 return {...edition,players:edition.players.map((p):StatsPlayer=>{
  // CFBD athlete IDs are checked against the same-team ESPN roster; display-name aliases do not change an ID.
  // School-specific IDs use a reviewed crosswalk and retain name/jersey confirmation.
  // No name-only lookup: a duplicate name or a recruiting ID must never acquire a portrait.
  const candidate=byId.get(roster.officialIds[p.id]??p.id);
  const matches=candidate&&(p.idProvider==='cfbd'||fold(candidate.name)===fold(p.name))&&(!p.jersey||p.jersey===candidate.jersey);
  return {...p,espnId:matches?candidate.espnId:undefined};
 })};
}
