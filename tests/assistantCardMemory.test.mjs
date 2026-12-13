import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { validateCardMemoryExtractionResult, captureCompletedTurn } from '../src/lib/assistant/cardMemory.mjs';

const input = [
  { evidenceId: 'e1', type: 'user-confirmed', text: '避免加入恋爱线' },
  { evidenceId: 'e2', type: 'verified-card-fact', text: '状态已验证' },
];

describe('card memory extraction validation', () => {
  it('accepts only evidence IDs supplied to the optional model', () => {
    assert.deepEqual(validateCardMemoryExtractionResult(input, { evidenceIds: ['e1', 'e2', 'e1'] }), ['e1', 'e2']);
  });

  it('rejects arbitrary IDs, malformed outputs, and oversized output', () => {
    assert.equal(validateCardMemoryExtractionResult(input, { evidenceIds: ['invented'] }), null);
    assert.equal(validateCardMemoryExtractionResult(input, { evidenceIds: 'e1' }), null);
    assert.equal(validateCardMemoryExtractionResult(input, { evidenceIds: Array(201).fill('e1') }), null);
    assert.equal(validateCardMemoryExtractionResult(null, { evidenceIds: ['e1'] }), null);
  });

  it('does not reopen when using a captured archive handle', async () => {
    const archive = { cardId: 'c1' };
    await assert.rejects(captureCompletedTurn('c1', [], { archive }), /append/);
  });

  it('rejects a captured handle for a different card', async () => {
    await assert.rejects(captureCompletedTurn('c2', [], { archive: { cardId: 'c1' } }), /invalid_card/);
  });
});
