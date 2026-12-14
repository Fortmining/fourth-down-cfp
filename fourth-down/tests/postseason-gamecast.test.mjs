import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const code=readFileSync(new URL('../app/components/GameCenter.tsx',import.meta.url),'utf8');
test('Gamecast shows one refresh status and does not render the error twice',()=>{assert.doesNotMatch(code,/gcNotice.*\{error\}/);});
test('pregame behavior against every public postseason game',async()=>{
 const {gamecastPolicy}=await import('../app/lib/gamecast-policy.ts');
 const {games}=JSON.parse(readFileSync(new URL('./fixtures/postseason-2026-12-14.json',import.meta.url),'utf8'));
 const upcoming=games.filter(g=>g.status==='pre'); assert.equal(upcoming.length,47); assert.equal(new Set(upcoming.map(g=>g.id)).size,47);
 for(const g of upcoming){ const kickoff=Date.parse(g.date); const early=gamecastPolicy(g,kickoff-3600000); assert.equal(early.pregame,true,g.id);assert.equal(early.intervalMs,300000,g.id); assert.equal(gamecastPolicy(g,kickoff-60000).intervalMs,g.kickoffTbd?300000:15000,g.id); assert.equal(gamecastPolicy({...g,status:'in'},kickoff).intervalMs,15000,g.id); }
});
