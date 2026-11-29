import type {Poll} from '../rankings';
import type {Game} from '../tracker-types';
import type {SharedResumeDisplay} from './resume-pipeline';

export type RaceResume = NonNullable<SharedResumeDisplay['view']>['rows'][number];

export function publishedCfp(polls: readonly Poll[], season: number|null, now: number) {
  return polls.filter(poll=>poll.id==='cfp' && poll.season===season &&
    ['available','awaiting_update'].includes(poll.status) && poll.date &&
    Date.parse(poll.date)<=now && poll.teams.length===25 &&
    new Set(poll.teams.map(team=>team.teamId)).size===25 &&
    new Set(poll.teams.map(team=>team.rank)).size===25 &&
    poll.teams.every(team=>Number.isInteger(team.rank)&&team.rank>=1&&team.rank<=25))
    .sort((a,b)=>Date.parse(b.date!)-Date.parse(a.date!))[0];
}

export function nextRaceGame(teamId: string, games: readonly Game[], remaining: ReadonlyArray<Pick<RaceResume['remaining'][number],'gameId'|'date'|'opponent'|'kickoffTbd'|'conferenceGame'>>, now: number) {
  const liveIds = new Set(games.map(game=>game.id));
  const scheduled = remaining.filter(game=>!liveIds.has(game.gameId)&&Date.parse(game.date)>now).map(game=>({
    id:game.gameId,date:game.date,opponent:game.opponent,live:false,tbd:game.kickoffTbd,conference:game.conferenceGame,
  }));
  const current = games.flatMap(game=>{
    if (game.completed || (game.status!=='in'&&(game.status!=='pre'||Date.parse(game.date)<=now)) ||
        !game.teams.some(team=>team.id===teamId)) return [];
    return [{id:game.id,date:game.date,opponent:game.teams.find(team=>team.id!==teamId)?.name??'Opponent TBD',
      live:game.status==='in',tbd:game.kickoffTbd,conference:remaining.find(row=>row.gameId===game.id)?.conferenceGame}];
  });
  return [...current,...scheduled].sort((a,b)=>Number(b.live)-Number(a.live)||Date.parse(a.date)-Date.parse(b.date))[0];
}

