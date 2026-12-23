import field from '../../../data/official-playoff-2026.json';
import {verifiedOfficialField} from '../../../lib/official-playoff';
import type {Game} from '../../../lib/tracker-types';
export async function GET(){
 if(!verifiedOfficialField(field))return Response.json({games:[]});
 try{
  const url=`https://site.api.espn.com/apis/site/v2/sports/football/college-football/scoreboard?groups=80&limit=150&seasontype=3&week=1&year=${field.season}`;
  const r=await fetch(url,{next:{revalidate:60},signal:AbortSignal.timeout(5500)});
  if(!r.ok)throw Error();
  const body=await r.json(),ids=new Set(Object.values(field.gameIds));
  if(!Array.isArray(body.events))throw Error();
  const games:Game[]=body.events.flatMap((e:any)=>{
   const c=e.competitions?.[0],s=e.status?.type;
   if(!ids.has(e.id)||e.season?.year!==field.season||!Array.isArray(c?.competitors)||!s)return [];
   return [{id:e.id,name:e.name,date:e.date,status:s.state,detail:s.shortDetail,providerStatus:s.name,completed:s.completed===true,broadcast:'',teams:c.competitors.map((t:any)=>({id:String(t.team?.id),name:t.team?.displayName,score:t.score,homeAway:t.homeAway,winner:t.winner,record:''}))}];
  });
  return Response.json({games},{headers:{'Cache-Control':'public, s-maxage=60, stale-while-revalidate=30'}});
 }catch{return Response.json({games:[]},{status:503,headers:{'Cache-Control':'no-store'}});}
}
