import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { catalogRows, queryAdultCatalog } from '../src/lib/assistant/catalogSearch.mjs';
import { prepareCardAssistantTurn } from '../src/lib/assistant/turnContext.mjs';
import { createAssistantTurnGateway } from '../src/lib/assistant/turnGateway.mjs';
import { selectAssistantTools } from '../src/lib/assistant/toolSelection.mjs';
import { validateToolCall } from '../src/lib/assistant/toolProtocol.mjs';
import { createCardBuilderContext } from '../src/lib/card-builder/shared/context.mjs';
import { countTokens } from '../src/lib/assistant/contextManager.mjs';

const items = (n, key) => Array.from({ length: n }, (_, index) =>
  ({ id: key + '_' + index, label: key + '示例' + index, summary: '城市里的故事'.repeat(12) }));
const data = {
  worldviews: [{ group: '现代向', items: items(114, 'city') }, { group: '其他', items: items(11, 'other') }],
  flavors: [{ group: '情感', items: items(330, 'flavor') }],
  worldframes: items(380, 'frame'),
};

describe('assistant directory search', () => {
  it('filters named groups before paginating and never leaks ungrouped entries', () => {
    const page = queryAdultCatalog(data, { groups: '现代向' });
    assert.equal(page.total, 114);
    assert.equal(page.nextOffset, 20);
    assert.equal(catalogRows(page.kinds).length, 20);
    assert.deepEqual(Object.keys(page.kinds), ['worldviews']);
    const last = queryAdultCatalog(data, { groups: ['现代向', '其他'], offset: 120, withSummary: false });
    assert.equal(last.total, 125);
    assert.equal(last.nextOffset, null);
    assert.equal(catalogRows(last.kinds).length, 5);
    assert.ok(catalogRows(last.kinds).every(({ item }) => !('summary' in item)));
    assert.equal(queryAdultCatalog(data, { groups: ['未知'] }).total, 0);
    assert.equal(queryAdultCatalog(data, { kinds: 'worldframe' }).total, 380);
    assert.equal(queryAdultCatalog(data, { kinds: 'unknown' }).total, 0);
  });

  it('normalizes aliases and ranks multi-word matches, including summaries and exact IDs', () => {
    const page = queryAdultCatalog(data, { kinds: ['flavor', 'worldviewPreset'], query: '现代 城市 city_4' });
    assert.equal(catalogRows(page.kinds)[0].item.id, 'city_4');
    assert.equal(page.total, 455);
    assert.equal(queryAdultCatalog(data, { kinds: '框架', ids: ['frame_1', 'frame_3'] }).total, 2);
    assert.equal(queryAdultCatalog(data, { id: 'other_4' }).kinds.worldviews[0].items[0].summary, data.worldviews[1].items[4].summary);
    for (const [args, ok] of [[{ groups: ['现代向'], offset: 0, limit: 20 }, true],
      [{ limit: 51 }, false], [{ offset: -1 }, false], [{ kinds: [42] }, false], [{ withSummary: 'false' }, false]]) {
      assert.equal(validateToolCall({ name: 'get_adult_catalog', args }).ok, ok);
    }
  });
});

const user = { role: 'user', id: 'u', content: '查目录，做三个开场白，开启状态栏' };
function batch(calls) {
  return [
    { role: 'assistant', uiHidden: true, protocolCalls: calls.map(([id, name, args]) => ({ id, name, args })) },
    ...calls.map(([id, toolName, toolArgs, detail]) => ({
      role: 'tool', id: 'row-' + id, toolName, toolArgs, protocolCallId: id, detail, error: false,
    })),
  ];
}

