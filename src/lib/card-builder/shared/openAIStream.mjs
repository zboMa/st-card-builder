export const MAX_OPENAI_TOOL_CALLS = 8;
export const MAX_OPENAI_TOOL_INDEX = 7;
export const MAX_OPENAI_STREAM_CHARS = 2_000_000;

export function createOpenAIStreamAccumulator(onDelta) {
  let content = '';
  let reasoningContent = '';
  let usage = null;
  let finishReason = null;
  let toolCalls = [];
  let toolChars = 0;

  function addToolCalls(incomingCalls) {
    (Array.isArray(incomingCalls) ? incomingCalls : []).forEach((call) => {
      if (!call || typeof call !== 'object') return;
      const index = Number.isInteger(call.index) ? call.index : toolCalls.length;
      if (index < 0 || index >= MAX_OPENAI_TOOL_CALLS) throw new Error('SSE 工具调用索引超限');
      if (!toolCalls[index]) toolCalls[index] = { id: '', index, type: 'function', function: { name: '', arguments: '' } };
      const current = toolCalls[index];
      if (call.id) current.id += String(call.id);
      if (call.type) current.type = call.type;
      if (call.function) {
        if (call.function.name) current.function.name += String(call.function.name);
        if (call.function.arguments) current.function.arguments += String(call.function.arguments);
      }
      toolChars += (call.id || '').length + (call.function?.name || '').length + (call.function?.arguments || '').length;
      if (toolChars > MAX_OPENAI_STREAM_CHARS) throw new Error('SSE 工具调用内容超限');
    });
  }

  function handlePayload(payload) {
    if (!payload || payload === '[DONE]') return payload === '[DONE]';
    let obj;
    try { obj = JSON.parse(payload); } catch (_) { return false; }
    if (obj && obj.usage) usage = obj.usage;
    const choice = obj && Array.isArray(obj.choices) ? (obj.choices[0] || {}) : {};
    const delta = choice.delta && typeof choice.delta === 'object' ? choice.delta : {};
    const piece = typeof delta.content === 'string' ? delta.content : (choice.message && typeof choice.message.content === 'string' ? choice.message.content : '');
    if (piece) {
      content += piece;
      if (content.length + reasoningContent.length + toolChars > MAX_OPENAI_STREAM_CHARS) throw new Error('SSE 响应内容超限');
      if (typeof onDelta === 'function') { try { onDelta(piece); } catch (_) { /* ignore */ } }
    }
    const reasoningPiece = typeof delta.reasoning_content === 'string' ? delta.reasoning_content : '';
    if (reasoningPiece) {
      reasoningContent += reasoningPiece;
      if (content.length + reasoningContent.length + toolChars > MAX_OPENAI_STREAM_CHARS) throw new Error('SSE 响应内容超限');
    }
    addToolCalls(delta.tool_calls || (choice.message && choice.message.tool_calls) || []);
    if (choice.finish_reason != null) finishReason = choice.finish_reason;
    return false;
  }

  return {
    handlePayload,
    result: (complete) => {
      if (toolCalls.length && !finishReason) throw new Error(complete ? 'SSE 工具流结束但缺少 finish_reason' : 'SSE 工具流未正常结束');
      return { content, reasoningContent, toolCalls: toolCalls.filter(Boolean), usage, finishReason,
        data: { choices: [{ message: { content, tool_calls: toolCalls.filter(Boolean) }, finish_reason: finishReason }], usage } };
    },
  };
}

function processSseText(text, accumulator, onDone) {
  let normalized = String(text || '').replace(/\r\n/g, '\n');
  let complete = false;
  normalized.split('\n\n').forEach((block) => {
    block.split('\n').forEach((line) => {
      if (line.slice(0, 5) !== 'data:') return;
      if (accumulator.handlePayload(line.slice(5).trim())) complete = true;
    });
  });
  return onDone(complete);
}

export function parseOpenAIStreamText(text, onDelta) {
  const accumulator = createOpenAIStreamAccumulator(onDelta);
  return processSseText(text, accumulator, (complete) => accumulator.result(complete));
}
