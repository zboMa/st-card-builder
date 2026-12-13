import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { openAssistantArchive, projectAssistantBundle, readAssistantBundle } from '../src/lib/assistant/archive.mjs';
import { readAssistantContext } from '../src/lib/assistant/cardMemory.mjs';

describe('assistant archive cloud projection', () => {
  it('exports only safe conversation text and a sanitized checkpoint', () => {
    const records = [
      { id: 'u1', kind: 'message', data: { role: 'user', content: '请保留空钩', modelContent: 'sent with recalled memory', references: [{ id: 'g1' }], contextSnapshot: { sections: ['private context'] }, localEvidence: ['e1'], approved: true } },
      { id: 'a1', kind: 'message', data: { role: 'assistant', content: '好的', assistantChange: { before: 'secret draft', after: 'secret patch' }, pendingChange: { value: 'pending' }, receipt: { status: 'applied' }, memory: ['private memory'], recalled: ['private memory'] } },
      { id: 't1', kind: 'tool', data: { role: 'tool', content: 'tool output', toolOutcome: { memoryText: 'local fact', status: 'applied' }, contextSnapshot: { sections: ['private'] } } },
      { id: 'c1', kind: 'compression', refs: ['u1', 'a1'], data: { compaction: true, content: 'local summary', modelContent: 'safe summary', sourceIds: ['u1', 'a1'], contextSnapshot: { memory: ['private'] }, approval: true } },
    ];
    assert.deepEqual(projectAssistantBundle(records), [
      { role: 'user', content: '请保留空钩' },
      { role: 'assistant', content: '好的' },
      { role: 'compaction', compaction: true, content: '上下文已压缩', modelContent: 'safe summary' },
    ]);
  });

  it('filters forgotten/corrected source messages and summaries that cite them', () => {
    const records = [
      { id: 'u1', kind: 'message', data: { role: 'user', content: '忘记的内容' } },
      { id: 'a1', kind: 'message', data: { role: 'assistant', content: '普通回复' } },
      { id: 'c1', kind: 'compression', refs: ['u1', 'a1'], data: { modelContent: '摘要包含忘记来源' } },
      { id: 'c2', kind: 'compression', refs: ['a1'], data: { modelContent: '无关有效摘要' } },
    ];
    assert.deepEqual(projectAssistantBundle(records, ['u1']), [
      { role: 'assistant', content: '普通回复' },
      { role: 'compaction', compaction: true, content: '上下文已压缩', modelContent: '无关有效摘要' },
    ]);
  });
});

describe('assistant archive failure boundaries', () => {
  it('reports unavailable IndexedDB instead of silently degrading', async () => {
    await assert.rejects(openAssistantArchive('card-1', { indexedDB: null, storage: null }), (error) => error.code === 'assistant_archive_unavailable');
    await assert.rejects(readAssistantBundle('card-1', { indexedDB: null, storage: null }), (error) => error.code === 'assistant_archive_unavailable');
  });

  it('validates card ID before trying to initialize IndexedDB', async () => {
    await assert.rejects(openAssistantArchive('   ', { indexedDB: null }), (error) => error.code === 'assistant_archive_invalid_card');
  });

  it('does not expose a context accessor without an available database', async () => {
    await assert.rejects(readAssistantContext('card-1', { indexedDB: null, storage: null }), (error) => error.code === 'assistant_archive_unavailable');
  });
});
