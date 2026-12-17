import { it } from 'node:test';
import assert from 'node:assert/strict';
import { buildDraftSnapshot, generateCardJSON, buildCardJSONFromDraft, normalizeWorldbookEntriesForDraft } from '../src/lib/card-builder/state.mjs';
import { normalizeCardJSON } from '../src/lib/card-builder/cardImportParsers.mjs';
import { retainedData } from '../src/lib/card-builder/cardInterchange.mjs';
import { workCheckpoint, compareSource, mergeSource, publishedSource } from '../src/lib/card-builder/workHistory.mjs';
import { buildCardVersionSnapshot } from '../src/lib/card-builder/cardVersions.mjs';
import { authorExample, sampleInstruction } from '../src/lib/card-builder/workLibrary.mjs';

const base = {
  charName:'港口', creatorNotes:'注释',firstMes:'船上',altGreetings:['港口'],greetingInitAlts:[{金币:1}],
  worldbookEntries:[{id:'A',comment:'人物',content:'船长'},{id:'B',comment:'地点',content:'港口'}],
  workDesign:{idea:'笔记不可外发'}, cardBuilderExtensions:{extra:{value:2}},
};
it('round trips retained fields in old imports, drafts and ST versions with no private notes',()=>{
  const fields={personality:'热心',scenario:'雾天',system_prompt:'故事',post_history_instructions:'历史',
    mes_example:'问候',creator:'作者',source:['原作'],assets:[{type:'icon',uri:'ccdefault:'}]};
  const original=normalizeCardJSON({name:'港口',...fields,other:123});
  const card={...base,retainedST:retainedData(original.data)};
  original.data.source.push('changed');
  const snap=buildDraftSnapshot(card);
  assert.deepEqual(snap.retainedST,fields);
  for (const json of [generateCardJSON(card),buildCardJSONFromDraft(snap)]) {
    assert.deepEqual(retainedData(json.data),fields);
    assert.equal(json.data.creator_notes,'注释');
    assert.equal(json.data.extensions.extra.value,2);
    assert.doesNotMatch(JSON.stringify(json),/笔记不可外发/);
  }
  const source=publishedSource(buildCardVersionSnapshot(snap));
  assert.deepEqual(source.data.retainedST,fields);
  assert.ok(!compareSource(card,source).diff.some(d=>d.id==='workDesign'));
});
it('restores versions with repeatable worldbook IDs that survive draft hydration',()=>{
  const version = buildCardVersionSnapshot(base);
  const first=publishedSource(version);
  const second=publishedSource(version);
  assert.deepEqual(first,second);
  const current={...base,worldbookEntries:[]};
  const {revision}=compareSource(current,first);
  const patch=mergeSource(current,second,['worldbook'],revision);
  const rebuilt=normalizeWorldbookEntriesForDraft(patch.worldbookEntries);
  assert.equal(rebuilt.legacyCleared,false);
  assert.equal(rebuilt.entries.length,base.worldbookEntries.length);
  assert.deepEqual(rebuilt.entries.map(e=>e.content),base.worldbookEntries.map(e=>e.content));
});
it('merges only selected entries, opening text and corresponding variables, keeping the source immutable',()=>{
  const source=workCheckpoint(base,'初稿');
  const current=structuredClone(base);
  current.worldbookEntries[0].content='水手';
  current.worldbookEntries[1].content='大楼';
  current.altGreetings=['城中'];
  current.greetingInitAlts=[{金币:22}];
  current.charName='新版';
  const rev=compareSource(current,source).revision;
  const patch=mergeSource(current,source,['wb:A','alternates'],rev);
  assert.deepEqual(patch.worldbookEntries.map(e=>e.content),['船长','大楼']);
  assert.equal(current.worldbookEntries[0].content,'水手');
  assert.deepEqual(patch.greetingInitAlts,[{金币:1}]);
  assert.deepEqual(patch.altGreetings,base.altGreetings);
  assert.ok(!('charName' in patch));
  patch.worldbookEntries[0].content='副本';
  assert.equal(source.data.worldbookEntries[0].content,'船长');
  assert.throws(()=>mergeSource(current,source,['missing'],rev),/重新选择/);
  current.charName='编辑中';
  assert.throws(()=>mergeSource(current,source,['wb:A'],rev),/重新比较/);
});
it('matches stable IDs, supports reordering and falls back to whole worldbooks for ambiguous IDs',()=>{
  const current=structuredClone(base);
  current.worldbookEntries.reverse();
  const source=workCheckpoint(base,'旧顺序');
  const rev=compareSource(current,source).revision;
  assert.deepEqual(mergeSource(current,source,['order'],rev).worldbookEntries,base.worldbookEntries);
  source.data.charDesc='改写';
  assert.throws(()=>mergeSource(current,source,['order'],rev),/重新比较/);
  current.worldbookEntries[0].id='A';
  const ids=compareSource(current,source).diff.map(d=>d.id);
  assert.ok(ids.includes('worldbook') && !ids.some(id=>id.startsWith('wb:')));
});
it('accepts explicit writing preferences and rejects likely credentials in reusable examples',()=>{
  const item=authorExample({name:'短句',before:'原稿',after:'改稿',why:'停顿',cardId:'x'});
  assert.ok(!('cardId' in item));
  assert.match(sampleInstruction(item),/停顿[\s\S]*原稿[\s\S]*改稿/);
  assert.throws(()=>authorExample({...item,why:'API_KEY=example'}),/敏感/);
});
