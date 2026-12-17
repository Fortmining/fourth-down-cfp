import {privateOddsEnabled} from '../../../lib/private-odds-auth';
import {readOddsApiGame} from '../../../lib/the-odds-api-store';
import {easternGameDate} from '../../../lib/odds-matching';
export async function GET(request:Request){
 const headers={'Cache-Control':'private, no-store'};
 if(!privateOddsEnabled())return new Response(null,{status:404,headers});
 const query=new URL(request.url).searchParams,id=query.get('game')??'',date=query.get('date')??'';
 if(!/^\d{1,12}$/.test(id)||!/^\d{4}-\d{2}-\d{2}$/.test(date))return Response.json({error:'Invalid game request'},{status:400,headers});
 try{
  const board=await readOddsApiGame(id);
  return Response.json({...board,quotes:board.quotes.filter((q:{startsAt:string})=>easternGameDate(q.startsAt)===date)},{headers});
 }catch{return Response.json({error:'Pregame odds unavailable'},{status:503,headers});}
}
