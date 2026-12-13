import { stampDraftUpdatedAt } from '../card-builder/state.mjs';
import { attachContentRevToDraft } from '../sync/contentRev.mjs';
import { normalizeCharacterFieldKey } from './characterFields.mjs';
import { normalizeWBEntry } from '../card-builder/state.mjs';
import { fromAiJsonEntry } from '../worldbook/worldbookEntryBridge.mjs';
import { setCardKeys, setWorldbookEntries, setGreetingFields } from '../store/cardActions.mjs';
import { applyGreetingInitChange } from '../mvu/greetingInit.mjs';
import { getDraftsMapSync, transactDraftMapAndReceipt, getAssistantCardChangeReceipt as readChangeReceipt } from '../draftsStore.mjs';

var MAX_PATCH_BYTES = 64 * 1024;
var receiptMemory = new Map();

function clone(value) { return value == null ? value : JSON.parse(JSON.stringify(value)); }
function stable(value) {
  if (Array.isArray(value)) return '[' + value.map(stable).join(',') + ']';
  if (value && typeof value === 'object') return '{' + Object.keys(value).sort().map(function(k) { return JSON.stringify(k) + ':' + stable(value[k]); }).join(',') + '}';
  return JSON.stringify(value);
}
function fingerprint(value) { return stable(value); }
function receiptKey(cardId, patchId) { return 'assistantCardChangeReceipt:' + cardId + ':' + patchId; }
function fieldTarget(field, index) { return field === 'altGreetings' ? 'altGreetings[' + index + ']' : field; }
function normalizeField(name) { return normalizeCharacterFieldKey(name) || name; }

function readTarget(draft, change) {
  if (change.kind === 'worldbook') {
    var list = Array.isArray(draft.worldbookEntries) ? draft.worldbookEntries : [];
    var hits = list.filter(function(e) { return e && String(e.id || '') === change.entryId; });
    if (hits.length > 1) return { ambiguous: true };
    return { value: hits.length ? clone(hits[0]) : null, exists: !!hits.length };
  }
  if (change.kind === 'greeting') {
    if (change.slot === 'main') return { value: String(draft.firstMes || ''), exists: true, overrides: clone(draft.greetingInitMain || {}) };
    var alts = Array.isArray(draft.altGreetings) ? draft.altGreetings : [];
    var overs = Array.isArray(draft.greetingInitAlts) ? draft.greetingInitAlts : [];
    return { value: alts[change.index], exists: change.index < alts.length, overrides: clone(overs[change.index] || {}), sequence: clone(alts), fullSequence: { greetings: clone(alts), overrides: clone(overs) } };
  }
  if (change.kind === 'greetingInit') {
    var initList = Array.isArray(draft.greetingInitAlts) ? draft.greetingInitAlts : [];
    return { value: change.slot === 'main' ? clone(draft.greetingInitMain || {}) : clone(initList[change.index] || {}), exists: true, fullSequence: change.slot === 'alternate' ? { greetings: clone(draft.altGreetings || []), overrides: clone(initList) } : null };
  }
  return { value: clone(draft[change.field]), exists: Object.prototype.hasOwnProperty.call(draft, change.field) };
}

function writeTarget(draft, change, value, overrides, mode) {
  if (change.kind === 'worldbook') {
    var list = Array.isArray(draft.worldbookEntries) ? draft.worldbookEntries.slice() : [];
    var index = list.findIndex(function(e) { return e && String(e.id || '') === change.entryId; });
    if (value == null) { if (index >= 0) list.splice(index, 1); }
    else if (index >= 0) list[index] = clone(value);
    else list.push(clone(value));
    draft.worldbookEntries = list;
    return;
  }
  if (change.kind === 'greetingInit') {
    if (change.slot === 'main') draft.greetingInitMain = clone(value || {});
    else {
      var initList = Array.isArray(draft.greetingInitAlts) ? draft.greetingInitAlts.slice() : [];
      initList[change.index] = clone(value || {});
      draft.greetingInitAlts = initList;
    }
    return;
  }
  if (change.kind === 'greeting') {
    if (change.slot === 'main') {
      draft.firstMes = String(value || '');
      draft.greetingInitMain = clone(overrides || {});
      return;
    }
    var alts = Array.isArray(draft.altGreetings) ? draft.altGreetings.slice() : [];
    var overs = Array.isArray(draft.greetingInitAlts) ? draft.greetingInitAlts.slice() : [];
    if (change.create && mode === 'undo') {
      if (change.index < alts.length) alts.splice(change.index, 1);
      if (change.index < overs.length) overs.splice(change.index, 1);
    } else {
      while (alts.length <= change.index) { alts.push(''); overs.push({}); }
      alts[change.index] = String(value || '');
      overs[change.index] = clone(overrides || {});
    }
    draft.altGreetings = alts;
    draft.greetingInitAlts = overs;
    return;
  }
  draft[change.field] = clone(value);
}

