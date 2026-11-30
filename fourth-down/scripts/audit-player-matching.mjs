import fs from 'node:fs/promises';
import {identifyStatsPlayers} from '../app/lib/player-identities.ts';
const catalog=JSON.parse(await fs.readFile('app/data/player-image-catalog-2026.json','utf8'));
let queue=Object.keys(catalog.teams),next=0;
const rows=[];
await Promise.all(Array.from({length:6},async()=>{while(next<queue.length){const team=queue[next++];try{
 const response=await fetch('https://fourth-down-cfp.vercel.app/api/news-pulse/intelligence/'+team,{signal:AbortSignal.timeout(20000)});
 if(!response.ok)throw Error('HTTP '+response.status);
 const packet=await response.json(),stats=packet.view?.datasets?.playerStats;
 const leaders=stats?.value?.leaders||[];
 const unique=[...new Map(leaders.map(p=>[p.id,p])).values()];
 const roster={season:catalog.season,players:catalog.teams[team].players,officialIds:team==='2633'?catalog.tennesseeOfficialIds:{}};
 const edition={season:stats?.year,players:unique.map(p=>({...p,idProvider:'cfbd',groups:{}}))};
 const matched=identifyStatsPlayers(edition,roster).players;
 rows.push({team,year:stats?.year,players:unique.length,matched:matched.filter(p=>p.espnId).length,unmatched:matched.filter(p=>!p.espnId).map(p=>({id:p.id,name:p.name}))});
 }catch(e){rows.push({team,error:String(e)});}}}));
const report={capturedAt:new Date().toISOString(),teams:rows.length,teamsWithStats:rows.filter(r=>r.players>0).length,players:rows.reduce((n,r)=>n+(r.players||0),0),matched:rows.reduce((n,r)=>n+(r.matched||0),0),failures:rows.filter(r=>r.error),byTeam:rows.sort((a,b)=>a.team.localeCompare(b.team))};
await fs.writeFile('reports/player-matching-2026.json',JSON.stringify(report,null,2));console.log(JSON.stringify({...report,byTeam:undefined}));
