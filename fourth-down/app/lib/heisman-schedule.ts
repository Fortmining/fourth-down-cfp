import {espnTeamSource,normalizeTeamGame} from './team-detail';
import type {Contender} from './insights-types';
export async function contenderSchedules(contenders:Contender[],now=Date.now()){
 const entries=await Promise.allSettled([...new Set(contenders.map(p=>p.teamId))].map(async id=>{
  const packets=await Promise.allSettled([2,3].map(type=>espnTeamSource(`https://site.api.espn.com/apis/site/v2/sports/football/college-football/teams/${id}/schedule?season=2026&seasontype=${type}`,3600)));
  const games=packets.flatMap(r=>r.status==='fulfilled'&&r.value.season?.year===2026&&Array.isArray(r.value.events)?r.value.events.flatMap((raw:unknown)=>{const g=normalizeTeamGame(raw,id);return g&&g.status==='pre'&&Date.parse(g.date)>=now?[g]:[];}):[]);
  return [id,[...new Map(games.map(g=>[g.id,g])).values()].sort((a,b)=>Date.parse(a.date)-Date.parse(b.date)).slice(0,2).map(g=>({id:g.id,date:g.date,opponent:g.teams.find((t:{id:string;name:string})=>t.id!==id)!.name,status:g.providerStatus}))] as const;
 }));
 const byTeam=new Map(entries.flatMap(e=>e.status==='fulfilled'?[e.value]:[]));return contenders.map(p=>({...p,upcoming:byTeam.get(p.teamId)||[]}));
}
