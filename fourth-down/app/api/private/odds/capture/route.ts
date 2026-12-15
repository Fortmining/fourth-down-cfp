import officialField from '../../../../data/official-playoff-2026.json';
import {verifiedOfficialField} from '../../../../lib/official-playoff';
import {equalSecret,privateOddsEnabled} from '../../../../lib/private-odds-auth';
import {oddsCaptureDate,oddsFailureCode,cfpSlotsToProtect,oddsCoverageThrough} from '../../../../lib/postseason-odds';
import {loadLiveFeed} from '../../../../lib/live-feed';
import {privateOddsSnapshot} from '../../../../lib/private-odds-cache';
export async function GET(request:Request){
 const secret=process.env.CRON_SECRET,headers={'Cache-Control':'private, no-store'};
 if(!privateOddsEnabled()||process.env.VERCEL_ENV!=='production'||!secret||!equalSecret(request.headers.get('authorization')||'','Bearer '+secret))return new Response(null,{status:401,headers});
 const now=Date.now(),hour=new Date(now).getUTCHours();
 if(hour!==14&&hour!==23)return Response.json({captured:false,code:'outside-capture-window'},{headers});
 let date:string|null=null;
 try{
  const response=await loadLiveFeed(), slate=await response.json();
  if(!response.ok||slate.scoreboardAvailable!==true||!Array.isArray(slate.games)){
   console.warn('Odds capture skipped',{code:'schedule-unavailable'});
   return Response.json({error:'Schedule unavailable; no capture attempted'},{status:503,headers});
  }
  const cfpIds=new Set(verifiedOfficialField(officialField,now)?Object.values(officialField.gameIds) as string[]:[]);
  date=oddsCaptureDate(slate.games,now,cfpIds,hour===23);
  if(!date)return Response.json({captured:false,code:'no-confirmed-pregame-games'},{headers});
  const snapshot=await privateOddsSnapshot(date,undefined,false,true,cfpSlotsToProtect(slate.games,date,now,cfpIds),oddsCoverageThrough(slate.games,date,now));
  const code=snapshot.quotes.length?(snapshot.cached?'cache-reused':'captured'):'empty-priced-response';
  console.info('Odds capture outcome',{date,code,quotes:snapshot.quotes.length});
  return Response.json({captured:!snapshot.cached,date,quotes:snapshot.quotes.length,code},{headers});
 }catch(error){const code=oddsFailureCode(error);console.warn('Odds capture unavailable',{date,code});return Response.json({error:'Capture unavailable; quota reservation preserved',code},{status:503,headers});}
}
