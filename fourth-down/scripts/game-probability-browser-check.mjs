// Controlled browser simulation; never sends notifications or writes production data.
import {webkit,devices} from 'playwright';
import AxeBuilder from '@axe-core/playwright';
import fs from 'node:fs/promises';
import assert from 'node:assert/strict';
const base=process.env.TEST_URL||'http://127.0.0.1:3116';
const output=process.env.TEST_OUTPUT||'/tmp/fourth-down-probability-qa';
await fs.mkdir(output,{recursive:true});
const fixtures=JSON.parse(await fs.readFile(new URL('../tests/fixtures/game-center-release.json',import.meta.url),'utf8'));
const center=structuredClone(fixtures.first);
center.drives[0].plays.push({...center.drives[0].plays[0],id:'sim2',text:'Simulation play 2',clock:'9:30'});
center.winProbability={source:'ESPN',homeTeamId:'2633',awayTeamId:'61',points:[{playId:'sim1',home:0.5,away:0.5,tie:0},{playId:'sim2',home:0.6,away:0.4,tie:0}]};
center.gameEfficiency={through:'2026-11-28T21:15:00Z',teams:[{id:'2633',epaPerPlay:0.2,successRate:0.5},{id:'61',epaPerPlay:0.1,successRate:0.4}]};
const game={id:'900000101',status:'in',name:'Controlled browser simulation',date:'2026-11-01T19:00:00Z',detail:'Q1 9:30',teams:center.teams.map(t=>({...t,homeAway:t.id==='2633'?'home':'away'}))};
const browser=await webkit.launch();const results=[];
try{for(const [name,device] of [['iphone',devices['iPhone 13']],['ipad',devices['iPad (gen 7)']]]){
 const context=await browser.newContext({...device,reducedMotion:'reduce'});
 await context.route('**/api/**',route=>{
  assert.equal(route.request().method(),'GET');const path=new URL(route.request().url()).pathname;
  if(path==='/api/live')return route.fulfill({json:{games:[game],polls:[],warnings:[],updatedAt:new Date().toISOString()}});
  if(path==='/api/games/'+game.id)return route.fulfill({json:{game,center,observedAt:new Date().toISOString()}});
  return route.fulfill({status:404,body:'Disabled in simulation'});
 });
 const page=await context.newPage();page.setDefaultTimeout(60000);await page.bringToFront();
 await page.goto(base+'/game/'+game.id,{waitUntil:'domcontentloaded'});
 const panel=page.getByRole('region',{name:'ESPN win probability'});
 await panel.getByText('60.0%',{exact:true}).waitFor();
 await panel.getByText('Game flow · 2 reported plays',{exact:true}).click();
 await panel.getByRole('slider',{name:'Replay by win probability'}).focus();
 await page.keyboard.press('Home');await panel.getByText('SELECTED PLAY',{exact:true}).waitFor();
 assert.equal(await panel.getByText('50.0%',{exact:true}).count(),2);
 await page.locator('.gcReplayNotice').getByRole('button',{name:'Return to live'}).click();
 await panel.getByText('60.0%',{exact:true}).waitFor();
 assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth+1),false);
 const audit=await new AxeBuilder({page}).include('.gameProbability').analyze();
 assert.deepEqual(audit.violations.filter(v=>['critical','serious'].includes(v.impact)).map(v=>v.id),[]);
 game.status='post';await page.reload({waitUntil:'domcontentloaded'});
 await page.getByText('Game efficiency',{exact:true}).waitFor();
 assert.match(await page.locator('.gameEfficiency').innerText(),/0\.20/);
 await page.screenshot({path:output+'/'+name+'-game-center.png',fullPage:false});
 results.push({device:name,replay:true,returnToLatest:true,completedGameEfficiency:true,overflow:false,seriousAccessibilityViolations:0});
 game.status='in';await context.close();
}}finally{await browser.close();}
await fs.writeFile(output+'/report.json',JSON.stringify(results,null,2));console.log(JSON.stringify(results));
