import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import {chromium,webkit,devices} from 'playwright';
const base=process.env.TEST_URL,out=process.env.TEST_OUTPUT;
assert.ok(base&&out,'Explicit URL and evidence folder required');await fs.mkdir(out,{recursive:true});
const four={'George MacIntyre':'5141571','Faizon Brandon':'5158973','Ryan Staub':'4917093','Braylon Staley':'5132629'};
const reports=[];
async function decode(locator,id){await locator.scrollIntoViewIfNeeded();await locator.locator('img').evaluate(i=>i.decode());const image=await locator.locator('img').evaluate(i=>({url:i.currentSrc,width:i.naturalWidth,height:i.naturalHeight,headshot:i.dataset.playerHeadshot}));assert.equal(image.headshot,'true');assert.ok(image.width>32&&image.height>32);if(image.url.includes('espncdn.com'))assert.ok(image.url.endsWith('/'+id+'.png'));return image;}
for(const [device,engine,settings] of [['iphone',webkit,devices['iPhone 13']],['ipad',webkit,devices['iPad (gen 7)']],['desktop',chromium,{viewport:{width:1440,height:1000}}]]){
 const browser=await engine.launch();try{
  const context=await browser.newContext(settings),page=await context.newPage(),errors=[],checked=[];page.on('pageerror',e=>errors.push(e.message));
  await page.goto(base+'/team/2633#players',{waitUntil:'domcontentloaded',timeout:60000});const panel=page.locator('#players');
  for(const [name,id] of Object.entries(four)){
   const card=panel.getByRole('button',{name:new RegExp(name)});await card.waitFor({timeout:60000});
   await page.waitForFunction(id=>document.querySelector('#players [data-player-id="'+id+'"]'),id,{timeout:30000});
   checked.push({name,id,...await decode(card,id)});await card.click();const dialog=page.getByRole('dialog');await dialog.waitFor();await decode(dialog,id);await dialog.screenshot({path:out+'/'+device+'-'+id+'-profile.png'});await page.getByRole('button',{name:'Close player profile'}).click();
  }
  await panel.screenshot({path:out+'/'+device+'-tennessee-statistics.png'});assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
  await page.goto(base+'/heisman',{waitUntil:'domcontentloaded'});await page.locator('.heismanCard').nth(9).waitFor({state:'attached',timeout:60000});
  const heisman=[];for(const art of await page.locator('.heismanPhoto [data-player-id]').all()){const id=await art.getAttribute('data-player-id');heisman.push({id,...await decode(art,id)});}
  await page.locator('.heismanCard').first().scrollIntoViewIfNeeded();await page.screenshot({path:out+'/'+device+'-heisman.png'});
  assert.deepEqual(errors,[]);reports.push({device,checked,heisman,errors});console.log('Verified '+device);
 }finally{await browser.close();}
}
const browser=await chromium.launch();try{const page=await browser.newPage({viewport:{width:1440,height:1000}});const teams=[];
 for(const id of (process.env.TEST_QUICK?[]:['248','130','228','52','68','2567'])){
  await page.goto(base+'/team/'+id+'#players',{waitUntil:'domcontentloaded',timeout:60000});const art=page.locator('#players [data-player-id]').filter({has:page.locator('img[data-player-headshot="true"]')}).first();await art.waitFor({timeout:60000});const pid=await art.getAttribute('data-player-id');await decode(art,pid);await page.locator('#players').screenshot({path:out+'/team-'+id+'.png'});teams.push({team:id,player:pid});
 }
 if(!process.env.TEST_QUICK){const team=await(await fetch(base+'/api/teams/2633')).json(),game=team.games.filter(g=>g.status==='post').at(-1);assert.ok(game?.id);await page.goto(base+'/game/'+game.id,{waitUntil:'domcontentloaded',timeout:60000});await page.getByRole('tab',{name:'Players',exact:true}).click();const link=page.locator('.gcPlayerLink').first();await link.waitFor({timeout:60000});const art=link.locator('[data-player-id]'),pid=await art.getAttribute('data-player-id');await decode(art,pid);await page.screenshot({path:out+'/game-center.png'});await link.click();await decode(page.getByRole('dialog').locator('[data-player-id]'),pid);await page.getByRole('dialog').screenshot({path:out+'/game-player-profile.png'});}
 await fs.writeFile(out+'/production-results.json',JSON.stringify({verifiedAt:new Date().toISOString(),base,reports,teams},null,2));
}finally{await browser.close();}
