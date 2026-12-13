import test from 'node:test';
import assert from 'node:assert/strict';
import {NSFW_FLAVOR_PRESETS as flavors} from '../src/lib/adult/flavors/index.mjs';
import {EROTIC_SPEECH_PRESETS as speeches} from '../src/lib/adult/expression/index.mjs';
import {limitFlavorSelection,catalogGuide} from '../src/lib/adult/catalogGuide.mjs';
import {readSelectionNote,writeSelectionNote} from '../src/lib/adult/selectionScope.mjs';
import {buildAdultSystemDigest,sceneDigestConfig,digestChanges} from '../src/lib/adult/systemDigest.mjs';
import {buildCardJSONFromDraft} from '../src/lib/card-builder/state.mjs';

test('five tones and independent setting modifiers survive selection', () => {
  const scene = Object.keys(flavors).find(k => flavors[k].group === '场景环境');
  const ids = ['vanilla','sweet','contrast','angst','dark',scene,'domination'];
  assert.deepEqual(limitFlavorSelection(ids.map(id => ({id})),flavors,5).map(x=>x.id),ids.slice(0,6));
});
test('portable notes preserve multiline text, identity, evidence and exits', () => {
  const scope = {person:'甲',partner:'乙',place:'书房',knowledge:'只有甲知道',outcome:'可以退出'};
  const text = '旧备注\n第二行';
  assert.deepEqual(readSelectionNote(text),{scope:{},note:text});
  assert.deepEqual(readSelectionNote(writeSelectionNote(scope,text)),{scope,note:text});
  const items = [{id:'vanilla',note:writeSelectionNote(scope,text)}];
  const cfg = {enabled:true,flavorItems:items};
  assert.equal(sceneDigestConfig(cfg,{...scope,place:'大厅'}).flavorItems.length,0);
  assert.equal(sceneDigestConfig(cfg,{...scope,person:'乙'}).flavorItems.length,0);
  assert.equal(sceneDigestConfig(cfg,scope).flavorItems.length,1);
  const planned = buildAdultSystemDigest(cfg);
  assert.ok(planned.some(e=>e.content.includes('只有甲知道')));
  assert.equal(digestChanges(planned,planned)[0].status,'一致');
  assert.equal(digestChanges(planned,[])[0].status,'移除');
});
test('export serializes each draft independently and protects hand-written text', () => {
  const note = writeSelectionNote({person:'甲',stage:'相识'},'旧卡备注');
  const draft = {nsfwEnabled:true,nsfwFlavorItems:[{id:'vanilla',note}],affectionSelectedNames:['甲'],affectionEnabled:true,
    cardBuilderExtensions:{'st-builder.archiveModes':{affection:'selected'}},worldbookEntries:[]};
  const output = buildCardJSONFromDraft(draft).data;
  const cfg = output.extensions['st-builder.adultConfig'];
  assert.equal(cfg.flavorItems[0].note,note);
  assert.deepEqual(cfg.affectionSelectedNames,['甲']);
  assert.equal(output.extensions['st-builder.archiveModes'].affection,'selected');
  assert.ok(output.character_book.entries.some(e=>e.content.includes(note)));
  const modified = buildAdultSystemDigest(cfg).map(e=>({...e,content:'作者手改'}));
  assert.ok(buildCardJSONFromDraft({...draft,worldbookEntries:modified}).data.character_book.entries.some(e=>e.content==='作者手改'));
  assert.equal(draft.worldbookEntries.length,0);
});
test('original catalog names remain available for renamed presets', () => {
  const guide = catalogGuide('speech',speeches.cold_deny_then_allow);
  assert.equal(guide.oldName,'冷拒再允');
  assert.equal(guide.label,'拒绝后的自主决定');
});
