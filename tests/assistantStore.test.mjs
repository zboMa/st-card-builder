import { beforeEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  assistantStageStore,
  assistantStore,
  patchAssistantView,
  resetAssistantView,
} from '../src/lib/store/assistantStore.mjs';

describe('assistantStore', function() {
  beforeEach(function() {
    resetAssistantView();
  });

  it('routes pending fields to the stage store', function() {
    patchAssistantView({ pendingHint: 'thinking', pending: { summary: 'x' }, showAutoApplyButton: false });
    assert.equal(assistantStageStore.get().pendingHint, 'thinking');
    assert.equal(assistantStageStore.get().pending.summary, 'x');
    assert.equal(assistantStageStore.get().showAutoApplyButton, false);
    assert.equal(Object.prototype.hasOwnProperty.call(assistantStore.get(), 'pendingHint'), false);
    assert.equal(Object.prototype.hasOwnProperty.call(assistantStore.get(), 'pending'), false);
  });

  it('stores the per-card conversation view contract', function() {
    patchAssistantView({
      cardId: 'card-1', cardName: '夜行者',
      references: [{ kind: 'character', field: 'charDesc', key: 'charDesc', label: '场景契约' }],
      historyHasMore: true, historyLoading: false, historyJump: { id: 'msg-1', nonce: 2 },
      assistantOverlay: { open: true, kind: 'history', query: '夜行', items: [], loading: false, error: '' },
    });
    const view = assistantStore.get();
    assert.equal(view.cardId, 'card-1');
    assert.equal(view.cardName, '夜行者');
    assert.equal(view.references[0].key, 'charDesc');
    assert.equal(view.historyHasMore, true);
    assert.equal(view.historyJump.nonce, 2);
    assert.equal(view.assistantOverlay.kind, 'history');
  });

  it('keeps input and status in the UI store', function() {
    patchAssistantView({ input: 'hello', status: 'busy' });
    assert.equal(assistantStore.get().input, 'hello');
    assert.equal(assistantStore.get().status, 'busy');
    assert.equal(assistantStageStore.get().pendingHint, '');
  });
});
