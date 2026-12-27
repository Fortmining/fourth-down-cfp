import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
import {defaultAlertPreferences,normalizePreferences,selectedEvent,type AlertEvent} from '../app/lib/alerts.ts';
const sw=readFileSync('public/alerts-sw.js','utf8');
const event:AlertEvent={id:'portal-test:sample',types:['newsTransfer'],teamIds:['2633'],title:'Transfer test',
 body:'Test only',url:'/settings#portal-alerts',observedAt:Date.now()};
test('tracker consent is independent of recruiting on the server and in the worker',()=>{
 const initial=defaultAlertPreferences();
 initial.favorites=[{id:'2633',name:'Tennessee'}];
 const legacy={...initial,pulseNews:{teamNews:true,playerAvailability:true,rosterRecruiting:true,nationalNews:true}};
 const p=normalizePreferences(legacy);
 const eligible=(message:AlertEvent,expected:boolean)=>{
   assert.equal(selectedEvent(message,p),expected);
   assert.equal(runInNewContext(sw+'\nselected(message,p)',{self:{addEventListener(){}},message,p}),expected);
 };
 eligible(event,false);
 eligible({...event,types:['newsRecruiting']},true);
 p.pulseNews!.transferPortal=true;
 p.pulseNews!.rosterRecruiting=false;
 eligible(event,true);
 eligible({...event,types:['newsRecruiting']},false);
 eligible({...event,teamIds:['61']},false);
 p.pulseNews!.transferPortal=false;
 eligible(event,false);
});
