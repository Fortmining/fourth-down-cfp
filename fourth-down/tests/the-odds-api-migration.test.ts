import test from 'node:test';
import assert from 'node:assert/strict';
import {captureOddsApiBoard,readOddsApiGame,packBoard} from '../app/lib/the-odds-api-store.ts';
const startsAt='2099-12-20T01:00:00Z', at='2099-12-17T14:00:00Z';
const game={id:'123',name:'Alpha at Beta',date:startsAt,status:'pre',teams:[{id:'1',name:'Alpha',homeAway:'away'},{id:'2',name:'Beta',homeAway:'home'}]};
const event={sport_key:'americanfootball_ncaaf',commence_time:startsAt,home_team:'Beta',away_team:'Alpha',bookmakers:[{key:'draftkings',markets:[{key:'spreads',last_update:'2099-12-17T13:59:00Z',outcomes:[{name:'Alpha',price:-110,point:2.5},{name:'Beta',price:-110,point:-2.5}]}]}]};
test('only real, uniquely matched pregame prices are packed; no synthetic counterpart is added',()=>{
 assert.equal(packBoard([game],[event],at).rows[0].prices.length,2);
 assert.equal(packBoard([game],[event,event],at).outcomes['123'],'ambiguous');
 assert.equal(packBoard([{...game,kickoffTbd:true}],[event],at).rows.length,0);
 assert.equal(packBoard([game],[{...event,home_team:'Alpha',away_team:'Beta'}],at).rows.length,0);
 assert.equal(packBoard([game],[{...event,bookmakers:[{key:'draftkings',markets:[{...event.bookmakers[0].markets[0],outcomes:[event.bookmakers[0].markets[0].outcomes[0]]}]}]}],at).rows.length,0);
});
test('concurrent scheduled tick reserves once; provider error leaves valid prices; viewer uses only GET',async()=>{
 const previous=globalThis.fetch, env={...process.env};const calls:string[]=[];let held=false;const snapshot={...packBoard([game],[event],at).rows[0],capturedAt:new Date().toISOString()};
 try{
  process.env.THE_ODDS_API_KEY='synthetic-test-key';process.env.ODDS_PILOT_REDIS_URL='https://redis.invalid';process.env.ODDS_PILOT_REDIS_TOKEN='synthetic-redis';
  globalThis.fetch=async (input,opts)=>{
   if(String(input).startsWith('https://api.the-odds-api.com/')){calls.push('provider');assert.equal(opts?.redirect,'error');return new Response('',{status:503});}
   const [cmd,...args]=JSON.parse(String(opts?.body));calls.push(cmd);
   if(cmd==='EVAL'){assert.match(args[0],/EXISTS/);const val=held?0:1;held=true;return Response.json({result:val});}
   assert.equal(cmd,'GET');assert.match(args[0],/odds-api-v1.*game:123/);return Response.json({result:JSON.stringify(snapshot)});
  };
  const result=await Promise.all([captureOddsApiBoard([game],new Date(at)),captureOddsApiBoard([game],new Date(at))]);
  assert.deepEqual(result.map(x=>x.code).sort(),['cache-reused','provider-error']);assert.equal((await readOddsApiGame('123')).quotes.length,2);assert.deepEqual(calls,['EVAL','EVAL','provider','GET']);
 }finally{globalThis.fetch=previous;process.env=env;}
});
