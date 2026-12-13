import { assistantSessionKeyFor, assistantSnapshotKeyFor, ASSISTANT_SESSION_KEY, ASSISTANT_SESSION_MIGRATED_KEY, MAX_SESSION_MESSAGES } from './session.mjs';

const DB = 'st-card-assistant-archive';
const KINDS = new Set(['message', 'tool', 'compression', 'pending', 'evidence']);
const MAX_RECORD_BYTES = 2 * 1024 * 1024;
const MAX_CARD_BYTES = 128 * 1024 * 1024;
const MAX_BATCH = 200;
const connections = new WeakMap();
const encoder = new TextEncoder();

export class AssistantArchiveError extends Error {
  constructor(code, cause) {
    super(code, { cause });
    this.name = 'AssistantArchiveError';
    this.code = code;
  }
}
const fail = (code) => { throw new AssistantArchiveError(code); };
const isId = (v) => typeof v === 'string' && v.length > 0 && v.length <= 240 && v === v.trim() && !/[\u0000-\u001f]/.test(v);
const cardKey = (v) => isId(v) ? v : fail('assistant_archive_invalid_card');
const checkedId = (v) => isId(v) ? v : fail('assistant_archive_invalid_id');
const rangeFor = (card, low = 0, high = Number.MAX_SAFE_INTEGER, open = false) => IDBKeyRange.bound([card, low], [card, high], false, open);
const defaultState = (cardId) => ({ cardId, generation: 0, contextRevision: 0, contextFloor: 0, seq: 0, bytes: 0, initialized: false, deleted: false, ragInjectedIds: [], updatedAt: 0 });

function openDb(factory) {
  if (!factory) return Promise.reject(new AssistantArchiveError('assistant_archive_unavailable'));
  const active = connections.get(factory);
  if (active) return active;
  const opening = new Promise((resolve, reject) => {
    const req = factory.open(DB, 1);
    let blocked = false;
    req.onblocked = () => { blocked = true; reject(new AssistantArchiveError('assistant_archive_blocked')); };
    req.onerror = () => reject(new AssistantArchiveError('assistant_archive_unavailable', req.error));
    req.onupgradeneeded = () => {
      const db = req.result;
      db.createObjectStore('state', { keyPath: 'cardId' });
      const records = db.createObjectStore('records', { keyPath: ['cardId', 'id'] });
      records.createIndex('order', ['cardId', 'seq'], { unique: true });
      const memory = db.createObjectStore('memory', { keyPath: ['cardId', 'id'] });
      memory.createIndex('card', 'cardId');
    };
    req.onsuccess = () => {
      const db = req.result;
      if (blocked) { db.close(); return; }
      const forget = () => { if (connections.get(factory) === opening) connections.delete(factory); };
      db.onversionchange = () => { db.close(); forget(); };
      db.onclose = forget;
      resolve(db);
    };
  });
  connections.set(factory, opening);
  opening.catch(() => { if (connections.get(factory) === opening) connections.delete(factory); });
  return opening;
}

