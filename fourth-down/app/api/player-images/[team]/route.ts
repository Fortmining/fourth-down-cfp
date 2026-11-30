import rawCatalog from '../../../data/player-image-catalog-2026.json';
import {isPulseTeam} from '../../../lib/pulse-teams';
import type {RosterPlayer} from '../../../lib/player-identities';
const catalog=rawCatalog as {season:number;capturedAt:string;teams:Record<string,{source:string;players:RosterPlayer[]}>;tennesseeOfficialIds:Record<string,string>};
export const dynamic='force-static';
export function generateStaticParams(){return Object.keys(catalog.teams).map(team=>({team}));}
export async function GET(_request:Request,{params}:{params:Promise<{team:string}>}){
 const {team}=await params;
 if(!isPulseTeam(team))return Response.json({available:false},{status:404});
 const roster=catalog.teams[team];
 if(!roster)return Response.json({available:false},{status:404});
 return Response.json({season:catalog.season,capturedAt:catalog.capturedAt,source:roster.source,
  players:roster.players.map(({espnId,name,jersey,position})=>({espnId,name,jersey,position})),
  officialIds:team==='2633'?catalog.tennesseeOfficialIds:{}},
  {headers:{'Cache-Control':'public, max-age=3600, stale-while-revalidate=86400'}});
}
