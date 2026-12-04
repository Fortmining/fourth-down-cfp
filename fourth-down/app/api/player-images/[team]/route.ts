import {isPulseTeam} from '../../../lib/pulse-teams';
import {playerRoster} from '../../../lib/players-reader';
export const dynamic='force-dynamic';
export async function GET(_request:Request,{params}:{params:Promise<{team:string}>}){
 const {team}=await params;
 if(!isPulseTeam(team))return Response.json({available:false},{status:404});
 const roster=await playerRoster(team);
 return roster?Response.json(roster,{headers:{'Cache-Control':'public, max-age=300, s-maxage=900, stale-while-revalidate=3600'}}):Response.json({available:false},{status:404});
}
