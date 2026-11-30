import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import {chromium,webkit,devices} from 'playwright';
const base=process.env.TEST_URL,out=process.env.TEST_OUTPUT;
assert.ok(base&&out&&/^https:\/\/fourth-down-cfp\.vercel\.app$/.test(base),'Explicit production URL and output folder required');
const catalog=JSON.parse(await fs.readFile('app/data/player-image-catalog-2026.json','utf8'));
assert.equal(Object.keys(JSON.parse(await fs.readFile('app/data/player-image-permissions.json','utf8')).athletes).length,0);
await fs.mkdir(out,{recursive:true});
let next=0;const teams=Object.keys(catalog.teams),api=[];
await Promise.all(Array.from({length:6},async()=>{while(next<teams.length){const team=teams[next++],r=await fetch(base+'/api/player-images/'+team,{signal:AbortSignal.timeout(20000)});assert.equal(r.status,200,team);const body=await r.json();assert.equal(body.season,catalog.season);assert.equal(body.players.length,catalog.teams[team].players.length);assert.ok(!JSON.stringify(body).includes('/headshots/'));api.push({team,players:body.players.length,status:r.status});}}));
assert.equal((await fetch(base+'/api/player-images/invalid')).status,404);
const browsers=[];
for(const [device,engine,settings] of [['iphone',webkit,devices['iPhone 13']],['ipad',webkit,devices['iPad (gen 7)']],['desktop',chromium,{viewport:{width:1440,height:1000}}]]){
 const browser=await engine.launch();try{const context=await browser.newContext(settings),page=await context.newPage(),headshots=[],errors=[];
 page.on('request',r=>{if(/\/headshots\//.test(r.url())||r.url().includes('player-image-fixture.example'))headshots.push(r.url());});page.on('pageerror',e=>errors.push(e.message));
 await page.goto(base+'/team/2633#players',{waitUntil:'domcontentloaded',timeout:60000});const panel=page.locator('#players');const card=panel.getByRole('button',{name:/George MacIntyre/});await card.waitFor({timeout:60000});await card.scrollIntoViewIfNeeded();await card.locator('img').evaluate(img=>img.decode());assert.match(await card.locator('img').getAttribute('src'),/teamlogos/);
 await card.click();await page.getByRole('dialog').waitFor();assert.match(await page.getByRole('dialog').locator('img').getAttribute('src'),/teamlogos/);await page.getByRole('button',{name:'Close player profile'}).click();await page.getByRole('dialog').waitFor({state:'detached'});
 const summary=page.locator('summary').filter({hasText:/player roster/});await summary.click();assert.match(await summary.innerText(),new RegExp(String(catalog.teams['2633'].players.length)));
 assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);assert.deepEqual(headshots,[]);assert.deepEqual(errors,[]);
 await panel.screenshot({path:out+'/'+device+'-production-stats.png'});browsers.push({device,logoFallback:true,roster:true,statProfile:true,overflow:false,headshotRequests:0,errors});console.log('Production passed '+device);
 }finally{await browser.close();}
}
const result={verifiedAt:new Date().toISOString(),base,apiTeams:api.length,rosterEntries:api.reduce((n,t)=>n+t.players,0),unknownTeam404:true,browsers};await fs.writeFile(out+'/production-results.json',JSON.stringify(result,null,2));console.log(JSON.stringify(result));
