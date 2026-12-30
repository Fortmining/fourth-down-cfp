import {test} from 'node:test';
import assert from 'node:assert/strict';
import {pushDeliveryPolicy,safePushRetry,receiptHealth} from '../app/lib/push-delivery-policy.ts';
import type {AlertEvent} from '../app/lib/alerts.ts';
const now=Date.now();
const event:AlertEvent={id:'poll:cfp:2026:2026-12-01',types:['cfp'],teamIds:[],title:'CFP',body:'Published rankings',url:'/rankings',observedAt:now,expiresAt:now+86400000};
test('CFP gets high urgency and a useful offline window while live alerts remain short lived',()=>{
 assert.deepEqual(pushDeliveryPolicy(event,now),{ttl:86400,urgency:'high'});
 assert.equal(pushDeliveryPolicy({...event,expiresAt:now+20000},now).ttl,20);
 assert.equal(pushDeliveryPolicy({...event,expiresAt:now-1},now).ttl,-1);
 assert.deepEqual(pushDeliveryPolicy({...event,id:'game:1:score:1-7:2-3',types:['scoring']},now),{ttl:300,urgency:'high'});
 assert.deepEqual(pushDeliveryPolicy({...event,id:'game:1:close',types:['close']},now),{ttl:300,urgency:'normal'});
 assert.deepEqual(pushDeliveryPolicy({...event,id:'pulse-news:one',types:['newsTeam'],expiresAt:now+7200000},now),{ttl:7200,urgency:'high'});
});
test('safe retry distinguishes explicit transient rejection from ambiguous network and accepted storage failures',()=>{
 for(const status of [429,500,502,503])assert.equal(safePushRetry('provider-send',status),true);
 for(const status of [undefined,201,400,401,403,404,410])assert.equal(safePushRetry('provider-send',status),false);
 assert.equal(safePushRetry('receipt-storage'),true);assert.equal(safePushRetry('acceptance-storage',503),false);
 assert.equal(receiptHealth(null),'receipt-missing');assert.equal(receiptHealth('received'),'display-unconfirmed');assert.equal(receiptHealth('displayed'),'complete');assert.equal(receiptHealth('not-selected'),'suppressed');
});

test('explicit push Retry-After is honored for both seconds and HTTP dates',async()=>{
 const {pushRetryAt}=await import('../app/lib/push-delivery-policy.ts');
 assert.equal(pushRetryAt({headers:{'retry-after':'600'}},now),now+600000);
 const at=now+900000;assert.equal(pushRetryAt({headers:{'retry-after':new Date(at).toUTCString()}},now),Math.floor(at/1000)*1000);
 assert.equal(pushRetryAt({},now),now);
});
