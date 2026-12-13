/**
 * 制卡主侧共享上下文（ctx）
 * 所有 panel 通过 ctx 访问共享状态、DOM、AI 基础设施
 */
import { isContextLimit } from '../../aiConfig/contextLimit.mjs';
import { escapeHtml } from '../../utils.mjs';
import { showConfirmDialog } from '../../ui/confirmDialog.mjs';
import {
  showAppMessage,
  showAppNotification,
  appFeedback,
  feedbackFromKind,
} from '../../ui/appMessage.mjs';

import { createOpenAIStreamAccumulator, MAX_OPENAI_STREAM_CHARS, parseOpenAIStreamText } from './openAIStream.mjs';
export { parseOpenAIStreamText };

export async function readOpenAIStream(response, onDelta) {
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  const accumulator = createOpenAIStreamAccumulator(onDelta);
  let buffer = '';
  let completed = false;
  function receive(line) {
    if (line.startsWith('data:') && accumulator.handlePayload(line.slice(5).trim())) completed = true;
  }
  try {
    while (!completed) {
      const next = await reader.read();
      if (next.done) break;
      buffer += decoder.decode(next.value, { stream: true });
      let end;
      while (!completed && (end = buffer.indexOf('\n')) >= 0) {
        receive(buffer.slice(0, end));
        buffer = buffer.slice(end + 1);
      }
      if (buffer.length > MAX_OPENAI_STREAM_CHARS) throw new Error('SSE 数据帧超过大小上限');
    }
    if (!completed) receive(buffer + decoder.decode());
    return accumulator.result(completed);
  } finally {
    if (completed) reader.cancel().catch(() => {});
    reader.releaseLock();
  }
}

