/**
 * 卡草稿唯一权威：IndexedDB `cardDraftsV1` + 内存缓存
 */
import { idbGetJson, idbSetJson, openIdbDatabase, IDB_STORE_JSON } from './idbStore.mjs';

export var IDB_DRAFTS_KEY = 'cardDraftsV1';

var cache = null;
var hydrated = false;
var writeQueue = Promise.resolve();
var lastPersistError = null;
var dirtyCards = new Map();
var persistedCache = {};

function emptyMap() {
  return {};
}

function asMap(drafts) {
  return drafts && typeof drafts === 'object' && !Array.isArray(drafts) ? drafts : emptyMap();
}

function snapshotMap(drafts) {
  var map = asMap(drafts);
  try {
    return JSON.parse(JSON.stringify(map));
  } catch (e) {
    return asMap(map);
  }
}

function hasIdb() {
  return typeof indexedDB !== 'undefined';
}

/** 同步读取内存缓存；未 hydrate 时返回空对象（不落盘） */
export function getDraftsMapSync() {
  if (cache && typeof cache === 'object' && !Array.isArray(cache)) return cache;
  cache = emptyMap();
  return cache;
}

export function isDraftsStoreHydrated() {
  return !!hydrated;
}

/**
 * 启动时调用一次：只从 IDB 加载（无 IDB 环境＝内存空表，供 Node 测试）
 * @returns {Promise<object>}
 */
export async function hydrateDraftsStore() {
  if (hydrated) return getDraftsMapSync();

  var pending = asMap(cache);

  if (!hasIdb()) {
    cache = pending;
    hydrated = true;
    return cache;
  }

  var fromIdb = null;
  try {
    fromIdb = await idbGetJson(IDB_DRAFTS_KEY);
  } catch (e) {
    lastPersistError = e;
    fromIdb = null;
  }

  if (fromIdb && typeof fromIdb === 'object' && !Array.isArray(fromIdb)) {
    cache = fromIdb;
    persistedCache = snapshotMap(fromIdb);
    dirtyCards.clear();
  } else if (Object.keys(pending).length) {
    // hydrate 前仅写了内存、IDB 尚无记录：落盘 pending
    cache = pending;
    try {
      await idbSetJson(IDB_DRAFTS_KEY, snapshotMap(cache));
      persistedCache = snapshotMap(cache);
      dirtyCards.clear();
    } catch (e) {
      lastPersistError = e;
    }
  } else {
    cache = emptyMap();
  }
  hydrated = true;
  return cache;
}

/**
 * 写内存；hydrate 后异步落盘 IDB。无 IDB 时仅内存（测试）。
 * hydrate 前写内存但不写 IDB，避免空表冲掉库内数据。
 * @returns {{ ok: boolean, deferred?: boolean, error?: Error }}
 */
export function writeDraftsMapSync(drafts) {
  var snap = snapshotMap(drafts);
  var changed = new Set(Object.keys(snap).concat(Object.keys(persistedCache || {})));
  for (var cardId of changed) {
    var before = persistedCache && persistedCache[cardId];
    var after = snap[cardId];
    if (JSON.stringify(before) !== JSON.stringify(after)) dirtyCards.set(cardId, after === undefined ? null : snapshotMap({ value: after }).value);
  }
  cache = snap;
  lastPersistError = null;

  if (!hasIdb()) {
    hydrated = true;
    return { ok: true };
  }

  if (!hydrated) {
    return { ok: true, deferred: true };
  }

  var prior = writeQueue;
  var write = prior.then(async function() {
    var local = snapshotMap(cache);
    var db = await openIdbDatabase();
    return new Promise(function(resolve, reject) {
      var tx = db.transaction(IDB_STORE_JSON, 'readwrite');
      var store = tx.objectStore(IDB_STORE_JSON);
      var request = store.get(IDB_DRAFTS_KEY);
      var latestWritten = null;
      request.onsuccess = function() {
        var latest = snapshotMap(asMap(request.result && request.result.data));
        for (var [cardId, value] of dirtyCards) {
          if (value === null) delete latest[cardId];
          else latest[cardId] = value;
        }
        latestWritten = snapshotMap(latest);
        store.put({ key: IDB_DRAFTS_KEY, data: latestWritten, updatedAt: Date.now() });
      };
      request.onerror = function() { reject(request.error || new Error('draft_read_failed')); };
      tx.oncomplete = function() {
        if (latestWritten) persistedCache = latestWritten;
        for (var [cardId, value] of dirtyCards) {
          var localValue = local[cardId];
          if (JSON.stringify(localValue) === JSON.stringify(value)) dirtyCards.delete(cardId);
        }
        resolve(true);
      };
      tx.onerror = function() { reject(tx.error || new Error('draft_tx_failed')); };
      tx.onabort = function() { reject(tx.error || new Error('draft_tx_aborted')); };
    });
  }).catch(function(err) {
    lastPersistError = err;
  });
  writeQueue = write.catch(function(err) { lastPersistError = err; });
  return { ok: true };
}

