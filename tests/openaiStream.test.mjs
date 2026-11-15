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
