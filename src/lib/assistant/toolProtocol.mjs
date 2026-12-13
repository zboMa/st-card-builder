import { ASSISTANT_TOOLS } from './tools.mjs';

export const MAX_TOOL_CALLS = 8;
const selections = { type: 'array', maxItems: 100, items: { type: 'object', required: ['id'], properties: {
  id: { type: 'string', minLength: 1 }, note: { type: 'string' }, scope: { type: 'object', additionalProperties: true },
}, additionalProperties: false } };
const definitions = {
  plan_card_work: { required: ['steps'], props: ['steps'] },
  set_adult_config: { required: [], props: ['enabled', 'nsfwEnabled', 'ntlEnabled', 'flavor', 'flavorItems', 'postureItems', 'speechItems',
    'eroticPostureItems', 'eroticSpeechItems', 'ntlTabooTypes', 'ntlTabooItems', 'worldviewPresetItems', 'worldviewPresetId', 'adultWorldframe',
    'adultWorldframeForced', ...['corruption', 'affection'].flatMap(key => ['Enabled','Preset','StageNames','SelectedNames','CustomBrief','ExtraNotes','DefaultFemaleOnly','SyncStatusBar'].map(suffix => key + suffix))] },
  search_card_content: { required: ['query'], props: ['query', 'limit'] }, search_card_history: { required: ['query'], props: ['query', 'limit'] },
  get_adult_catalog: { required: [], props: ['kinds', 'groups', 'query', 'id', 'ids', 'offset', 'limit', 'withSummary'] },
  get_card_history: { required: ['messageId'], props: ['messageId'] }, search_card_memory: { required: ['query'], props: ['query', 'limit'] },
  search_novel_passages: { required: ['query'], props: ['query', 'limit', 'budget'] },
  get_worldbook_entry: { required: [], props: ['target', 'index', 'id', 'comment', 'titleMatch'] },
  get_novel_entity: { required: [], props: ['target', 'id', 'name', 'titleMatch'] },
  update_worldbook_entry: { required: [], props: ['target', 'index', 'indices', 'id', 'comment', 'titleMatch', 'patch'] },
  delete_worldbook_entry: { required: [], props: ['target', 'index', 'indices', 'id', 'comment', 'titleMatch', 'all'] },
  rewrite_worldbook_entry: { required: ['instruction'], props: ['target', 'index', 'id', 'comment', 'titleMatch', 'mode', 'instruction', 'brief'] },
  expand_worldbook_entry: { required: ['instruction'], props: ['target', 'index', 'id', 'comment', 'titleMatch', 'instruction', 'brief'] },
  patch_novel_entity: { required: [], props: ['target', 'id', 'name', 'patch'] },
  enrich_novel_entity: { required: [], props: ['target', 'id', 'name'] },
  novel_expand_character: { required: ['instruction'], props: ['target', 'id', 'name', 'mode', 'instruction'] },
  novel_rewrite_character: { required: ['instruction'], props: ['target', 'id', 'name', 'instruction'] },
  novel_expand_worldbook: { required: ['instruction'], props: ['target', 'index', 'name', 'mode', 'instruction'] },
  update_character_fields: { required: ['fields'], props: ['fields'] }, replace_character_section: { required: ['field', 'content'], props: ['field', 'content'] },
  organize_worldbook: { required: [], props: ['apply'] }, batch_fill_worldbook_keys: { required: [], props: ['onlyMissing'] },
  fix_from_lint: { required: [], props: ['apply', 'maxOps'] }, apply_chat_feedback_fixes: { required: ['fixes'], props: ['fixes'] },
  expand_character_field: { required: ['field', 'instruction'], props: ['field', 'mode', 'instruction'] },
  create_worldbook_entry: { required: ['entry'], props: ['entry'] },
  rewrite_greeting: { required: ['target', 'instruction'], props: ['target', 'mode', 'instruction'] },
  expand_greeting: { required: ['target', 'instruction'], props: ['target', 'instruction'] },
  update_alternate_greeting: { required: ['index', 'content'], props: ['index', 'content'] },
  set_greeting_init: { required: ['target', 'overrides'], props: ['target', 'overrides', 'clear'] },
  generate_worldbook_entry: { required: ['instruction'], props: ['instruction', 'brief', 'preview'] },
  rewrite_worldbook_entry: { required: ['target', 'instruction'], props: ['target', 'mode', 'instruction', 'brief'] },
  expand_worldbook_entry: { required: ['target', 'instruction'], props: ['target', 'instruction', 'brief'] },
  open_module: { required: ['view'], props: ['view'] }, open_entity_graph: { required: [], props: ['scope'] },
  apply_patch_bundle: { required: ['ops'], props: ['ops', 'summary'] }, undo_last_bundle: { required: [], props: [] },
  switch_card: { required: [], props: ['id', 'name'] }, create_card: { required: [], props: ['name'] }, duplicate_card: { required: [], props: ['id'] },
  rename_card: { required: ['name'], props: ['id', 'name'] }, delete_card: { required: ['id'], props: ['id'] },
  import_card: { required: ['cardJson'], props: ['cardJson'] }, set_novel_source: { required: ['text'], props: ['text', 'context'] },
  run_novel_extract_step: { required: ['mode'], props: ['mode'] }, novel_split_chapters: { required: [], props: ['mode'] },
  novel_patch_chapters: { required: ['action'], props: ['action', 'ids', 'id', 'title', 'enabled'] },
  set_novel_adult_mode: { required: ['enabled'], props: ['enabled'] }, set_novel_ntl_mode: { required: ['enabled'], props: ['enabled'] },
  patch_novel_entity: { required: ['target'], props: ['target', 'patch'] }, merge_novel_entities: { required: ['keep', 'drop'], props: ['keep', 'drop'] },
  edit_statusbar_variables: { required: ['changes'], props: ['changes'] }, set_statusbar: { required: [], props: ['includeProtagonist', 'selectedNames', 'moduleFlags', 'extra', 'layoutPrompt'] },
  generate_statusbar_layout: { required: [], props: ['revise'] }, generate_corruption_lore: { required: [], props: ['selectedNames', 'preset', 'customBrief', 'templateOnly'] },
  generate_affection_lore: { required: [], props: ['selectedNames', 'preset', 'customBrief', 'templateOnly'] },
};
const catalogFilter = { oneOf: [
  { type: 'string', minLength: 1 },
  { type: 'array', items: { type: 'string', minLength: 1 }, maxItems: 100 },
] };
const common = {
  steps: { type: 'array', minItems: 1, maxItems: 40, items: { type: 'object', required: ['label', 'tool'],
    properties: { label: { type: 'string', minLength: 1 }, tool: { type: 'string', minLength: 1 } }, additionalProperties: false } },
  flavor: { type: 'string' }, flavorItems: selections, postureItems: selections, speechItems: selections,
  eroticPostureItems: selections, eroticSpeechItems: selections, ntlTabooItems: selections, worldviewPresetItems: selections,
  ntlTabooTypes: { type: 'array', items: { type: 'string' } }, worldviewPresetId: { type: 'string' },
  nsfwEnabled: { type: 'boolean' }, ntlEnabled: { type: 'boolean' }, adultWorldframe: { type: 'string' },
  adultWorldframeForced: { type: 'string' }, corruptionEnabled: { type: 'boolean' }, corruptionPreset: { type: 'string' },
  affectionEnabled: { type: 'boolean' }, affectionPreset: { type: 'string' },
  kinds: catalogFilter, groups: catalogFilter, offset: { type: 'integer', minimum: 0 }, withSummary: { type: 'boolean' },
  query: { type: 'string', minLength: 1 }, limit: { type: 'integer', minimum: 1, maximum: 100 }, budget: { type: 'integer', minimum: 100, maximum: 100000 },
  messageId: { type: 'string', minLength: 1 }, fields: { type: 'object', additionalProperties: true },
  target: { oneOf: [{ type: 'string' }, { type: 'object', properties: { id: { type: 'string' }, index: { type: 'integer', minimum: 0 }, comment: { type: 'string' }, titleMatch: { type: 'string' }, title: { type: 'string' }, name: { type: 'string' } }, additionalProperties: true }, { type: 'integer', minimum: 0 }] },
  entry: { type: 'object', required: ['comment', 'content'], properties: { comment: { type: 'string', minLength: 1 }, content: { type: 'string' }, type: { type: 'string' }, keys: { type: 'array', items: { type: 'string' } }, strategy: { oneOf: [{ type: 'string' }, { type: 'object', additionalProperties: true }] } }, additionalProperties: true },
  patch: { type: 'object', additionalProperties: true }, ops: { type: 'array', minItems: 1, maxItems: 50, items: { type: 'object', required: ['op'], properties: { op: { type: 'string' }, args: { type: 'object', additionalProperties: true } }, additionalProperties: true } },
  changes: { type: 'array', maxItems: 100, items: { type: 'object', required: ['op', 'path'], properties: { op: { type: 'string', enum: ['set', 'add', 'remove'] }, path: { type: 'string', minLength: 1 }, variable: { type: 'object', additionalProperties: true } }, additionalProperties: true } },
  index: { type: 'integer', minimum: 0 }, indices: { type: 'array', maxItems: 100, items: { type: 'integer', minimum: 0 } },
  instruction: { type: 'string', minLength: 1 }, content: { type: 'string' }, text: { type: 'string' }, field: { type: 'string', minLength: 1 },
  strategy: { oneOf: [{ type: 'string' }, { type: 'object', additionalProperties: true }] }, apply: { type: 'boolean' }, onlyMissing: { type: 'boolean' },
  maxOps: { type: 'integer', minimum: 1, maximum: 100 }, fixes: { type: 'array', minItems: 1, maxItems: 100, items: { type: 'object', required: ['args'], properties: { tool: { type: 'string' }, op: { type: 'string' }, args: { type: 'object', additionalProperties: true }, reason: { type: 'string' } }, additionalProperties: false } },
  type: { type: 'string' }, keys: { type: 'array', items: { type: 'string' } }, comment: { type: 'string' }, titleMatch: { type: 'string' },
  enabled: { type: 'boolean' }, mode: { type: 'string' }, name: { type: 'string', minLength: 1 }, id: { type: 'string', minLength: 1 },
  brief: { oneOf: [{ type: 'string' }, { type: 'object', additionalProperties: true }] }, preview: { type: 'boolean' }, all: { type: 'boolean' },
  overrides: { oneOf: [{ type: 'string' }, { type: 'object', additionalProperties: true }] }, clear: { type: 'boolean' }, view: { type: 'string', minLength: 1 },
  scope: { type: 'string' }, summary: { type: 'string' }, cardJson: { oneOf: [{ type: 'string' }, { type: 'object', additionalProperties: true }] }, context: { type: 'string' },
  action: { type: 'string' }, ids: { type: 'array', items: { type: 'string' } }, title: { type: 'string' }, revise: { type: 'boolean' },
  includeProtagonist: { type: 'boolean' }, selectedNames: { type: 'array', items: { type: 'string' } }, moduleFlags: { type: 'object', additionalProperties: { type: 'boolean' } }, extra: { type: 'string' }, layoutPrompt: { type: 'string' },
  preset: { type: 'string' }, customBrief: { type: 'string' }, templateOnly: { type: 'boolean' },
  text: { type: 'string' }, strategy: { oneOf: [{ type: 'string' }, { type: 'object', additionalProperties: true }] },
  apply: { type: 'boolean' }, onlyMissing: { type: 'boolean' }, maxOps: { type: 'integer', minimum: 1, maximum: 100 },
  fixes: { type: 'array', minItems: 1, maxItems: 100, items: { type: 'object', required: ['args'], properties: { tool: { type: 'string' }, op: { type: 'string' }, args: { type: 'object', additionalProperties: true }, reason: { type: 'string' } }, additionalProperties: false } },
  id: { type: 'string', minLength: 1 }, comment: { type: 'string', minLength: 1 }, titleMatch: { type: 'string', minLength: 1 },
  greetingTarget: { oneOf: [
    { type: 'string', enum: ['main'] },
    { type: 'integer', minimum: 0, description: '备选开场白序号（从 0 开始）' },
    { type: 'object', required: ['alternate'], properties: { alternate: { type: 'integer', minimum: 0 } }, additionalProperties: false },
    { type: 'object', required: ['index'], properties: { index: { type: 'integer', minimum: 0 } }, additionalProperties: false },
  ], description: 'main 表示主开场白；alternate/index 使用从 0 开始的备选序号。'},
  greetingIndex: { type: 'integer', minimum: 0 }, greetingOverrides: { type: 'object', additionalProperties: true },
};

