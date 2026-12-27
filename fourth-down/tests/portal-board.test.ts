import test from 'node:test';
import assert from 'node:assert/strict';
import {buildBoard,seasons,type Edition} from '../app/lib/portal-board.ts';
import {portalYear,recruitingYear} from '../app/lib/roster-cycle.ts';
import {officialFootballEvents} from '../app/lib/pulse-official-events.ts';
import {filterPrograms,teamsByLeague,leagues} from '../app/lib/program-directory.ts';
import type {TransferHistory} from '../app/lib/transfer-history-client.ts';

const now=Date.parse('2026-12-27T17:30Z');
const t='2633';
const old:Edition={year:2026,observedAt:100,inLatest:true,value:{incoming:{count:0,examples:[]},outgoing:{count:0,examples:[]}}};
const outgoing={name:'Travis Smith Jr',position:'WR',origin:'Tennessee',destination:'',date:''};
const feed:Edition={...old,year:2027,value:{...old.value,outgoing:{count:3,examples:[outgoing]}}};
const history:TransferHistory={team:t,edition:'1',cycles:[{year:2027,observedAt:101,revision:1,inLatest:true,source:'CFBD',incoming:0,outgoing:1}],records:[{...outgoing,year:2027,direction:'outgoing',withdrawn:true}]};

test('a prior team edition cannot hide or populate a reviewed cycle',()=>{
 assert.deepEqual(seasons(t,old,null,officialFootballEvents,[],now),[2027,2026]);
 const b=buildBoard(t,2027,old,null,officialFootballEvents);
 assert.equal(b.provider,undefined);
 assert.equal(b.counts.Incoming,0);
 assert.equal(b.counts.Announced,13);
 assert.equal(b.rows.every(r=>r.status==='Announced'&&r.source.url.startsWith('https://')),true);
 assert.equal(new Set(b.rows.map(r=>r.name)).size,13);
 assert.deepEqual([b.losses,b.additions,b.net],[14,21,7]);
});
test('team and season changes isolate roster evidence',()=>{
 assert.equal(buildBoard(t,2026,old,null,officialFootballEvents).counts.Incoming,4);
 assert.equal(buildBoard(t,2026,old,null,officialFootballEvents).counts.Announced,0);
 assert.equal(buildBoard('333',2027,undefined,history,officialFootballEvents).rows.length,0);
 assert.deepEqual(seasons('333',undefined,history,officialFootballEvents,[],now),[2027]);
});
test('reported departure supersedes the corresponding plan even with punctuation differences',()=>{
 const b=buildBoard(t,2027,feed,null,[]);
 assert.equal(b.counts.Announced,12);
 assert.equal(b.counts.Outgoing,1);
 assert.equal(b.partial,true);
 // Missing names might already include other announcements.
 assert.deepEqual(b.totals,{Incoming:0,Outgoing:3});
 assert.equal(b.losses,3);
});
test('a withdrawal remains visible and is excluded from projected losses',()=>{
 const b=buildBoard(t,2027,feed,history,[]);
 assert.equal(b.counts.Withdrawn,1);
 assert.equal(b.counts.Outgoing,0);
 assert.equal(b.counts.Announced,12);
 assert.equal(b.losses,13);
 assert.equal(b.partial,false);
});
test('an older full list cannot displace a more recent report',()=>{
 const b=buildBoard(t,2027,{...feed,observedAt:102},history,[]);
 assert.equal(b.counts.Withdrawn,0);
 assert.equal(b.counts.Outgoing,1);
});
test('directory renders each program exactly once and preserves school names',()=>{
 const teams=leagues.flatMap(league=>filterPrograms('',league));
 assert.equal(teams.length,138);
 assert.equal(new Set(teams.map(t=>t.id)).size,138);
 for(const p of teamsByLeague)assert.equal(p.school+' '+p.nickname,p.name);
 assert.equal(filterPrograms('tennessee','SEC')[0].id,'2633');
 assert.equal(filterPrograms('san jose','')[0].school,'San José State');
 assert.equal(filterPrograms('Crimson Tide','SEC')[0].school,'Alabama');
 assert.equal(filterPrograms('Blue Devils','ACC')[0].school,'Duke');
 assert.equal(filterPrograms('Volunteers','Big Ten').length,0);
});

test('every program opens the same cycle while prior data stays in history',()=>{
 for(const {id} of teamsByLeague){
   assert.deepEqual(seasons(id,old,null,[],[],now),[2027,2026]);
   const empty=buildBoard(id,2027,old,null,[]);
   assert.equal(empty.provider,undefined);
   assert.ok(empty.rows.every(r=>r.lane==='Announced'));
   assert.equal(buildBoard(id,2026,old,null,[]).provider?.year,2026);
 }
 assert.equal(teamsByLeague.length,138);
 assert.equal(portalYear(Date.parse('2026-11-30T23:59Z')),2026);
 assert.equal(portalYear(Date.parse('2026-12-01T00:00Z')),2027);
 assert.equal(portalYear(Date.parse('2027-01-01T00:00Z')),2027);
 assert.equal(recruitingYear(now),2027);
});

test('Ole Miss shows 29 in and 27 out even while only 12 names per side have arrived',()=>{
 const group=(count:number)=>({count,examples:Array.from({length:12},(_,i)=>({...outgoing,name:'Example '+i}))});
 const summary={...old,value:{incoming:group(29),outgoing:group(27)}};
 const b=buildBoard('145',2026,summary,null,[]);
 assert.equal(b.partial,true);
 assert.deepEqual([b.additions,b.losses,b.net,b.rows.length],[29,27,2,24]);
 assert.equal(buildBoard('145',2027,summary,null,[]).rows.length,0);
 const published:TransferHistory={team:'145',edition:'2',cycles:[{...history.cycles[0],year:2026,incoming:29,outgoing:27}],
  records:(['incoming','outgoing'] as const).flatMap(direction=>Array.from({length:summary.value[direction].count},(_,i)=>
   ({...outgoing,year:2026,direction,name:'Example '+i})))};
 const full=buildBoard('145',2026,summary,published,[]);
 assert.deepEqual([full.additions,full.losses,full.net,full.rows.length,full.partial],[29,27,2,56,false]);
});
