import {playerIndex} from '../../lib/players-reader';
import catalog from '../../data/player-image-catalog-2026.json';
import {pulseTeams} from '../../lib/pulse-teams';
import {searchPlayers,type SearchPlayer} from '../../lib/player-search';
const teams=catalog.teams as Record<string,{players:{espnId:string;name:string;jersey?:string;position?:string}[]}>;
const players:SearchPlayer[]=pulseTeams.flatMap(team=>(teams[team.id]?.players||[]).map(p=>({espnId:p.espnId,name:p.name,jersey:p.jersey??null,position:p.position??null,teamId:team.id,teamName:team.name,conference:team.conference})));
export async function GET(request:Request){
 const p=new URL(request.url).searchParams,q=p.get('q')||'',team=p.get('team')||'',offset=Number(p.get('offset')||0);
 if(q.length>80||(team&&!pulseTeams.some(t=>t.id===team))||!Number.isInteger(offset)||offset<0||offset>20000)return Response.json({error:'Invalid player search'},{status:400});
 const fresh=await playerIndex();
 return Response.json({...searchPlayers(fresh?.players??players,q,team,offset),season:fresh?.season??catalog.season,capturedAt:fresh?.capturedAt??catalog.capturedAt},{headers:{'Cache-Control':'public, s-maxage=3600, stale-while-revalidate=86400'}});
}
