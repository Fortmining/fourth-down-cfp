import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {oddsCaptureDate,cfpSlotsToProtect,ODDS_MONTHLY_ATTEMPTS,oddsCoverageThrough,usableThrough} from '../app/lib/postseason-odds.ts';
const {games}=JSON.parse(readFileSync(new URL('./fixtures/postseason-2026-12-14.json',import.meta.url),'utf8'));
const hour=3600000, eastern=new Intl.DateTimeFormat('en-CA',{timeZone:'America/New_York',dateStyle:'short'});
// Model the existing guards and 24h retention. All attempted fixture captures are
// assumed to return prices except injected empty dates. This is not a provider ledger.
function simulate({decUsed=0,cfpIds=new Set(),emptyDates=new Set()}={}){
 const monthly=new Map([['2026-12',decUsed]]), cache=new Map(), history=[],attempted=new Set();
 for(let day=Date.parse('2026-12-14');day<=Date.parse('2027-01-26');day+=24*hour)for(const tick of [14,23]){
  const now=day+tick*hour,stamp=new Date(now).toISOString(),month=stamp.slice(0,7),date=oddsCaptureDate(games,now,cfpIds,tick===23);
  if(!date)continue;
  const used=monthly.get(month)??0, reservation=stamp.slice(0,10)+'/'+date;
  if((now-(cache.get(date)??-Infinity)<24*hour&&usableThrough(new Date(cache.get(date)).toISOString(),oddsCoverageThrough(games,date,now)))||attempted.has(reservation)||used>=ODDS_MONTHLY_ATTEMPTS||ODDS_MONTHLY_ATTEMPTS-used<=cfpSlotsToProtect(games,date,now,cfpIds))continue;
  attempted.add(reservation);monthly.set(month,used+1);history.push({date,tick,month});if(!emptyDates.has(date))cache.set(date,now);
 }
 return {monthly,history};
}
test('full schedule replay honors remaining slots, reserves identified CFP dates, and models empty attempts',()=>{
 const syntheticPriority=games.find(g=>eastern.format(Date.parse(g.date))==='2026-12-31'&&g.teams.every(t=>t.name!=='TBD'));
 assert.ok(syntheticPriority);const cfpIds=new Set([syntheticPriority.id]);
 const clean=simulate(), limited=simulate({decUsed:18,cfpIds}), empty=simulate({decUsed:18,cfpIds,emptyDates:new Set(['2026-12-15'])});
 assert.equal(games.length,47);assert.equal(ODDS_MONTHLY_ATTEMPTS,20);assert.equal(new Set(clean.history.filter(x=>x.date.startsWith('2026-12')).map(x=>x.date)).size,13);assert.equal(limited.monthly.get('2026-12'),20);assert.equal(empty.monthly.get('2026-12'),20);
 for(const r of [limited,empty])assert.ok(r.history.some(x=>x.date==='2026-12-31'));
 assert.ok(clean.history.some(x=>x.tick===23));assert.equal(empty.history.filter(x=>x.month==='2026-12').length,2);
});

test('advance snapshot is reused only if its retention reaches the latest confirmed kickoff',()=>{assert.equal(usableThrough('2026-12-18T23:00Z',Date.parse('2026-12-19T22:59Z')),true);assert.equal(usableThrough('2026-12-18T23:00Z',Date.parse('2026-12-19T23:00Z')),false);});
