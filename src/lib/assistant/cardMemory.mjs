import { openAssistantArchive } from './archive.mjs';

const MAX_TEXT = 600;
const MAX_ACTIVE = 250;
const ALLOWED = new Set(['user-confirmed', 'verified-card-fact']);
const clean = (text) => typeof text === 'string' ? text.trim() : '';
const validText = (text) => !!text && text.length <= MAX_TEXT;
const norm = (text) => clean(text).normalize('NFKC').toLowerCase();
const safeTarget = (value) => {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const out = {};
  for (const key of ['kind', 'type', 'id', 'field', 'index', 'label', 'orderFingerprint']) {
    const item = value[key];
    if (typeof item === 'string' && item.trim() && item.length <= 120) out[key] = item.trim();
    else if (key === 'index' && Number.isSafeInteger(item) && item >= -1) out[key] = item;
  }
  return Object.keys(out).length ? out : null;
};

function asEvidence({ record, source }) {
  const { type, text: raw } = record.data;
  const text = clean(raw);
  if (!ALLOWED.has(type) || !validText(text)) return null;
  if (type === 'user-confirmed') {
    if (source.kind !== 'message' || source.data.role !== 'user' || !clean(source.data.content).includes(text)) return null;
  } else {
    const verified = source.data.toolOutcome;
    if (source.kind !== 'tool' || source.data.error || source.data.running || source.data.pendingConfirm || !['verified', 'applied'].includes(verified?.status) || clean(verified.memoryText) !== text) return null;
  }
  return { evidenceId: record.id, sourceId: source.id, type, text, targetRef: safeTarget(record.data.targetRef || source.data.targetRef || source.data.toolOutcome?.targetRef), at: record.at };
}

function eligible(entries, evidence) {
  const captured = new Map(entries.map((entry) => [entry.sourceId, entry]));
  return evidence.map(asEvidence).filter((item) => item && !captured.has(item.sourceId));
}

export async function captureCompletedTurn(cardId, records, { confirmedExcerpts = [], storage, indexedDB, archive: suppliedArchive } = {}) {
  if (!Array.isArray(records) || records.length > 200) throw new TypeError('assistant_archive_invalid_batch');
  const archive = suppliedArchive || await openAssistantArchive(cardId, { storage, indexedDB });
  if (archive.cardId !== cardId) throw new TypeError('assistant_archive_invalid_card');
  const saved = await archive.append(records, { replace: true });
  const byId = new Map(saved.map((record) => [record.id, record]));
  const evidence = [];
  for (const { sourceId, text } of confirmedExcerpts) {
    const source = byId.get(sourceId);
    const excerpt = clean(text);
    if (!source || source.kind !== 'message' || source.data.role !== 'user' || !validText(excerpt) || !clean(source.data.content).includes(excerpt)) continue;
    evidence.push({ id: `evidence:${sourceId}:user`, kind: 'evidence', refs: [sourceId], data: { type: 'user-confirmed', text: excerpt } });
  }
  for (const source of saved) {
    const outcome = source.kind === 'tool' ? source.data.toolOutcome : null;
    const text = clean(outcome?.memoryText);
    if (!['verified', 'applied'].includes(outcome?.status) || !validText(text) || source.data.error || source.data.running || source.data.pendingConfirm) continue;
    evidence.push({ id: `evidence:${source.id}:toolOutcome`, kind: 'evidence', refs: [source.id], data: { type: 'verified-card-fact', text, targetRef: safeTarget(source.data.targetRef || outcome.targetRef) } });
  }
  let evidenceIds = [];
  if (evidence.length) {
    const storedEvidence = await archive.append(evidence);
    evidenceIds = storedEvidence.map((record) => record.id);
  }
  return { records: saved, evidenceIds };
}

export async function readAssistantContext(cardId, options) {
  const archive = await openAssistantArchive(cardId, options);
  const tombstones = await archive.memoryTransaction({}, ({ entries }) => ({ value: entries.filter((entry) => entry.forgotten || entry.corrected).map((entry) => entry.sourceId) }));
  return archive.readContext(tombstones);
}

export function buildCardMemoryExtractionInput(archive, evidenceIds) {
  return archive.memoryTransaction({ evidenceIds }, ({ entries, evidence }) => ({ value: eligible(entries, evidence).map(({ evidenceId, type, text }) => ({ evidenceId, type, text })) }));
}

/** Optional model ranks/selects evidence IDs only; its text is never promoted. */
export function validateCardMemoryExtractionResult(input, result) {
  if (!Array.isArray(input) || !result || !Array.isArray(result.evidenceIds) || result.evidenceIds.length > 200) return null;
  const allowed = new Set(input.map((item) => item?.evidenceId));
  if (result.evidenceIds.some((id) => typeof id !== 'string' || !allowed.has(id))) return null;
  return [...new Set(result.evidenceIds)];
}

