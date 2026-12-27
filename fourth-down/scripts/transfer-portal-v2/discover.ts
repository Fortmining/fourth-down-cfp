// Usage: NEXT_PUBLIC_FOURTH_DOWN_PULSE_RSS=headlines-v1 node discover.ts STATE.sqlite [--ack SEQ]
// Reads only the Pulse registry's permitted feeds. Never publishes or notifies.
import catalog from '../../app/data/player-image-catalog-2026.json' with {type:'json'};
import {activeRssSources} from '../../app/lib/pulse-source-registry.ts';
import {fetchSourceFeed,parseNewsFeed} from '../../app/lib/news-pulse-ingestion.ts';
import {pulseTeams} from '../../app/lib/pulse-teams.ts';
import {coverage,rosterIndex,type RosterPlayer} from '../../app/lib/portal-discovery.ts';
import {acknowledge,openStore,pending,runSource} from './discovery-store.ts';

const [path,flag,seq]=process.argv.slice(2);
if(!path)throw Error('state database path required');
const db=openStore(path);
if(flag==='--ack'){acknowledge(db,Number(seq));process.exit(0);}
const players:RosterPlayer[]=Object.entries(catalog.teams).flatMap(([teamId,t])=>t.players.map(p=>({espnId:p.espnId,name:p.name,teamId})));
const index=rosterIndex(players),sources=activeRssSources(),runs=[];
for(const s of sources)runs.push(await runSource(db,s,async()=>{
 const now=Date.now();
 return parseNewsFeed(await fetchSourceFeed(s),s.id,now).map(i=>({sourceId:s.id,url:i.url,title:i.title,teaser:i.summary,publishedAt:i.publishedAt!,updatedAt:i.updatedAt,teamIds:i.teamIds}));
},index,Date.now()));
const health=Object.fromEntries((db.prepare('SELECT id,failures,blocked,lastOk FROM source').all() as {id:string;failures:number;blocked:number;lastOk:string|null}[]).map(r=>[r.id,r.blocked?'blocked':r.failures||!r.lastOk?'failed':'ok']));
const {teams:rows,...summary}=coverage(pulseTeams,sources,players,health);
console.log(JSON.stringify({at:new Date().toISOString(),runs,pending:pending(db),review:db.prepare('SELECT * FROM review').all(),coverage:summary,teams:rows},null,1));
