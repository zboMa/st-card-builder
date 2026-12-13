import { normalizeTarget } from './executorResolve.mjs';
import { normalizeCharacterFieldKey } from './characterFields.mjs';
import { entryDisplayLabel, entryExportComment } from '../worldbook/worldbookEntryBridge.mjs';
import { resolveAlternateGreetingSlot } from './greetingSlot.mjs';
import { assistantReferenceKey, assistantReferenceMeta, resolveAssistantReference } from './turnContext.mjs';

const WB_TOOLS = new Set(['get_worldbook_entry', 'update_worldbook_entry', 'rewrite_worldbook_entry', 'expand_worldbook_entry', 'delete_worldbook_entry']);
const GREETING_TOOLS = new Set(['rewrite_greeting', 'expand_greeting', 'update_alternate_greeting', 'set_greeting_init']);
const FIELD_TOOLS = new Set(['expand_character_field', 'replace_character_section']);
const WORLD_BOOK_WRITE = new Set([...WB_TOOLS].filter((name) => name !== 'get_worldbook_entry'));

function entryId(entry) { return String(entry?.id ?? entry?.uid ?? ''); }

function chooseWorldbook(rows, args) {
  const target = normalizeTarget(args);
  if (target.id) {
    const indexes = rows.flatMap((entry, index) => entryId(entry) === target.id ? [index] : []);
    if (target.index != null && (indexes.length !== 1 || indexes[0] !== target.index)) return { error: '世界书目标 ID 和序号不一致，请重新定位。' };
    return { indexes };
  }
  if (Number.isInteger(target.index)) return { indexes: rows[target.index] ? [target.index] : [] };
  const title = String(target.titleMatch || target.comment || target.name || '').trim().normalize('NFKC').toLowerCase();
  if (!title) return { indexes: [] };
  const exact = [];
  const fuzzy = [];
  rows.forEach((entry, index) => {
    const values = [entryDisplayLabel(entry), entryExportComment(entry)].map((value) => String(value || '').normalize('NFKC').toLowerCase());
    if (values.some((value) => value === title)) exact.push(index);
    if (values.some((value) => value.includes(title))) fuzzy.push(index);
  });
  return { indexes: exact.length ? exact : fuzzy };
}

function greetingIndex(args) {
  const target = args.target;
  if (target === 'main' || target?.main === true || target?.kind === 'main') return -1;
  if (Number.isInteger(target)) return target;
  if (typeof target === 'string' && /^\d+$/.test(target)) return Number(target);
  if (Number.isInteger(target?.alternate)) return target.alternate;
  if (Number.isInteger(target?.index)) return target.index;
  if (Number.isInteger(args.index)) return args.index;
  return target == null ? -1 : null;
}

export function prepareCardToolTarget(name, args, { card, entries, references = [] } = {}) {
  const rows = entries || [];
  const a = { ...(args || {}) };
  const bound = references.length === 1 ? references[0] : null;
  const result = (targets) => {
    const refs = targets.filter(Boolean).map(assistantReferenceMeta).filter(Boolean);
    return { ok: true, args: a, targetRef: refs.length === 1 ? refs[0] : null, targetRefs: refs };
  };
  if (WB_TOOLS.has(name)) {
    if (name === 'delete_worldbook_entry' && (a.all === true || a.indices === 'all' || a.indices === '*')) {
      if (bound) return { error: '本轮引用了具体位置，请移除引用后明确要求清空。' };
      return result([]);
    }
    const hasSelector = a.target != null || a.id != null || a.index != null || a.titleMatch || a.comment;
    if (!hasSelector && !a.indices && bound?.kind === 'worldbook') a.target = { id: bound.id };
    const resolved = chooseWorldbook(rows, a);
    if (resolved.error) return resolved;
    if (resolved.indexes.length > 1) {
      const targetOptions = resolved.indexes.slice(0, 12).map((index) => assistantReferenceMeta(resolveAssistantReference(card, rows, { kind: 'worldbook', id: entryId(rows[index]) }))).filter(Boolean);
      return { error: '找到多条同名或相似的世界书条目，请先选择。', targetOptions };
    }
    const many = Array.isArray(a.indices) ? a.indices : [];
    if (many.some((index) => !Number.isInteger(index) || !rows[index])) return { error: '至少一个世界书序号已失效，请重新定位。' };
    const indexes = [...new Set(resolved.indexes.concat(many))];
    const refs = indexes.map((index) => resolveAssistantReference(card, rows, { kind: 'worldbook', id: entryId(rows[index]) }));
    if (!refs.length || refs.some((ref) => !ref)) return { error: '未找到具有唯一 ID 的世界书目标，请先读取列表。' };
    if (WORLD_BOOK_WRITE.has(name) && bound && refs.some((ref) => assistantReferenceKey(ref) !== assistantReferenceKey(bound))) return { error: '工具目标与本轮引用不同，请按引用修改或请作者指定。' };
    if (indexes.length === 1) {
      a.target = { id: refs[0].id };
      a.entryId = refs[0].id;
      delete a.index;
      delete a.indices;
    } else {
      a.entryIds = refs.map((ref) => ref.id);
      a.indices = indexes;
      delete a.target;
      delete a.index;
    }
    return result(refs);
  }
  if (GREETING_TOOLS.has(name)) {
    const index = greetingIndex(a);
    if (index == null || index < -1) return { error: '开场白目标无效，请先读取卡片。' };
    if (bound && (bound.kind !== 'greeting' || index !== bound.index)) return { error: '开场白目标与当前引用不同，请按引用修改或请作者指定。' };
    const ref = resolveAssistantReference(card, rows, { kind: 'greeting', index });
    if (index >= 0 && !ref) {
      const slot = resolveAlternateGreetingSlot((card?.altGreetings || []).length, index, name === 'rewrite_greeting' || name === 'expand_greeting');
      if (!slot.ok) return { error: slot.error };
    }
    a.target = index < 0 ? 'main' : { alternate: index };
    if (index >= 0) a.index = index;
    return result([ref || { kind: 'greeting', index, label: '备选开场白 ' + (index + 1) }]);
  }
  if (FIELD_TOOLS.has(name)) {
    const field = normalizeCharacterFieldKey(a.field);
    if (!['charDesc', 'creatorNotes', 'firstMes'].includes(field) || (name === 'expand_character_field' && field === 'firstMes')) return { error: '角色字段不支持此操作，请使用对应的定向工具。' };
    a.field = field;
    const ref = resolveAssistantReference(card, rows, field === 'firstMes' ? { kind: 'greeting', index: -1 } : { kind: 'character', field });
    if (bound && (!ref || assistantReferenceKey(ref) !== assistantReferenceKey(bound))) return { error: '角色字段与当前引用不同，请按引用修改或请作者指定。' };
    return result([ref]);
  }
  return result([]);
}