function unsupportedToolProtocol(body) {
  return /(?:unsupported|unknown|unrecognized|unexpected)\s+(?:parameter|argument|field)\s*[:\s\["'`]*(?:tools|tool_choice)\b|\b(?:tools?|tool_calls|function calling|tool_choice)\s+(?:is |are )?(?:unsupported|not supported|not available)|(?:does not|doesn't|do not) support\s+(?:the\s+)?(?:tools?|tool_calls|function calling|tool_choice)|不支持.{0,10}(?:工具调用|tools|function calling)/i.test(body);
}

/**
 * 从各家 usage 中提取「prompt 前缀缓存命中」信息（仅读取，不做任何本地缓存）。
 * - DeepSeek: prompt_cache_hit_tokens / prompt_cache_miss_tokens
 * - OpenAI 系: prompt_tokens_details.cached_tokens
 * - 其它兼容系: cached_tokens
 * @param {object} [usage]
 * @returns {{ hit: number, miss: number, hitRatio: number|null }}
 */
export function promptCacheUsageSummary(usage) {
  if (!usage || typeof usage !== 'object') return { hit: 0, miss: 0, hitRatio: null };
  var hit = 0;
  var miss = Number(usage.prompt_cache_miss_tokens) || 0;
  if (usage.prompt_cache_hit_tokens != null) {
    hit = Number(usage.prompt_cache_hit_tokens) || 0;
  } else if (usage.prompt_tokens_details && usage.prompt_tokens_details.cached_tokens != null) {
    hit = Number(usage.prompt_tokens_details.cached_tokens) || 0;
  } else if (usage.cached_tokens != null) {
    hit = Number(usage.cached_tokens) || 0;
  }
  if (!hit && !miss && usage.prompt_tokens != null) {
    miss = Number(usage.prompt_tokens) || 0;
  }
  var hitRatio = hit + miss > 0 ? hit / (hit + miss) : null;
  return { hit: hit, miss: miss, hitRatio: hitRatio };
}

export function createCardBuilderContext(sm) {
  var $ = function(id) { return document.getElementById(id); };
  var val = function(id) { var el = $(id); return el ? String(el.value || '').trim() : ''; };
  if (!sm || !sm.state) {
    throw new Error('createCardBuilderContext: stateMachine 缺少 state（请确保 createCardStateMachine 返回 { state }）');
  }

  var ctx = {
    state: sm.state,
    sm: sm,
    $: $,
    val: val,

    escapeHtml: escapeHtml,

    setBtnBusy: function(btn, busy, loadingText) {
      if (!btn) return;
      if (busy) {
        if (btn.dataset.idleLabel == null) btn.dataset.idleLabel = btn.textContent || '';
        btn.disabled = true;
        if (loadingText) btn.textContent = loadingText;
      } else {
        btn.disabled = false;
        if (btn.dataset.idleLabel != null) {
          btn.textContent = btn.dataset.idleLabel;
          delete btn.dataset.idleLabel;
        }
      }
    },

    panels: {},

    renderAll: function() {
      var ps = ctx.panels;
      if (ps.worldbook && ps.worldbook.renderEntriesList) ps.worldbook.renderEntriesList();
    },

    save: function() {
      sm.saveDebounced();
    },

    flushSave: function() {
      return sm.flushSave();
    },

    getCurrentDraftId: function() {
      return sm.getCurrentDraftId();
    },

    promptText: function(id, fallback) {
      if (window.__promptStore__ && window.__promptStore__.get) {
        var t = window.__promptStore__.get(id);
        if (t) return t;
      }
      return fallback || '';
    },

    showConfirmDialog: showConfirmDialog,

    /** 单行输入弹窗；取消返回 null，确认返回字符串（可为空） */
    showPromptDialog: function(options) {
      var opts = options || {};
      var previousActiveElement = document.activeElement;
      return new Promise(function(resolve) {
        var overlay = document.createElement('div');
        overlay.className = 'app-confirm-overlay';
        overlay.setAttribute('role', 'presentation');
        overlay.setAttribute('tabindex', '-1');
        overlay.innerHTML =
          '<div class="app-confirm-dialog app-prompt-dialog" role="dialog" aria-modal="true" aria-labelledby="appPromptTitle" tabindex="-1">' +
            '<div class="app-confirm-head">' +
              '<div class="app-confirm-icon">' + escapeHtml(opts.icon || '✏️') + '</div>' +
              '<div>' +
                '<h3 id="appPromptTitle" class="app-confirm-title">' + escapeHtml(opts.title || '输入') + '</h3>' +
                '<p class="app-confirm-message">' + escapeHtml(opts.message || '') + '</p>' +
              '</div>' +
            '</div>' +
            '<div class="app-prompt-field-wrap">' +
              '<input type="' + escapeHtml(opts.inputType || 'text') + '" class="app-prompt-input" id="appPromptInput" ' +
                'value="' + escapeHtml(opts.defaultValue != null ? String(opts.defaultValue) : '') + '" ' +
                'placeholder="' + escapeHtml(opts.placeholder || '') + '" autocomplete="off" />' +
            '</div>' +
            '<div class="app-confirm-actions">' +
              '<button type="button" class="app-confirm-btn" data-confirm="cancel">' + escapeHtml(opts.cancelText || '取消') + '</button>' +
              '<button type="button" class="app-confirm-btn' + (opts.danger ? ' danger' : ' primary') + '" data-confirm="ok">' +
                escapeHtml(opts.okText || '确定') + '</button>' +
            '</div>' +
          '</div>';

        function restoreFocus() {
          if (previousActiveElement && typeof previousActiveElement.focus === 'function') {
            try { previousActiveElement.focus(); } catch (_) {}
          }
        }

        function close(value) {
          document.removeEventListener('keydown', onKeydown);
          overlay.remove();
          restoreFocus();
          resolve(value);
        }

        function confirmOk() {
          var input = overlay.querySelector('#appPromptInput');
          close(input ? String(input.value) : '');
        }

        function onKeydown(event) {
          if (event.key === 'Escape') { close(null); return; }
          if (event.key === 'Enter') {
            event.preventDefault();
            confirmOk();
          }
        }

        overlay.addEventListener('click', function(event) {
          if (event.target === overlay) close(null);
        });
        overlay.querySelector('[data-confirm="cancel"]').addEventListener('click', function() { close(null); });
        overlay.querySelector('[data-confirm="ok"]').addEventListener('click', function() { confirmOk(); });
        document.addEventListener('keydown', onKeydown);
        document.body.appendChild(overlay);
        var input = overlay.querySelector('#appPromptInput');
        if (input) {
          input.focus();
          if (opts.select !== false) {
            try { input.select(); } catch (_) {}
          }
        }
      });
    },

    /** 统一反馈（toast / notification / inline） */
    appFeedback: function(opts) {
      return appFeedback(ctx, opts);
    },
    feedbackFromKind: function(text, kind, extra) {
      return feedbackFromKind(ctx, text, kind, extra);
    },

    /** 轻量提示（message toast），自动消失 */
    showAppMessage: showAppMessage,

    /** 重要提示（notification），需手动关闭或较久后消失 */
    showAppNotification: showAppNotification,

    callAI: async function(userContent, systemExtra, signal) {
      var apiUrlEl = $('apiUrl');
      var apiKeyEl = $('apiKey');
      var modelEl = $('modelSelect');
      if (!apiUrlEl || !modelEl || !modelEl.value) throw new Error('未配置 AI 模型（请先到「AI 配置」）');
      var messages = [];
      if (systemExtra) messages.push({ role: 'system', content: systemExtra });
      messages.push({ role: 'user', content: userContent });
      var res = await fetch(String(apiUrlEl.value).replace(/\/$/, '') + '/chat/completions', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: 'Bearer ' + (apiKeyEl ? apiKeyEl.value.trim() : ''),
        },
        body: JSON.stringify({ model: modelEl.value, messages: messages, temperature: 0.2 }),
        signal: signal,
      });
      if (!res.ok) throw new Error(res.status === 429 ? '429 限流' : 'HTTP ' + res.status);
      var data = await res.json();
      var text = data.choices && data.choices[0] && data.choices[0].message
        ? data.choices[0].message.content
        : '';
      text = String(text || '').trim();
      if (!text) throw new Error('模型返回空内容（可能被安全过滤或上下文过长）');
      return text;
    },

    runTracked: function(meta, fn) {
      var center = window.__aiTaskCenter__;
      if (center && typeof center.run === 'function') return center.run(meta, fn);
      return fn({ signal: undefined, id: null });
    },

    isTrackedAbort: function(err) {
      if (window.__isAiAbortError__) return window.__isAiAbortError__(err);
      return !!(err && (err.name === 'AbortError' || /abort|取消|已停止/i.test(String(err.message || ''))));
    },

    /** 完整 fetchAIContent（含 debug 日志、JSON 解析） */
    fetchAIContent: async function(options) {
      const opts = options || {};
      const requestBody = { model: opts.model, messages: opts.messages || [], temperature: opts.temperature, ...(opts.extraBody || {}) };
      let useStream = opts.stream !== false;
      let nativeFallback = false;
      function toNonStreaming() { useStream = false; }
      function hasTools() { return Array.isArray(requestBody.tools) && requestBody.tools.length > 0; }
      function send() {
        opts.signal?.throwIfAborted();
        if (useStream) requestBody.stream = true;
        else delete requestBody.stream;
        ctx.logAIDebug('request', {
          context: opts.context || 'unknown', url: opts.url, model: opts.model, temperature: opts.temperature,
          stream: useStream, messages: requestBody.messages, hasAuth: !!opts.headers?.Authorization,
        });
        return fetch(opts.url, { method: 'POST', headers: opts.headers, body: JSON.stringify(requestBody), signal: opts.signal });
      }
      async function sendWithCompatibility() {
        let response = await send();
        while (!response.ok) {
          const retryStatus = [400, 415, 422, 501].includes(response.status);
          let body = '';
          try { body = await response.text(); } catch (error) { opts.signal?.throwIfAborted(); }
          if (retryStatus && hasTools() && opts.fallbackMessages && unsupportedToolProtocol(body.slice(0, 16000))) {
            requestBody.messages = typeof opts.fallbackMessages === 'function' ? opts.fallbackMessages() : opts.fallbackMessages;
            delete requestBody.tools;
            delete requestBody.tool_choice;
            nativeFallback = true;
          } else if (useStream && [400, 415, 422].includes(response.status)
            && !isContextLimit({ status: response.status, body })) toNonStreaming();
          else {
            ctx.logAIDebug('http_error', { context: opts.context || 'unknown', status: response.status, statusText: response.statusText });
            const error = new Error((opts.httpErrorPrefix || '请求失败 HTTP ') + response.status);
            error.status = response.status;
            error.body = body.slice(0, 16000);
            throw error;
          }
          response = await send();
        }
        return response;
      }
      function finish(payload, streamed) {
        const cache = promptCacheUsageSummary(payload.usage);
        if (cache.hit || cache.miss) window.__aiLastPromptCacheUsage__ = { hit: cache.hit, miss: cache.miss, ts: Date.now() };
        ctx.logAIDebug('response', {
          context: opts.context || 'unknown', streamed, contentPreview: ctx.safeDebugSlice(payload.content),
          usage: payload.usage || null, promptCache: cache, finishReason: payload.finishReason || null,
        });
        return { ...payload, nativeFallback };
      }
      let response = await sendWithCompatibility();
      if (useStream && response.body && !String(response.headers.get('content-type') || '').toLowerCase().includes('application/json')) {
        const streamed = await readOpenAIStream(response, opts.onDelta);
        opts.signal?.throwIfAborted();
        if (streamed.content.trim() || streamed.toolCalls.length || streamed.finishReason) return finish(streamed, true);
        toNonStreaming();
        response = await sendWithCompatibility();
      }
      const responseText = await response.text();
      opts.signal?.throwIfAborted();
      let data;
      try { data = JSON.parse(responseText); }
      catch (error) {
        if (/^\s*data:/m.test(responseText)) return finish(parseOpenAIStreamText(responseText, opts.onDelta), true);
        ctx.logAIDebug('api_json_parse_failed', { context: opts.context || 'unknown', error: error.message, responsePreview: ctx.safeDebugSlice(responseText) });
        ctx.updateAIDebugStatus('最近一次接口响应不是合法 JSON：' + (opts.context || 'unknown'), true);
        throw new Error('AI 接口返回了非 JSON 响应');
      }
      const choice = data?.choices?.[0] || {};
      const message = choice.message || {};
      const content = typeof message.content === 'string' ? message.content : '';
      if (content && opts.onDelta) opts.onDelta(content);
      return finish({
        data, content, usage: data?.usage, toolCalls: Array.isArray(message.tool_calls) ? message.tool_calls : [],
        reasoningContent: String(message.reasoning_content || ''), finishReason: choice.finish_reason || null,
      }, false);
    },

    // ===== AI debug helpers =====
    safeDebugSlice: function(text) {
      var raw = String(text == null ? '' : text);
      return raw.length > 2400 ? raw.substring(0, 2400) + '\n...<truncated ' + (raw.length - 2400) + ' chars>' : raw;
    },

    isAIDebugEnabled: function() {
      var el = $('aiDebugEnable');
      return !!(el && el.checked);
    },

    updateAIDebugStatus: function(detail, isError) {
      var el = $('aiDebugStatus');
      if (!el) return;
      if (!ctx.isAIDebugEnabled()) {
        el.textContent = '关闭：仅显示常规错误。开启后可在 F12 Console 查看请求摘要、原始响应和 JSON 解析失败细节。';
        el.style.color = 'var(--color-text-muted)';
        return;
      }
      el.textContent = detail || '已开启：本次 AI 请求会在 Console 输出调试信息。';
      el.style.color = isError ? 'var(--color-danger)' : 'var(--color-accent-hover)';
    },

    logAIDebug: function(stage, payload) {
      var entry = { stage: stage, time: new Date().toISOString(), payload: payload || {} };
      if (!window.__aiDebugLog__) window.__aiDebugLog__ = [];
      window.__aiDebugLog__.push(entry);
      if (window.__aiDebugLog__.length > 50) window.__aiDebugLog__.shift();
      if (ctx.isAIDebugEnabled()) console.log('[AI Debug][' + stage + ']', entry);
      return entry;
    },

    buildJSONCandidates: function(text) {
      var raw = String(text == null ? '' : text);
      var candidates = [];
      var fenced = raw.match(/```json\s*([\s\S]*?)\s*```/i);
      if (fenced && fenced[1]) candidates.push({ source: 'fenced_json', raw: fenced[1].trim() });
      var fencedAny = raw.match(/```\s*([\s\S]*?)\s*```/);
      if (fencedAny && fencedAny[1]) candidates.push({ source: 'fenced_any', raw: fencedAny[1].trim() });
      var trimmed = raw.trim();
      if (trimmed) candidates.push({ source: 'full_text', raw: trimmed });
      var objStart = raw.indexOf('{');
      var objEnd = raw.lastIndexOf('}');
      if (objStart >= 0 && objEnd > objStart) candidates.push({ source: 'first_object_span', raw: raw.slice(objStart, objEnd + 1).trim() });
      var arrStart = raw.indexOf('[');
      var arrEnd = raw.lastIndexOf(']');
      if (arrStart >= 0 && arrEnd > arrStart) candidates.push({ source: 'first_array_span', raw: raw.slice(arrStart, arrEnd + 1).trim() });
      var seen = {};
      return candidates.filter(function(item) {
        if (!item.raw) return false;
        var key = item.source + '::' + item.raw;
        if (seen[key]) return false;
        seen[key] = true;
        return true;
      });
    },

    parseJSONWithDebug: function(text, expectType, context) {
      var candidates = ctx.buildJSONCandidates(text);
      var errors = [];
      for (var i = 0; i < candidates.length; i++) {
        var item = candidates[i];
        try {
          var parsed = JSON.parse(item.raw);
          var normalized = expectType === 'array'
            ? (Array.isArray(parsed) ? parsed : [parsed])
            : ((Array.isArray(parsed) && parsed.length > 0) ? parsed[0] : parsed);
          ctx.logAIDebug('json_parse_success', {
            context: context || 'unknown',
            candidateSource: item.source,
            expectType: expectType,
            rawPreview: ctx.safeDebugSlice(text),
            candidatePreview: ctx.safeDebugSlice(item.raw),
            parsed: normalized
          });
          return normalized;
        } catch (err) {
          errors.push({ source: item.source, error: err.message, candidatePreview: ctx.safeDebugSlice(item.raw) });
        }
      }
      var payload = {
        context: context || 'unknown',
        expectType: expectType,
        rawPreview: ctx.safeDebugSlice(text),
        candidates: errors
      };
      ctx.logAIDebug('json_parse_failed', payload);
      ctx.updateAIDebugStatus('最近一次解析失败：' + (context || 'unknown') + '。请打开 F12 Console 查看原始响应。', true);
      var detail = errors.length ? errors.map(function(it) { return it.source + ': ' + it.error; }).join(' | ') : '无可解析 JSON 候选';
      throw new Error('AI 返回中没有有效 JSON 对象。' + detail);
    },

    extractJsonObj: function(text, context) {
      return ctx.parseJSONWithDebug(text, 'object', context || 'extractJsonObj');
    },

    extractJsonArray: function(text, context) {
      return ctx.parseJSONWithDebug(text, 'array', context || 'extractJsonArray');
    },
  };

  return ctx;
}
