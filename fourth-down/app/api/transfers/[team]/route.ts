import {readHistoryPage} from '../../../lib/transfer-history';
import {isPulseTeam} from '../../../lib/pulse-teams';

export const dynamic='force-dynamic';

export async function GET(request:Request,{params}:{params:Promise<{team:string}>}) {
  const {team}=await params,none={'Cache-Control':'no-store'};
  if(!isPulseTeam(team))return Response.json({available:false},{status:404,headers:none});
  const raw=new URL(request.url).searchParams.get('page')??'1';
  if(!/^[1-9][0-9]{0,2}$/.test(raw))return Response.json({available:false},{status:400,headers:none});
  const page=await readHistoryPage(team,Number(raw));
  // Pages are not cached, so a client never mixes editions from a cache.
  return Response.json(page?{available:true,...page}:{available:false},{headers:none});
}
