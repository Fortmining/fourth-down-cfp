import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {classify,coverage,cycleOf,rosterIndex,type FeedDoc} from '../app/lib/portal-discovery.ts';
import {acknowledge,openStore,pending,runSource,statusFor} from '../scripts/transfer-portal-v2/discovery-store.ts';

// Synthetic players and headlines only.
const players=[{espnId:'1',name:'Alex Stone',teamId:'10'},{espnId:'2',name:'Sam Reed',teamId:'10'},{espnId:'3',name:'Sam Reed',teamId:'20'},{espnId:'4',name:'José Vale Jr.',teamId:'20'}];
const index=rosterIndex(players);
const run=(title:string,teamIds:string[]=[],teaser='')=>classify({title,teaser,teamIds},index);
const kinds=(title:string)=>run(title).claims.map(c=>c.kind);

test('claims require explicit wording bound to the named player',()=>{
 assert.deepEqual(kinds('State QB Alex Stone to enter the transfer portal'),['intent']);
 assert.deepEqual(kinds('Alex Stone has entered the transfer portal'),['entered']);
 assert.deepEqual(kinds('Alex Stone withdraws from the transfer portal'),['withdrawn']);
 assert.deepEqual(kinds('Alex Stone will not enter the transfer portal'),['disputed']);
 assert.deepEqual(kinds('Jose Vale Jr. plans to enter transfer portal'),['intent']);
 for(const t of ['Alex Stone may enter the transfer portal','Will Alex Stone enter the transfer portal?','Former State QB Alex Stone enters transfer portal','Alex Stone denies transfer portal rumor','Coach discusses Alex Stone and the transfer portal','Alex Stone is off the roster','Alex Stone enters the game'])assert.deepEqual(kinds(t),[],t);
 assert.deepEqual(run('Alex Stone watches as Chris Doe enters the transfer portal').claims,[]);
});
test('portal claims without a roster match are queued, not dropped',()=>{
 assert.deepEqual(run('Sources: State QB Stone plans to enter transfer portal').unresolved.map(u=>u.reason),['unmatched-claim']);
 assert.deepEqual(kinds('State CB Alex Stone entering transfer portal'),['intent']);
 assert.deepEqual(kinds('Alex Stone is planning on entering the transfer portal'),['intent']);
});
test('a recruiting-rank description is not a former program',()=>{
 assert.deepEqual(kinds('Sources: Former five-star CB Alex Stone to enter transfer portal, leaving State'),['intent']);
});
test('duplicate names are held unless the article team disambiguates',()=>{
 assert.equal(run('Sam Reed to enter transfer portal').claims.length,0);
 assert.equal(run('Sam Reed to enter transfer portal').unresolved[0].reason,'ambiguous-identity');
 assert.equal(run('Sam Reed to enter transfer portal',['20']).claims[0].playerId,'3');
});

const T0=Date.parse('2026-12-20T00:00:00Z'),H=3600000;
const doc=(url:string,title:string,hours:number):FeedDoc=>({sourceId:'a',url,title,teamIds:[],publishedAt:new Date(T0+hours*H).toISOString(),updatedAt:new Date(T0+hours*H).toISOString()});
test('checkpoint: silent baseline, no backfill, newer item, restart, outage, correction, block',async()=>{
 const dir=mkdtempSync(join(tmpdir(),'portal-')),path=join(dir,'s.sqlite'),a={id:'a',minimumPollMinutes:5};
 try{
  let db=openStore(path),reads=0;
  const go=(docs:FeedDoc[]|Error,hours:number,source=a)=>runSource(db,source,async()=>{reads++;if(docs instanceof Error)throw docs;return docs;},index,T0+hours*H);
  const first=doc('u1','Alex Stone to enter the transfer portal',-1);
  assert.equal((await go([first],0)).status,'ok');assert.equal(pending(db).length,0,'baseline is silent');
  assert.equal(statusFor(db,'1',2027),'intent-candidate');
  // late-arriving old item is history, not news
  await go([first,doc('old','Jose Vale Jr. to enter the transfer portal',-5)],1);assert.equal(pending(db).length,0);
  assert.equal((await go(Error('Source HTTP 503'),2)).status,'failed');
  assert.equal((await go([],2.5)).status,'deferred');assert.equal(reads,3);
  db.close();db=openStore(path);
  const newer=doc('u2','Sam Reed to enter the transfer portal',3);newer.teamIds=['10'];
  const recovered=await go([first,newer],4);assert.equal('recovered' in recovered&&recovered.recovered,true);
  assert.deepEqual(pending(db).map(r=>r.playerId),['2']);
  await go([first,newer],5);assert.equal(pending(db).length,1,'no duplicate, unacknowledged row survives');
  acknowledge(db,pending(db)[0].seq);assert.equal(pending(db).length,0);
  await go([],6);assert.equal(statusFor(db,'2',2027),'intent-candidate','disappearance is not inference');
  await go([{...first,title:'Correction: Alex Stone statement'}],7);
  assert.equal(statusFor(db,'1',2027),'correction-review');assert.equal(pending(db).at(-1)!.kind,'superseded');
  await go([doc('u3','Alex Stone will not enter the transfer portal',8)],9);assert.equal(statusFor(db,'1',2027),'conflicted');
  await go([doc('u4','Sam Reed withdraws from the transfer portal',10)].map(d=>({...d,teamIds:['10']})),11);assert.equal(statusFor(db,'2',2027),'withdrawn-candidate');
  const b={id:'b',minimumPollMinutes:5};
  assert.equal((await go(Error('Source HTTP 403'),12,b)).status,'blocked');
  const n=reads;assert.equal((await go([],500,b)).status,'blocked');assert.equal(reads,n,'blocked source is never retried');
  db.close();
 }finally{rmSync(dir,{recursive:true,force:true});}
});
test('failed apply leaves checkpoint unchanged',async()=>{
 const db=openStore(':memory:');
 const bad=[doc('u1','Alex Stone to enter the transfer portal',0),{...doc('u2','x',0),publishedAt:null as unknown as string}];
 assert.equal((await runSource(db,{id:'a',minimumPollMinutes:5},async()=>bad,index,T0)).status,'failed');
 assert.equal((db.prepare('SELECT count(*) n FROM evidence').get() as {n:number}).n,0);
 assert.equal((db.prepare('SELECT baselineAt FROM source').get() as {baselineAt:null}).baselineAt,null);
});
test('coverage and cycle',()=>{
 const c=coverage([{id:'10',name:'A'},{id:'20',name:'B'}],[{id:'o',teamIds:['10']},{id:'n',teamIds:[]}],players,{o:'failed',n:'ok'});
 assert.deepEqual([c.programs,c.withDirectSource,c.withHealthyDirectSource,c.nationalOnly],[2,1,0,1]);
 assert.equal(cycleOf('2026-12-25T00:00:00Z'),2027);assert.equal(cycleOf('2027-01-10T00:00:00Z'),2027);
});