for (const key of ['affection','corruption']) {
  for (const suffix of ['CustomBrief','ExtraNotes']) common[key + suffix] = { type: 'string' };
  for (const suffix of ['StageNames','SelectedNames']) common[key + suffix] = { type: 'array', items: { type: 'string' } };
  for (const suffix of ['DefaultFemaleOnly','SyncStatusBar']) common[key + suffix] = { type: 'boolean' };
}

export const ASSISTANT_TOOL_SCHEMAS = Object.freeze(ASSISTANT_TOOLS.map((tool) => {
  const def = definitions[tool.name] || { required: [], props: [] };
  const props = {};
  def.props.forEach((key) => { if (common[key]) props[key] = common[key]; });
  if (tool.name === 'get_adult_catalog') props.limit = { ...common.limit, maximum: 50 };
  return { type: 'function', function: { name: tool.name, description: tool.summary + ' 参数：' + tool.argsHint,
    parameters: { type: 'object', properties: props, required: def.required, additionalProperties: def.props.length === 0 } } };
}));

export function toOpenAITools(tools) {
  const names = tools ? new Set(tools.map((t) => typeof t === 'string' ? t : t.name)) : null;
  return ASSISTANT_TOOL_SCHEMAS.filter((s) => !names || names.has(s.function.name));
}

