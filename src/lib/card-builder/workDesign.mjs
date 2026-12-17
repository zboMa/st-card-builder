import { isPersonWorldbookEntry, personNameFromWorldbookEntry } from '../novel/sync.mjs';
import { baselineLeavesFromEntries } from '../mvu/greetingInit.mjs';
import { crc32 } from '../utils.mjs';

export const briefFields = {
  idea: '一句话构思', player: '玩家身份与目标', loop: '玩家能反复做什么',
  tension: '核心矛盾与代价', boundaries: '必须保留的设定与创作要求',
};
export const categories = {
  person: '人物行为', relation: '单向关系', secret: '秘密与认知', rule: '玩法与事件', scene: '开场情境',
};
export const traits = { goal:'独立目标', fear:'顾虑与底线', history:'形成原因', tension:'内在矛盾', voice:'说话习惯', quote:'标志性对白', initiative:'玩家沉默时', refusal:'被拒绝时', private:'私下与公开的差异', preference:'个人偏好', exclude:'不适用的全局偏好' };
export const awareness = ['未知', '误解', '怀疑', '知道', '知道并隐瞒'];
const str = value => typeof value === 'string' ? value : '';
const strings = (obj, keys) => Object.fromEntries(keys.map(key => [key, str(obj?.[key])]));
const fields = ['id','title','owner','peer','trigger','action','effect','path','opening','target','prompt','expected','avoid','purpose','baseline','fragment','syncKey','linked','requireEntry','excludeEntry','when','operator','threshold','ends','stage','location','scope'];

export function normalizeDesign(value) {
  const ids = new Set();
  const records = [];
  for (const raw of Array.isArray(value?.records) ? value.records : []) {
    if (!raw || !Object.hasOwn(categories, raw.type) || !str(raw.id) || ids.has(raw.id)) continue;
    ids.add(raw.id);
    const knowledge = Object.fromEntries(Object.entries(raw.knowledge || {}).filter(([,v]) => awareness.includes(v)));
    records.push({ type: raw.type, ...strings(raw, fields), knowledge, traits:strings(raw.traits || {},Object.keys(traits)) });
  }
  return { ...strings(value, Object.keys(briefFields)), records };
}

export function draftDesign(value) {
  const d = normalizeDesign(value);
  return d.records.length || Object.keys(briefFields).some(k => d[k]) ? { workDesign: d } : {};
}

export function fingerprint(value) {
  return crc32(new TextEncoder().encode(JSON.stringify(value))).toString(36);
}

export function cardOpenings(card) {
  const rows = [card.firstMes || '', ...(card.altGreetings || [])].map((text,i) => {
    const init = (i ? card.greetingInitAlts?.[i-1] : card.greetingInitMain) || {};
    const sessionKey = i ? 'alt-' + fingerprint([text,init]) : 'main';
    return { id: (i && card.altGreetingIds?.[i-1]) || sessionKey, sessionKey, label: i ? '备选 ' + i : '主开场',
      index: i-1, text, init };
  });
  return rows.map(o => ({ ...o, ambiguous: rows.filter(r => r.id === o.id).length > 1 }));
}

// Author links follow the slot. Chat sessions still follow exact text and initial values.
export function openingIdsAfter(card, patch, order) {
  const old = cardOpenings(card).slice(1);
  const next = cardOpenings({...card,...patch,altGreetingIds:[]}).slice(1);
  const used = new Set();
  return next.map((row,i) => {
    const exact = old.find(o=>o.sessionKey===row.sessionKey && !used.has(o.index));
    const previous = order ? old[order[i]] : exact || (old.length===next.length ? old[i] : null);
    if (previous && !used.has(previous.index) && !previous.ambiguous) {
      used.add(previous.index);
      return previous.id;
    }
    return 'opening-' + crypto.randomUUID();
  });
}

export function castOf(card) {
  return [{ id: 'player', name: '玩家' }, ...(card.worldbookEntries || []).flatMap(e => {
    const name = isPersonWorldbookEntry(e) && personNameFromWorldbookEntry(e);
    return name && e.id != null ? [{ id: 'wb:' + e.id, name }] : [];
  })];
}

