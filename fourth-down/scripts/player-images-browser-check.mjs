import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import {chromium,webkit,devices} from 'playwright';
import AxeBuilder from '@axe-core/playwright';
const base=process.env.TEST_URL||'http://127.0.0.1:3087',out=process.env.TEST_OUTPUT;
assert.ok(/^http:\/\/127\.0\.0\.1:\d+$/.test(base)&&out,'Explicit local target and output folder required');
await fs.mkdir(out,{recursive:true});
const catalog=JSON.parse(await fs.readFile('app/data/player-image-catalog-2026.json','utf8'));
const local=JSON.parse(await fs.readFile('app/data/tennessee-player-stats-2026.json','utf8'));
const george=catalog.tennesseeOfficialIds[local.players.find(p=>p.name==='George MacIntyre').id];
const fixtureUrl='https://player-image-fixture.example/portrait.svg';
const permissionFile='app/data/player-image-permissions.json',original=await fs.readFile(permissionFile,'utf8');
assert.equal(Object.keys(JSON.parse(original).athletes).length,0,'Fixture runner must not overwrite live permissions');
const face='<svg xmlns="http://www.w3.org/2000/svg" width="96" height="96"><rect width="96" height="96" fill="#254358"/><circle cx="48" cy="34" r="18" fill="#edc39a"/><path d="M14 96Q14 55 48 55T82 96" fill="#ff8200"/></svg>';
const teamData={};for(const id of ['2633','333'])teamData[id]=await fetch('https://fourth-down-cfp.vercel.app/api/teams/'+id).then(r=>r.json());
const mirror=await fetch('https://fourth-down-cfp.vercel.app/api/news-pulse/intelligence/333').then(r=>r.json());
const results=[];
try{
 // This synthetic image and permission exist only in an isolated local test; restored before release.
 await fs.writeFile(permissionFile,JSON.stringify({schemaVersion:1,athletes:{[george]:{url:fixtureUrl,permissionUrl:'https://player-image-fixture.example/permission',rightsHolder:'Local synthetic test fixture',reviewedAt:'2026-01-01'}}}));
 await Promise.all(['/team/2633','/game/401856666'].map(path=>fetch(base+path).then(r=>r.text())));
 for(const [label,engine,settings] of [['iphone',webkit,devices['iPhone 13']],['ipad',webkit,devices['iPad (gen 7)']],['desktop',chromium,{viewport:{width:1440,height:1000}}]]){
  const browser=await engine.launch();try{const context=await browser.newContext(settings),page=await context.newPage(),errors=[],headshots=[];let broken=false,logosBroken=false;
  page.on('pageerror',e=>errors.push(e.message));page.on('request',r=>{if(/\/headshots\//.test(r.url()))headshots.push(r.url());});
  await page.route(fixtureUrl,r=>broken?r.fulfill({status:404}):r.fulfill({contentType:'image/svg+xml',body:face}));
  await page.route('**/i/teamlogos/**',async r=>logosBroken?r.fulfill({status:404}):r.continue());
  await page.route('**/api/**',async r=>{const path=new URL(r.request().url()).pathname;
   if(path.startsWith('/api/player-images/'))return r.continue();
   if(path==='/api/live')return r.fulfill({json:{games:[],polls:[],updatedAt:new Date().toISOString(),warnings:[]}});
   const team=path.match(/^\/api\/teams\/(2633|333)$/)?.[1];if(team)return r.fulfill({json:teamData[team]});
   if(path.includes('/intelligence/333'))return r.fulfill({json:mirror});
   if(path==='/api/games/401856666')return r.fulfill({json:{game:{id:'401856666',name:'Synthetic portrait rendering test',status:'post',detail:'Final',date:'2026-09-05',teams:[{id:'2633',name:'Tennessee',score:'20'},{id:'333',name:'Alabama',score:'10'}]},center:{teams:[{id:'2633',name:'Tennessee',score:'20',logo:teamData['2633'].logo}],drives:[],teamStats:[],playerStats:[{teamId:'2633',groups:[{name:'Passing',labels:['YDS'],players:[{espnId:george,name:'George MacIntyre',values:['1206']}]}]}],situation:null,branding:{kind:'unknown',teamName:null,color:null,logo:null},neutral:null,venue:null,homeTeamId:null},observedAt:new Date().toISOString()}});
   return r.fulfill({json:{available:false,games:[],events:[],items:[],freshness:[],sources:[]}});
  });
  await page.goto(base+'/team/2633#players',{waitUntil:'domcontentloaded',timeout:120000});const panel=page.locator('#players');await panel.getByRole('button',{name:/George MacIntyre/}).waitFor();
  const image=panel.locator(`img[src="${fixtureUrl}"]`).first();await image.waitFor({timeout:30000}).catch(async error=>{await fs.writeFile(out+'/'+label+'-failure.html',await page.content());await page.screenshot({path:out+'/'+label+'-failure.png',fullPage:true});throw error;});await image.scrollIntoViewIfNeeded();await image.evaluate(img=>img.decode());
  assert.equal(await image.getAttribute('loading'),'lazy');assert.equal(await image.getAttribute('decoding'),'async');
  await panel.getByRole('button',{name:/George MacIntyre/}).click();const dialog=page.getByRole('dialog');await dialog.waitFor();assert.equal(await dialog.locator(`img[src="${fixtureUrl}"]`).count(),1);
  await dialog.screenshot({path:out+'/'+label+'-profile.png'});await page.getByRole('button',{name:'Close player profile'}).click();await page.getByRole('dialog').waitFor({state:'detached'});
  await panel.screenshot({path:out+'/'+label+'-stats.png'});
  const roster=page.locator('details').filter({has:page.locator('summary').filter({hasText:/player roster/})});await roster.locator('summary').click();await roster.getByRole('button',{name:/All \d+ roster players/}).click();
  await roster.getByRole('button',{name:/George MacIntyre/}).click();await page.getByRole('dialog').waitFor();assert.equal(await page.getByRole('dialog').locator(`img[src="${fixtureUrl}"]`).count(),1);await page.getByRole('button',{name:'Close roster profile'}).click();await page.getByRole('dialog').waitFor({state:'detached'});
  const axe=await new AxeBuilder({page}).include('#players').analyze();await fs.writeFile(out+'/'+label+'-axe.json',JSON.stringify(axe.violations,null,2));assert.deepEqual(axe.violations.map(v=>v.id),[]);
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
  // A failed authorized image must resolve to team art, and failed team art to initials.
  broken=true;await page.reload({waitUntil:'domcontentloaded',timeout:120000});await panel.getByRole('button',{name:/George MacIntyre/}).waitFor();const card=panel.getByRole('button',{name:/George MacIntyre/});await card.scrollIntoViewIfNeeded();await card.locator('img').evaluate(img=>img.decode().catch(()=>{}));await page.waitForFunction(url=>!document.querySelector(`#players img[src="${url}"]`),fixtureUrl);
  assert.equal(await card.locator('img').getAttribute('src'),teamData['2633'].logo);
  logosBroken=true;await page.reload({waitUntil:'domcontentloaded',timeout:120000});await panel.getByRole('button',{name:/George MacIntyre/}).scrollIntoViewIfNeeded();await page.waitForFunction(()=>[...document.querySelectorAll('#players button')].find(b=>b.textContent.includes('George MacIntyre'))?.querySelector('img')===null);
  assert.match(await panel.getByRole('button',{name:/George MacIntyre/}).innerText(),/GM/);
  // A second program exercises CFBD-ID confirmation and independent nationwide rosters.
  logosBroken=false;await page.goto(base+'/team/333#players',{waitUntil:'domcontentloaded',timeout:120000});await panel.getByRole('button',{name:/Keelon Russell/}).waitFor();assert.equal(await panel.locator(`img[src="${fixtureUrl}"]`).count(),0);await page.locator('summary').filter({hasText:/player roster/}).waitFor();
  broken=false;await page.goto(base+'/game/401856666',{waitUntil:'domcontentloaded',timeout:120000});await page.getByRole('tab',{name:'Players',exact:true}).click();await page.getByRole('button',{name:/George MacIntyre/}).click();await page.getByRole('dialog').waitFor();assert.equal(await page.getByRole('dialog').locator(`img[src="${fixtureUrl}"]`).count(),1);
  assert.deepEqual(headshots,[],'No unapproved ESPN headshots may reach the browser');assert.deepEqual(errors,[]);
  console.log('Passed '+label);results.push({device:label,authorizedSyntheticImage:true,statProfile:true,rosterProfile:true,gameProfile:true,photoToLogoToInitials:true,secondProgram:true,unapprovedHeadshotRequests:0,overflow:false,axeViolations:0,pageErrors:errors});
  }finally{await browser.close();}
 }
}finally{await fs.writeFile(permissionFile,original);}
await fs.writeFile(out+'/results.json',JSON.stringify(results,null,2));console.log(JSON.stringify(results));