export function parseToolCallArguments(raw) {
  if (raw && typeof raw === 'object' && !Array.isArray(raw)) return raw;
  if (typeof raw !== 'string' || !raw.trim()) throw new Error('工具参数为空或不完整');
  let value;
  try { value = JSON.parse(raw); } catch (_) { throw new Error('工具参数不是完整 JSON'); }
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('工具参数必须是 JSON 对象');
  return value;
}

function validateValue(value, schema, path) {
  if (!schema) return;
  if (schema.oneOf) {
    const valid = schema.oneOf.some((item) => { try { validateValue(value, item, path); return true; } catch (_) { return false; } });
    if (!valid) throw new Error(path + ' 类型无效');
    return;
  }
  if (schema.type === 'object') {
    if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error(path + ' 必须是对象');
    for (const key of schema.required || []) if (!Object.prototype.hasOwnProperty.call(value, key)) throw new Error(path + '.' + key + ' 缺失');
    for (const key of Object.keys(value)) {
      if (schema.additionalProperties === false && (!schema.properties || !Object.prototype.hasOwnProperty.call(schema.properties, key))) throw new Error(path + '.' + key + ' 不是允许的参数');
      if (schema.properties && schema.properties[key]) validateValue(value[key], schema.properties[key], path + '.' + key);
    }
    return;
  }
  if (schema.type === 'array') {
    if (!Array.isArray(value)) throw new Error(path + ' 必须是数组');
    if (schema.minItems != null && value.length < schema.minItems) throw new Error(path + ' 项数不足');
    if (schema.maxItems != null && value.length > schema.maxItems) throw new Error(path + ' 项数超限');
    if (schema.items) value.forEach((item, i) => validateValue(item, schema.items, path + '[' + i + ']'));
  } else if (schema.type === 'integer') {
    if (!Number.isInteger(value)) throw new Error(path + ' 必须是整数');
    if (schema.minimum != null && value < schema.minimum) throw new Error(path + ' 小于下限');
    if (schema.maximum != null && value > schema.maximum) throw new Error(path + ' 超过上限');
  } else if (schema.type === 'string') {
    if (typeof value !== 'string') throw new Error(path + ' 必须是字符串');
    if (schema.minLength && value.length < schema.minLength) throw new Error(path + ' 不能为空');
  } else if (schema.type === 'boolean' && typeof value !== 'boolean') throw new Error(path + ' 必须是布尔值');
  if (schema.enum && !schema.enum.includes(value)) throw new Error(path + ' 值无效');
}