/** 等待进行中的落盘（pagehide / flush） */
export function flushDraftsPersist() {
  return writeQueue.then(function() {
    if (lastPersistError) {
      var err = lastPersistError;
      lastPersistError = null;
      return Promise.reject(err);
    }
    return true;
  });
}

export function getDraftsPersistError() {
  return lastPersistError;
}

/** Guarded draft + receipt write in one IDB transaction. */
export function transactDraftMapAndReceipt(cardId, receiptKey, mutate) {
  var id = String(cardId || '');
  if (!id || typeof mutate !== 'function') return Promise.resolve({ ok: false, status: 'invalid' });
  var prior = writeQueue;
  var operation = prior.then(async function() {
    if (!hasIdb()) {
      var drafts = snapshotMap(getDraftsMapSync());
      var result = mutate(drafts, null);
      if (!result || result.ok === false) return result || { ok: false, status: 'rejected' };
      cache = drafts;
      return result;
    }
    var db = await openIdbDatabase();
    return new Promise(function(resolve, reject) {
      var tx = db.transaction(IDB_STORE_JSON, 'readwrite');
      var store = tx.objectStore(IDB_STORE_JSON);
      var draftReq = store.get(IDB_DRAFTS_KEY);
      var receiptReq = receiptKey ? store.get(receiptKey) : null;
      var drafts;
      var receipt = null;
      var outcome = null;
      var transactionDraft = null;
      var draftReady = false;
      var receiptReady = !receiptReq;
      function maybeRun() {
        if (!draftReady || !receiptReady || outcome) return;
        try {
          drafts = asMap(draftReq.result && draftReq.result.data);
          receipt = receiptReq && receiptReq.result ? receiptReq.result.data : null;
          outcome = mutate(drafts, receipt);
          if (!outcome || outcome.ok === false) { tx.abort(); return; }
          transactionDraft = snapshotMap(drafts);
          store.put({ key: IDB_DRAFTS_KEY, data: transactionDraft, updatedAt: Date.now() });
          if (receiptKey && outcome.receipt) store.put({ key: receiptKey, data: outcome.receipt, updatedAt: Date.now() });
        } catch (err) {
          outcome = { ok: false, status: 'error', error: err.message };
          tx.abort();
        }
      }
      draftReq.onsuccess = function() { draftReady = true; maybeRun(); };
      draftReq.onerror = function() { reject(draftReq.error || new Error('draft_read_failed')); };
      if (receiptReq) {
        receiptReq.onsuccess = function() { receiptReady = true; maybeRun(); };
        receiptReq.onerror = function() { reject(receiptReq.error || new Error('receipt_read_failed')); };
      }
      tx.oncomplete = function() {
        var latestCache = snapshotMap(cache);
        var transactionCard = transactionDraft && transactionDraft[id];
        if (transactionCard) {
          latestCache[id] = transactionCard;
          dirtyCards.set(id, snapshotMap({ value: transactionCard }).value);
        }
        cache = latestCache;
        var persistedNow = snapshotMap(persistedCache);
        persistedNow[id] = transactionCard;
        persistedCache = persistedNow;
        resolve(Object.assign({ ok: true }, outcome || {}));
      };
      tx.onerror = function() { reject(tx.error || new Error('draft_tx_failed')); };
      tx.onabort = function() {
        if (outcome && outcome.ok === false) resolve(outcome);
        else reject(tx.error || new Error('draft_tx_aborted'));
      };
    });
  });
  writeQueue = operation.catch(function(err) { lastPersistError = err; });
  return operation;
}

export function getAssistantCardChangeReceipt(cardId, patchId) {
  var key = 'assistantCardChangeReceipt:' + String(cardId || '') + ':' + String(patchId || '');
  if (!cardId || !patchId) return Promise.resolve(null);
  if (!hasIdb()) return Promise.resolve(null);
  return idbGetJson(key);
}

/** 测试用：重置内存态 */
export function resetDraftsStoreForTests() {
  cache = null;
  persistedCache = {};
  hydrated = false;
  dirtyCards = new Map();
  writeQueue = Promise.resolve();
  lastPersistError = null;
}