function request(req) {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function transact(db, write, fn) {
  let tx;
  try {
    tx = db.transaction(['state', 'records', 'memory'], write ? 'readwrite' : 'readonly');
    const done = new Promise((resolve, reject) => {
      tx.oncomplete = resolve;
      tx.onabort = () => reject(tx.error || new AssistantArchiveError('assistant_archive_aborted'));
    });
    done.catch(() => {});
    try {
      const result = await fn(tx.objectStore('state'), tx.objectStore('records'), tx.objectStore('memory'));
      await done;
      return result;
    } catch (e) {
      try { tx.abort(); } catch { /* already finished */ }
      throw e;
    }
  } catch (e) {
    if (e instanceof AssistantArchiveError) throw e;
    throw new AssistantArchiveError(e?.name === 'QuotaExceededError' ? 'assistant_archive_quota' : 'assistant_archive_io', e);
  }
}

function walk(req, visit) {
  return new Promise((resolve, reject) => {
    req.onerror = () => reject(req.error);
    req.onsuccess = () => {
      try {
        const cursor = req.result;
        if (!cursor || visit(cursor) === false) resolve();
        else cursor.continue();
      } catch (e) { reject(e); }
    };
  });
}

function parseBundle(value) {
  if (value?.data && !Array.isArray(value.messages)) value = value.data;
  if (!value || !Array.isArray(value.messages)) return null;
  return {
    messages: value.messages.slice(-MAX_SESSION_MESSAGES).filter((m) => m && typeof m === 'object' && typeof m.role === 'string').map(({ assistantChange, pendingChange, receipt, receipts, ...message }) => message),
    ragInjectedIds: cleanRag(value.ragInjectedIds),
    updatedAt: Number.isFinite(value.updatedAt) ? value.updatedAt : 0,
  };
}
const cleanRag = (ids) => Array.isArray(ids) ? [...new Set(ids.filter(isId))].slice(-500) : [];
const normalizeText = (v) => String(v || '').normalize('NFKC').toLowerCase().trim();

function storageFrom(options) {
  if ('storage' in options) return options.storage;
  try { return globalThis.localStorage; } catch { return null; }
}

export function readLegacyAssistantBundle(cardId, options = {}) {
  try {
    return parseBundle(JSON.parse(storageFrom(options)?.getItem(assistantSessionKeyFor(cardId)) || 'null'));
  } catch { return null; }
}

function legacySeed(cardId, storage) {
  const own = readLegacyAssistantBundle(cardId, { storage });
  if (own) return { bundle: own, global: false };
  try {
    if (storage?.getItem(ASSISTANT_SESSION_MIGRATED_KEY) !== '1') {
      const bundle = parseBundle(JSON.parse(storage?.getItem(ASSISTANT_SESSION_KEY) || 'null'));
      if (bundle?.messages.length) return { bundle, global: true };
    }
  } catch { /* no readable legacy storage */ }
  return { bundle: null, global: false };
}

function pack(item) {
  if (!item || !KINDS.has(item.kind) || !isId(item.id)) fail('assistant_archive_invalid_record');
  if (item.refs != null && (!Array.isArray(item.refs) || item.refs.length > 250 || item.refs.some((v) => !isId(v) || v === item.id))) fail('assistant_archive_invalid_ref');
  if (item.cardId != null) fail('assistant_archive_invalid_record');
  if (!item.data || typeof item.data !== 'object' || Array.isArray(item.data)) fail('assistant_archive_invalid_record');
  let serialized;
  try { serialized = JSON.stringify({ data: item.data, refs: [...new Set(item.refs || [])] }); }
  catch (e) { throw new AssistantArchiveError('assistant_archive_invalid_record', e); }
  const bytes = encoder.encode(serialized).byteLength;
  if (bytes > MAX_RECORD_BYTES) fail('assistant_archive_record_capacity');
  return { ...JSON.parse(serialized), id: item.id, kind: item.kind, at: Number.isFinite(item.at) ? item.at : Date.now(), bytes };
}

function recordKind(m) {
  if (m.compaction) return 'compression';
  return m.role === 'tool' ? 'tool' : 'message';
}

async function seedRows(records, state, bundle) {
  if (!bundle) return;
  const used = new Set();
  for (const [i, message] of bundle.messages.entries()) {
    let id = isId(message.id) && !used.has(message.id) ? message.id : `legacy:${i}`;
    while (used.has(id)) id += ':';
    used.add(id);
    const kind = recordKind(message);
    // Legacy checkpoint text remains locatable but is not a fresh, revision-fenced summary.
    const data = { ...message, id, ...(kind === 'compression' ? { contextRevision: -1 } : {}) };
    const row = pack({ id, kind, data, at: bundle.updatedAt });
    if (state.bytes + row.bytes > MAX_CARD_BYTES) fail('assistant_archive_capacity');
    await request(records.add({ ...row, cardId: state.cardId, seq: ++state.seq, version: 1, imported: true }));
    state.bytes += row.bytes;
  }
  state.ragInjectedIds = bundle.ragInjectedIds;
  state.updatedAt = bundle.updatedAt;
}

async function cardDb(options) {
  let factory;
  try { factory = options.indexedDB ?? globalThis.indexedDB; }
  catch (e) { throw new AssistantArchiveError('assistant_archive_unavailable', e); }
  return openDb(factory);
}

async function initialize(db, id, options) {
  const storage = storageFrom(options);
  const seed = legacySeed(id, storage);
  const hydrated = parseBundle(options.bundle);
  const state = await transact(db, true, async (states, records) => {
    const state = await request(states.get(id)) || defaultState(id);
    if (state.deleted || state.deleting) return { state, migratedGlobal: false };
    const seedEmptyLocal = state.initialized && options.seedIfEmpty && state.seq === 0 && state.generation === 0;
    if (state.initialized && !seedEmptyLocal) return { state, migratedGlobal: false };
    let globalAllowed = !seed.global;
    if (seed.global) {
      const claim = await request(states.get(''));
      globalAllowed = !claim;
      if (globalAllowed) await request(states.put({ cardId: '', claimed: true }));
    }
    const initialBundle = seed.global ? (globalAllowed ? seed.bundle : null) : (seed.bundle?.messages.length ? seed.bundle : (options.seedIfEmpty ? hydrated : seed.bundle));
    await seedRows(records, state, initialBundle);
    state.initialized = true;
    await request(states.put(state));
    return { state, migratedGlobal: seed.global && globalAllowed };
  });
  if (state.migratedGlobal) {
    try { storage?.setItem(ASSISTANT_SESSION_MIGRATED_KEY, '1'); } catch { /* IDB claim is authoritative */ }
  }
  return state.state;
}

function publicRecord({ cardId, bytes, ...rest }) { return rest; }

export async function openAssistantArchive(cardId, options = {}) {
  const id = cardKey(cardId);
  const db = await cardDb(options);
  const initial = await initialize(db, id, options);
  if (initial.deleted || initial.deleting) fail('assistant_archive_deleted');
  let generation = initial.generation;
  let clearing = Promise.resolve();

  async function run(write, fn) {
    const epoch = generation;
    return transact(db, write, async (states, records, memory) => {
      const state = await request(states.get(id));
      if (!state || state.deleted || state.deleting) fail('assistant_archive_deleted');
      if (state.generation !== epoch) fail('assistant_archive_stale');
      return fn(state, states, records, memory);
    });
  }

  async function append(items, opts = {}) {
    if (!Array.isArray(items) || items.length > MAX_BATCH) fail('assistant_archive_invalid_batch');
    const input = items.map(pack);
    const ids = new Set(input.map((r) => r.id));
    if (ids.size !== input.length) fail('assistant_archive_duplicate_id');
    // Refs can point to earlier rows in this batch, disallowing circular or forward refs.
    return run(true, async (state, states, records) => {
      const result = [];
      for (const [i, row] of input.entries()) {
        const old = await request(records.get([id, row.id]));
        if (items[i].expectedVersion != null && items[i].expectedVersion !== (old?.version ?? 0)) fail('assistant_archive_conflict');
        if (old && old.kind === row.kind && JSON.stringify(old.data) === JSON.stringify(row.data) && JSON.stringify(old.refs) === JSON.stringify(row.refs)) {
          result.push(publicRecord(old));
          continue;
        }
        if (old && (!opts.replace || old.kind !== row.kind || row.kind === 'evidence' || old.imported && row.kind === 'compression')) fail('assistant_archive_conflict');
        if (row.kind === 'compression' && row.data.contextRevision !== state.contextRevision) fail('assistant_archive_stale_context');
        if (row.kind === 'evidence' && row.refs.length !== 1) fail('assistant_archive_invalid_ref');
        for (const ref of row.refs) {
          const source = await request(records.get([id, ref]));
          if (!source || (old && source.seq >= old.seq)) fail('assistant_archive_invalid_ref');
          if (row.kind === 'evidence' && (source.imported || !['message', 'tool'].includes(source.kind))) fail('assistant_archive_invalid_ref');
        }
        state.bytes += row.bytes - (old?.bytes || 0);
        if (state.bytes > MAX_CARD_BYTES) fail('assistant_archive_capacity');
        const next = { ...row, at: old?.at ?? row.at, cardId: id, seq: old?.seq ?? ++state.seq, version: (old?.version || 0) + 1 };
        await request(records.put(next));
        result.push(publicRecord(next));
      }
      if (input.length || opts.ragInjectedIds != null) {
        if (opts.ragInjectedIds != null) state.ragInjectedIds = [...new Set([...state.ragInjectedIds, ...cleanRag(opts.ragInjectedIds)])].slice(-500);
        state.updatedAt = Date.now();
        await request(states.put(state));
      }
      return result;
    });
  }

  function scan(query, options = {}) {
    const term = normalizeText(query);
    const { before, kinds } = options;
    if (before != null && (!Number.isSafeInteger(before) || before < 1)) fail('assistant_archive_invalid_cursor');
    const limit = Math.min(200, Math.max(1, Math.trunc(Number(options.limit) || 50)));
    const selected = kinds == null ? null : new Set(kinds);
    return run(false, async (state, _states, records) => {
      const rows = [];
      await walk(records.index('order').openCursor(rangeFor(id, 0, before ?? state.seq, before != null), 'prev'), (cursor) => {
        const row = cursor.value;
        if (options.forContext && options.excludedIds?.has(row.id)) return;
        if (options.forContext && row.kind === 'compression' && (row.data.contextRevision !== state.contextRevision || row.refs.some((ref) => options.excludedIds?.has(ref)))) return;
        if (selected && !selected.has(row.kind)) return;
        if (options.workOnly && !row.data.workPlan) return;
        if (options.workId && row.data.workId !== options.workId) return;
        if (term && !normalizeText([row.data.content, row.data.displayContent, row.data.modelContent, row.data.modelDetail, row.data.summary, row.data.text, row.data.toolName, row.id].filter((v) => typeof v === 'string').join('\n')).includes(term)) return;
        rows.push(publicRecord(row));
        if (rows.length > limit) return false;
      });
      const hasMore = rows.length > limit;
      if (hasMore) rows.pop();
      return { records: rows, nextBefore: hasMore ? rows.at(-1).seq : null, contextRevision: state.contextRevision, contextFloor: state.contextFloor, ragInjectedIds: state.ragInjectedIds, updatedAt: state.updatedAt };
    });
  }

  async function clear() {
    const previous = clearing;
    const action = previous.catch(() => {}).then(() => run(true, async (state, states, records, memory) => {
      await purgeCardRows(id, records, memory);
      const next = { ...defaultState(id), initialized: true, generation: state.generation + 1, contextRevision: state.contextRevision + 1, updatedAt: Date.now() };
      await request(states.put(next));
      return next.generation;
    })).then((epoch) => { generation = epoch; });
    clearing = action;
    return action;
  }

  return Object.freeze({
    cardId: id,
    append,
    recent: (options) => scan('', options),
    search: (query, options) => scan(query, options),
    locate: (recordId) => run(false, async (_state, _states, records) => {
      const row = await request(records.get([id, checkedId(recordId)]));
      return row ? publicRecord(row) : null;
    }),
    readContext: (excludedIds = []) => scan('', { limit: 200, kinds: ['message', 'tool', 'compression'], forContext: true, excludedIds: new Set(excludedIds) }).then((page) => ({ ...page, messages: page.records.reverse().map((record) => ({ ...record.data, seq: record.seq })) })),
    getState: () => run(false, (state) => state),
    clear,
    // Internal memory boundary: callers supply only a synchronous transform of trusted local data.
    memoryTransaction: ({ evidenceIds = [], write = false } = {}, transform) => run(write, async (state, states, records, memory) => {
      if (!Array.isArray(evidenceIds) || evidenceIds.length > MAX_BATCH || evidenceIds.some((v) => !isId(v))) fail('assistant_archive_invalid_ref');
      const entries = await request(memory.index('card').getAll(id));
      const evidence = [];
      for (const evidenceId of new Set(evidenceIds)) {
        const row = await request(records.get([id, evidenceId]));
        if (!row || row.kind !== 'evidence' || row.imported) continue;
        const source = await request(records.get([id, row.refs[0]]));
        if (source && !source.imported) evidence.push({ record: publicRecord(row), source: publicRecord(source) });
      }
      const result = transform({ entries, evidence, contextRevision: state.contextRevision });
      if (write) {
        for (const entry of result.put || []) await request(memory.put({ ...entry, cardId: id }));
        if (result.invalidateContext) {
          state.contextRevision++;
          state.ragInjectedIds = [];
          await request(states.put(state));
        }
      }
      return result.value;
    }),
  });
}

async function purgeCardRows(id, records, memory) {
  await walk(records.index('order').openCursor(rangeFor(id)), (cursor) => { cursor.delete(); });
  await walk(memory.index('card').openCursor(id), (cursor) => { cursor.delete(); });
}

export async function deleteAssistantArchive(cardId, options = {}) {
  const pending = await prepareAssistantArchiveDelete(cardId, options);
  await pending.commit();
}

export async function prepareAssistantArchiveDelete(cardId, options = {}) {
  const id = cardKey(cardId);
  const db = await cardDb(options);
  let before;
  let token;
  await transact(db, true, async (states) => {
    before = await request(states.get(id)) || defaultState(id);
    if (before.deleted || before.deleting) fail('assistant_archive_deleted');
    token = before.generation + 1;
    await request(states.put({ ...before, generation: token, deleting: true }));
  });
  let settled = false;
  return Object.freeze({
    rollback: async () => {
      if (settled) return false;
      await transact(db, true, async (states) => {
        const current = await request(states.get(id));
        if (!current || current.generation !== token || !current.deleting) return;
        await request(states.put({ ...before, generation: token + 1 }));
      });
      settled = true;
      return true;
    },
    commit: async () => {
      if (settled) return false;
      try {
        await transact(db, true, async (states, records, memory) => {
          const current = await request(states.get(id));
          if (!current || current.generation !== token || !current.deleting) fail('assistant_archive_stale');
          await purgeCardRows(id, records, memory);
          await request(states.put({ ...defaultState(id), generation: token + 1, deleted: true, initialized: true }));
        });
      } catch (e) {
        await transact(db, true, async (states) => {
          const current = await request(states.get(id));
          if (current && current.generation === token && current.deleting) await request(states.put({ ...before, generation: token + 1 }));
        }).catch(() => {});
        settled = true;
        throw e;
      }
      const storage = storageFrom(options);
      try {
        storage?.removeItem(assistantSessionKeyFor(id));
        storage?.removeItem(assistantSnapshotKeyFor(id));
      } catch (e) { throw new AssistantArchiveError('assistant_archive_legacy_cleanup', e); }
      settled = true;
      return true;
    },
  });
}

const SAFE_MESSAGE_ROLES = new Set(['user', 'assistant']);

export function projectAssistantBundle(records, tombstonedSourceIds = []) {
  const forgotten = new Set(tombstonedSourceIds);
  const safe = [];
  for (const record of records || []) {
    const data = record?.data;
    if (!data || forgotten.has(record.id)) continue;
    if (record.kind === 'compression') {
      const refs = Array.isArray(record.refs) ? record.refs : data.sourceIds;
      if (!Array.isArray(refs) || refs.some((id) => forgotten.has(id))) continue;
      const modelContent = typeof data.modelContent === 'string' ? data.modelContent : '';
      if (!modelContent.trim()) continue;
      safe.push({ role: 'compaction', compaction: true, content: '上下文已压缩', modelContent });
      continue;
    }
    if (record.kind !== 'message' || !SAFE_MESSAGE_ROLES.has(data.role) || typeof data.content !== 'string') continue;
    safe.push({ role: data.role, content: data.content });
  }
  return safe;
}

export async function readAssistantBundle(cardId, options = {}) {
  const archive = await openAssistantArchive(cardId, options);
  const tombstones = await archive.memoryTransaction({}, ({ entries }) => ({
    value: entries.filter((entry) => entry.forgotten || entry.corrected).map((entry) => entry.sourceId),
  }));
  const { records, updatedAt } = await archive.recent({ limit: MAX_SESSION_MESSAGES, kinds: ['message', 'compression'], forContext: true });
  const messages = projectAssistantBundle(records.reverse(), tombstones);
  if (!messages.length && !updatedAt) return null;
  return { messages, ragInjectedIds: [], updatedAt };
}

export async function hydrateAssistantBundle(cardId, bundle, options = {}) {
  if (!parseBundle(bundle)) return false;
  try {
    await openAssistantArchive(cardId, { ...options, bundle, seedIfEmpty: true });
    return true;
  } catch (e) {
    if (e?.code === 'assistant_archive_deleted') return false;
    throw e;
  }
}