function makeStage(cardId, name, args, changes) {
  var id = String(args.patchId || ('ac_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 10)));
  var refs = changes.map(function(item) { return item.targetRef || (item.kind === 'worldbook' ? { kind: 'worldbook', id: item.entryId } : item.kind === 'greeting' || item.kind === 'greetingInit' ? { kind: 'greeting', slot: item.slot, index: item.index } : { kind: 'character', field: item.field }); });
  var targets = changes.map(function(item) { return item.target || (item.kind === 'worldbook' ? 'worldbookEntries[' + item.entryId + ']' : item.kind === 'greeting' ? (item.slot === 'main' ? 'firstMes' : fieldTarget('altGreetings', item.index)) : item.kind === 'greetingInit' ? (item.slot === 'main' ? 'greetingInitMain' : 'greetingInitAlts[' + item.index + ']') : item.field); });
  var staged = { id: id, patchId: id, cardId: cardId, name: name, label: name, target: targets.join(', '), targetRef: refs.length === 1 ? refs[0] : refs, changes: changes, status: 'staged', createdAt: Date.now() };
  if (JSON.stringify(staged).length > MAX_PATCH_BYTES) throw new Error('预览补丁超过 64 KiB');
  return staged;
}

export async function stageAssistantCardChange(options) {
  var opts = options || {};
  var cardId = String(opts.cardId || '');
  var name = String(opts.name || '');
  var args = opts.args || {};
  var state = opts.state || {};
  if (!cardId || String(state.draftId || cardId) !== cardId) throw new Error('当前卡已切换');
  var signal = opts.signal;
  if (signal && signal.aborted) throw new DOMException('已取消', 'AbortError');

  if (name === 'update_character_fields') {
    var normalizedMeta = {};
    Object.keys(args.fields || {}).forEach(function(key) {
      var canonical = normalizeField(key);
      if (['charName', 'wbName', 'charTags'].includes(canonical)) normalizedMeta[canonical] = canonical === 'charTags' ? clone(args.fields[key]) : String(args.fields[key] == null ? '' : args.fields[key]);
      else if (canonical === 'tags') normalizedMeta.charTags = Array.isArray(args.fields[key]) ? args.fields[key].slice() : String(args.fields[key] || '').split(/[,，、]/).map(function(s) { return s.trim(); }).filter(Boolean);
    });
    var metaChanges = Object.keys(normalizedMeta).map(function(key) { return { kind: 'field', field: key, target: key, before: clone(state[key]), after: clone(normalizedMeta[key]), targetRef: { kind: 'character', field: key } }; });
    if (metaChanges.length) return makeStage(cardId, name, args, metaChanges);
  }
  if (Array.isArray(args.changes)) {
    if (!args.changes.length || args.changes.length > 8) throw new Error('一次最多预览 8 项改动');
    var greetingWrites = new Set();
    var batch = args.changes.map(function(spec) {
      var batchName = String(spec.tool || spec.name || '');
      if (['rewrite_greeting', 'expand_greeting', 'update_alternate_greeting', 'set_greeting_init'].includes(batchName)) {
        var ref = spec.target || (spec.alternate != null ? { alternate: spec.alternate } : spec.index != null ? { alternate: spec.index } : 'main');
        var slotKey = ref === 'main' ? 'main' : 'alternate:' + Number(ref && typeof ref === 'object' ? ref.alternate : ref);
        if (greetingWrites.has(slotKey)) throw new Error('同一批次不能重复修改同一条开场白');
        greetingWrites.add(slotKey);
      }
      var batchField = normalizeField(spec.field || spec.key || '');
      if (!['charDesc', 'creatorNotes', 'firstMes'].includes(batchField) || spec.content == null && spec.value == null) throw new Error('批量短改只接受描述、作者注释或主开场白');
      return { kind: 'field', field: batchField, target: batchField, before: String(state[batchField] || ''), after: String(spec.content != null ? spec.content : spec.value), targetRef: { kind: 'character', field: batchField } };
    });
    return makeStage(cardId, name, args, batch);
  }

  var field = normalizeField(args.field || args.key || name);
  var target; var before; var after; var change;
  if (name === 'expand_character_field') {
    field = field === 'creatorNotes' ? 'creatorNotes' : 'charDesc';
    before = String(state[field] || '');
    var generated = opts.generate ? await opts.generate({ args: clone(args), state: clone(state), signal: signal, assistantContext: opts.assistantContext || '' }) : null;
    after = String((generated && generated.text) || '');
    if (!after) throw new Error('生成结果为空');
    change = { kind: 'field', field: field, before: before, after: after }; target = field;
  } else if (name === 'replace_character_section' && args.content != null) {
    field = normalizeField(args.field);
    if (!['charDesc', 'creatorNotes', 'firstMes'].includes(field)) return null;
    before = String(state[field] || ''); after = String(args.content);
    change = { kind: 'field', field: field, before: before, after: after }; target = field;
  } else if (name === 'rewrite_greeting' || name === 'expand_greeting' || name === 'update_alternate_greeting') {
    var targetArg = args.target;
    var isAlt = targetArg && typeof targetArg === 'object' && targetArg.alternate != null;
    var slot = targetArg === 'main' || !isAlt && args.alternate == null && args.index == null ? 'main' : 'alternate';
    var index = slot === 'alternate' ? Number(isAlt ? targetArg.alternate : (args.alternate != null ? args.alternate : args.index)) : -1;
    if (slot === 'alternate' && (!Number.isInteger(index) || index < 0 || index > (state.altGreetings || []).length || index === (state.altGreetings || []).length && name === 'update_alternate_greeting')) throw new Error('备选开场白序号越界');
    before = slot === 'main' ? String(state.firstMes || '') : (state.altGreetings || [])[index];
    var beforeOverrides = slot === 'main' ? clone(state.greetingInitMain || {}) : clone((state.greetingInitAlts || [])[index] || {});
    var beforeSequence = slot === 'alternate' ? { greetings: clone(state.altGreetings || []), overrides: clone(state.greetingInitAlts || []) } : null;
    var generatedGreeting = name === 'update_alternate_greeting' ? null : (opts.generate ? await opts.generate({ args: clone(args), state: clone(state), signal: signal, assistantContext: opts.assistantContext || '' }) : null);
    after = String((generatedGreeting && generatedGreeting.text) || args.content || args.text || args.value || '');
    if (!after) throw new Error('生成结果为空');
    var afterOverrides = name === 'rewrite_greeting' ? {} : beforeOverrides;
    var createsAlt = slot === 'alternate' && index === (state.altGreetings || []).length;
    var afterSequence = beforeSequence ? { greetings: beforeSequence.greetings.slice(), overrides: beforeSequence.overrides.slice() } : null;
    if (afterSequence) {
      if (createsAlt) { afterSequence.greetings.push(after); while (afterSequence.overrides.length < afterSequence.greetings.length) afterSequence.overrides.push({}); afterSequence.overrides[index] = clone(afterOverrides); }
      else { afterSequence.greetings[index] = after; while (afterSequence.overrides.length <= index) afterSequence.overrides.push({}); afterSequence.overrides[index] = clone(afterOverrides); }
    }
    change = { kind: 'greeting', slot: slot, index: index, before: before, after: after, beforeOverrides: beforeOverrides, afterOverrides: afterOverrides, create: createsAlt, beforeSequence: beforeSequence, afterSequence: afterSequence, targetRef: { kind: 'greeting', slot: slot, index: index } };
    target = slot === 'main' ? 'firstMes' : fieldTarget('altGreetings', index);
  } else if (name === 'update_worldbook_entry' || name === 'delete_worldbook_entry') {
    if (name === 'delete_worldbook_entry' && (args.all === true || args.indices === 'all' || args.indices === '*')) throw new Error('助手差异预览不允许清空全部世界书');
    var entries = state.worldbookEntries || [];
    var indexes = [];
    if (Array.isArray(args.indices)) indexes = args.indices.slice();
    else if (args.index != null) indexes = [args.index];
    else {
      var ref = args.target;
      var targetId = String(args.entryId || args.id || (ref && typeof ref === 'object' && (ref.id || ref.entryId)) || (typeof ref === 'string' ? ref : ''));
      var targetTitle = ref && typeof ref === 'object' ? String(ref.comment || ref.title || '') : String(args.comment || '');
      if (targetId) indexes = entries.map(function(e, i) { return e && String(e.id || '') === targetId ? i : -1; }).filter(function(i) { return i >= 0; });
      else if (targetTitle) indexes = entries.map(function(e, i) { return e && String(e.displayName || e.comment || '') === targetTitle ? i : -1; }).filter(function(i) { return i >= 0; });
    }
    indexes = indexes.filter(function(i, pos, all) { return Number.isInteger(i) && i >= 0 && i < entries.length && all.indexOf(i) === pos; });
    if (!indexes.length || indexes.length > 8) throw new Error('世界书变更需指定 1–8 个有效目标');
    var wbChanges = indexes.map(function(i) {
      var old = entries[i];
      if (!old || !old.id || entries.filter(function(e) { return e && String(e.id || '') === String(old.id); }).length !== 1) throw new Error('世界书目标 ID 不唯一');
      if (name === 'delete_worldbook_entry') return { kind: 'worldbook', entryId: String(old.id), before: clone(old), after: null, operation: 'delete', target: 'worldbookEntries[' + old.id + ']', targetRef: { kind: 'worldbook', id: String(old.id) } };
      var patch = {}; var source = args.patch || {};
      ['comment', 'type', 'keys', 'strategy', 'position', 'depth', 'role', 'order', 'prob', 'enabled', 'content'].forEach(function(k) { if (Object.prototype.hasOwnProperty.call(source, k)) patch[k] = source[k]; });
      var next = normalizeWBEntry(fromAiJsonEntry(patch, old));
      return { kind: 'worldbook', entryId: String(old.id), before: clone(old), after: clone(next), operation: 'update', target: 'worldbookEntries[' + old.id + ']', targetRef: { kind: 'worldbook', id: String(old.id) } };
    });
    return makeStage(cardId, name, args, wbChanges);
  } else if (name === 'set_greeting_init') {
    var initTarget = args.target;
    var main = initTarget === 'main';
    var alt = main ? -1 : Number(initTarget && typeof initTarget === 'object' ? initTarget.alternate : (initTarget != null ? initTarget : args.index));
    if (!main && (!Number.isInteger(alt) || alt < 0 || alt >= (state.altGreetings || []).length)) throw new Error('备选开场白目标越界');
    var initSequence = main ? null : { greetings: clone(state.altGreetings || []), overrides: clone(state.greetingInitAlts || []) };
    var oldInit = main ? clone(state.greetingInitMain || {}) : clone((state.greetingInitAlts || [])[alt] || {});
    var nextInit = args.clear === true ? {} : clone(oldInit);
    Object.keys(args.overrides || {}).forEach(function(path) { if (args.overrides[path] === null) delete nextInit[path]; else nextInit[path] = clone(args.overrides[path]); });
    var afterInitSequence = initSequence ? { greetings: clone(initSequence.greetings), overrides: clone(initSequence.overrides) } : null;
    if (afterInitSequence) { while (afterInitSequence.overrides.length <= alt) afterInitSequence.overrides.push({}); afterInitSequence.overrides[alt] = clone(nextInit); }
    change = { kind: 'greetingInit', slot: main ? 'main' : 'alternate', index: alt, before: oldInit, after: nextInit, beforeSequence: initSequence, afterSequence: afterInitSequence, target: main ? 'greetingInitMain' : 'greetingInitAlts[' + alt + ']', targetRef: { kind: 'greeting', slot: main ? 'main' : 'alternate', index: alt } };
    return makeStage(cardId, name, args, [change]);
  } else if (['charDesc', 'creatorNotes', 'firstMes'].includes(field) && (args.value != null || args.text != null || args.content != null)) {
    before = String(state[field] || ''); after = String(args.value != null ? args.value : (args.text != null ? args.text : args.content));
    change = { kind: 'field', field: field, before: before, after: after }; target = field;
  } else if (name === 'create_worldbook_entry' || name === 'generate_worldbook_entry' || name === 'expand_worldbook_entry' || name === 'rewrite_worldbook_entry') {
    var wbBefore = state.worldbookEntries || [];
    var entryId = String(args.entryId || args.id || (args.target && (args.target.id || args.target.entryId)) || '');
    var result = name === 'create_worldbook_entry' && args.entry ? { entry: normalizeWBEntry(args.entry), entries: [normalizeWBEntry(args.entry)] }
      : (opts.previewWorldbook ? await opts.previewWorldbook({ name: name, args: clone(args), state: clone(state), signal: signal, assistantContext: opts.assistantContext || '' }) : null);
    var previews = result && (Array.isArray(result.entries) ? result.entries : (result.entry ? [result.entry] : []));
    if (!previews.length || previews.length > 4 || result.needsReview) throw new Error(result && result.needsReview ? '生成结果需要复核' : '世界书预览须返回 1–4 条');
    var ids = new Set();
    var wbChangesGenerated = previews.map(function(raw, i) {
      var entry = normalizeWBEntry(raw);
      if (entryId && i > 0) throw new Error('指定 entryId 时只允许预览一条');
      var id = entryId || String(entry.id || '');
      var hits = id ? wbBefore.filter(function(e) { return e && String(e.id || '') === id; }) : [];
      if (hits.length > 1) throw new Error('世界书目标 ID 不唯一');
      var old = hits[0] || null;
      if (!old && (name === 'rewrite_worldbook_entry' || name === 'expand_worldbook_entry' && entryId)) throw new Error('重写/扩写必须指定唯一世界书 entryId');
      if (!old && (!entry.id || ids.has(String(entry.id)) || wbBefore.some(function(e) { return e && String(e.id || '') === String(entry.id); }))) throw new Error('新世界书条目缺少唯一 ID');
      var next = old ? normalizeWBEntry(Object.assign({}, old, entry, { id: old.id })) : entry;
      ids.add(String(next.id));
      return { kind: 'worldbook', entryId: String(next.id), before: old ? clone(old) : null, after: clone(next), operation: old ? 'update' : 'create', target: 'worldbookEntries[' + next.id + ']', targetRef: { kind: 'worldbook', id: String(next.id) } };
    });
    if (entryId && wbChangesGenerated.length !== 1) throw new Error('指定 entryId 时只允许预览一条');
    return makeStage(cardId, name, args, wbChangesGenerated);
  } else return null;
  var ref = change.kind === 'worldbook' ? { kind: 'worldbook', id: change.entryId } : change.kind === 'greeting' ? { kind: 'greeting', slot: change.slot, index: change.index } : { kind: 'character', field: change.field };
  change.target = target; change.targetRef = ref;
  return makeStage(cardId, name, args, [change]);
}

function checkExpected(draft, state, item, expected, currentDraft, mode) {
  var disk = readTarget(draft, item); var live = readTarget(state || {}, item); var cached = currentDraft ? readTarget(currentDraft, item) : live;
  if (disk.ambiguous || fingerprint(disk.value) !== fingerprint(expected) || fingerprint(live.value) !== fingerprint(expected) || fingerprint(cached.value) !== fingerprint(expected)) return false;
  if (item.kind === 'greetingInit' && (fingerprint(disk.value) !== fingerprint(expected) || fingerprint(live.value) !== fingerprint(expected) || fingerprint(cached.value) !== fingerprint(expected))) return false;
  if (item.kind === 'greetingInit' && item.slot === 'alternate') {
    var expectedSequence = mode === 'apply' ? item.beforeSequence : item.afterSequence;
    if (fingerprint(disk.fullSequence) !== fingerprint(expectedSequence) || fingerprint(live.fullSequence) !== fingerprint(expectedSequence) || fingerprint(cached.fullSequence) !== fingerprint(expectedSequence)) return false;
  }
  if (item.kind === 'greeting') {
    var expectedOverrides = mode === 'apply' ? item.beforeOverrides : (item.create ? {} : item.afterOverrides);
    if (fingerprint(disk.overrides) !== fingerprint(expectedOverrides) || fingerprint(live.overrides) !== fingerprint(expectedOverrides)) return false;
    if (item.slot === 'alternate') {
      var expectedCurrent = mode === 'apply' ? item.beforeSequence : item.afterSequence;
      if (fingerprint(disk.fullSequence) !== fingerprint(expectedCurrent) || fingerprint(live.fullSequence) !== fingerprint(expectedCurrent) || fingerprint(cached.fullSequence) !== fingerprint(expectedCurrent)) return false;
    }
  }
  return true;
}

// Project changes onto isolated data. Each following alternate sees the previous append.
export function projectDraft(source, changes, mode = 'apply') {
  const draft = clone(source);
  for (const item of changes) {
    const expected = mode === 'apply' ? item.before : item.after;
    if (!checkExpected(draft, draft, item, expected, draft, mode)) return null;
    writeTarget(draft, item, mode === 'apply' ? item.after : item.before,
      mode === 'apply' ? item.afterOverrides : item.beforeOverrides, mode);
  }
  return draft;
}

async function commit(change, mode, state) {
  var items = mode === 'undo' ? [...(change.changes || [])].reverse() : change.changes || []; if (!items.length) return { status: 'invalid', patchId: change && change.patchId };
  var patchId = String(change.patchId || change.id || ''); var key = receiptKey(change.cardId, patchId); var cacheKey = change.cardId + ':' + patchId;
  var desiredStatus = mode === 'apply' ? 'applied' : 'undone';
  var remembered = receiptMemory.get(cacheKey);
  if (remembered && remembered.status === desiredStatus) return { status: mode === 'apply' ? 'already_applied' : 'already_undone', patchId: patchId, receipt: remembered };
  var durableReceipt = await readChangeReceipt(change.cardId, patchId);
  if (durableReceipt && durableReceipt.status === desiredStatus) { receiptMemory.set(cacheKey, durableReceipt); return { status: mode === 'apply' ? 'already_applied' : 'already_undone', patchId: patchId, receipt: durableReceipt }; }
  var result = await transactDraftMapAndReceipt(change.cardId, key, function(drafts, receipt) {
    if (receipt && receipt.status === desiredStatus) return { ok: true, status: mode === 'apply' ? 'already_applied' : 'already_undone', receipt: receipt, unchanged: true };
    if (!drafts[change.cardId]) return { ok: false, status: 'not_found' };
    var draft = drafts[change.cardId]; var currentDraft = getDraftsMapSync()[change.cardId] || null;
    const projection = projectDraft(draft, items, mode);
    if (!projection || !projectDraft(state, items, mode) || (currentDraft && !projectDraft(currentDraft, items, mode))) return { ok: false, status: 'conflict' };
    draft = projection;
    draft.updatedAt = stampDraftUpdatedAt(); drafts[change.cardId] = attachContentRevToDraft(draft);
    var nextReceipt = { patchId: patchId, cardId: change.cardId, status: desiredStatus, targets: items.map(function(item) { return item.target; }), values: items.map(function(item) { return clone(mode === 'apply' ? item.after : item.before); }), changedAt: Date.now(), priorReceipt: receipt || null };
    return { ok: true, status: desiredStatus, receipt: nextReceipt };
  });
  if ((result.status === 'applied' || result.status === 'undone') && !result.unchanged) {
    items.forEach(function(item) { writeTarget(state, item, mode === 'apply' ? item.after : item.before, mode === 'apply' ? item.afterOverrides : item.beforeOverrides, mode); });
    if (items.some(function(item) { return item.kind === 'worldbook'; })) setWorldbookEntries(state.worldbookEntries);
    var greetingPatch = {};
    items.forEach(function(item) {
      if (item.kind === 'greeting') {
        if (item.slot === 'main') { greetingPatch.firstMes = state.firstMes; greetingPatch.greetingInitMain = state.greetingInitMain; }
        else { greetingPatch.altGreetings = state.altGreetings; greetingPatch.greetingInitAlts = state.greetingInitAlts; }
      } else if (item.kind === 'greetingInit') {
        if (item.slot === 'main') greetingPatch.greetingInitMain = state.greetingInitMain; else greetingPatch.greetingInitAlts = state.greetingInitAlts;
      }
    });
    if (Object.keys(greetingPatch).length) setGreetingFields(greetingPatch);
    var charPatch = {};
    items.forEach(function(item) { if (item.kind === 'field' && item.field !== 'firstMes') charPatch[item.field] = state[item.field]; });
    if (Object.keys(charPatch).length) setCardKeys(charPatch);
    state.updatedAt = (getDraftsMapSync()[change.cardId] || {}).updatedAt || state.updatedAt;
    receiptMemory.set(cacheKey, result.receipt);
  }
  return { status: result.status, patchId: patchId, receipt: result.receipt || null };
}

export function applyAssistantCardChange(change, state) { return commit(change, 'apply', state || {}); }
export function undoAssistantCardChange(change, state) { return commit(change, 'undo', state || {}); }
export async function getAssistantCardChangeReceipt(cardId, patchId) { return receiptMemory.get(String(cardId) + ':' + String(patchId)) || readChangeReceipt(cardId, patchId); }
