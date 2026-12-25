import {buildNationalPortal,retainLastGood,withHistory,type NationalPortal,type TeamTransfers} from '../../lib/portal-national';
import {loadTransferHistory,readHistoryPage} from '../../lib/transfer-history';
import {loadTeamView,nationalReadAllowed} from '../../lib/team-view-source';
import {pulseTeams} from '../../lib/pulse-teams';

export const dynamic='force-dynamic';
export const maxDuration=30;
const CONCURRENCY=6,DEADLINE=20_000,TTL=30*60_000,RETRY=60_000;
let memo:{until:number;data:NationalPortal}|null=null;
let pending:Promise<NationalPortal>|null=null;

async function collect():Promise<NationalPortal> {
  const programs=pulseTeams.map(t=>t.id),queue=[...programs],loaded:TeamTransfers[]=[],until=Date.now()+DEADLINE;
  await Promise.all(Array.from({length:CONCURRENCY},async()=>{
    for(let team=queue.shift();team&&Date.now()<until;team=queue.shift()){
      try{
        const result=await loadTeamView(team);
        const edition=(result.view as {datasets?:Record<string,any>}|null)?.datasets?.transfers;
        if(edition)loaded.push({team,year:edition.year,observedAt:edition.observedAt,inLatest:edition.inLatest,
          stale:result.stale,incoming:edition.value.incoming,outgoing:edition.value.outgoing});
      }catch{/* reported as a missing program */}
    }
  }));
  // Summaries first, so a slow history read can never cost a program its summary.
  // Histories cost only private publisher reads, never provider or Redis calls.
  const rows:TeamTransfers[]=[],rest=[...loaded];
  await Promise.all(Array.from({length:CONCURRENCY},async()=>{
    for(let row=rest.shift();row;row=rest.shift())
      rows.push(...withHistory(row,Date.now()<until?await loadTransferHistory(row.team,readHistoryPage,until):null));
  }));
  return buildNationalPortal(programs,rows);
}

export async function GET() {
  const none={'Cache-Control':'no-store'};
  if(!nationalReadAllowed())return Response.json({available:false},{headers:none});
  if(!memo||Date.now()>memo.until){
    pending??=collect().finally(()=>{pending=null;});
    const data=retainLastGood(memo?.data,await pending);
    // Partial, failed or empty loads are labelled and retried sooner, never on every request.
    memo={until:Date.now()+(data.refreshFailed||data.coverage.missing.length?RETRY:TTL),data};
  }
  const {data}=memo;
  if(!data.coverage.loaded)return Response.json({available:false},{headers:none});
  return Response.json({available:true,...data},
    {headers:data.refreshFailed||data.coverage.missing.length?none:{'Cache-Control':'public, max-age=300'}});
}
