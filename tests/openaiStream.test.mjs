import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readOpenAIStream, parseOpenAIStreamText } from '../src/lib/card-builder/shared/context.mjs';

describe('OpenAI SSE stream', function() {
  it('跨 chunk 拼接 delta 内容并读取 usage/finish_reason', async function() {
    var parts = [
      'data: {"choices":[{"delta":{"content":"你"}}]}\n\n',
      'data: {"choices":[{"delta":{"content":"好"},"finish_reason":"stop"}],"usage":{"prompt_tokens":10,"completion_tokens":2}}\n\n',
      'data: [DONE]\n\n',
    ];
    var stream = new ReadableStream({
      start: function(controller) {
        var enc = new TextEncoder();
        var split = 'data: {"choices":[{"delta":{"content":"世"}}]}\n\n';
        controller.enqueue(enc.encode(parts[0].slice(0, 12)));
        controller.enqueue(enc.encode(parts[0].slice(12) + split.slice(0, 18)));
        controller.enqueue(enc.encode(split.slice(18) + parts[1] + parts[2]));
        controller.close();
      },
    });
    var out = await readOpenAIStream(new Response(stream));
    assert.equal(out.content, '你世好');
    assert.equal(out.finishReason, 'stop');
    assert.equal(out.usage.completion_tokens, 2);
    assert.equal(out.data.choices[0].message.content, '你世好');
  });

  it('拼接 interleaved 工具调用与 reasoning_content；允许 tool-only 空正文', async function() {
    var stream = new ReadableStream({
      start: function(controller) {
        var enc = new TextEncoder();
        var frames = [
          { choices: [{ delta: { tool_calls: [
            { index: 0, id: 'call_', type: 'function', function: { name: 'get_card_', arguments: '{"message' } },
            { index: 1, id: 'call_b', type: 'function', function: { name: 'search_card_', arguments: '{"query":"x"}' } },
          ] } }] },
          { choices: [{ delta: { reasoning_content: 'reason', tool_calls: [
            { index: 0, id: '1', function: { name: 'history', arguments: 'Id":"m"}' } },
            { index: 1, function: { name: 'memory', arguments: '}' } },
          ] }, finish_reason: 'tool_calls' }] },
        ];
        frames.forEach((frame) => controller.enqueue(enc.encode('data: ' + JSON.stringify(frame) + '\n\n')));
        controller.close();
      },
    });
    var out = await readOpenAIStream(new Response(stream));
    assert.equal(out.content, '');
    assert.equal(out.reasoningContent, 'reason');
    assert.equal(out.finishReason, 'tool_calls');
    assert.equal(out.toolCalls.length, 2);
    assert.equal(out.toolCalls[0].id, 'call_1');
    assert.equal(out.toolCalls[0].function.name, 'get_card_history');
    assert.equal(out.toolCalls[0].function.arguments, '{"messageId":"m"}');
    assert.equal(out.toolCalls[1].function.name, 'search_card_memory');
  });

  it('解析非流式文本里的 SSE 数据', function() {
    var out = parseOpenAIStreamText(
      'data: {"choices":[{"delta":{"content":"甲"}}]}\r\n\r\n'
      + 'data: {"choices":[{"delta":{"content":"乙"},"finish_reason":"stop"}]}\r\n\r\n'
      + 'data: [DONE]\r\n\r\n'
    );
    assert.equal(out.content, '甲乙');
    assert.equal(out.finishReason, 'stop');
  });
});
