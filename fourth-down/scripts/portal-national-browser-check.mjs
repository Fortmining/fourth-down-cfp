// Run against a local server started with VERCEL_ENV=preview (real public summaries).
import assert from 'node:assert/strict';
import {chromium,devices} from 'playwright';

const base=process.env.BASE_URL||'http://127.0.0.1:3123';
const shots=process.env.SHOTS;
const browser=await chromium.launch();
const profiles={desktop:{viewport:{width:1440,height:900}},ipad:devices['iPad (gen 7)'],iphone:devices['iPhone 13']};
for(const [name,profile] of Object.entries(profiles)){
  const {defaultBrowserType,...options}=profile;
  const context=await browser.newContext(options),page=await context.newPage(),errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  const noOverflow=async where=>assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),name+' overflow: '+where);
  await page.goto(base+'/transfers');
  const national=page.getByRole('region',{name:'National transfer records'});
  await national.getByText(/matching supplied records/).waitFor({timeout:30000});
  const coverage=await national.locator('.personnelPreviewNote').first().innerText();
  await noOverflow('national');
  if(shots)await page.screenshot({path:`${shots}/${name}-national.png`});
  // search + filter
  const first=national.locator(':scope > .transferRows article').first();
  const player=await first.locator('h4 button').innerText();
  await national.getByLabel('Search').fill(player);
  assert.ok((await national.locator(':scope > .transferRows article').count())>=1);
  await national.getByLabel('Search').fill('zzzz-no-such-player');
  await national.getByText('0 matching supplied records').waitFor();
  await national.getByLabel('Search').fill('');
  await national.getByLabel('Position').selectOption('QB');
  for(const text of await national.locator(':scope > .transferRows h4 small').allInnerTexts())assert.equal(text,'QB');
  await national.getByLabel('Position').selectOption('');
  await national.getByRole('button',{name:'Show more'}).click();
  assert.equal(await national.locator(':scope > .transferRows article').count(),100);
  // player timeline
  await national.locator(':scope > .transferRows h4 button').first().click();
  await page.getByRole('region',{name:/^Records for /}).waitFor();
  assert.match(page.url(),/player=/);
  await noOverflow('player');
  await page.getByRole('button',{name:'Close player'}).click();
  // national -> team -> player -> national
  await national.locator(':scope > .transferRows p button').first().click();
  const team=page.getByRole('region',{name:'Team observations'});
  await team.getByText('Reported destinations').waitFor({timeout:15000});
  assert.match(page.url(),/team=\d+/);
  await noOverflow('team');
  if(shots)await page.screenshot({path:`${shots}/${name}-team.png`});
  await team.locator('.transferRows h4 a').first().click();
  await page.getByRole('region',{name:/^Records for /}).waitFor({timeout:30000});
  await page.goto(base+'/transfers?team=2633');
  await team.getByText(/Reported destinations · \d+/).waitFor({timeout:15000});
  const tennessee=await team.locator('h3').allInnerTexts();
  await page.getByRole('button',{name:'← All programs'}).click();
  await national.getByText(/matching supplied records/).waitFor({timeout:30000});
  // favorite team, turnover by position and status wording
  await page.evaluate(()=>localStorage.setItem('fourth-down-alert-preferences-v1',JSON.stringify({version:1,favorites:[{id:'2633',name:'Tennessee'}]})));
  await page.reload();
  const mine=page.getByRole('region',{name:'Your teams in the portal'});
  await mine.locator('summary').click();
  await mine.getByText(/^Turnover:|Moves by position from/).first().waitFor();
  const favorite=(await mine.locator('.portalImpact').innerText()).split('\n').filter(Boolean).slice(0,2).join(' ');
  await noOverflow('favorite');
  if(shots)await page.screenshot({path:`${shots}/${name}-favorite.png`});
  await mine.getByRole('button',{name:/^Open Tennessee.* records$/}).click();
  await team.locator('.portalImpact').waitFor({timeout:15000});
  assert.match(await team.locator('.transferRows .statusTag').first().innerText(),/Reported destination|destination undisclosed/i);
  console.log(name,'favorite |',favorite);
  // full lists: the real anonymous source has none, then synthetic pages exercise the controls
  const load=page.getByRole('button',{name:'Load full lists and earlier cycles'});
  await load.click();
  await page.getByText('Full lists are unavailable right now.').waitFor({timeout:15000});
  const cycle=year=>({year,revision:1,observedAt:1798000000,inLatest:true,source:'CollegeFootballData API',incoming:1,outgoing:0});
  const record=year=>({year,direction:'incoming',name:'Synthetic '+year,position:'QB',origin:'A',destination:'B',date:year+'-01-01'});
  await page.route('**/api/transfers/2633?*',r=>r.fulfill({json:{available:true,version:1,team:'2633',edition:'0'.repeat(64),page:1,pages:1,total:2,cycles:[cycle(2026),cycle(2025)],records:[record(2026),record(2025)]}}));
  await load.click();
  const full=page.getByRole('region',{name:'Full transfer lists'});
  await full.getByText('Synthetic 2026').waitFor();
  await full.getByLabel('Cycle').selectOption('2025');
  await full.getByText('Synthetic 2025').waitFor();
  assert.equal(await full.getByText('Synthetic 2026').count(),0);
  await noOverflow('history');
  await page.unroute('**/api/transfers/2633?*');
  await page.getByRole('button',{name:'← All programs'}).click();
  await national.getByText(/matching supplied records/).waitFor({timeout:30000});
  // outage and recovery
  await page.route('**/api/transfers',r=>r.fulfill({status:503,json:{available:false}}));
  await page.reload();
  await page.getByText('National transfer records are unavailable right now.').waitFor();
  await page.unroute('**/api/transfers');
  await page.getByRole('button',{name:'Try again'}).click();
  await national.getByText(/matching supplied records/).waitFor({timeout:30000});
  assert.deepEqual(errors,[],name);
  console.log(name,'PASS |',tennessee.join(' | '),'|',coverage);
  await context.close();
}
await browser.close();
