import { toOpenAITools, parseToolProtocolResponse, buildToolFallbackInstruction } from './toolProtocol.mjs';
import { prepareCardAssistantTurn } from './turnContext.mjs';
import { isContextLimit } from '../aiConfig/contextLimit.mjs';
import { selectAssistantTools } from './toolSelection.mjs';
import { matchesWorkStep, unfinished } from './taskPlan.mjs';
import { getToolByName } from './tools.mjs';

/** These operations keep their own explicit cross-module confirmation path. */
const legacyLifecycle = new Set(['switch_card', 'create_card', 'duplicate_card', 'delete_card', 'import_card']);

function budgetError(request) {
  if (request.error) throw new Error(request.error);
  return request.messages;
}

function sameDraftTarget(row, call) {
  const args = call.args || {};
  if (['expand_character_field','replace_character_section'].includes(call.name)) {
    return !!args.field && row.assistantChange.changes?.some(item=>item.kind==='field' && item.field===args.field);
  }
  if (['expand_greeting','rewrite_greeting','update_alternate_greeting'].includes(call.name)) {
    const index = args.target === 'main' ? -1 : args.target?.alternate ?? args.target?.index ?? args.index ?? args.target;
    return Number.isInteger(index) && row.assistantChange.changes?.some(item=>item.kind==='greeting' && item.index===index);
  }
  return false;
}

function canonicalArgs(value) {
  return JSON.stringify(value, (_, item) => {
    if (!item || typeof item !== 'object' || Array.isArray(item)) return item;
    return Object.fromEntries(Object.keys(item).sort().map(key => [key, item[key]]));
  });
}

export function prepareAssistantRequest(input, mode, nativeTools, reduced = false) {
  const { config, finalOnly } = input;
  return prepareCardAssistantTurn({
    ...input, reduced, mode, tools: nativeTools, model: config,
    provider: JSON.stringify([config.url, config.model]),
    replayReasoning: /deepseek/i.test(config.model),
    system: input.system + '\n\n' + (finalOnly
      ? '用自然语言说明做了什么、什么仍待处理。不要调用工具。'
      : mode === 'native'
        ? '使用接口提供的原生工具调用。普通回复写自然语言，工具调用时不在正文夹 JSON。'
        : buildToolFallbackInstruction(nativeTools.map(tool => tool.function.name))),
  });
}

export function previewAssistantRequest(input) {
  return prepareAssistantRequest(input, 'native', toOpenAITools(selectAssistantTools(input.records, input.viewId, input.plan)));
}

export function createAssistantTurnGateway(send) {
  const textOnlyEndpoints = new Set();
  return async function requestTurn(input) {
    const { config, finalOnly } = input;
    const provider = JSON.stringify([config.url, config.model]);
    const active = finalOnly ? [] : selectAssistantTools(input.records, input.viewId, input.plan, input.requestedTools);
    const nativeTools = toOpenAITools(active);
    let reduced = false;
    const prepare = mode => prepareAssistantRequest(input, mode, nativeTools, reduced);
    const makeRequest = mode => {
      const draft = prepare(mode);
      if (!draft.error || reduced) return draft;
      reduced = true;
      return prepare(mode);
    };
    let mode = textOnlyEndpoints.has(provider) ? 'text' : 'native';
    let prepared = makeRequest(mode);
    if (input.compact && prepared.compact?.length && await input.compact(prepared)) {
      input.records = await input.reloadRecords();
      prepared = makeRequest(mode);
    }
    const textRequest = () => {
      mode = 'text';
      prepared = makeRequest(mode);
      return budgetError(prepared);
    };
    const { signal } = input;
    const dispatch = () => send(budgetError(prepared), 0.35, signal, {
      config,
      extraBody: { max_tokens: prepared.budget.reserve, ...(nativeTools.length && mode === 'native' ? { tools: nativeTools } : {}) },
      fallbackMessages: textRequest,
    });
    let response;
    try {
      response = await dispatch();
    } catch (error) {
      if (signal?.aborted || reduced || !isContextLimit(error)) throw error;
      // A rejected request has no calls to execute. Retry only the request, never the tool loop.
      reduced = true;
      const smaller = prepare(mode);
      if (smaller.error || smaller.total >= prepared.total) throw error;
      prepared = smaller;
      response = await dispatch();
    }
    if (mode === 'text' || response?.nativeFallback) textOnlyEndpoints.add(provider);
    if (response?.nativeFallback && mode !== 'text') textRequest();
    const parsed = parseToolProtocolResponse({ ...response, allowTextToolCalls: mode === 'text' && !finalOnly, aborted: !!signal?.aborted });
    if (parsed.type === 'tools' && finalOnly) throw new Error('本轮已达到工具执行上限。');
    if (parsed.type === 'tools') {
      assertAssistantCallBatch(parsed.calls);
      const unavailable = parsed.calls.find(call => !active.some(t => t.name === call.name));
      if (unavailable && !input.requestedTools && !['generate_character_draft','generate_worldbook_skeleton'].includes(unavailable.name)) {
        // Discard the unadvertised proposal. Ask again with the missing definitions, never execute it directly.
        return requestTurn({ ...input, requestedTools: parsed.calls.map(c => c.name), compact: null });
      }
      if (unavailable) throw new Error('本轮未提供工具 ' + unavailable.name + '，请指明操作或在请求中写「全部工具」。');
      const current = input.records?.findLastIndex(row => row.role === 'user') ?? -1;
      for (const call of parsed.calls) {
        if (!['generate', 'write'].includes(getToolByName(call.name)?.kind)) continue;
        const matches = (input.plan?.steps || []).filter(item => matchesWorkStep(item, call.name, call.args));
        if (matches.some(s => s.state === 'skipped') && !matches.some(unfinished)) {
          throw new Error('已跳过此步骤。如需继续，请先在任务中恢复。');
        }
        if (input.postApply && input.records?.slice(current+1).some(row => row.role==='tool' &&
            row.workId===input.plan?.id && row.assistantChange?.status==='applied' && sameDraftTarget(row,call))) {
          throw new Error('该目标在本轮已应用，已阻止重复生成。需要修改时请明确提出新的要求。');
        }
        const duplicate = input.records?.some((row, i) => row.role === 'tool'
          && (i > current || (input.plan?.id && row.workId === input.plan.id &&
            matches.some(s => s.rowId === row.id && ['done','applied','staged'].includes(s.state)) && !matches.some(unfinished)))
          && (!row.assistantChange || ['applied','staged'].includes(row.assistantChange.status))
          && !row.error && !row.pendingConfirm && !row.running && row.toolName === call.name
          && canonicalArgs(row.toolArgs) === canonicalArgs(call.args));
        if (duplicate) throw new Error('本轮已完成相同的工具操作，已阻止重复执行。');
      }
    }
    return { prepared, parsed, mode, provider };
  };
}

export function assertAssistantCallBatch(calls) {
  const writes = calls.filter((call) => {
    const tool = getToolByName(call.name);
    return legacyLifecycle.has(call.name) || ['write', 'generate'].includes(tool?.kind) && tool.risk !== 'none';
  });
  if (writes.length && calls.length > 1) {
    // An edit can pause on a human decision. Do not strand the other calls in its protocol batch.
    throw new Error('涉及修改或生成时请一次调用一个工具。可在同一轮连续处理多项修改。');
  }
}
