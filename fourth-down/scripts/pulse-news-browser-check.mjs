import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {devices,webkit} from 'playwright';

const origin = process.env.BASE_URL || 'http://127.0.0.1:3115';
const browser = await webkit.launch();
try {
  const context = await browser.newContext({...devices['iPhone 13']});
  const page = await context.newPage();
  await page.goto(origin+'/settings', {waitUntil:'domcontentloaded'});
  await page.getByText('Pulse news',{exact:true}).click();
  const availability = page.getByRole('checkbox',{name:'Injuries and player availability'});
  await availability.waitFor();
  assert.equal(await availability.isChecked(),true);
  assert.equal(await page.getByRole('checkbox',{name:'Followed-team breaking news'}).isChecked(),true);
  assert.equal(await page.getByRole('checkbox',{name:'National breaking news'}).isChecked(),true);
  assert.equal(await page.getByRole('checkbox',{name:'Recruiting and transfer portal'}).isChecked(),false);
  await availability.uncheck();
  assert.equal(await availability.isChecked(),false);

  // Linux WebKit has no iOS APNs or Home Screen app. Exercise the production
  // push/click handlers and actual WebKit IndexedDB with mocked OS boundaries.
  const workerCode = await readFile(new URL('../public/alerts-sw.js',import.meta.url),'utf8');
  const result = await page.evaluate(async code=>{
    const listeners = new Map(), shown = [], opened = [];
    const worker = {
      location:{origin:'https://preview.fourth-down.test'},
      addEventListener:(type,listener)=>listeners.set(type,listener),
      registration:{showNotification:async(title,options)=>shown.push({title,options})},
      clients:{matchAll:async()=>[],openWindow:async url=>opened.push(url)},
    };
    Function('self',code)(worker);
    const call = (type,event)=>new Promise(resolve=>listeners.get(type)({...event,waitUntil(promise){resolve(promise);}}));
    const save = playerAvailability=>call('message',{data:{type:'alert-preferences',preferences:{
      favorites:[{id:'2633',name:'Tennessee'}],pulseNews:{playerAvailability,rosterRecruiting:false},
      myTeams:{enabled:true,final:true},
    }},ports:[{postMessage(){}}]});
    const base = {id:'pulse-news:browser-example-out',types:['newsAvailability'],teamIds:['2633'],
      title:'Example Runner · out',body:'Official SEC game availability',url:'/team/2633#availability',
      observedAt:Date.now(),expiresAt:Date.now()+120_000};
    const push = payload=>call('push',{data:{json:()=>payload}});
    await save(true);
    await Promise.all([push(base),push(base)]);
    await push({...base,id:'pulse-news:browser-example-recruit',types:['newsRecruiting']});
    await push({...base,id:'pulse-news:browser-example-national',types:['newsNational'],teamIds:[],
      url:'/pulse/story/espn-ncf/example'});
    await save(false);
    await push({...base,id:'pulse-news:browser-example-cleared'});
    await push({...base,id:'game:1:final',types:['final'],url:'/game/1',title:'Final score'});
    for(const alert of shown)await call('notificationclick',{notification:{close(){},data:alert.options.data}});
    return {titles:shown.map(alert=>alert.title),opened};
  },workerCode);
  assert.deepEqual(result.titles,['Example Runner · out','Example Runner · out','Final score']);
  assert.deepEqual(result.opened,[
    'https://preview.fourth-down.test/team/2633#availability',
    'https://preview.fourth-down.test/pulse/story/espn-ncf/example',
    'https://preview.fourth-down.test/game/1',
  ]);
  console.log('iPhone-sized WebKit: settings, worker selection, IndexedDB duplicate suppression, and notification click destinations passed.');
} finally {
  await browser.close();
}
