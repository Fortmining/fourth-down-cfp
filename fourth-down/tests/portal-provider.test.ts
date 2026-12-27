import test from 'node:test';
import assert from 'node:assert/strict';
import {pulseTeams} from '../app/lib/pulse-teams.ts';
import {advanceProvider,decodePortal,portalDelivery,readPortalSnapshot,type Snapshot} from '../app/lib/portal-provider.ts';
import {defaultAlertPreferences,selectedEvent} from '../app/lib/alerts.ts';
import type {Change} from '../app/lib/portal-stream.ts';

const hour=3600000,now=Date.parse('2026-12-27T12:00:00Z');
const first={year:2027,team:'2633',name:'Alex Example',direction:'outgoing' as const,origin:'Tennessee',destination:'',date:'',position:'RB'};
const packet=(at:number,records:Snapshot['records']=[first]):Snapshot=>({programs:138,version:1,year:2027,observedAt:at/1000,records});
const baseline=advanceProvider(undefined,packet(now-24*hour),now-24*hour)!;

test('one sealed cycle across 138 programs seeds without sending, then selects only opted-in teams',()=>{
  const rows=pulseTeams.map((team,i)=>({...first,team:team.id,origin:team.name,name:'Player Example '+i}));
  const base=advanceProvider(undefined,packet(now-hour,rows),now-hour)!;
  assert.equal(base.pending.length,0);
  const next=advanceProvider(base,packet(now,rows.map(r=>({...r,destination:'Example School'}))),now)!;
  assert.equal(next.teams,138);
  const alerts=portalDelivery(next,[],now).provider;
  assert.equal(alerts.length,138);
  assert.equal(new Set(alerts.map(a=>a.id)).size,138);
  const prefs=defaultAlertPreferences();
  prefs.favorites=[{name:'Tennessee',id:'2633'}];
  prefs.pulseNews!.rosterRecruiting=true;
  assert.ok(!alerts.some(e=>selectedEvent(e,prefs)));
  prefs.pulseNews!.transferPortal=true;
  const mine=alerts.filter(e=>selectedEvent(e,prefs));
  assert.equal(mine.length,1);
  assert.deepEqual(mine[0].teamIds,['2633']);
  assert.match(mine[0].url,/portalPlayer=Player%20Example/);
  assert.match(mine[0].body,/reported move/);
  assert.equal(advanceProvider(next,packet(now),now),next);
  assert.equal(advanceProvider(next,packet(now-hour),now),next);
  assert.equal(advanceProvider(next,null,now),next);
  assert.equal(portalDelivery(next,[],now+2*hour).provider.length,0);
});

test('no disappearance, duplicate, ambiguous match or long gap causes a false alert',()=>{
  assert.deepEqual(advanceProvider(baseline,packet(now,[first,{...first,position:'LB'}]),now)?.pending,[]);
  const absent=advanceProvider(baseline,packet(now,[{...first,team:'61',origin:'Georgia'}]),now)!;
  assert.equal(absent.pending.length,1);
  assert.equal(advanceProvider(absent,packet(now+hour),now+hour)?.pending.length,0);
  assert.equal(advanceProvider(baseline,packet(now+24*hour,[{...first,destination:'Georgia'}]),now+24*hour)?.pending.length,0);
  const priorYear={...baseline,year:2026};
  assert.equal(advanceProvider(priorYear,packet(now,[{...first,destination:'Georgia'}]),now)?.pending.length,0);
});

test('reported move, incoming and explicit withdrawal support one current status per team',()=>{
  const dest={...first,destination:'Georgia'};
  const next=advanceProvider(baseline,packet(now,[dest,{...dest,team:'61',direction:'incoming'}]),now)!;
  assert.equal(next.pending.length,2);
  assert.match(next.pending[1].event.body,/from Tennessee/);
  const withdrawn=advanceProvider(next,packet(now+hour,[{...first,withdrawn:true}]),now+hour)!;
  assert.equal(withdrawn.pending.length,1);
  assert.match(withdrawn.pending[0].event.body,/withdrawal reported/);
  const report={team:'2633',name:first.name,year:2027,kind:'withdrawn'} as Change;
  const current=portalDelivery(withdrawn,[report],now+hour);
  assert.equal(current.provider.length,0);
  assert.equal(current.reports.length,1);
  assert.equal(advanceProvider(withdrawn,packet(now+2*hour,[{...first,withdrawn:true}]),now+2*hour)?.pending.length,0);
});

test('national snapshot fails closed on stale, unknown, partial, malformed or empty inputs',async()=>{
  const valid=packet(now);
  assert.deepEqual(decodePortal(JSON.stringify(valid),now),valid);
  for(const change of [{year:2026},{observedAt:(now-37*hour)/1000},{observedAt:now},{programs:137},{extra:true},
    {records:[]},{records:[{...first,team:'0'}]},{records:[{...first,grade:'x'}]},{records:[{...first,withdrawn:false}]}]){
    assert.equal(decodePortal(JSON.stringify({...valid,...change}),now),null);
  }
  const env={PULSE_CFBD_READ:'cloudflare-v1',PULSE_CFBD_ACCESS_CLIENT_ID:'client',PULSE_CFBD_ACCESS_CLIENT_SECRET:'test',
    PULSE_CFBD_ORIGIN_BEARER:'fixture'} as unknown as NodeJS.ProcessEnv;
  let calls=0;
  const fetcher:typeof fetch=async(input,init)=>{
    calls++;
    assert.equal(input,'https://cfbd.fortmedia.cc/v1/teams/0?portal=current');
    assert.equal(init?.redirect,'error');
    assert.equal(new Headers(init?.headers).get('Authorization'),'Bearer fixture');
    return Response.json(valid);
  };
  assert.equal(await readPortalSnapshot(now,fetcher,{...env,PULSE_CFBD_READ:''}),null);
  assert.deepEqual(await readPortalSnapshot(now,fetcher,env),valid);
  assert.equal(calls,1);
  assert.equal(await readPortalSnapshot(now,async()=>new Response('',{status:503}),env),null);
});