export function distillCardMemory(archive, evidenceIds, options = {}) {
  return archive.memoryTransaction({ evidenceIds, write: true }, ({ entries, evidence }) => {
    const input = eligible(entries, evidence);
    const selected = options.modelResult === undefined ? null : new Set(validateCardMemoryExtractionResult(input, options.modelResult) || []);
    const available = Math.max(0, MAX_ACTIVE - entries.filter((entry) => !entry.forgotten && !entry.retracted).length);
    const unique = new Map();
    for (const item of input) if ((!selected || selected.has(item.evidenceId)) && !unique.has(item.sourceId)) unique.set(item.sourceId, item);
    const put = [...unique.values()].slice(0, available).map((item) => ({ id: item.sourceId, ...item, updatedAt: item.at }));
    return { put, value: put };
  });
}

function tokens(value) {
  const words = norm(value).slice(0, 1200).match(/[\p{Script=Han}]+|[\p{L}\p{N}]+/gu) || [];
  const result = new Set();
  for (const word of words) {
    if (!/^\p{Script=Han}+$/u.test(word) || word.length < 2) { result.add(word); continue; }
    const chars = [...word];
    for (let i = 0; i < chars.length - 1; i++) result.add(chars.slice(i, i + 2).join(''));
  }
  return result;
}

function recallTerms(value) {
  const text = norm(value).slice(0, 1200);
  const cues = new Set([text]);
  if (text.length <= 12 && /(这个|那个|它|刚才|上面|之前|这里|此处|这个卡|这张卡)/u.test(text)) {
    for (const word of ['角色卡', '卡片', '当前卡', '已确认', '偏好', '设定', '状态']) cues.add(word);
  }
  return [...cues].filter(Boolean);
}

function score(text, value) {
  const phrases = recallTerms(value);
  if (!phrases.length) return 0;
  return Math.max(...phrases.map((phrase) => {
    const words = tokens(phrase);
    const hits = [...words].filter((word) => text.includes(word)).length;
    return (text.includes(phrase) ? 8 : 0) + (words.size ? hits / words.size * 4 : 0);
  }));
}

function publicEntry({ cardId, forgotten, ...entry }) { return entry; }

export function recallCardMemory(archive, { goal, query, limit = 6 } = {}) {
  const cap = Math.min(30, Math.max(0, Math.trunc(Number(limit) || 0)));
  const targeted = !!(recallTerms(goal).length || recallTerms(query).length);
  return archive.memoryTransaction({}, ({ entries }) => ({
    value: entries.filter((entry) => !entry.forgotten && !entry.retracted)
      .map((entry) => ({ entry, score: score(norm(entry.text), query) * 2 + score(norm(entry.text), goal) }))
      .filter((item) => !targeted || item.score > 0)
      .sort((a, b) => b.score - a.score || b.entry.updatedAt - a.entry.updatedAt || a.entry.id.localeCompare(b.entry.id))
      .slice(0, cap).map(({ entry }) => publicEntry(entry)),
  }));
}

// An undo invalidates the applied fact, but keeps the actual tool result for protocol replay.
export function retractAppliedMemory(archive, sourceIds) {
  const ids = new Set(sourceIds);
  return archive.memoryTransaction({ write: true }, ({ entries }) => {
    const put = entries.filter(item => ids.has(item.sourceId) && !item.forgotten && !item.retracted)
      .map(({ text, ...item }) => ({ ...item, retracted: true, updatedAt: Date.now() }));
    return { put, invalidateContext: true, value: put.length };
  });
}

export function correctCardMemory(archive, id, nextText) {
  const text = clean(nextText);
  if (!validText(text)) throw new TypeError('assistant_memory_invalid_text');
  return archive.memoryTransaction({ write: true }, ({ entries }) => {
    const old = entries.find((entry) => entry.id === id && !entry.forgotten);
    if (!old) return { value: null };
    const tombstone = { ...old, text: undefined, forgotten: true, corrected: true, updatedAt: Date.now() };
    const next = { id: `correction:${id}:${Date.now()}`, sourceId: `correction:${id}`, evidenceId: null, type: 'user-corrected', text, targetRef: old.targetRef || null, at: Date.now(), updatedAt: Date.now() };
    return { put: [tombstone, next], invalidateContext: true, value: publicEntry(next) };
  });
}

export function forgetCardMemory(archive, id) {
  return archive.memoryTransaction({ write: true }, ({ entries }) => {
    const old = entries.find((entry) => entry.id === id && !entry.forgotten);
    if (!old) return { value: false };
    const { text, ...rest } = old;
    return { put: [{ ...rest, forgotten: true, updatedAt: Date.now() }], invalidateContext: true, value: true };
  });
}