function normalizeCall(call) {
  const fn = call && call.function && typeof call.function === 'object' ? call.function : call || {};
  return { id: String(call && call.id || ''), name: String(fn.name || call.name || '').trim(), args: fn.arguments != null ? fn.arguments : (fn.args != null ? fn.args : call.args) };
}

function containsPrototypeKey(value) {
  if (!value || typeof value !== 'object') return false;
  if (Object.keys(value).some((key) => key === '__proto__' || key === 'prototype' || key === 'constructor')) return true;
  return Object.keys(value).some((key) => containsPrototypeKey(value[key]));
}

export function validateToolCall(call) {
  if (!call || typeof call !== 'object') return { ok: false, error: '工具调用格式无效' };
  const normalized = normalizeCall(call);
  const name = normalized.name;
  const toolSchema = ASSISTANT_TOOL_SCHEMAS.find((item) => item.function.name === name);
  if (!toolSchema) return { ok: false, error: '未知工具名: ' + (name || '(empty)') };
  let args;
  try {
    args = parseToolCallArguments(normalized.args);
    if (containsPrototypeKey(args)) throw new Error('工具参数含有禁止的原型键');
    validateValue(args, toolSchema.function.parameters, name);
  } catch (error) { return { ok: false, error: error.message, name }; }
  return { ok: true, call: { id: normalized.id, name, args } };
}

export function validateToolCalls(calls, options) {
  if (!Array.isArray(calls) || !calls.length) return { ok: false, error: '没有工具调用' };
  const max = Math.min(MAX_TOOL_CALLS, Number(options && options.maxCalls) || MAX_TOOL_CALLS);
  if (calls.length > max) return { ok: false, error: '工具调用数量超限（最多 ' + max + '）' };
  const ids = new Set(); const normalized = [];
  for (const item of calls) {
    const result = validateToolCall(item);
    if (!result.ok) return result;
    if (!result.call.id) return { ok: false, error: '工具调用缺少 call ID', name: result.call.name };
    if (ids.has(result.call.id)) return { ok: false, error: '工具调用 ID 重复: ' + result.call.id };
    ids.add(result.call.id); normalized.push(result.call);
  }
  return { ok: true, calls: normalized };
}

