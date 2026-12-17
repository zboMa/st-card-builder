/**
 * AI 助手消息列表 → Vue 可渲染快照（无 DOM，可单测）。
 *
 * 旧面板在 `panelBoot.mjs` 里手工 createElement / innerHTML；
 * 迁移后由本模块把 uiMessages 映射成纯数据，Vue 只负责渲染。
 */
import { renderAssistantMarkdown, escapeAssistantHtml } from './markdownRender.mjs';
import { messageContentForDisplay } from './ragInject.mjs';
import { getToolByName } from './tools.mjs';
import {
  toolMessageSummary,
  parseToolNameFromLegacy,
  parseRiskFromLegacy,
} from './toolTraceSummary.mjs';
import { isTailRetryTarget, isTailRegenerateTarget } from './retryTurn.mjs';

export function riskBadgeClass(risk) {
  if (risk === 'auto') return 'assistant-tool-card__risk--auto';
  if (risk === 'confirm') return 'assistant-tool-card__risk--confirm';
  if (risk === 'none') return 'assistant-tool-card__risk--none';
  return '';
}

export function formatToolArgs(args) {
  if (!args || typeof args !== 'object') return '';
  var keys = Object.keys(args);
  if (!keys.length) return '';
  try {
    var json = JSON.stringify(args, null, 2);
    return json.length > 900 ? json.slice(0, 900) + '\n…(参数过长已截断)' : json;
  } catch (e) {
    return '';
  }
}

export function formatAssistantChangeValue(value) {
  if (value == null || value === '') return '（空）';
  if (Array.isArray(value)) return value.map(function (item) { return formatAssistantChangeValue(item); }).join('、');
  if (!value || typeof value !== 'object') return String(value);
  var labels = {
    comment: '标题', displayName: '显示名', content: '正文', keys: '触发词', strategy: '策略',
    position: '插入位置', depth: '深度', role: '角色', order: '顺序', prob: '概率', enabled: '启用',
    constant: '常驻', selective: '可选', vectorized: '向量化',
  };
  var keys = Object.keys(value);
  if (!keys.length) return '（空）';
  return keys.map(function (key) {
    var item = value[key];
    var text = item && typeof item === 'object' ? JSON.stringify(item, null, 2) : String(item == null ? '' : item);
    return (labels[key] || key) + '：' + text;
  }).join('\n');
}

const fieldNames = { charName:'角色名', charDesc:'场景契约', creatorNotes:'作者注释', wbName:'世界书名称',
  charTags:'角色标签', tags:'角色标签', firstMes:'主开场白', personality:'性格', scenario:'场景', mes_example:'示例对话' };

export function changeTitle(change) {
  const ref = change.targetRef || change.target;
  if (change.kind === 'worldbook' || ref?.kind === 'worldbook') {
    const entry = change.after || change.before;
    return entry?.displayName || entry?.comment || ref?.label || '世界书条目';
  }
  if (change.kind === 'greeting' || change.kind === 'greetingInit' || ref?.kind === 'greeting') {
    const index = change.index ?? ref?.index;
    const label = change.slot === 'main' || index == null || index < 0 ? '主开场白' : '备选开场白 ' + (index + 1);
    return label + (change.kind === 'greetingInit' ? ' · 初值' : '');
  }
  return fieldNames[change.field || ref?.field] || change.label || ref?.label || '';
}

// Compare complete lines, keeping memory bounded even for a large pasted worldbook.
export function changeLines(before, after) {
  const a = before.split('\n'), b = after.split('\n');
  const out = [];
  let i = 0, j = 0;
  while (i < a.length && j < b.length && a[i] === b[j]) {
    out.push({ kind:'same', text:a[i++] });
    j++;
  }
  let m = a.length, n = b.length;
  while (m > i && n > j && a[m-1] === b[n-1]) { m--; n--; }
  const width = n-j+1, size = (m-i+1)*width;
  const cost = size <= 120000 && m>i && n>j ? new Uint32Array(size) : null;
  const at = (x,y) => (m-x)*width+n-y;
  if (cost) for (let x=m-1; x>=i; x--) for (let y=n-1; y>=j; y--) {
    cost[at(x,y)] = a[x]===b[y] ? 1+cost[at(x+1,y+1)] : Math.max(cost[at(x+1,y)],cost[at(x,y+1)]);
  }
  while (i<m || j<n) {
    if (i<m && j<n && a[i]===b[j]) { out.push({ kind:'same',text:a[i++] }); j++; }
    else if (i<m && (j===n || !cost || cost[at(i+1,j)]>=cost[at(i,j+1)])) out.push({kind:'remove',text:a[i++]});
    else out.push({kind:'add',text:b[j++]});
  }
  while (i<a.length) out.push({kind:'same',text:a[i++]});
  return out;
}

function normalizeAssistantChange(change) {
  var copied = Object.assign({}, change);
  if (copied.targetRef) copied.target = copied.targetRef;
  else if (!copied.target || typeof copied.target !== 'object') copied.target = null;
  copied.title = changeTitle(copied);
  const empty = value => value == null || value === '' || (typeof value === 'object' && !Object.keys(value).length);
  copied.editType = copied.operation === 'delete' || empty(copied.after) ? '清空' : empty(copied.before) ? '新增' : '修改';
  if (copied.operation === 'delete') copied.editType = '删除';
  copied.beforeText = formatAssistantChangeValue(copied.before);
  copied.afterText = formatAssistantChangeValue(copied.after);
  if (!empty(copied.beforeOverrides) || !empty(copied.afterOverrides)) {
    copied.overridesBeforeText = formatAssistantChangeValue(copied.beforeOverrides);
    copied.overridesAfterText = formatAssistantChangeValue(copied.afterOverrides);
  }
  return copied;
}

