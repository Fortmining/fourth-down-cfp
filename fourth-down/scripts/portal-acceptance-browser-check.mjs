// Controlled 2026/2027 fixtures through the real server routes. Provider fixtures use synthetic names. Reviewed announcements stay separate.
// Run after `npm run build`; starts its own local server with a temporary views directory.
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {mkdtemp,rm,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {chromium,devices} from 'playwright';
import {pulseTeams} from '../app/lib/pulse-teams.ts';

const port=Number(process.env.PORT||3137),base='http://127.0.0.1:'+port,shots=process.env.SHOTS;
const now=Math.floor(Date.now()/1000),source='CollegeFootballData API';
const name=id=>pulseTeams.find(t=>t.id===id).name;
const TENN='2633',OTHER='333';
const [MISSING,STALE,NODATA,CORRUPT]=pulseTeams.map(t=>t.id).filter(id=>id!==TENN&&id!==OTHER);
const LONG='Maximiliano-Alexander Featherstonehaugh-Worthington III';

const move=(direction,player,extra={})=>({direction,name:player,position:'WR',
  origin:direction==='incoming'?name(OTHER):name(TENN),destination:direction==='incoming'?name(TENN):name(OTHER),date:'2026-12-10',...extra});
const incoming27=[move('incoming','Fixture Arrival One',{position:'QB'}),move('incoming',LONG,{position:'',date:''}),move('incoming','Fixture Arrival Three')];
const outgoing27=Array.from({length:130},(_,i)=>move('outgoing','Fixture Departure '+String(i+1).padStart(3,'0'),
  i===0?{destination:''}:i===1?{destination:'',withdrawn:true}:{position:i%2?'CB':'LB'}));
const incoming26=[move('incoming','Fixture Veteran',{date:'2026-01-05'}),move('incoming','Fixture Arrival One',{position:'QB',date:'2026-01-06'})];
const outgoing26=[move('outgoing','Fixture Alumni',{date:'2026-01-07'})];
const strip=({withdrawn,...r})=>r;
const view=(team,year,into,out,extra={})=>({version:1,team,datasets:{transfers:{year,observedAt:now,revision:1,inLatest:true,source,
  value:{incoming:{count:into.length,examples:into.slice(0,12).map(strip)},outgoing:{count:out.length,examples:out.slice(0,12).map(strip)}},...extra}}});

const dir=await mkdtemp(join(tmpdir(),'portal-accept-'));
const put=(file,body)=>writeFile(join(dir,file),typeof body==='string'?body:JSON.stringify(body));
for(const {id} of pulseTeams)if(![TENN,MISSING,CORRUPT].includes(id))await put(id+'.json',view(id,2026,[],[]));
await put(TENN+'.json',view(TENN,2027,incoming27,outgoing27));
const cycle=(year,into,out)=>({year,revision:1,observedAt:now,inLatest:true,source,incoming:into.length,outgoing:out.length});
await put('history-'+TENN+'.json',{version:1,team:TENN,cycles:[cycle(2027,incoming27,outgoing27),cycle(2026,incoming26,outgoing26)],
  records:[...[...incoming27,...outgoing27].map(r=>({year:2027,...r})),...[...incoming26,...outgoing26].map(r=>({year:2026,...r}))]});
await put(OTHER+'.json',view(OTHER,2026,[{...move('incoming','Fixture Elsewhere'),origin:name(TENN),destination:name(OTHER)}],[]));
await put(STALE+'.json',view(STALE,2026,[],[],{observedAt:now-5*86400,inLatest:false}));
await put(NODATA+'.json',{version:1,team:NODATA,datasets:{}});
await put(CORRUPT+'.json','{not json');

const clearCache=()=>rm('.next/cache/fetch-cache',{recursive:true,force:true});
await clearCache();
const env={...process.env,PULSE_CFBD_VIEWS_DIR:dir};
for(const key of ['VERCEL','VERCEL_ENV','PULSE_CFBD_READ'])delete env[key];
const server=spawn('node_modules/.bin/next',['start','-H','127.0.0.1','-p',String(port)],{env,stdio:'ignore'});
let browser;
const failures=[];
try{
  for(let i=0;;i++){try{await fetch(base+'/transfers');break;}catch(e){if(i>60)throw e;await new Promise(r=>setTimeout(r,500));}}

  // Route contract.
  const api=async path=>{const r=await fetch(base+path);return {status:r.status,body:await r.json()};};
  const national=(await api('/api/transfers')).body;
  assert.deepEqual(national.cycles,[2027,2026]);
  assert.deepEqual([...national.coverage.missing].sort(),[MISSING,NODATA,CORRUPT].sort());
  assert.equal(national.coverage.staleTeams,1);
  assert.equal((await api(`/api/transfers/${TENN}?page=1`)).body.pages,2);
  assert.equal((await api(`/api/transfers/${TENN}?page=2`)).body.records.length,36);
  assert.equal((await api(`/api/transfers/${TENN}?page=3`)).body.available,false);
  assert.equal((await api(`/api/transfers/${TENN}?page=0`)).status,400);
  assert.equal((await api('/api/transfers/999999')).status,404);
  assert.equal((await api(`/api/transfers/${OTHER}`)).body.available,false);
  console.log('api PASS');

  browser=await chromium.launch();
  const {defaultBrowserType:_a,...ipad}=devices['iPad (gen 7)'];
  const {defaultBrowserType:_b,...iphone}=devices['iPhone 13'];
  const profiles={desktop:{viewport:{width:1440,height:900}},ipad,iphone,narrow:{...iphone,viewport:{width:320,height:640}}};
  for(const [device,profile] of Object.entries(profiles)){
    const context=await browser.newContext(profile),page=await context.newPage(),errors=[];
    page.setDefaultTimeout(15000);
    page.on('pageerror',e=>errors.push(e.message));
    let step='load';
    const fits=async()=>assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'horizontal overflow');
    const shot=async label=>{if(shots)await page.screenshot({path:`${shots}/${device}-${label}.png`,fullPage:false});};
    try{
      await page.goto(base+'/transfers');
      const showTotals=()=>page.locator('.fdProvider > summary').click();
      const openNational=()=>page.getByRole('button',{name:'National search',exact:true}).click();
      assert.equal(await page.locator('.fdTile').count(),138);
      await fits();
      await openNational();
      const nat=page.getByRole('region',{name:'National transfer records'});
      const rows=nat.locator(':scope > .transferRows article');
      const status=text=>nat.getByText(text,{exact:true}).waitFor();
      await nat.getByRole('heading',{name:'National transfer records · 2027'}).waitFor({timeout:30000});
      await nat.getByText('1 of 138 programs have 2027 cycle records here.',{exact:false}).waitFor();
      await nat.getByText('Partial data. 135 of 138 programs loaded',{exact:false}).waitFor();
      await nat.getByText('1 program summaries are stale',{exact:false}).or(nat.getByText('1 program summary is stale',{exact:false})).waitFor();
      await fits();

      step='pagination';
      await status('133 matching supplied records');
      assert.equal(await rows.count(),50);
      const more=nat.getByRole('button',{name:'Show more'});
      await more.click();assert.equal(await rows.count(),100);
      await more.click();assert.equal(await rows.count(),133);
      assert.equal(await more.count(),0);

      step='search and filters';
      const search=nat.getByLabel('Search');
      await search.fill('departure 130');await status('1 matching supplied records');
      await search.fill('featherstonehaugh');await status('1 matching supplied records');
      assert.match(await rows.first().innerText(),/Position unlisted[\s\S]*Date unavailable/i);
      await fits();await shot('missing');
      await search.fill('no-such-player');await status('0 matching supplied records');
      await search.fill('');
      await nat.getByLabel('Destination').selectOption('undisclosed');await status('2 matching supplied records');
      const undisclosed=await rows.allInnerTexts();
      assert.ok(undisclosed.some(t=>/destination undisclosed/i.test(t)));
      assert.ok(undisclosed.some(t=>/withdrawn/i.test(t)));
      await nat.getByLabel('Destination').selectOption('');
      await nat.getByLabel('Position').selectOption('QB');await status('1 matching supplied records');
      await nat.getByLabel('Position').selectOption('Unlisted');await status('1 matching supplied records');
      await nat.getByLabel('Position').selectOption('');

      step='cycle';
      await nat.getByLabel('Cycle').selectOption('2026');
      await status('4 matching supplied records');
      await search.fill('veteran');await status('1 matching supplied records');
      await search.fill('');
      await nat.getByLabel('Cycle').selectOption('2027');await status('133 matching supplied records');

      step='player timeline';
      await search.fill('arrival one');
      await rows.first().locator('h4 button').click();
      const player=page.getByRole('region',{name:'Records for Fixture Arrival One'});
      await player.getByText('2 supplied records with this name',{exact:false}).waitFor();
      await fits();await shot('player');

      step='player to team to all programs';
      await player.getByRole('button',{name:name(TENN),exact:true}).first().click();
      const team=page.getByRole('region',{name:'Team observations'});
      await showTotals();
      await team.getByText('Reported departures · 130',{exact:false}).waitFor();
      await page.getByRole('button',{name:'← All programs'}).click();
      await openNational();
      await nat.getByRole('heading',{name:/National transfer records/}).waitFor();
      assert.doesNotMatch(page.url(),/player=/,'player stayed open after leaving for a team');
      assert.equal(await page.getByRole('region',{name:/^Records for /}).count(),0);

      step='team summary, turnover and team search';
      await page.goto(base+'/transfers?team='+TENN);
      await page.getByRole('button',{name:'Announced · 13'}).waitFor();
      await page.locator('.fdPlayer').first().waitFor();
      assert.equal(await page.locator('.fdPlayer').count(),13);
      await fits();
      await showTotals();
      await team.getByText('Reported destinations · 3',{exact:false}).waitFor();
      assert.match(await team.locator('.portalImpact').innerText(),/3 in · 130 out · net -127[\s\S]*3 of 3 arrivals and 12 of 130 departures listed, so position totals are partial/);
      await team.getByText('Showing 12 of 130 records',{exact:false}).waitFor();
      const teamSearch=team.getByLabel('Search supplied team records');
      await teamSearch.fill('arrival three');await team.getByText('1 matches in supplied records').first().waitFor();
      await teamSearch.fill('');
      await fits();await shot('team');

      step='full lists';
      await team.getByRole('button',{name:'Load full lists and earlier cycles'}).click();
      const full=page.getByRole('region',{name:'Full transfer lists'});
      await full.getByText('3 in · 130 out · 133 records listed',{exact:false}).waitFor();
      const fullRows=full.locator('article');
      assert.equal(await fullRows.count(),50);
      await full.getByRole('button',{name:'Show more'}).click();
      await full.getByRole('button',{name:'Show more'}).click();
      assert.equal(await fullRows.count(),133);
      assert.equal(await full.getByText('Listed by provider as withdrawn',{exact:false}).count(),1);
      await full.getByLabel('Cycle').selectOption('2026');
      await full.getByText('2 in · 1 out · 3 records listed',{exact:false}).waitFor();
      assert.equal(await fullRows.count(),3);
      await fits();await shot('history');

      step='program picker';
      await page.getByRole('button',{name:'← All programs'}).click();
      await page.getByLabel('Search programs').fill('zzzz');
      await page.getByText('No matching programs.').waitFor();
      await page.getByLabel('Search programs').fill(name(OTHER));
      await page.getByRole('button',{name:name(OTHER),exact:true}).click();
      await showTotals();
      await team.getByText('Reported destinations · 1',{exact:false}).waitFor();
      await team.getByRole('button',{name:'Load full lists and earlier cycles'}).click();
      await team.getByText('Full lists are unavailable right now.',{exact:false}).waitFor();
      await fits();

      step='missing and stale teams';
      for(const id of [MISSING,NODATA,CORRUPT]){
        await page.goto(base+'/transfers?team='+id);
        await showTotals();
        await team.getByText('No sourced edition available for this team and view.').waitFor();
        await fits();
      }
      await page.goto(base+'/transfers?team='+STALE);
      await showTotals();
      await team.getByText('Transfer data is stale.',{exact:false}).waitFor();
      await team.getByText('absent from latest dataset',{exact:false}).waitFor();
      await page.goto(base+'/transfers?team=999999');
      await openNational();
      await nat.getByRole('heading',{name:/National transfer records/}).waitFor({timeout:30000});

      step='followed team';
      await page.evaluate(([id,n])=>localStorage.setItem('fourth-down-alert-preferences-v1',JSON.stringify({version:1,favorites:[{id,name:n}]})),[TENN,name(TENN)]);
      await page.reload();
      const mine=page.getByRole('region',{name:'Your teams in the portal'});
      await mine.locator('summary').click();
      await mine.getByText('3 in · 130 out · net -127',{exact:false}).waitFor();
      await fits();await shot('favorite');
      assert.deepEqual(errors,[]);
      console.log(device,'PASS');
    }catch(e){
      failures.push(device);await shot('FAIL');
      console.log(device,'FAIL at',step,'|',e.message.split('\n').slice(0,6).join(' / '));
    }
    await context.close();
  }
}finally{
  await browser?.close();
  server.kill();
  await rm(dir,{recursive:true,force:true});
  await clearCache(); // never leave synthetic views in the build cache
}
assert.deepEqual(failures,[]);
