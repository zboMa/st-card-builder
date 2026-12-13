import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { createCardBuilderContext } from '../src/lib/card-builder/shared/context.mjs';
import { createAssistantTurnGateway } from '../src/lib/assistant/turnGateway.mjs';
import { assistantHistoryFrames, buildCardCompactionPrompt } from '../src/lib/assistant/turnContext.mjs';
import {
  ASSISTANT_TOOL_SCHEMAS, buildToolFallbackInstruction, parseToolProtocolResponse,
  parseToolCallArguments, toOpenAITools, validateToolCall, validateToolCalls,
} from '../src/lib/assistant/toolProtocol.mjs';

describe('assistant tool protocol', function() {
  it('registers named, per-tool schemas for built-ins and history tools', function() {
    const names = ASSISTANT_TOOL_SCHEMAS.map((tool) => tool.function.name);
    assert.ok(names.includes('search_card_history'));
    assert.ok(names.includes('get_card_history'));
    assert.ok(names.includes('search_card_memory'));
    assert.equal(new Set(names).size, names.length);
    assert.deepEqual(toOpenAITools(['get_card_history']).map((t) => t.function.name), ['get_card_history']);
    assert.deepEqual(Object.keys(toOpenAITools(['get_card_history'])[0].function.parameters.properties), ['messageId']);
    assert.match(buildToolFallbackInstruction(['get_card_history']), /get_card_history/);
  });

  it('validates root, nested and required args; rejects incomplete values', function() {
    assert.equal(validateToolCall({ name: 'search_card_history', args: { query: 'x' } }).ok, true);
    assert.equal(validateToolCall({ name: 'search_card_history', args: { query: '' } }).ok, false);
    assert.equal(validateToolCall({ name: 'edit_statusbar_variables', args: { changes: [{ op: 'bad', path: 'a' }] } }).ok, false);
    assert.equal(validateToolCall({ name: 'create_worldbook_entry', args: { entry: { comment: 'x' } } }).ok, false);
    assert.throws(() => parseToolCallArguments('{"query":'), /完整 JSON/);
    assert.equal(validateToolCall({ name: 'not_a_tool', args: {} }).ok, false);
    assert.equal(validateToolCall({ name: 'get_card_history', args: JSON.parse('{"messageId":"m","nested":{"constructor":{}}}') }).ok, false);
    assert.equal(validateToolCall({ name: 'create_worldbook_entry', args: { entry: { comment: 'x', content: 'y', strategy: 'selective', keys: ['x'] } } }).ok, true);
    assert.equal(validateToolCall({ name: 'set_novel_source', args: { text: '原始资料', context: '背景' } }).ok, true);
    assert.equal(validateToolCall({ name: 'fix_from_lint', args: { apply: false, maxOps: 8 } }).ok, true);
    assert.equal(validateToolCall({ name: 'batch_fill_worldbook_keys', args: { onlyMissing: true } }).ok, true);
    assert.equal(validateToolCall({ name: 'organize_worldbook', args: { apply: false } }).ok, true);
    assert.equal(validateToolCall({ name: 'apply_chat_feedback_fixes', args: { fixes: [{ tool: 'update_worldbook_entry', args: { target: { id: 'w1' }, patch: { text: 'x' } } }] } }).ok, true);
  });

  it('rejects missing or duplicate call ids and bounds the batch', function() {
    assert.equal(validateToolCalls([{ id: '1', name: 'get_card_history', args: { messageId: 'm' } }]).ok, true);
    assert.equal(validateToolCalls([{ name: 'get_card_history', args: { messageId: 'm' } }]).ok, false);
    assert.equal(validateToolCalls([
      { id: 'x', name: 'get_card_history', args: { messageId: 'a' } },
      { id: 'x', name: 'get_card_history', args: { messageId: 'b' } },
    ]).ok, false);
    assert.equal(validateToolCalls(Array.from({ length: 9 }, (_, i) => ({ id: String(i), name: 'get_card_history', args: { messageId: 'm' } }))).ok, false);
  });

  it('executes only exact fallback envelopes and rejects aborts or protocol mismatches', function() {
    const fallback = (content, extra) => parseToolProtocolResponse(Object.assign({ allowTextToolCalls: true, content }, extra || {}));
    assert.equal(fallback('Here is {"tool":"get_card_history"} as an example.').type, 'final');
    assert.equal(fallback('{"message":"just a display object"}').type, 'final');
    assert.equal(fallback('{"tool":"get_card_history","args":{"messageId":"m"}}').type, 'tools');
    assert.equal(fallback('```json\n{"tool":"get_card_history","args":{"messageId":"m"}}\n```').type, 'tools');
    assert.equal(fallback('{"tool":"unknown","args":{}}').type, 'error');
    assert.equal(fallback('{"tool":"get_card_history","args":{"messageId":"m"},"display":"x"}').type, 'error');
    assert.equal(fallback('{"tool":"get_card_history","args":{"__proto__":{"polluted":true}}}').type, 'error');
    assert.equal(fallback('{"tool":"get_card_history","args":{"messageId":"m"}}\nextra').type, 'final');
    assert.equal(fallback('', { finishReason: 'length' }).type, 'error');
    assert.equal(parseToolProtocolResponse({ toolCalls: [{ id: 'x', function: { name: 'get_card_history', arguments: '{"messageId":"m"}' } }] }).type, 'tools');
    assert.equal(parseToolProtocolResponse({ toolCalls: [{ id: 'x', function: { name: 'get_card_history', arguments: '{"messageId":"m"}' } }], aborted: true }).type, 'error');
    assert.equal(parseToolProtocolResponse({ allowTextToolCalls: true, toolCalls: [{ id: 'x', function: { name: 'get_card_history', arguments: '{"messageId":"m"}' } }] }).type, 'error');
    assert.equal(parseToolProtocolResponse({ content: 'prose', finishReason: 'tool_calls' }).type, 'error');
    assert.equal(parseToolProtocolResponse({ content: 'prose' }).type, 'final');
  });

  it('treats even a complete tool example in native content as inert text', function() {
    const content = '{"tool":"create_card","args":{"name":"example"}}';
    const call = { id: 'x', function: { name: 'get_card_history', arguments: '{"messageId":"m"}' } };
    const response = { content, toolCalls: [call] };
    const parsed = parseToolProtocolResponse(response);
    assert.equal(parsed.type, 'tools');
    assert.equal(parsed.content, content);
    assert.deepEqual(parsed.calls, [{ id: 'x', name: 'get_card_history', args: { messageId: 'm' } }]);
    for (const invalid of [
      { aborted: true }, { finishReason: 'length' }, { finishReason: 'content_filter' },
      { allowTextToolCalls: true }, { toolCalls: [call, call] },
      { toolCalls: [{ ...call, function: { ...call.function, arguments: '{}' } }] },
    ]) {
      assert.equal(parseToolProtocolResponse({ ...response, ...invalid }).type, 'error');
    }
  });

  it('replays mixed SSE reads as one assistant message with matching results before a JSON reply', async function(t) {
    const ctx = createCardBuilderContext({ state: {} });
    ctx.logAIDebug = () => {};
    const frames = [
      { delta: { content: '我先' } },
      { delta: { content: '查一下。', tool_calls: [
        { index: 0, id: 'a', function: { name: 'get_card_history', arguments: '{"messageId":' } },
        { index: 1, id: 'b', function: { name: 'search_card_memory', arguments: '{"query":"旧设定"}' } },
      ] } },
      { delta: { tool_calls: [{ index: 0, function: { arguments: '"m"}' } }] }, finish_reason: 'tool_calls' },
    ];
    const sse = frames.map((f) => 'data: ' + JSON.stringify({ choices: [f] }) + '\n\n').join('') + 'data: [DONE]\n\n';
    const requests = [];
    t.mock.method(globalThis, 'fetch', async (_, options) => {
      requests.push(JSON.parse(options.body));
      if (requests.length === 1) return new Response(sse, { headers: { 'Content-Type': 'text/event-stream' } });
      return Response.json({ choices: [{ message: { content: '查好了。' }, finish_reason: 'stop' }] });
    });
    const request = createAssistantTurnGateway((messages, temperature, signal, opts) =>
      ctx.fetchAIContent({ ...opts.config, messages, temperature, signal, extraBody: opts.extraBody }));
    const records = [{ role: 'user', id: 'u', content: '查旧设定' }];
    const input = { config: { url: 'https://example.invalid', model: 'test' }, system: 'test', records, currentUserId: 'u' };
    const { parsed } = await request(input);
    assert.equal(parsed.type, 'tools');
    assert.equal(parsed.content, '我先查一下。');
    assert.deepEqual(parsed.calls.map((call) => call.id), ['a', 'b']);
    records.push(
      { role: 'assistant', uiHidden: true, protocolContent: parsed.content, protocolCalls: parsed.calls },
      { role: 'tool', protocolCallId: 'b', summary: '记忆' },
      { role: 'tool', protocolCallId: 'a', summary: '历史' },
    );
    const reply = await request(input);
    assert.equal(reply.parsed.type, 'final');
    assert.equal(requests.length, 2);
    const history = requests[1].messages.slice(2);
    assert.deepEqual(history.map((m) => m.role), ['assistant', 'tool', 'tool']);
    assert.equal(history[0].content, parsed.content);
    assert.deepEqual(history[0].tool_calls.map((c) => c.id), ['a', 'b']);
    assert.deepEqual(history.slice(1).map((m) => m.tool_call_id), ['a', 'b']);
    const { frames: turns } = assistantHistoryFrames(records, { mode: 'native' });
    assert.match(buildCardCompactionPrompt(turns).prompt, /我先查一下。/);
  });

  it('accepts a mixed non-streaming response while keeping write and final-step limits', async function(t) {
    const ctx = createCardBuilderContext({ state: {} });
    ctx.logAIDebug = () => {};
    const calls = [{ id: 'a', function: { name: 'get_card_history', arguments: '{"messageId":"m"}' } }];
    t.mock.method(globalThis, 'fetch', async () => Response.json({ choices: [{
      message: { content: '先读取历史。', tool_calls: calls, reasoning_content: 'thinking' }, finish_reason: 'tool_calls',
    }] }));
    const request = createAssistantTurnGateway((messages, temperature, signal, opts) =>
      ctx.fetchAIContent({ ...opts.config, messages, temperature, signal, extraBody: opts.extraBody, stream: false }));
    const input = { config: { model: 'test', url: 'https://example.invalid' }, system: 'test', records: [] };
    const { parsed } = await request(input);
    assert.equal(parsed.type, 'tools');
    assert.equal(parsed.content, '先读取历史。');
    assert.equal(parsed.reasoningContent, 'thinking');
    await assert.rejects(request({ ...input, finalOnly: true }), /上限/);
    calls.push({ id: 'b', function: { name: 'create_card', arguments: '{}' } });
    await assert.rejects(request(input), /一次调用一个工具/);
  });

  it('normalizes native and fallback batch responses', function() {
    const native = parseToolProtocolResponse({ content: '', reasoningContent: 'thinking', toolCalls: [
      { id: 'c1', function: { name: 'get_card_history', arguments: '{"messageId":"m"}' } },
    ] });
    assert.equal(native.type, 'tools');
    assert.equal(native.calls[0].id, 'c1');
    assert.equal(native.reasoningContent, 'thinking');
    const batch = parseToolProtocolResponse({ allowTextToolCalls: true, content: JSON.stringify({ calls: [
      { id: 'a', name: 'search_card_memory', args: { query: '旧设定', limit: 3 } },
      { id: 'b', name: 'get_card_history', args: { messageId: 'm' } },
    ] }) });
    assert.equal(batch.type, 'tools');
    assert.equal(batch.calls.length, 2);
  });
});
