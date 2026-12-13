import { openAssistantArchive } from './archive.mjs';
import { retractAppliedMemory, captureCompletedTurn, distillCardMemory, recallCardMemory } from './cardMemory.mjs';
import { truncateToTokens } from './contextManager.mjs';
import { excludeWorkSources } from './taskPlan.mjs';
import { completeContextSuffix } from './turnContext.mjs';

const KINDS = ['message', 'tool', 'compression'];
const PAGE_SIZE = 48;

export function asArchiveRow(message) {
  const { archiveSeq, recovery, ...data } = message;
  return { id: message.id, kind: message.compaction ? 'compression' : (message.role === 'tool' ? 'tool' : 'message'), data, ...(message.compaction && message.sourceIds ? { refs: message.sourceIds } : {}) };
}

export function fromArchiveRow(row) {
  return { ...row.data, id: row.id, archiveSeq: row.seq };
}

/** Keep the newest version of each changed row. Reading pages must never write them back. */
export function createPanelArchive(cardId, options = {}) {
  const opening = openAssistantArchive(cardId, options);
  opening.catch(() => {});
  const loaded = new WeakSet();
  const baselines = new Map();
  const versions = new Map();
  const dirty = new Map();
  let chain = Promise.resolve();
  let queued = false;
  let rag;
  let pageCursor = null;
  let noticeShown = false;

  function notify(error) {
    if (!noticeShown) options.onError?.(error);
    noticeShown = true;
  }

  function excludedIds(archive) {
    return archive.memoryTransaction({}, ({ entries }) => ({
      value: new Set(entries.filter((entry) => entry.forgotten || entry.corrected).map((entry) => entry.sourceId)),
    }));
  }

  function readRows(rows) {
    return rows.map((row) => {
      const result = fromArchiveRow(row);
      versions.set(row.id, row.version);
      baselines.set(row.id, JSON.stringify(asArchiveRow(result)));
      loaded.add(result);
      return result;
    });
  }

  function forgetDirty(captured) {
    for (const [id, row] of captured) {
      if (dirty.get(id) === row) dirty.delete(id);
    }
  }

  async function flushOnce() {
    const captured = [...dirty.entries()].slice(0, 200);
    const ragIds = rag;
    if (!captured.length && ragIds === undefined) return;
    const archive = await opening;
    let persisted;
    try {
      persisted = await archive.append(captured.map(([id, row]) => ({ ...row, expectedVersion: versions.get(id) ?? 0 })), { replace: true, ragInjectedIds: ragIds });
    } catch (error) {
      if (error?.code !== 'assistant_archive_conflict') throw error;
      for (const [id, row] of captured) {
        const current = await archive.locate(id).catch(() => null);
        const localJson = JSON.stringify(row);
        const baseJson = baselines.get(id);
        if (current && JSON.stringify({ id: current.id, kind: current.kind, data: current.data, ...(current.refs?.length ? { refs: current.refs } : {}) }) === localJson) {
          versions.set(id, current.version);
          baselines.set(id, localJson);
          if (dirty.get(id) === row) dirty.delete(id);
        } else if (current && baseJson && JSON.stringify({ id: current.id, kind: current.kind, data: current.data, ...(current.refs?.length ? { refs: current.refs } : {}) }) !== baseJson) {
          versions.set(id, current.version);
          if (dirty.get(id) === row) dirty.delete(id);
        }
      }
      notify(new Error('本卡历史在其他标签页已更新，已保留较新的记录；请刷新后继续。'));
      if (dirty.size) await flushOnce();
      return;
    }
    for (const row of persisted) {
      versions.set(row.id, row.version);
      baselines.set(row.id, JSON.stringify({ id: row.id, kind: row.kind, data: row.data, ...(row.refs?.length ? { refs: row.refs } : {}) }));
    }
    forgetDirty(captured);
    if (rag === ragIds) rag = undefined;
    noticeShown = false;
    if (dirty.size || rag !== undefined) await flushOnce();
  }

  function flush() {
    const action = chain.then(flushOnce);
    chain = action.catch(notify);
    return action;
  }

  function stage(messages) {
    for (const message of messages || []) {
      if (!message?.id) continue;
      const row = asArchiveRow(message);
      const serialized = JSON.stringify(row);
      if (baselines.get(message.id) === serialized) { dirty.delete(message.id); loaded.add(message); continue; }
      loaded.add(message);
      dirty.set(message.id, row);
    }
    if (queued) return;
    queued = true;
    queueMicrotask(() => {
      queued = false;
      flush().catch(() => {});
    });
  }

  return {
    cardId,
    opening,
    stage,
    remember(messages) {
      for (const message of messages) {
        loaded.add(message);
        if (message?.id && !baselines.has(message.id)) baselines.set(message.id, JSON.stringify(asArchiveRow(message)));
      }
    },
    flush,
    updateRag(ids) { rag = ids; return flush(); },
    async readPage(first = false) {
      const archive = await opening;
      if (!first && pageCursor == null) return { messages: [], hasMore: false };
      const page = await archive.recent({ before: first ? undefined : pageCursor, limit: PAGE_SIZE, kinds: KINDS });
      pageCursor = page.nextBefore;
      return { messages: readRows(page.records.reverse()), hasMore: pageCursor != null, ragInjectedIds: page.ragInjectedIds, contextRevision: page.contextRevision, contextFloor: page.contextFloor };
    },
    async currentWork() {
      const archive = await opening;
      const page = await archive.recent({ kinds: ['message'], workOnly: true, limit: 1 });
      const owner = page.records[0];
      if (!owner || owner.data.workPlan.cardId !== cardId) return null;
      const plan = excludeWorkSources(owner.data.workPlan, await excludedIds(archive));
      const results = await archive.recent({ kinds: ['tool'], workId: plan.id, limit: 200 });
      return { plan, messages: readRows([owner, ...results.records].sort((a, b) => a.seq - b.seq)) };
    },
    async around(id) {
      const archive = await opening;
      const row = await archive.locate(id);
      if (!row || !KINDS.includes(row.kind) || row.data.uiHidden) return null;
      const page = await archive.recent({ before: row.seq + 1, limit: 10, kinds: KINDS });
      return readRows(page.records.reverse());
    },
    async context() {
      await flush();
      const archive = await opening;
      const excluded = await excludedIds(archive);
      const page = await archive.recent({ limit: 200, kinds: KINDS, forContext: true, excludedIds: excluded });
      const complete = await completeContextSuffix((before) => archive.recent({ before, limit: 200, kinds: KINDS, forContext: true, excludedIds: excluded }), page);
      return { ...complete, messages: complete.records.reverse().map(fromArchiveRow) };
    },
    async query(text, { limit = 25, forContext = false } = {}) {
      await flush();
      const archive = await opening;
      const opts = { limit: Math.max(1, Math.min(50, limit * 2)), kinds: KINDS, forContext, ...(forContext ? { excludedIds: await excludedIds(archive) } : {}) };
      const result = text ? await archive.search(text, opts) : await archive.recent(opts);
      return result.records.filter((row) => !row.data.uiHidden && !row.data.running).slice(0, limit);
    },
    async locate(id, { forContext = false } = {}) {
      await flush();
      const archive = await opening;
      const row = await archive.locate(id);
      if (!row || !KINDS.includes(row.kind) || row.data.uiHidden || row.data.running) return null;
      if (forContext) {
        const state = await archive.getState();
        const omitted = await excludedIds(archive);
        if (omitted.has(id) || (row.kind === 'compression' && (row.data.contextRevision !== state.contextRevision || row.refs.some((ref) => omitted.has(ref))))) return null;
      }
      return row;
    },
    async recall(text, options) {
      const archive = await opening;
      return recallCardMemory(archive, { query: text, ...(options || {}) });
    },
    async retract(ids) {
      await flush();
      return retractAppliedMemory(await opening, ids);
    },
    async distill(messages) {
      await flush();
      const archive = await opening;
      const rows = messages.filter((message) => message?.id && !message.modelHidden && (message.role === 'user' || message.toolOutcome)).map(asArchiveRow);
      if (!rows.length) return [];
      const confirmedExcerpts = rows.filter(({ data }) => data.role === 'user' && canBeCardDecision(data)).map(({ id, data }) => ({ sourceId: id, text: String(data.content).trim().slice(0, 600) }));
      const work = chain.then(async () => {
        // A separate turn may update a tool row while memory maintenance is queued.
        const savedRows = [];
        for (const row of rows) {
          const saved = await archive.locate(row.id);
          if (saved && saved.version === versions.get(row.id)) savedRows.push({ id: saved.id, kind: saved.kind, data: saved.data, expectedVersion: saved.version });
        }
        const { evidenceIds } = await captureCompletedTurn(cardId, savedRows, { archive, confirmedExcerpts });
        return evidenceIds.length ? distillCardMemory(archive, evidenceIds) : [];
      });
      chain = work.catch(notify);
      return work;
    },
    async clear() {
      await flush();
      await (await opening).clear();
      versions.clear();
      pageCursor = null;
    },
  };
}

function canBeCardDecision(message) {
  const text = String(message.content || '').trim();
  if (!text || text.length > 1600 || /^```/.test(text) || /(?:api[ _-]?key|密钥|密码|authorization|sk-[\w-]{12,})/i.test(text)) return false;
  return /^(?:确认采用|决定采用|就按|以后本卡|本卡以后|这张卡以后|请记住本卡|记住：|记住:)/.test(text);
}

export function archiveRowSummary(row, detailed = false) {
  const message = row.data;
  const target = message.targetRef || message.assistantChange?.targetRef;
  const content = row.kind === 'tool' ? (detailed ? message.detail || message.summary : message.summary) : (message.modelHidden ? '' : message.content);
  return {
    id: row.id,
    title: message.role === 'user' ? '你的消息' : (row.kind === 'tool' ? message.toolName || '工具结果' : (row.kind === 'compression' ? '上下文摘要' : '助手回复')),
    text: truncateToTokens(String(content || ''), detailed ? 1000 : 140),
    target,
    timestamp: row.at,
  };
}
