import {playoffGames,resolveSlot,type BracketPicks} from './bracket-predictor.ts';
import {gameProbability} from './playoff/game-prediction.ts';

export const runCounts = [1000,10000,50000] as const;
export type SimulationInput = {seeds:string[];ratings:Record<string,number>;runs:number;seed:number};
type Pair = {game:string;a:string;b:string;meetings:number;aWins:number;modelChance:number};

export function createSimulation(input:SimulationInput) {
 const {seeds,ratings,runs,seed}=input;
 if(!runCounts.some(count=>count===runs)||!Number.isInteger(seed)||seed<0||seed>0xffffffff||
    seeds.length!==12||new Set(seeds).size!==12||seeds.some(id=>!id||!Object.hasOwn(ratings,id)||!Number.isFinite(ratings[id])))throw Error('A rated 12-team field and a valid run count and seed are required.');
 let state=seed>>>0, completed=0;
 const totals=Object.fromEntries(seeds.map(id=>[id,{quarterfinal:0,semifinal:0,final:0,champion:0}]));
 const pairs=new Map<string,Pair>();
 function step(batch:number) {
  for(let end=Math.min(runs,completed+batch);completed<end;completed++){
   const winners:BracketPicks={};
   for(const id of seeds.slice(0,4))totals[id].quarterfinal++;
   for(const game of playoffGames){
    const a=resolveSlot(game.a,seeds,winners), b=resolveSlot(game.b,seeds,winners);
    const key=game.id+':'+a+':'+b;
    let pair=pairs.get(key);
    if(!pair){
     // Frozen retrospective fit. Public output remains gated pending validation.
     pair={game:game.id,a,b,meetings:0,aWins:0,modelChance:gameProbability(ratings[a]-ratings[b],2.07037824,game.round===0?0.45910882:0)};
     pairs.set(key,pair);
    }
    state=(Math.imul(1664525,state)+1013904223)>>>0;
    const winner=state/4294967296<pair.modelChance?a:b;
    pair.meetings++;
    if(winner===a)pair.aWins++;
    winners[game.id]=winner;
    totals[winner][(['quarterfinal','semifinal','final','champion'] as const)[game.round]]++;
   }
  }
  return completed;
 }
 return {step,result:()=>({completed,totals,pairs:[...pairs.values()]})};
}
export type SimulationResult = ReturnType<ReturnType<typeof createSimulation>['result']>;
