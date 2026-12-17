import {equalSecret,privateOddsEnabled} from '../../../../lib/private-odds-auth';
import {loadLiveFeed} from '../../../../lib/live-feed';
import {captureOddsApiBoard} from '../../../../lib/the-odds-api-store';
export async function GET(request:Request){
 const secret=process.env.CRON_SECRET,headers={'Cache-Control':'private, no-store'};
 if(!privateOddsEnabled()||process.env.VERCEL_ENV!=='production'||!secret||!equalSecret(request.headers.get('authorization')||'','Bearer '+secret))return new Response(null,{status:401,headers});
 const now=new Date(),hour=now.getUTCHours();
 if(hour!==14&&hour!==23)return Response.json({captured:false,code:'outside-capture-window'},{headers});
 try{
  const response=await loadLiveFeed(),slate=await response.json();
  if(!response.ok||slate.scoreboardAvailable!==true||!Array.isArray(slate.games))return Response.json({code:'schedule-unavailable'},{status:503,headers});
  const games=slate.games.filter((g:{id:string;status:string;date:string;kickoffTbd?:boolean;teams?:{name:string;homeAway?:string}[]})=>/^\d{1,12}$/.test(g.id)&&g.status==='pre'&&!g.kickoffTbd&&Date.parse(g.date)>now.getTime()&&['home','away'].every(side=>g.teams?.some(t=>t.homeAway===side&&t.name?.trim()&&!/^tbd$/i.test(t.name.trim()))));
  if(!games.length)return Response.json({captured:false,code:'no-confirmed-pregame-games'},{headers});
  const result=await captureOddsApiBoard(games,now);
  const ok=['captured','cache-reused','empty-priced-response'].includes(result.code);
  return Response.json({...result,captured:result.code==='captured'},{status:ok?200:503,headers});
 }catch{console.warn('Odds API capture failed',{code:'capture-or-cache-failed'});return Response.json({code:'capture-or-cache-failed'},{status:503,headers});}
}
