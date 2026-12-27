// Durable per-source checkpoint. Append-only evidence with an acknowledged outbox.
import {createHash} from 'node:crypto';
import {DatabaseSync} from 'node:sqlite';
import {classify,cycleOf,reviewStatus,type Evidence,type FeedDoc,type RosterPlayer} from '../../app/lib/portal-discovery.ts';

export type Source={id:string;minimumPollMinutes:number|null};
const DDL=`
CREATE TABLE IF NOT EXISTS source(id TEXT PRIMARY KEY,baselineAt TEXT,lastOk TEXT,failures INTEGER NOT NULL DEFAULT 0,blocked INTEGER NOT NULL DEFAULT 0,nextAt INTEGER NOT NULL DEFAULT 0,error TEXT);
CREATE TABLE IF NOT EXISTS doc(source TEXT,url TEXT,hash TEXT NOT NULL,title TEXT NOT NULL,publishedAt TEXT NOT NULL,PRIMARY KEY(source,url));
CREATE TABLE IF NOT EXISTS evidence(seq INTEGER PRIMARY KEY AUTOINCREMENT,sourceId TEXT,url TEXT,playerId TEXT,teamId TEXT,name TEXT,cycle INTEGER,kind TEXT,publishedAt TEXT,updatedAt TEXT,observedAt TEXT,pending INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS review(source TEXT,url TEXT,name TEXT,reason TEXT,PRIMARY KEY(source,url,name));`;
export function openStore(path:string){const db=new DatabaseSync(path);db.exec('PRAGMA busy_timeout=5000;'+DDL);return db;}
type State={baselineAt:string|null;failures:number;blocked:number;nextAt:number};
const state=(db:DatabaseSync,id:string)=>db.prepare('SELECT * FROM source WHERE id=?').get(id) as State|undefined;

function apply(db:DatabaseSync,source:Source,docs:FeedDoc[],index:Map<string,RosterPlayer[]>,now:number){
 const observedAt=new Date(now).toISOString(),baselineAt=state(db,source.id)?.baselineAt||null;
 const add=db.prepare('INSERT INTO evidence(sourceId,url,playerId,teamId,name,cycle,kind,publishedAt,updatedAt,observedAt,pending) VALUES(?,?,?,?,?,?,?,?,?,?,?)');
 for(const d of docs){
  const hash=createHash('sha256').update(JSON.stringify([d.title,d.teaser||''])).digest('hex');
  const old=db.prepare('SELECT hash,publishedAt FROM doc WHERE source=? AND url=?').get(source.id,d.url) as {hash:string;publishedAt:string}|undefined;
  if(old?.hash===hash)continue;
  const {claims,unresolved}=classify(d,index);
  for(const u of unresolved)db.prepare('INSERT OR IGNORE INTO review VALUES(?,?,?,?)').run(source.id,d.url,u.name,u.reason);
  const prior=db.prepare('SELECT playerId,teamId,name,cycle,kind FROM evidence WHERE sourceId=? AND url=? AND seq IN (SELECT max(seq) FROM evidence WHERE sourceId=? AND url=? GROUP BY playerId)').all(source.id,d.url,source.id,d.url) as {playerId:string;teamId:string;name:string;cycle:number;kind:string}[];
  // A revision is always news to a reviewer. A first sighting is news only if
  // the source already has a baseline and the item is newer than it (no backfill).
  const pending=Number(!!baselineAt&&(!!old||d.updatedAt>baselineAt));
  for(const c of claims){if(prior.some(p=>p.playerId===c.playerId&&p.kind===c.kind))continue;add.run(source.id,d.url,c.playerId,c.teamId,c.name,cycleOf(old?.publishedAt||d.publishedAt),c.kind,d.publishedAt,d.updatedAt,observedAt,pending);}
  for(const p of prior)if(p.kind!=='superseded'&&!claims.some(c=>c.playerId===p.playerId))add.run(source.id,d.url,p.playerId,p.teamId,p.name,p.cycle,'superseded',d.publishedAt,d.updatedAt,observedAt,pending);
  db.prepare('INSERT INTO doc(source,url,hash,title,publishedAt) VALUES(?,?,?,?,?) ON CONFLICT(source,url) DO UPDATE SET hash=excluded.hash,title=excluded.title').run(source.id,d.url,hash,d.title.slice(0,350),old?.publishedAt||d.publishedAt);
 }
}

/** One bounded attempt. Disappearance from a feed changes nothing. */
export async function runSource(db:DatabaseSync,source:Source,read:()=>Promise<FeedDoc[]>,index:Map<string,RosterPlayer[]>,now:number){
 const before=state(db,source.id);
 if(before?.blocked)return {source:source.id,status:'blocked'};
 if(before&&now<before.nextAt)return {source:source.id,status:'deferred'};
 const wait=Math.max(5,source.minimumPollMinutes||60)*60000;
 db.prepare('INSERT OR IGNORE INTO source(id) VALUES(?)').run(source.id);
 // Reserve the slot first so a crash mid-read cannot cause a tight retry loop.
 db.prepare('UPDATE source SET nextAt=? WHERE id=?').run(now+wait,source.id);
 try{
  const docs=await read();
  db.exec('BEGIN IMMEDIATE');
  try{
   apply(db,source,docs,index,now);
   const at=new Date(now).toISOString();
   db.prepare('UPDATE source SET baselineAt=coalesce(baselineAt,?),lastOk=?,failures=0,error=NULL WHERE id=?').run(at,at,source.id);
   db.exec('COMMIT');
  }catch(e){db.exec('ROLLBACK');throw e;}
  return {source:source.id,status:'ok',items:docs.length,baseline:!before?.baselineAt,recovered:!!before?.failures};
 }catch(e){
  const message=e instanceof Error?e.message.slice(0,120):'failure',failures=(before?.failures||0)+1,blocked=Number(/HTTP (401|403|451)\b/.test(message));
  db.prepare('UPDATE source SET failures=?,blocked=?,nextAt=?,error=? WHERE id=?').run(failures,blocked,now+Math.min(86400000,Math.max(wait,3600000*2**Math.min(failures-1,5))),message,source.id);
  return {source:source.id,status:blocked?'blocked':'failed',error:message};
 }
}

export function pending(db:DatabaseSync){
 const rows=db.prepare('SELECT * FROM evidence WHERE pending=1 ORDER BY seq').all() as (Evidence&{cycle:number;name:string;teamId:string})[];
 return rows.map(r=>({...r,reviewStatus:statusFor(db,r.playerId,r.cycle),published:false}));
}
export function statusFor(db:DatabaseSync,playerId:string,cycle:number){return reviewStatus(db.prepare('SELECT * FROM evidence WHERE playerId=? AND cycle=?').all(playerId,cycle) as unknown as Evidence[]);}
/** Call only after the consumer has durably stored the rows: at-least-once. */
export function acknowledge(db:DatabaseSync,through:number){db.prepare('UPDATE evidence SET pending=0 WHERE seq<=?').run(through);}
