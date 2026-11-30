import fs from 'node:fs';
import {gameStrengths} from '../app/lib/playoff/game-prediction.ts';
const {view}=JSON.parse(fs.readFileSync(process.argv[2],'utf8'));
if(view?.season!==2026||view.issues?.length||!view.snapshotId)throw Error('Expected a verified 2026 resume snapshot');
// The public packet exposes observation time, so using it as the effective
// date makes this a conservative as-observed replay rather than kickoff history.
const losses=new Map(view.rows.flatMap(row=>row.losses.map(game=>[game.gameId,{row,game}])));
const games=view.rows.flatMap(row=>row.wins.flatMap(game=>{
 const loser=losses.get(game.gameId);
 const scores=game.score?.split(/[–-]/).map(Number);
 if(!loser||!scores||scores.length!==2||scores[0]<=scores[1]||loser.game.observedAt!==game.observedAt)return [];
 return [{id:game.gameId,season:2026,date:game.observedAt,state:'post',completed:true,teams:[row.id,loser.row.id],scores,winner:row.id,observedAt:game.observedAt,source:'Confirmed Fourth Down resume ledger'}];
}));
const snapshots=[{label:'Before Rivalry Week',at:'2026-11-27T05:00:00Z'},{label:'After Rivalry Week',at:view.at}].map(({label,at})=>{
 const known=games.filter(g=>Date.parse(g.observedAt)<=Date.parse(at));
 const ratings=gameStrengths({season:2026,observedAt:at,teams:view.rows,games:known}).colley;
 return {label,at,games:known.length,order:[...ratings].sort((a,b)=>b[1]-a[1]).map(([id])=>id),ratings:Object.fromEntries([...ratings].map(([id,value])=>[id,Math.round(value*1e7)/1e7]))};
});
console.log(JSON.stringify({sourceSnapshot:view.snapshotId,snapshots},null,2));
