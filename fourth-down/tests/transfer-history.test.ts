// Synthetic rows only: they exercise counts and paging, and are never product data.
import test from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {mkdtempSync,readFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {decodeHistoryPage,loadTransferHistory,readHistoryPage} from '../app/lib/transfer-history.ts';
import {buildNationalPortal,transferStatus,withHistory,type TeamTransfers} from '../app/lib/portal-national.ts';
import {decodeTeamView} from '../app/lib/cfbd-team-view.ts';

// Real collector export, stage copy and publisher paging over a temporary ledger.
const py=`
import sys,sqlite3,json,os,argparse
from pathlib import Path
sys.path[:0]=['scripts','ops/proxmox']
import pulse_cfbd_schedule as s, stage_team_views as stage, team_views_http as h
out=Path(sys.argv[1]); db=sqlite3.connect(':memory:'); s.initialize(db)
def rows(year,n_in,n_out):
    return [dict(name=f'Synthetic {year} {d} {i:03}',position='WR',direction=d,origin='A',destination='B',date=f'{year}-01-01')
            for d,n in (('incoming',n_in),('outgoing',n_out)) for i in range(n)]
s.publish(db,'2025/player/portal','/player/portal',{'2633':rows(2025,3,2)},100,'CollegeFootballData API')
s.publish(db,'2026/player/portal','/player/portal',{'2633':rows(2026,21,29),'333':rows(2026,130,120)},200,'CollegeFootballData API')
s.export_team_views(db,out/'views',2026,2026)
(out/'read').mkdir(); (out/'reg.json').write_text(json.dumps({'teams':[{'id':i,'division':'fbs'} for i in ('2633','333')]}))
stage.stage(argparse.Namespace(source=out/'views',destination=out/'read',registry=out/'reg.json'))
fd=os.open(out/'read',os.O_RDONLY)
body=h.read_history(fd,'333')
pages=json.loads(h.history_page(body,1))['pages']
(out/'pages.json').write_text(json.dumps([h.history_page(body,i).decode() for i in range(1,pages+1)]))
`;

test('full lists survive collector, stage, publisher paging and reader',async()=>{
  const dir=mkdtempSync(join(tmpdir(),'history-'));
  try{
    execFileSync('python3',['-B','-c',py,dir],{cwd:resolve(import.meta.dirname,'..')});
    const env={PULSE_CFBD_VIEWS_DIR:join(dir,'read')} as unknown as NodeJS.ProcessEnv;
    const read=(team:string,page:number)=>readHistoryPage(team,page,fetch,env);
    const tennessee=(await loadTransferHistory('2633',read))!;
    assert.deepEqual(tennessee.cycles.map(c=>[c.year,c.incoming,c.outgoing]),[[2026,21,29],[2025,3,2]]);
    assert.equal(tennessee.records.length,55);
    // The existing bounded view is unchanged for old readers.
    const view=decodeTeamView(readFileSync(join(dir,'read','2633.json'),'utf8'),'2633') as any;
    const t=view.datasets.transfers;
    assert.equal(t.value.outgoing.examples.length,12);
    const summary:TeamTransfers={team:'2633',year:t.year,observedAt:t.observedAt,inLatest:true,stale:false,
      incoming:t.value.incoming,outgoing:t.value.outgoing};
    const national=buildNationalPortal(['2633'],withHistory(summary,tennessee),201_000);
    assert.deepEqual(national.cycles,[2026,2025]);
    assert.equal(national.records.filter(r=>r.year===2026).length,50);
    assert.deepEqual([national.coverage.loaded,national.coverage.truncatedTeams,national.coverage.staleTeams],[1,0,0]);
    assert.equal(buildNationalPortal(['2633'],withHistory(summary,null),201_000).coverage.truncatedTeams,1);

    // Multi-page HTTP publisher output through the private reader.
    const pages:string[]=JSON.parse(readFileSync(join(dir,'pages.json'),'utf8'));
    assert.equal(pages.length,3);
    const cfg={PULSE_CFBD_READ:'cloudflare-v1',PULSE_CFBD_ACCESS_CLIENT_ID:'a',PULSE_CFBD_ACCESS_CLIENT_SECRET:'b',PULSE_CFBD_ORIGIN_BEARER:'c'} as unknown as NodeJS.ProcessEnv;
    const http=(serve:(n:number)=>Response)=>(team:string,page:number)=>readHistoryPage(team,page,
      (async(url:string)=>serve(Number(new URL(url).searchParams.get('history')))) as unknown as typeof fetch,cfg);
    const all=await loadTransferHistory('333',http(n=>new Response(pages[n-1])));
    assert.equal(all!.records.length,250);
    assert.equal(new Set(all!.records.map(r=>r.name)).size,250);
    // A publication between pages, a failed page or an older publisher yields nothing partial.
    const changed=pages[1].replace(/"edition":\s*"[0-9a-f]{64}"/,'"edition":"'+'0'.repeat(64)+'"');
    assert.equal(await loadTransferHistory('333',http(n=>new Response(n===2?changed:pages[n-1]))),null);
    assert.equal(await loadTransferHistory('333',http(n=>n===3?new Response('',{status:503}):new Response(pages[n-1]))),null);
    assert.equal(await loadTransferHistory('333',http(()=>new Response('',{status:404}))),null);
    assert.equal(decodeHistoryPage(pages[0],'2633',1),null);
    assert.equal(await read('2633',2),null);
  }finally{rmSync(dir,{recursive:true,force:true});}
});

test('withdrawn is accepted and shown only as the explicit provider value',()=>{
  const row={year:2027,direction:'outgoing',name:'Synthetic Player',position:'WR',origin:'A',destination:'',date:'2026-12-20'};
  const page=(extra:object)=>JSON.stringify({version:1,team:'2633',edition:'a'.repeat(64),page:1,pages:1,total:1,cycles:[],records:[{...row,...extra}]});
  assert.ok(decodeHistoryPage(page({}),'2633',1));
  assert.ok(decodeHistoryPage(page({withdrawn:true}),'2633',1));
  assert.equal(decodeHistoryPage(page({withdrawn:false}),'2633',1),null);
  assert.equal(decodeHistoryPage(page({eligibility:'Withdrawn'}),'2633',1),null);
  assert.equal(transferStatus(row),'Departure reported, destination undisclosed');
  assert.equal(transferStatus({...row,withdrawn:true}),'Listed by provider as withdrawn');
});
