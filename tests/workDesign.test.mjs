import { it } from 'node:test';
import assert from 'node:assert/strict';
import { buildDraftSnapshot, generateCardJSON } from '../src/lib/card-builder/state.mjs';
import { cardOpenings,normalizeDesign,designView,designContext,designImpact,productionRequest } from '../src/lib/card-builder/workDesign.mjs';
const card = { charName:'港口', firstMes:'小林上了船', altGreetings:['列车','街道'],
  worldbookEntries:[{ id:'a',kind:'outline_person',displayName:'小林',content:'水手' }],
  workDesign:{ idea:'两个证人',records:[{ type:'secret',id:'s',title:'原来的名字',knowledge:{'wb:a':'知道',player:'未知'} }] } };
it('keeps author design separate from exports, with stable draft clones and no noise for existing cards',()=>{
  const snap = buildDraftSnapshot(card);
  assert.ok(!JSON.stringify(generateCardJSON(snap)).includes('两个证人'));
  assert.ok(!Object.hasOwn(buildDraftSnapshot({}),'workDesign'));
  snap.workDesign.records[0].knowledge.player='误解';
  assert.equal(card.workDesign.records[0].knowledge.player,'未知');
  assert.match(designContext(snap),/小林→知道/);
  assert.match(designContext(snap),/玩家→误解/);
});
it('links by person ID, reports missing identities and distinguishes textual references',()=>{
  const impact = designImpact(card,card.workDesign,'s');
  assert.equal(impact.find(i=>i.view==='worldbook').reason,'直接关联');
  assert.match(impact.find(i=>i.view==='greetings').reason,/提及/);
  assert.ok(designView({...card,worldbookEntries:[]}).issues.length);
});
it('rechecks moves, deleted openings, broken variables and invalid relations',()=>{
  const id=cardOpenings(card)[1].id;
  const d=normalizeDesign({records:[{type:'scene',id:'a',opening:id,path:'风险'},{type:'relation',id:'b',owner:'player',peer:'player'}]});
  const view=designView({...card,altGreetings:['街道','列车']},d,[]);
  assert.equal(view.records[0].origin.label,'备选 2');
  assert.equal(view.issues.length,2);
  assert.match(productionRequest(card,view.records[0]),/备选 2/);
  assert.ok(designView({...card,altGreetings:['街道']},d).issues.some(i=>i.id==='a'));
});
