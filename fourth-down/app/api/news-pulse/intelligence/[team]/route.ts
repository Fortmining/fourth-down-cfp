import {loadTeamView} from '../../../../lib/team-view-source';
import {isPulseTeam} from '../../../../lib/pulse-teams';

export async function GET(_request:Request, {params}:{params:Promise<{team:string}>}) {
  const {team}=await params;
  if(!isPulseTeam(team))return Response.json({available:false},{status:404});
  const {view,stale,lastSuccessfulRefresh}=await loadTeamView(team);
  return Response.json({available:!!view,view,stale,lastSuccessfulRefresh:lastSuccessfulRefresh??null},{headers:{'Cache-Control':stale?'no-store':view?'public, max-age=300':'no-store'}});
}
