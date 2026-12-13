import { projectDraft } from './cardChanges.mjs';
import { truncateToTokens } from './contextManager.mjs';

export function workDrafts(messages, plan) {
  return inDraftOrder(messages, messages.filter(row => plan && row.workId === plan.id && row.assistantChange?.cardId === plan.cardId
    && row.assistantChange.status === 'staged' && !row.modelHidden));
}

export function inDraftOrder(messages, rows) {
  const positions = new Map(messages.map((m, i) => [m.id, i]));
  return [...rows].sort((a,b) => positions.get(a.orderId || a.id) - positions.get(b.orderId || b.id));
}

// Only rebase sequences proven to be from our own uncommitted chain.
// A change to the live card, a different slot or a dependent rewrite must stop the revision.
export function reviseChain(state, rows, prior, replacement) {
  projectWork(state, rows);
  const start = rows.findIndex(row => row.id === prior.id);
  if (start < 0) throw new Error('所选版本已经变化。');
  const updates = [];
  let draft = projectWork(state, rows.slice(0, start));
  for (const row of rows.slice(start)) {
    const change = structuredClone(row.id === prior.id ? replacement : row.assistantChange);
    let touched = false;
    for (const item of change.changes) {
      if (item.slot === 'alternate' && item.beforeSequence) {
        item.beforeSequence = { greetings: [...draft.altGreetings], overrides: structuredClone(draft.greetingInitAlts || []) };
        touched = true;
      }
      draft = projectWork(draft, [{ assistantChange: { changes: [item] } }]);
      if (item.slot === 'alternate' && item.afterSequence) {
        item.afterSequence = { greetings: [...draft.altGreetings], overrides: structuredClone(draft.greetingInitAlts || []) };
      }
    }
    if (row.id === prior.id || touched) {
      if (new TextEncoder().encode(JSON.stringify(change)).length > 65536) throw new Error('修订后单份预览过大，请先分批应用。');
      updates.push({ id: row.id, change });
    }
  }
  return updates;
}

export function itemText(item) {
  return typeof item.after === 'string' ? item.after : item.after?.content || '';
}

export function draftContext(rows, target, limit = 1800) {
  let left = limit;
  const parts = [];
  for (const row of [...rows].reverse()) {
    for (const item of row.assistantChange.changes) {
      if (left < 48 || item.after == null) continue;
      const text = itemText(item) || JSON.stringify(item.after);
      const cap = Math.min(item.target === target ? 900 : 300, left);
      parts.push(item.target + ' · ' + (item.after?.comment || '') + '\n' + truncateToTokens(text, cap));
      left -= cap;
    }
  }
  return parts.length ? '【同任务已生成的草稿，尚未写入】\n' + parts.join('\n') : '';
}

export function projectWork(state, rows) {
  const draft = projectDraft(state, rows.flatMap(row => row.assistantChange.changes));
  if (!draft) throw new Error('卡面或前序草稿已变更。请先核对相关预览，避免覆盖手改。');
  return draft;
}

export function bundleChanges(rows, cardId, patchId) {
  if (!rows.length || !patchId || rows.some(row => row.assistantChange?.cardId !== cardId)) throw new Error('任务成果不属于当前卡');
  const changes = rows.flatMap(row => row.assistantChange.changes);
  if (changes.length > 40) throw new Error('一次最多应用 40 项，请分批选择。');
  return { cardId, id: patchId, patchId, changes, label: '任务成果', name: 'task_bundle' };
}

export function checkLocks(change, locks = []) {
  for (const item of change.changes) {
    const original = typeof item.before === 'string' ? item.before : item.before?.content || '';
    for (const text of locks) {
      if (text && original.includes(text) && !itemText(item).includes(text)) throw new Error('修改涉及已锁定的原文，请保留原句或先解除锁定。');
    }
  }
}

export function reviseText(change, index, find, replacement, patchId, locks = []) {
  const next = structuredClone(change);
  const item = next.changes[index];
  const before = itemText(item);
  if (!find || before.split(find).length !== 2) throw new Error('请提供在此稿中只出现一次的原句。');
  const after = before.replace(find, () => replacement);
  if (!after.trim() || after === before || /<\/?initvar\b/i.test(after)) throw new Error('替换内容未变、为空或含变量块。');
  if (locks.some(t => before.includes(t) && !after.includes(t))) throw new Error('此句已锁定。');
  if (typeof item.after === 'string') item.after = after;
  else item.after.content = after;
  if (item.kind === 'greeting' && item.afterSequence) item.afterSequence.greetings[item.index] = after;
  if (new TextEncoder().encode(JSON.stringify(next)).length > 65536) throw new Error('修改超过单份草稿容量。');
  return { ...next, status: 'staged', id: patchId, patchId, createdAt: Date.now(), error: '' };
}
