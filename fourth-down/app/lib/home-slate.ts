import type {Game} from './tracker-types';
import {matchesFollow} from './watchlist.ts';
import type {AlertPreferences} from './alerts';

// The scoreboard is authoritative for any game it already carries.
export function homeSlate(games:Game[],preferences:AlertPreferences,team:string,ranked:string[],now:number,schedule:Game[]=[]){
 const active=(preferences.following?.items??[]).filter(f=>f.createdAt<=now&&f.expiresAt>now);
 const follows=(g:Game)=>g.teams.some(t=>preferences.favorites.some(f=>f.id===t.id))||active.some(f=>matchesFollow(f,g));
 const valid=(g:Game)=>g.teams.length===2&&g.teams.every(t=>t.name&&t.id)&&Number.isFinite(Date.parse(g.date));
 const playable=(g:Game)=>g.status==='in'||(g.status==='pre'&&!/cancel|postpon|suspend/i.test(g.detail));
 const priority=(g:Game)=>g.status==='in'?0:g.status==='pre'?1:2;
 const time=(g:Game)=>(g.status==='post'?-1:1)*Date.parse(g.date);
 const order=(a:Game,b:Game)=>priority(a)-priority(b)||time(a)-time(b);
 const listed=games.filter(valid);
 const rankedCount=(g:Game)=>g.teams.filter(t=>ranked.includes(t.id)).length;
 const pool=[...listed,...schedule.filter(g=>valid(g)&&!games.some(x=>x.id===g.id))];
 const own=pool.filter(g=>team&&g.teams.some(t=>t.id===team)&&(playable(g)||g.completed)).sort(order);
 const national=listed.filter(g=>playable(g)||g.completed).sort((a,b)=>priority(a)-priority(b)||
   Number(follows(b))-Number(follows(a))||rankedCount(b)-rankedCount(a)||time(a)-time(b));
 const game=team?own[0]:national[0];
 const rest=national.filter(g=>g.id!==game?.id);
 const watched=rest.filter(follows);
 return {game,watched,around:rest.filter(g=>!watched.includes(g)).slice(0,3)};
}
