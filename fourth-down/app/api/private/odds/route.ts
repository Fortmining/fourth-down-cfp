import {oddsFailureCode} from '../../../lib/postseason-odds';
import {espnTeamSource,normalizeTeamGame} from '../../../lib/team-detail';
import {easternGameDate,matchOddsEvent} from '../../../lib/odds-matching';
import {NextResponse} from 'next/server';
import {privateOddsEnabled} from '../../../lib/private-odds-auth';
import {oddsAdmin} from '../../../lib/odds-device-auth';
import {privateOddsSnapshot,probePrivateOddsCache} from '../../../lib/private-odds-cache';
export async function GET(request:Request){
 const headers={'Cache-Control':'private, no-store','Vary':'Cookie, Authorization'};
 if(!privateOddsEnabled())return new Response(null,{status:404,headers});
 try{
 const respond=(body:unknown)=>NextResponse.json(body,{headers});
 const query=new URL(request.url).searchParams,date=query.get('date')||'',gameId=query.get('game')||'',admin=oddsAdmin(request);
 if(admin&&query.get('probe')==='cache')return respond(await probePrivateOddsCache());
 if(!/^\d{4}-\d{2}-\d{2}$/.test(date)||(!gameId&&!admin)||gameId&&!/^\d{1,12}$/.test(gameId))return NextResponse.json({error:'Invalid game request'},{status:400,headers});
 if(!gameId){const snapshot=await privateOddsSnapshot(date,undefined,true);const {source:unused,...safe}=snapshot;void unused;return respond(safe);}
 const raw=await espnTeamSource(`https://site.api.espn.com/apis/site/v2/sports/football/college-football/summary?event=${gameId}`,60),header=raw.header,c=header?.competitions?.[0];
 if(String(header?.id)!==gameId||header?.season?.year!==2026)throw Error('Game identity unavailable');
 const game=normalizeTeamGame({...header,date:c?.date});if(!game||easternGameDate(game.date)!==date)return NextResponse.json({error:'Game date does not match'},{status:400,headers});
 // Viewer requests never reserve or call the provider.
 const snapshot=await privateOddsSnapshot(date,undefined,true);
 const match=matchOddsEvent(game,snapshot.events||[],Date.now(),true);
 if(!match.event)console.info('Odds viewer outcome',{date,gameId,code:match.status});
 else if(!snapshot.quotes.some(q=>q.eventId===match.event!.id))console.info('Odds viewer outcome',{date,gameId,code:'matched-event-no-prices'});
 return respond({provider:snapshot.provider,observedAt:snapshot.observedAt,delaySeconds:snapshot.delaySeconds,quotes:match.event?snapshot.quotes.filter(q=>q.eventId===match.event!.id):[],expiresAt:snapshot.expiresAt});
 }catch(error){const code=oddsFailureCode(error);if(code!=='cache-miss')console.warn('Odds request unavailable',{code});else console.info('Odds viewer outcome',{code});return NextResponse.json({error:'Pregame odds are unavailable for this game.'},{status:503,headers});}
}