export function designView(card, design = card.workDesign, variables) {
  const d = normalizeDesign(design);
  const cast = castOf(card);
  const openings = cardOpenings(card);
  const issues = [];
  const name = id => cast.find(c => c.id === id)?.name;
  const variablesByPath = new Set(variables?.map(v => v.path));
  if (variables) {
    for (const key of Object.keys(baselineLeavesFromEntries(card.worldbookEntries || []))) variablesByPath.add(key);
    for (const o of openings) for (const key of Object.keys(o.init)) variablesByPath.add(key);
  }
  const records = d.records.map(r => {
    const label = r.title || categories[r.type];
    const origin = openings.find(o => o.id === r.opening && !o.ambiguous);
    const contacts = [r.owner,r.peer,...Object.keys(r.knowledge)].filter(Boolean);
    const warn = text => issues.push({ id: r.id, text: label + ' · ' + text });
    if (contacts.some(id => !name(id))) warn('引用的人物已移除，请重新指定');
    if (r.type === 'relation' && (!r.owner || !r.peer || r.owner === r.peer)) warn('请选择两个不同的人物');
    if (r.type === 'person' && !r.owner) warn('请指定人物');
    if ((r.type === 'scene' || r.opening) && !origin) warn('请核对开场。内容或初值已变动，或有重复开场');
    if (variables && r.path && !variablesByPath.has(r.path)) warn('变量路径不存在 ' + r.path);
    if (r.type === 'rule' && !['note','test'].includes(r.purpose) && (!r.trigger || !r.action || !r.effect)) warn('补齐触发条件、响应与后果');
    if (r.type === 'secret' && !contacts.length) warn('尚未标明谁知道这件事');
    if (r.scope==='event' && (!r.trigger.trim() || !r.ends.trim() || r.trigger===r.ends)) warn('请指定两个不同的事件开始和结束词');
    if (r.when && (!['=','!=','>=','<=','>','<'].includes(r.operator) || !r.threshold.trim())) warn('请补全变量条件');
    if (r.when && variables && !variablesByPath.has(r.when)) warn('条件变量不存在 '+r.when);
    if (r.target && !(card.worldbookEntries || []).some(e => String(e.id) === r.target)) warn('目标条目已移除');
    const destination = r.target ? 'worldbook' : r.type === 'scene' ? 'greetings' : r.type === 'person' && r.owner !== 'player' ? 'worldbook' : 'character';
    const details = Object.entries(traits).filter(([key])=>r.traits[key]).map(([key,label])=>label+' '+r.traits[key]);
    const line = [categories[r.type],r.title, origin?.label, name(r.owner),r.peer && '对' + name(r.peer),
      ...Object.entries(r.knowledge).map(([id,level]) => (name(id) || '待核对人物') + '→' + level),
      r.trigger && '条件 ' + r.trigger,r.action && '表现 ' + r.action,r.effect && '后果 ' + r.effect,
      r.path && '变量 ' + r.path, r.when && '条件 '+r.when+' '+r.operator+' '+r.threshold,
      r.stage && '阶段 '+r.stage,r.location && '地点 '+r.location,r.ends && '结束条件 '+r.ends,...details].filter(Boolean).join(' · ');
    return { ...r, line, destination, contacts, origin };
  });
  return { cast, openings, records, issues, brief: Object.entries(briefFields).filter(([k]) => d[k]).map(([k,v]) => v + ' · ' + d[k]) };
}

// Exact references and keyword matches are intentionally different kinds of evidence.
export function designImpact(card, design, id) {
  const view = designView(card, design);
  const r = view.records.find(item => item.id === id);
  if (!r) return [];
  const related = view.cast.filter(c => c.id !== 'player' && r.contacts.includes(c.id));
  const terms = [r.title,r.path,...related.map(c => c.name)].filter(t => t?.trim().length >= 2);
  const out = [];
  function check(label, body, direct, view) {
    const hit = terms.find(term => String(body || '').includes(term));
    if (direct || hit) out.push({ label, view, reason: direct ? '直接关联' : '提及「' + hit + '」' });
  }
  check('场景契约', card.charDesc, false, 'character');
  for (const o of view.openings) check(o.label,o.text,r.origin?.id === o.id || (r.path && Object.hasOwn(o.init,r.path)),'greetings');
  for (const e of card.worldbookEntries || []) check(e.comment || e.displayName || e.id,e.content,
    r.contacts.includes('wb:' + e.id) || r.target === String(e.id),'worldbook');
  for (const other of view.records) if (other.id !== id) check(other.title || categories[other.type],other.line,
    other.contacts.some(c => c !== 'player' && r.contacts.includes(c)) || (r.path && r.path === other.path) ||
    (r.opening && r.opening === other.opening) || (r.target && r.target === other.target),'work-design');
  if (r.path) check(r.path,'',true,'statusbar');
  return out;
}

export function designContext(card, focus = '') {
  if (!card?.workDesign) return '';
  const view = designView(card);
  const valid = view.records.filter(r => r.purpose !== 'test' && !view.issues.some(i => i.id === r.id));
  const score = r => [r.title,r.path,...view.cast.filter(c => r.contacts.includes(c.id)).map(c => c.name)]
    .filter(term => term && focus.includes(term)).length;
  const lines = valid.sort((a,b) => score(b) - score(a)).map(r => r.line);
  return ['【作者的作品设计，仅供创作参考。遵守各开场和人物知情范围，正文没有确认的改动仍是草稿。】',
    ...view.brief, ...lines].map(s => s.slice(0,500)).join('\n').slice(0,2600);
}

export function productionRequest(card, record) {
  const ref = record.target || (record.type === 'person' && record.owner?.startsWith('wb:') ? record.owner.slice(3) : '');
  const place = ref ? '世界书条目 ID ' + ref : record.origin && record.type === 'scene' ? record.origin.label + '开场白' :
    record.type === 'person' ? '人物世界书' : record.type === 'rule' || record.type === 'secret' ? '世界书规则' : '场景契约';
  return ['只修改指定对象，保留既有声口、关系、已知信息和未涉及的手改。先报告冲突和需复测的用例。以这条作品设计为准，生成「' + place + '」的局部修改草稿。保留无关原文，先预览。',record.line,
    record.path && '核对变量 ' + record.path + ' 的更新条件与初值。', '关联位置仅供核对，不要自动改写。',
    ...designImpact(card,card.workDesign,record.id).slice(0,12).map(i => i.label + ' ' + i.reason)].filter(Boolean).join('\n');
}
