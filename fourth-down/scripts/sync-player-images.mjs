// Offline refresh only: never run a national crawl from a page request.
import fs from 'node:fs/promises';
import sharp from 'sharp';
import {authorizedPlayerImage} from '../app/lib/player-images.ts';
const season=2026;
const inventory=JSON.parse(await fs.readFile('app/data/pulse-teams-2026.json','utf8')).teams;
const url=id=>`https://a.espncdn.com/i/headshots/college-football/players/full/${id}.png`;
async function pool(items,count,fn){let i=0;await Promise.all(Array.from({length:count},async()=>{while(i<items.length)await fn(items[i++]);}));}
async function get(address){for(let attempt=0;attempt<3;attempt++){try{const r=await fetch(address,{signal:AbortSignal.timeout(20000)});if(r.status===429||r.status>=500)throw Error(`HTTP ${r.status}`);return r;}catch(e){if(attempt===2)throw e;await new Promise(r=>setTimeout(r,500*(attempt+1)));}}}
const teams={},failures=[];
await pool(inventory,6,async team=>{try{
 const source=`https://site.api.espn.com/apis/site/v2/sports/football/college-football/teams/${team.id}/roster?season=${season}&limit=1000`;
 const response=await get(source);if(!response.ok)throw Error(`HTTP ${response.status}`);
 const raw=await response.json();if(String(raw.team?.id)!==team.id||Number(raw.season?.year)!==season)throw Error('Team or season mismatch');
 const players=(raw.athletes||[]).flatMap(g=>g.items||[]).filter(a=>/^\d+$/.test(a.id)).map(a=>({espnId:a.id,name:a.displayName,jersey:a.jersey||null,position:a.position?.abbreviation||null,image:'unverified'}));
 if(!players.length||new Set(players.map(p=>p.espnId)).size!==players.length)throw Error('Empty or duplicate roster');
 teams[team.id]={name:team.name,source,players};
 }catch(e){failures.push({team:team.id,error:String(e)});}});
console.log(`Rosters: ${Object.keys(teams).length}/${inventory.length}`);
if(failures.length)throw Error(JSON.stringify(failures));
const unique=new Map();for(const t of Object.values(teams))for(const p of t.players){if(!unique.has(p.espnId))unique.set(p.espnId,[]);unique.get(p.espnId).push(p);}
let done=0;await pool([...unique],12,async([id,players])=>{let status;try{const r=await get(url(id));if(!r.ok)status=r.status===404?'missing':`http-${r.status}`;else{const bytes=Buffer.from(await r.arrayBuffer());const decoded=await sharp(bytes).raw().toBuffer({resolveWithObject:true});status=decoded.info.width>0&&decoded.info.height>0?'available':'invalid';}}catch{status='unverified';}for(const p of players)p.image=status;if(++done%1000===0)console.log(`Images: ${done}/${unique.size}`);});
const catalog={season,capturedAt:new Date().toISOString(),urlConvention:'https://plot.sportsdataverse.org/guides/marks',teams:Object.fromEntries(Object.entries(teams).sort(([a],[b])=>a.localeCompare(b)))};
const tn=JSON.parse(await fs.readFile('app/data/tennessee-player-stats-2026.json','utf8'));
const fold=s=>s.toLowerCase().replace(/[^a-z0-9]/g,'');
const crosswalk={};for(const p of tn.players){const candidates=teams['2633'].players.filter(a=>fold(a.name)===fold(p.name)&&a.jersey===p.jersey);if(candidates.length!==1)throw Error(`Ambiguous Tennessee identity: ${p.name}`);crosswalk[p.id]=candidates[0].espnId;}
catalog.tennesseeOfficialIds=crosswalk;
await fs.writeFile('app/data/player-image-catalog-2026.json',JSON.stringify(catalog));
const statuses={};for(const refs of unique.values()){const status=refs[0].image;statuses[status]=(statuses[status]||0)+1;}
const report={capturedAt:catalog.capturedAt,season,teams:inventory.length,rosterEntries:Object.values(teams).reduce((n,t)=>n+t.players.length,0),uniqueAthletes:unique.size,statuses,tennesseeMatched:Object.keys(crosswalk).length,authorized:[...unique.keys()].filter(id=>authorizedPlayerImage(id)).length,byTeam:Object.fromEntries(Object.entries(teams).map(([id,t])=>[id,{name:t.name,players:t.players.length,available:t.players.filter(p=>p.image==='available').length}]))};
await fs.mkdir('reports',{recursive:true});await fs.writeFile('reports/player-image-coverage-2026.json',JSON.stringify(report,null,2));console.log(JSON.stringify({...report,byTeam:undefined}));
