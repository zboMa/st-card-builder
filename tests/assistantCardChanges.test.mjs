import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { createDefaultCardState } from '../src/lib/card-builder/state.mjs';
import { stageAssistantCardChange, applyAssistantCardChange, undoAssistantCardChange, getAssistantCardChangeReceipt } from '../src/lib/assistant/cardChanges.mjs';
import { resetDraftsStoreForTests, hydrateDraftsStore } from '../src/lib/draftsStore.mjs';

function storage() {
  var data = {};
  return { getItem: function(k) { return data[k] || null; }, setItem: function(k, v) { data[k] = String(v); }, removeItem: function(k) { delete data[k]; } };
}
function fixture() {
  globalThis.localStorage = storage();
  resetDraftsStoreForTests();
  return createDefaultCardState();
}
async function seed(state) {
  var { createCardStateMachine } = await import('../src/lib/card-builder/stateMachine.mjs');
  var sm = createCardStateMachine(state);
  sm.saveDraft();
  await hydrateDraftsStore();
  return sm;
}

describe('assistant card change planner and guarded commit', function() {
  it('previews a character field without mutating and applies only that field', async function() {
    var state = fixture(); state.draftId = 'c1'; state.charDesc = 'before';
    var sm = await seed(state);
    var staged = await stageAssistantCardChange({ cardId: 'c1', name: 'expand_character_field', args: { field: 'charDesc' }, state: state, generate: async function() { return { text: 'after' }; } });
    assert.equal(state.charDesc, 'before');
    assert.deepEqual(staged.targetRef, { kind: 'character', field: 'charDesc' });
    state.creatorNotes = 'unrelated live edit';
    var applied = await applyAssistantCardChange(staged, state);
    assert.equal(applied.status, 'applied');
    assert.equal(state.charDesc, 'after');
    assert.equal(sm.getDraft('c1').creatorNotes, '');
    assert.equal((await applyAssistantCardChange(staged, state)).status, 'already_applied');
    assert.equal((await getAssistantCardChangeReceipt('c1', staged.patchId)).status, 'applied');
  });

  it('rejects a stale target edit', async function() {
    var state = fixture(); state.draftId = 'c2'; state.charDesc = 'before';
    await seed(state);
    var staged = await stageAssistantCardChange({ cardId: 'c2', name: 'replace_character_section', args: { field: 'charDesc', content: 'after' }, state: state });
    state.charDesc = 'manual edit';
    assert.equal((await applyAssistantCardChange(staged, state)).status, 'conflict');
  });

  it('undoes only if target still equals the applied value', async function() {
    var state = fixture(); state.draftId = 'c3'; state.charDesc = 'before';
    await seed(state);
    var staged = await stageAssistantCardChange({ cardId: 'c3', name: 'replace_character_section', args: { field: 'charDesc', content: 'after' }, state: state });
    assert.equal((await applyAssistantCardChange(staged, state)).status, 'applied');
    state.charDesc = 'later manual edit';
    assert.equal((await undoAssistantCardChange(staged, state)).status, 'conflict');
  });

  it('pins greeting alternate slot and clears init overrides only for rewrite', async function() {
    var state = fixture(); state.draftId = 'c4'; state.altGreetings = ['one']; state.greetingInitAlts = [{ x: 1 }];
    await seed(state);
    var staged = await stageAssistantCardChange({ cardId: 'c4', name: 'rewrite_greeting', args: { target: { alternate: 0 } }, state: state, generate: async function() { return { text: 'new' }; } });
    assert.deepEqual(staged.changes[0].afterOverrides, {});
    state.altGreetings.unshift('inserted');
    assert.equal((await applyAssistantCardChange(staged, state)).status, 'conflict');
  });

  it('stages and commits multiple worldbook entries by stable IDs atomically', async function() {
    var state = fixture(); state.draftId = 'c6';
    await seed(state);
    var staged = await stageAssistantCardChange({ cardId: 'c6', name: 'generate_worldbook_entry', args: { instruction: 'two entries' }, state: state, previewWorldbook: async function() { return { entries: [
      { id: 'new-a', kind: 'user', owner: 'user', ownerSlot: 'new-a', displayName: 'A', content: 'Alpha' },
      { id: 'new-b', kind: 'user', owner: 'user', ownerSlot: 'new-b', displayName: 'B', content: 'Beta' },
    ] }; } });
    assert.equal(staged.changes.length, 2);
    assert.equal((await applyAssistantCardChange(staged, state)).status, 'applied');
    assert.deepEqual(state.worldbookEntries.map(function(e) { return e.id; }), ['new-a', 'new-b']);
    assert.equal((await undoAssistantCardChange(staged, state)).status, 'undone');
    assert.equal(state.worldbookEntries.length, 0);
  });

  it('updates and deletes worldbook entries by stable ID, with exact undo', async function() {
    var state = fixture(); state.draftId = 'c7';
    state.worldbookEntries = [{ id: 'wb-1', kind: 'user', owner: 'user', ownerSlot: 'wb-1', displayName: 'Old', content: 'old', keys: ['old'], strategy: 'selective' }];
    await seed(state);
    var updated = await stageAssistantCardChange({ cardId: 'c7', name: 'update_worldbook_entry', args: { target: { id: 'wb-1' }, patch: { comment: 'New', keys: ['new'] } }, state: state });
    assert.equal(updated.changes[0].after.displayName, 'New');
    assert.equal((await applyAssistantCardChange(updated, state)).status, 'applied');
    assert.equal(state.worldbookEntries[0].displayName, 'New');
    assert.equal((await undoAssistantCardChange(updated, state)).status, 'undone');
    var deleted = await stageAssistantCardChange({ cardId: 'c7', name: 'delete_worldbook_entry', args: { entryId: 'wb-1' }, state: state });
    assert.equal((await applyAssistantCardChange(deleted, state)).status, 'applied');
    assert.equal(state.worldbookEntries.length, 0);
    assert.equal((await undoAssistantCardChange(deleted, state)).status, 'undone');
    assert.equal(state.worldbookEntries[0].id, 'wb-1');
  });

  it('rejects implicit worldbook clear-all', async function() {
    var state = fixture(); state.draftId = 'c8'; await seed(state);
    await assert.rejects(stageAssistantCardChange({ cardId: 'c8', name: 'delete_worldbook_entry', args: { all: true }, state: state }), /不允许清空全部/);
  });

  it('updates metadata and greeting init values as previewed diffs', async function() {
    var state = fixture(); state.draftId = 'c9'; state.altGreetings = ['hello'];
    await seed(state);
    var meta = await stageAssistantCardChange({ cardId: 'c9', name: 'update_character_fields', args: { fields: { charName: 'New', tags: ['a', 'b'] } }, state: state });
    assert.equal((await applyAssistantCardChange(meta, state)).status, 'applied');
    assert.equal(state.charName, 'New'); assert.deepEqual(state.charTags, ['a', 'b']);
    var init = await stageAssistantCardChange({ cardId: 'c9', name: 'set_greeting_init', args: { target: { alternate: 0 }, overrides: { 'x.y': 1 } }, state: state });
    assert.equal((await applyAssistantCardChange(init, state)).status, 'applied');
    assert.equal(state.greetingInitAlts[0]['x.y'], 1);
  });

  it('undoes an appended greeting by removing its exact slot', async function() {
    var state = fixture(); state.draftId = 'c10'; state.altGreetings = ['existing'];
    await seed(state);
    var staged = await stageAssistantCardChange({ cardId: 'c10', name: 'rewrite_greeting', args: { target: { alternate: 1 } }, state: state, generate: async function() { return { text: 'appended' }; } });
    assert.equal((await applyAssistantCardChange(staged, state)).status, 'applied');
    assert.deepEqual(state.altGreetings, ['existing', 'appended']);
    assert.equal((await undoAssistantCardChange(staged, state)).status, 'undone');
    assert.deepEqual(state.altGreetings, ['existing']);
  });

  it('rejects stale greeting-init target after alternate ordering changes', async function() {
    var state = fixture(); state.draftId = 'c11'; state.altGreetings = ['one', 'two']; state.greetingInitAlts = [{}, {}];
    await seed(state);
    var staged = await stageAssistantCardChange({ cardId: 'c11', name: 'set_greeting_init', args: { target: { alternate: 0 }, overrides: { 'x.y': 1 } }, state: state });
    state.altGreetings.reverse();
    assert.equal((await applyAssistantCardChange(staged, state)).status, 'conflict');
  });

  it('captures greeting overrides before generation awaits', async function() {
    var state = fixture(); state.draftId = 'c12'; state.altGreetings = ['one']; state.greetingInitAlts = [{ old: true }];
    await seed(state);
    var staged = await stageAssistantCardChange({ cardId: 'c12', name: 'rewrite_greeting', args: { target: { alternate: 0 } }, state: state, generate: async function() { state.greetingInitAlts[0] = { manual: true }; return { text: 'new' }; } });
    assert.deepEqual(staged.changes[0].beforeOverrides, { old: true });
    assert.equal((await applyAssistantCardChange(staged, state)).status, 'conflict');
    assert.deepEqual(state.greetingInitAlts[0], { manual: true });
  });

  it('applies a bounded short-field group atomically', async function() {
    var state = fixture(); state.draftId = 'c5'; state.charDesc = 'D0'; state.creatorNotes = 'N0';
    await seed(state);
    var staged = await stageAssistantCardChange({ cardId: 'c5', name: 'apply_patch_bundle', args: { changes: [ { field: 'charDesc', content: 'D1' }, { field: 'creatorNotes', content: 'N1' } ] }, state: state });
    assert.equal(staged.changes.length, 2);
    state.creatorNotes = 'manual';
    assert.equal((await applyAssistantCardChange(staged, state)).status, 'conflict');
    assert.equal(state.charDesc, 'D0');
  });
});
