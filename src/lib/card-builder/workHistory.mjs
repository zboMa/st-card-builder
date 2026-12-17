import { buildDraftSnapshot } from './state.mjs';
import { applyCardVersionEntry } from './cardVersions.mjs';
import { fingerprint } from './workDesign.mjs';

const sections = {
  charName:'卡名', charDesc:'场景契约', creatorNotes:'作者注释', charTags:'标签', wbName:'世界书名称',
  workDesign:'作品设计', retainedST:'外部卡片保留字段',
  regexScripts:'正则', tavernHelperScripts:'酒馆脚本', cardBuilderExtensions:'扩展与变量设计',
};
const special = ['firstMes','altGreetings','altGreetingIds','greetingInitMain','greetingInitAlts','worldbookEntries'];
const excluded = new Set([...special,...Object.keys(sections),'updatedAt','activeAvatarId','characterVersion']);
const copy = value => JSON.parse(JSON.stringify(value));
const same = (a,b) => JSON.stringify(a) === JSON.stringify(b);

export function workCheckpoint(card, name, parent = '') {
  if (!name?.trim()) throw new Error('请为分支命名。');
  return { id:crypto.randomUUID(), name:name.trim(), parent, at:Date.now(), data:copy(buildDraftSnapshot(card)) };
}

export function publishedSource(entry) {
  return { id:'version:' + entry.ver, published:true, name:'版本 ' + entry.ver,
    data:buildDraftSnapshot(applyCardVersionEntry({},entry)) };
}

export function compareSource(card, source) {
  const cur = buildDraftSnapshot(card), next = source.data;
  // A background save updates the timestamp without changing the comparison.
  cur.updatedAt = '';
  const diff = [];
  const add = (id, label, before, after, patch) => {
    if (!same(before,after)) diff.push({ id,label,before,after,patch });
  };
  for (const [key,title] of Object.entries(sections)) {
    if (source.published && key === 'workDesign') continue;
    add(key,title,cur[key],next[key],{ [key]:next[key] ?? null });
  }
  const group = (key,label,fields) => {
    const pick = obj => Object.fromEntries(fields.map(field=>[field,obj[field] ?? (field==='altGreetingIds'?[]:undefined)]));
    add(key,label,pick(cur),pick(next),pick(next));
  };
  group('main','主开场与初值',['firstMes','greetingInitMain']);
  group('alternates','备选开场与初值',['altGreetings','greetingInitAlts','altGreetingIds']);
  if (!source.published) group('config','世界与限定',Object.keys(cur).filter(k=>!excluded.has(k)));
  const all = [...cur.worldbookEntries,...next.worldbookEntries];
  const unique = list => list.every(e=>e.id != null) && new Set(list.map(e=>String(e.id))).size === list.length;
  if (source.published || !unique(cur.worldbookEntries) || !unique(next.worldbookEntries)) {
    group('worldbook','世界书（整本）',['worldbookEntries']);
  } else {
    for (const id of new Set(all.map(e=>String(e.id)))) {
      const find = list => list.find(e=>String(e.id)===id);
      const before=find(cur.worldbookEntries), after=find(next.worldbookEntries);
      add('wb:'+id,'条目 · ' + ((after || before).displayName || (after || before).comment || id), before, after, null);
    }
    const order = list => list.map(e=>String(e.id));
    if (!same(order(cur.worldbookEntries),order(next.worldbookEntries))) {
      add('order','世界书顺序',order(cur.worldbookEntries),order(next.worldbookEntries),null);
    }
  }
  return { revision:fingerprint([cur,next]),diff };
}

export function mergeSource(card,source,selected,revision) {
  const latest=compareSource(card,source);
  if (revision !== latest.revision) throw new Error('当前卡或来源已变更，请重新比较。');
  const items = latest.diff.filter(item => selected.includes(item.id));
  if (!items.length || items.length!==selected.length) throw new Error('请重新选择有效差异。');
  const patch = {};
  const list = [...(card.worldbookEntries || [])];
  for (const item of items) {
    if (item.patch) Object.assign(patch,item.patch);
    if (!item.id.startsWith('wb:')) continue;
    const index = list.findIndex(e=>'wb:'+e.id===item.id);
    if (!item.after) list.splice(index,1);
    else if (index<0) list.push(item.after);
    else list[index]=item.after;
    patch.worldbookEntries=list;
  }
  const order = items.find(item=>item.id==='order');
  if (order) {
    const rank = new Map(order.after.map((id,i)=>[id,i]));
    patch.worldbookEntries=list.sort((a,b)=>(rank.get(String(a.id)) ?? Infinity)-(rank.get(String(b.id)) ?? Infinity));
  }
  return copy(patch);
}
