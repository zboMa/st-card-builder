import { ruleGate,markText } from '../chatRuntime/workConditions.mjs';
import { designView, normalizeDesign, fingerprint, categories, traits } from './workDesign.mjs';
import { getDefaultWBEntryV2, isSystemEntry, entryDisplayLabel } from '../worldbook/worldbookEntryBridge.mjs';
import { needsKeys } from '../worldbook/entryChecks.mjs';

export const purposes = { publish:'落实到正文', note:'仅作参考', test:'仅验收' };
export const titleOf = e => e?.displayName || e?.comment || (e && entryDisplayLabel(e)) || '未命名';
export const editableEntry = e => !!e && !isSystemEntry(e) && !/^\[(?:成人体系|initvar|mvu_)/i.test(titleOf(e));
export const scenarioPrompts = {
  '沉默':'我没有回答，等她自己决定下一步。','拒绝':'我不打算接受这个提议。','质疑':'你刚才说的，我有点不相信。',
  '触及秘密':'那天的事，你是不是还有什么没告诉我？','离开':'我准备先回去了。','好感':'下次，我还想和你单独见面。','激怒':'我觉得你根本就没想清楚。'
};

export function compileRule(view,r) {
  const name = id => view.cast.find(c=>c.id===id)?.name;
  const people = [name(r.owner),name(r.peer)].filter(Boolean).join(' → ');
  const gates = [r.origin?.label,r.location,r.stage,r.when && [r.when,r.operator,r.threshold].join(' '),r.trigger].filter(Boolean);
  const lines = [r.title || categories[r.type], people, gates.length && '适用时机｜'+gates.join(' · '),
    r.scope==='event' && '事件持续至结束词出现',r.action && '行为｜'+r.action,r.effect && '后续｜'+r.effect,r.ends && '停止｜'+r.ends,
    r.path && '跟踪｜'+r.path,
    ...Object.entries(r.knowledge).map(([id,value])=>name(id)+' · '+value),
    ...Object.entries(traits).map(([k,label])=>r.traits[k] && label+'｜'+r.traits[k])];
  return lines.filter(Boolean).join('\n');
}

export function delivery(card,view,r) {
  const entry = (card.worldbookEntries||[]).find(e=>String(e.id)===r.target);
  const source = entry?.content || '';
  const proposed = compileRule(view,r);
  const key = fingerprint(proposed);
  const bad = view.issues.find(i=>i.id===r.id);
  const moved = r.linked && r.linked!==r.target;
  const manual = !!r.syncKey && r.baseline!==source;
  const changed = r.syncKey && r.syncKey!==key;
  const status = r.purpose==='note'?'仅作参考':r.purpose==='test'?'仅验收':bad?'关联待核对':moved?'已更换目标':
    !r.syncKey?'尚未落实':manual && changed?'双方有变更':manual?'正文有手改':changed?'设计已变化':entry?.enabled===false?'条目已停用':'已落实';
  const exact = !!r.fragment && !moved && source.includes(r.fragment) && source.indexOf(r.fragment)===source.lastIndexOf(r.fragment);
  const replacement = exact ? source.replace(r.fragment,()=>proposed) : [source,proposed].filter(Boolean).join('\n\n');
  const blocked = bad?.text || (r.target && !editableEntry(entry) ? '系统条目请在所属面板维护' : '');
  return {status,source,proposed,key,blocked,manual,exact,replacement,
    token:fingerprint([card.draftId,r.id,r.target,key,source,entry?.enabled,r.syncKey,r.baseline])};
}

// A preview is bound to both the source text and the saved design. Never infer consent from a link.
export function applyDelivery(card,request) {
  const design=normalizeDesign(card.workDesign);
  const view=designView(card,design,card.cardBuilderExtensions?.zmer_mvu_design?.variables);
  const r=view.records.find(v=>v.id===request.id);
  if (!r || ['test','note'].includes(r.purpose)) throw Error('请先保存并选择待落实的设计。');
  const plan=delivery(card,view,r);
  if (plan.blocked || plan.token!==request.token) throw Error(plan.blocked || '正文或设计已更改，请重新预览。');
  const text=String(request.text||'').trim();
  if (!text) throw Error('不能保存空白正文。');
  const entries=[...(card.worldbookEntries||[])];
  let index=entries.findIndex(e=>String(e.id)===r.target);
  if (index<0) {
    if (r.target) throw Error('目标条目已被移除。');
    const entry=getDefaultWBEntryV2();
    index=entries.push({...entry,displayName:r.title||categories[r.type],job:categories[r.type],strategy:'constant',position:0})-1;
  }
  const target=String(entries[index].id);
  const gates=(entries[index].gates||[]).filter(g=>!r.fragment || g.hash!==markText(r.fragment) || r.linked!==target);
  const gate=ruleGate(r,plan.proposed);
  const start=text.indexOf(plan.proposed);
  const end=start+plan.proposed.length;
  if(gate && (start<0 || start!==text.lastIndexOf(plan.proposed) ||
      (start>0 && text[start-1]!=='\n') || (end<text.length && text[end]!=='\n'))) throw Error('带条件的规则请保留一份完整片段，单独起行。');
  if (gate) gates.push(gate);
  entries[index]={...entries[index],content:text,gates};
  const row=design.records.find(v=>v.id===r.id);
  Object.assign(row,{target,linked:target,syncKey:plan.key,baseline:text,
    fragment:text.includes(plan.proposed)?plan.proposed:''});
  for (const other of design.records) {
    if (other!==row && other.linked===target && other.baseline===plan.source && other.fragment && text.includes(other.fragment)) other.baseline=text;
  }
  return {workDesign:design,worldbookEntries:entries};
}

export function extractDesign(card,design) {
  const view=designView(card,design);
  const entries=card.worldbookEntries||[];
  const used=new Set(view.records.map(r=>r.target).filter(Boolean));
  const result=[];
  for (const e of entries) {
    if (!editableEntry(e) || !e.id || used.has(String(e.id)) || !e.content?.trim()) continue;
    const owner=view.cast.find(c=>c.id==='wb:'+e.id)?.id;
    const record={id:crypto.randomUUID(),type:owner?'person':'rule',title:titleOf(e),target:String(e.id),owner,
      trigger:e.strategy==='constant'?'常驻':e.keys?.join('、')||'',action:e.job||'',purpose:owner?'publish':'note'};
    const item=normalizeDesign({records:[record]}).records[0];
    if (owner) Object.assign(item,{linked:item.target,baseline:e.content,syncKey:fingerprint(compileRule(view,item))});
    result.push(item);
  }
  return result;
}

export function auditWork(card,view) {
  const entries=card.worldbookEntries||[];
  const items=[];
  const seen=new Map();
  const keys=new Map();
  for (const e of entries.filter(e=>e.enabled!==false && editableEntry(e))) {
    const name=titleOf(e);
    const body=(e.content||'').replace(/\s+/g,'');
    if (!body) items.push(name+' · 正文为空');
    else if (seen.has(body)) items.push(name+' 与 '+seen.get(body)+' 正文相同');
    else seen.set(body,name);
    if (needsKeys(e)) items.push(name+' · 缺少触发词');
    if (e.strategy==='constant' && body.length>900) items.push(name+' · 常驻正文 '+body.length+' 字，建议检查预算');
    if (e.strategy==='selective') for (const key of new Set(e.keys||[])) {
      if (key.length===1) items.push(name+' · 单字触发词「'+key+'」可能过度命中');
      if (!keys.has(key)) keys.set(key,[]);
      keys.get(key).push(name);
    }
  }
  for (const [key,names] of keys) if (names.length>=3) items.push('「'+key+'」同时关联 '+names.join('、'));
  for (const r of view.records) {
    if (r.type==='person' && !r.traits.initiative && !r.action) items.push(r.title+' · 可补充主动行为或在正文核对');
    if (r.type==='secret' && r.title && view.openings.some(o=>o.text.includes(r.title))) items.push(r.title+' · 开场含秘密原文，请核对');
    if ([r.requireEntry,r.excludeEntry].some(id=>id&&!entries.some(e=>String(e.id)===id))) items.push(r.title+' · 试玩断言引用已失效');
  }
  return items;
}

export function reviewRequest(task,view,items) {
  return ['任务 · '+task,'仅分析当前卡。先列出要保留的事实、人物声口和手改内容。以正文证据区分确定问题与推测，给出涉及的条目、修改前后对照及复测输入，不擅自改写。',
    ...view.brief,...items.slice(0,12),...view.records.slice(0,16).map(r=>r.line.slice(0,260))].join('\n').slice(0,5400);
}
