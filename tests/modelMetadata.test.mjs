import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { modelContextWindow, normalizeModelOptions, modelWindowKey, resolveModelWindow } from '../src/lib/aiConfig/modelMetadata.mjs';

describe('AI model metadata', function() {
  it('extracts only a positive integer context window from known fields', function() {
    assert.equal(modelContextWindow({ id: 'a', context_length: 32768 }), 32768);
    assert.equal(modelContextWindow({ context_window: '65536' }), 65536);
    assert.equal(modelContextWindow({ max_context_length: -1 }), null);
    assert.equal(modelContextWindow({ id: 'a' }), null);
  });

  it('keeps manual capacity scoped to endpoint and model and restores detection on reset', function() {
    const url = 'https://example.invalid/v1';
    const key = modelWindowKey(url + '/chat/completions', 'A');
    const saved = { [key]: 65536 };
    const detected = modelContextWindow({ top_provider: { context_length: 120000 } });
    assert.equal(resolveModelWindow(url + '/', 'A', saved, detected).effective, 65536);
    assert.equal(resolveModelWindow(url, 'B', saved, detected).effective, 120000);
    assert.equal(resolveModelWindow(url + '/other', 'A', saved, null).effective, 32768);
    delete saved[key];
    assert.equal(resolveModelWindow(url, 'A', saved, detected).effective, 120000);
    assert.equal(modelContextWindow({ context_length: 1, inputTokenLimit: '131072' }), 131072);
    assert.equal(modelContextWindow({ max_position_embeddings: 999999999 }), null);
  });

  it('normalizes OpenAI model data, retains metadata, removes duplicates and sorts', function() {
    assert.deepEqual(normalizeModelOptions({ data: [
      { id: 'z-model', context_length: 32000 },
      { id: 'a-model', context_window: 64000 },
      { id: 'z-model', context_length: 1000 },
      { id: 'no-window' },
      null,
    ] }), [
      { id: 'a-model', contextWindow: 64000 },
      { id: 'no-window', contextWindow: null },
      { id: 'z-model', contextWindow: 32000 },
    ]);
  });
});
