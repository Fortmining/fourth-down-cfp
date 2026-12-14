type GamecastHeader = {status:string; date:string; kickoffTbd?:boolean};
export function gamecastPolicy(game:GamecastHeader|undefined|null,now=Date.now()) {
 const pregame=game?.status==='pre';
 const kickoff=game&&!game.kickoffTbd?Date.parse(game.date):NaN;
 // Approach the known kickoff without waiting up to a full five-minute interval.
 const untilFast=kickoff-now-120000;
 return {pregame,intervalMs:pregame?(Number.isFinite(untilFast)?Math.min(300000,Math.max(15000,untilFast)):300000):15000};
}