function parseExactJson(text) {
  const content = String(text || '').trim();
  if (!content) return null;
  const fence = content.match(/^```(?:json)?\s*([\s\S]*?)\s*```$/i);
  const body = fence ? fence[1].trim() : content;
  if (!body.startsWith('{') || !body.endsWith('}')) return null;
  let parsed;
  try { parsed = JSON.parse(body); } catch (_) { return null; }
  return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : null;
}

export function parseToolProtocolResponse(input) {
  const source = input || {};
  if (source.error) return { type: 'error', error: source.error };
  if (source.aborted || source.finishReason === 'length' || source.finishReason === 'content_filter') return { type: 'error', error: source.aborted ? '模型请求被中断，工具未执行' : '模型输出被截断或过滤，工具未执行' };
  if (source.toolCalls && source.toolCalls.length) {
    if (source.allowTextToolCalls) return { type: 'error', error: '兼容模式中不接受原生调用数据' };
    // Native calls are authoritative. Keep accompanying text for replay, even if it looks like a JSON tool example.
    const checked = validateToolCalls(source.toolCalls);
    if (!checked.ok) return { type: 'error', error: checked.error, invalidCall: checked.name || null };
    const content = typeof source.content === 'string' && source.content.trim() ? source.content : '';
    return { type: 'tools', calls: checked.calls, content, reasoningContent: source.reasoningContent || '' };
  }
  if (!source.allowTextToolCalls) {
    const body = String(source.content || '').trim();
    if ((source.finishReason === 'tool_calls' || source.finishReason === 'function_call') && body) return { type: 'error', error: '工具调用响应未提供原生调用，拒绝把正文当工具执行' };
    return { type: 'final', content: body, reasoningContent: source.reasoningContent || '' };
  }
  const content = String(source.content || '').trim();
  if (!content) return { type: 'error', error: '模型未返回内容或工具调用' };
  const obj = parseExactJson(content);
  if (!obj) {
    if (source.finishReason === 'tool_calls' || source.finishReason === 'function_call') return { type: 'error', error: '工具调用响应无有效 JSON envelope' };
    return { type: 'final', content, reasoningContent: source.reasoningContent || '' };
  }
  const rawCalls = Array.isArray(obj.calls) ? obj.calls : (Array.isArray(obj.tool_calls) ? obj.tool_calls : null);
  if (rawCalls) {
    if (Object.keys(obj).some((key) => !['calls', 'tool_calls', 'thought', 'reasoning'].includes(key))) return { type: 'error', error: '工具调用 JSON 含有额外字段，拒绝执行' };
    const checked = validateToolCalls(rawCalls.map((call, i) => ({ id: call.id || 'json-call-' + i, name: call.name || call.tool, args: call.args != null ? call.args : call.arguments })));
    return checked.ok ? { type: 'tools', calls: checked.calls, content: '', reasoningContent: obj.thought || obj.reasoning || '' } : { type: 'error', error: checked.error, invalidCall: checked.name || null };
  }
  const keys = Object.keys(obj);
  if (!Object.prototype.hasOwnProperty.call(obj, 'tool')) return { type: 'final', content, reasoningContent: source.reasoningContent || '' };
  if (!Object.prototype.hasOwnProperty.call(obj, 'args') || keys.some((key) => !['tool', 'args', 'thought', 'reasoning'].includes(key))) return { type: 'error', error: '工具调用 envelope 不完整或含有额外字段' };
  const checked = validateToolCall({ id: 'json-call-0', name: obj.tool, args: obj.args });
  return checked.ok ? { type: 'tools', calls: [checked.call], content: '', reasoningContent: obj.thought || obj.reasoning || '' } : { type: 'error', error: checked.error, invalidCall: obj.tool };
}

export function buildToolFallbackInstruction(tools) {
  const list = toOpenAITools(tools).map(({ function: fn }) => fn.name + ' ' + fn.description);
  return '如需调用工具，只能单独输出一个完整 JSON 对象：{"tool":"工具名","args":{...}}。允许 ```json 围栏，但围栏外不得有任何文字；普通回复直接输出文字；不得把示例或讨论内容包装成工具调用。可用工具及参数：\n' + list.join('\n');
}
