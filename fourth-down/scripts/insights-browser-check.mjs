import {chromium} from 'playwright';
import assert from 'node:assert/strict';
const base=process.env.TEST_URL||'http://127.0.0.1:3011';const browser=await chromium.launch({headless:true});const reports=[];
try{
 for(const [label,width,height] of [['iphone',390,844],['ipad',834,1112],['desktop',1440,1000]]){
  const c=await browser.newContext({viewport:{width,height}}),page=await c.newPage(),errors=[];page.on('pageerror',e=>errors.push(e.message));
  await page.goto(base+'/power-rankings',{waitUntil:'domcontentloaded'});await page.locator('.powerList>li').nth(137).waitFor({state:'attached',timeout:60000});
  assert.equal(await page.locator('.powerList>li').count(),138);assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
  await page.getByRole('button',{name:'Offense',exact:true}).click();assert.equal((await page.locator('.insightRank').first().innerText()).trim(),'1');
  await page.getByLabel('Conference',{exact:true}).selectOption('Southeastern Conference');assert.ok(await page.locator('.powerList>li').count()>10);assert.ok(await page.locator('.powerList>li').count()<30);
  await page.getByLabel('Conference',{exact:true}).selectOption('All conferences');await page.locator('.powerList summary').first().click();await page.getByText(/Largest model contributions/).first().waitFor();
  await page.screenshot({path:`/Users/rick/Developer/Codex/fourth-down-1-evidence/power-${label}.png`,fullPage:false});
  await page.goto(base+'/rankings?ranking=power',{waitUntil:'domcontentloaded'});await page.locator('.powerList>li').nth(137).waitFor({state:'attached',timeout:60000});assert.equal(await page.getByRole('button',{name:'Power Rankings',exact:true}).getAttribute('aria-pressed'),'true');
  await page.goto(base+'/heisman',{waitUntil:'domcontentloaded'});await page.locator('.heismanCard').nth(9).waitFor({state:'attached',timeout:60000});assert.equal(await page.locator('.heismanCard').count(),10);assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
  const week=page.getByLabel('Heisman week');const values=await week.locator('option').evaluateAll(options=>options.map(o=>o.value));await Promise.all([page.waitForResponse(r=>r.url().includes('/api/heisman?edition=')&&r.status()===200,{timeout:60000}),week.selectOption(values[1])]);
  await page.screenshot({path:`/Users/rick/Developer/Codex/fourth-down-1-evidence/heisman-${label}.png`,fullPage:false});assert.deepEqual(errors,[]);reports.push({device:label,width,powerTeams:138,heismanContenders:10,filterAndSort:true,horizontalOverflow:false,errors});await c.close();
 }
 console.log(JSON.stringify(reports,null,2));
}finally{await browser.close();}