export function shortContextTitle(title) {
  return String(title || '')
    .replace(/（[^）]*）/g, '')
    .replace(/\([^)]*\)/g, '')
    .trim()
    .slice(0, 8) || '段';
}

export function toContextModalView(sections, meta) {
  var list = Array.isArray(sections) ? sections : [];
  return {
    open: true,
    meta: String(meta || ''),
    activeId: list.length ? list[0].id : '',
    sections: list.map(function (sec) {
      return {
        id: sec.id,
        title: sec.title,
        shortTitle: shortContextTitle(sec.title),
        tokens: sec.tokens,
        note: sec.note || '',
        body: sec.body || '',
        children: (sec.children || []).map(function (ch) {
          return {
            title: ch.title,
            tokens: ch.tokens,
            body: ch.body || '',
            sourceMessageId: ch.sourceMessageId || '',
            target: ch.targetRef || (ch.target && typeof ch.target === 'object' ? ch.target : null),
          };
        }),
      };
    }),
  };
}

export function createAssistantMessageCache() {
  return new WeakMap();
}

function buildBaseMessage(m) {
  var id = (m && typeof m === 'object' && m.id) ? String(m.id) : '';

  if (m && m.role === 'tool' && m.assistantChange) {
    return { kind: 'preview', id: id, assistantChange: Object.assign({}, m.assistantChange, {
      version: m.versionNumber, groupId: m.groupId, groupSize: m.groupSize,
      changes: Array.isArray(m.assistantChange.changes) ? m.assistantChange.changes.map((item,i) => normalizeAssistantChange({
        ...item, targetRef: item.targetRef || (Array.isArray(m.assistantChange.targetRef) ? m.assistantChange.targetRef[i] : m.assistantChange.targetRef)
      })) : [],
    }), showRetry: false, showReroll: false };
  }

  if (m && m.preview) {
    return { kind: 'preview', id: id, preview: m.preview, showRetry: false, showReroll: false };
  }

  if (m && m.compaction) {
    return {
      kind: 'compaction',
      id: id,
      text: m.modelContent || '',
      showRetry: false,
      showReroll: false,
    };
  }

  if (m && m.role === 'tool') {
    var toolName = m.toolName || parseToolNameFromLegacy(m.content) || 'tool';
    var meta = getToolByName(toolName);
    var risk = m.risk || parseRiskFromLegacy(m.content) || '?';
    return {
      kind: 'tool',
      id: id,
      tool: {
        displayName: (meta && meta.title) || toolName,
        readOnly: !!(meta && meta.kind === 'read'),
        risk: risk,
        riskClass: riskBadgeClass(risk),
        summary: toolMessageSummary(m),
        detail: m.detail || m.content || '',
        errorText: m.errorText || (m.error && typeof m.error === 'string' ? m.error : ''),
        argsText: formatToolArgs(m.toolArgs),
        running: !!m.running,
        error: !!m.error,
        pendingConfirm: !!m.pendingConfirm,
        targetOptions: Array.isArray(m.targetOptions) ? m.targetOptions.map(function (target) { return Object.assign({}, target); }) : [],
      },
      showRetry: false,
      showReroll: false,
    };
  }

  if (m && m.role === 'user') {
    return {
      kind: 'user',
      id: id,
      text: messageContentForDisplay(m),
      assistantChange: m.assistantChange ? Object.assign({}, m.assistantChange, {
        changes: Array.isArray(m.assistantChange.changes) ? m.assistantChange.changes.map(function (change) {
          var copied = Object.assign({}, change);
          if (copied.targetRef) copied.target = copied.targetRef;
  else if (!copied.target || typeof copied.target !== 'object') copied.target = null;
          return copied;
        }) : [],
      }) : null,
      hasRag: !!(m.ragPreview && m.ragPreview.ragBody),
      references: Array.isArray(m.references) ? m.references.map(function (ref) {
        return { kind: ref.kind || '', id: ref.id || '', key: ref.key || '', label: ref.label || ref.title || '卡面内容', field: ref.field || '', index: Number.isInteger(ref.index) ? ref.index : undefined };
      }) : [],
      showRetry: false,
      showReroll: false,
    };
  }

  var text = messageContentForDisplay(m);
  return {
    kind: 'assistant',
    id: id,
    text: text,
    error: !!(m && m.error),
    html: (m && m.error) ? escapeAssistantHtml(text) : renderAssistantMarkdown(text),
    showRetry: false,
    showReroll: false,
  };
}

export function buildAssistantMessages(uiMessages, cache) {
  var list = Array.isArray(uiMessages) ? uiMessages : [];
  return list.map(function (m, index) {
    var base = null;
    if (cache && m && typeof m === 'object') base = cache.get(m);
    if (!base) {
      base = buildBaseMessage(m);
      if (cache && m && typeof m === 'object') cache.set(m, base);
    }

    var showRetry = isTailRetryTarget(list, index);
    var showReroll = !showRetry && isTailRegenerateTarget(list, index);

    if (base.showRetry === showRetry && base.showReroll === showReroll) return base;
    return Object.assign({}, base, { showRetry: showRetry, showReroll: showReroll });
  });
}