describe('assistant request budget', () => {
  it('replays a legacy 835-item directory twice without repeating items or losing the five receipts', () => {
    const full = JSON.stringify({ available: true, totalKinds: 3, kinds: data });
    const records = [
      { role: 'user', id: 'old', content: '上一轮', archiveSeq: 1 }, user,
      ...batch([
        ['a', 'get_adult_config', {}, '{"enabled":false}'],
        ['b', 'get_adult_catalog', { kinds: ['unknown'] }, '{"kinds":{}}'],
        ['c', 'get_adult_catalog', { groups: ['现代向'] }, full],
      ]),
      { compaction: true, ok: true, coversThroughSeq: 1, contextRevision: 0, modelContent: '旧设定' },
      ...batch([
        ['d', 'get_adult_catalog', { groups: ['现代向', '其他'], withSummary: false }, full],
        ['e', 'get_adult_catalog', { kinds: ['worldframes'] }, full],
      ]),
      { role: 'assistant', error: true, content: '超限' },
    ];
    const before = structuredClone(records);
    for (const mode of ['native', 'text']) {
      const prepared = prepareCardAssistantTurn({ records, system: 'test', mode, model: {} });
      const { messages, breakdown } = prepared;
      assert.ok(messages.some(m => m.content === user.content));
      assert.equal(messages.filter(m => m.content?.includes('[工具结果]')).length, 5);
      assert.equal(messages.filter(m => m.content?.includes('city_0 |')).length, 1);
      assert.ok(!messages.some(m => m.content?.includes('flavor_1 |')));
      assert.equal(breakdown.total, breakdown.system + breakdown.history + breakdown.tools + breakdown.results);
      assert.equal(breakdown.total + breakdown.remaining, 27033);
      assert.ok(breakdown.results < 6000);
      if (mode === 'native') assert.deepEqual(messages.filter(m => m.role === 'tool').map(m => m.tool_call_id), ['a','b','c','d','e']);
    }
    assert.deepEqual(records, before);
  });

  it('shares limited space across large results and preserves the user request and IDs', () => {
    const calls = Array.from({ length: 8 }, (_, n) =>
      ['c' + n, 'get_card_history', { messageId: 'm' + n }, '历史记录'.repeat(2500)]);
    const options = { records: [user, ...batch(calls)], system: 'test', mode: 'native', model: { contextWindow: 4096 } };
    const prepared = prepareCardAssistantTurn(options);
    assert.ok(prepared.total <= prepared.budget.input);
    assert.equal(prepared.messages[1].content, user.content);
    assert.equal(prepared.messages.filter(m => m.role === 'tool').length, 8);
    assert.ok(prepareCardAssistantTurn({ ...options, reduced: true }).total < prepared.total);
    assert.ok(prepareCardAssistantTurn({ ...options, system: '用'.repeat(8000) }).error);
  });

  it('loads specialist tools for the task and keeps a path to the full tool set', () => {
    const names = selectAssistantTools([user]).map(t => t.name);
    for (const name of ['get_adult_catalog', 'set_statusbar', 'rewrite_greeting', 'get_card_history']) assert.ok(names.includes(name));
    assert.ok(!names.includes('novel_split_chapters'));
    assert.ok(selectAssistantTools([{ ...user, content: '全部工具' }]).some(t => t.name === 'novel_split_chapters'));
    assert.ok(selectAssistantTools([{ ...user, content: '继续' }], '#worldbook').some(t => t.name === 'get_worldbook_entry'));
  });

  it('retries a provider context rejection once with a smaller request and no tool execution', async t => {
    const ctx = createCardBuilderContext({ state: {} });
    ctx.logAIDebug = () => {};
    const bodies = [];
    t.mock.method(globalThis, 'fetch', async (_, options) => {
      bodies.push(JSON.parse(options.body));
      if (bodies.length === 1) return Response.json({ error: { code: 'context_length_exceeded' } }, { status: 400 });
      return Response.json({ choices: [{ message: { content: '完成' }, finish_reason: 'stop' }] });
    });
    const gateway = createAssistantTurnGateway((messages, temperature, signal, opts) =>
      ctx.fetchAIContent({ ...opts.config, messages, temperature, signal, extraBody: opts.extraBody, fallbackMessages: opts.fallbackMessages }));
    const records = [user, ...batch([['a', 'get_card_history', { messageId: 'old' }, '历史记录'.repeat(4000)]])];
    const { prepared } = await gateway({ records, system: 'test', config: { model: 'test' } });
    assert.equal(bodies.length, 2);
    assert.ok(prepared.breakdown.reduced);
    assert.ok(countTokens(bodies[1].messages.at(-1).content) < countTokens(bodies[0].messages.at(-1).content));
    assert.equal(bodies[1].messages.at(-1).tool_call_id, 'a');
  });

  it('does not allow replaying identical completed writes with reordered args', async () => {
    const gateway = createAssistantTurnGateway(async () => ({
      toolCalls: [{ id: 'new', function: { name: 'set_statusbar', arguments: '{"includeProtagonist":true,"selectedNames":["A"]}' } }],
    }));
    const records = [user, ...batch([['old', 'set_statusbar', { selectedNames: ['A'], includeProtagonist: true }, '完成']])];
    await assert.rejects(gateway({ records, config: {}, system: 'test' }), /重复执行/);
  });
});
