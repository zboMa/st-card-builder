import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { buildCardCompactionPrompt, completeContextSuffix } from '../src/lib/assistant/turnContext.mjs';
import { countTokens } from '../src/lib/assistant/contextManager.mjs';

describe('assistant compaction boundaries', function() {
  it('returns only complete frames that fit and exposes their exact coverage boundary', function() {
    const frames = [
      { userId: 'u1', lastId: 'tool1', recordIds: ['u1', 'call1', 'tool1'], messages: [
        { role: 'user', content: 'first request' },
        { role: 'assistant', tool_calls: [{ id: 'call1', function: { name: 'read', arguments: '{}' } }] },
        { role: 'tool', tool_call_id: 'call1', content: 'first result' },
      ] },
      { userId: 'u2', lastId: 'a2', recordIds: ['u2', 'a2'], messages: [
        { role: 'user', content: 'second request with a late constraint: preserve the exact name' },
        { role: 'assistant', content: 'second answer' },
      ] },
    ];
    const oneFrame = buildCardCompactionPrompt(frames.slice(0, 1), '', 2000);
    const allFrames = buildCardCompactionPrompt(frames, '', 2000);
    const between = Math.floor((countTokens(oneFrame.prompt) + countTokens(allFrames.prompt)) / 2);
    const both = buildCardCompactionPrompt(frames, '', between);
    assert.equal(both.frames.length, 1);
    assert.equal(both.boundary.lastId, 'tool1');
    assert.deepEqual(both.boundary.recordIds, frames[0].recordIds);
    assert.doesNotMatch(both.prompt, /late constraint/);
    assert.match(oneFrame.prompt, /\[assistant\] \[\{"id":"call1"/);
    assert.match(oneFrame.prompt, /first result/);
  });

  it('does not claim coverage when even the first whole frame cannot fit', function() {
    const result = buildCardCompactionPrompt([{
      userId: 'u1', lastId: 'a1', recordIds: ['u1', 'a1'],
      messages: [{ role: 'user', content: 'a request that cannot fit' }, { role: 'assistant', content: 'answer' }],
    }], '', 1);
    assert.deepEqual(result.frames, []);
    assert.equal(result.boundary, null);
  });

  it('extends a 200-row page until its oldest row starts a complete user turn', async function() {
    const firstPage = {
      records: Array.from({ length: 200 }, (_, i) => ({ seq: 500 - i, data: { role: i === 199 ? 'tool' : 'assistant' } })),
      nextBefore: 301,
    };
    const calls = [];
    const result = await completeContextSuffix(async (before) => {
      calls.push(before);
      return {
        records: [
          { seq: 300, data: { role: 'assistant', protocolCalls: ['c1'] } },
          { seq: 299, data: { role: 'user' } },
        ],
        nextBefore: 299,
      };
    }, firstPage);
    assert.deepEqual(calls, [301]);
    assert.equal(result.records.length, 202);
    assert.equal(result.records.at(-1).data.role, 'user');
    assert.equal(result.nextBefore, 299);
  });
});
