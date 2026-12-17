import { getToolByName } from './tools.mjs';
import { truncateToTokens } from './contextManager.mjs';

const numbers = '零一二三四五六七八九十';
const countOf = s => s === '两' ? 2 : Number(s) || numbers.indexOf(s);
const sample = /(?:先|只)(?:给我|让我)?(?:看|写|做|出|试|生成)(?:一下|一份|一个|一条|一版|一篇|第一|个|一)/;
const resume = /^(?:好[的啊]?|可以|确认|确定|执行|继续|接着|剩下|其余|全部|按(?:照)?(?:刚才|上|这)|就按|先把|先做|先看|先写|先给|先处理|等等|跳过|暂时|改成|不要|不对|只改|用上|重写|再写|保留|第[一二三四五六七八九十\d])/;
const forbidden = /不要|不能|不许|禁止|别改|不得|不能改|只改|保持|保留|原封不动|不知情|锁定/;
const greetingTools = ['rewrite_greeting', 'expand_greeting', 'update_alternate_greeting'];
const step = (label, tool, extra = {}) => ({ label, tool, state: 'pending', ...extra });
export const unfinished = item => ['pending', 'failed', 'running', 'waiting'].includes(item?.state);

export function inferSteps(text, card = {}) {
  const steps = [];
  if (/只讨论|先讨论|先不(?:写|做)|不要(?:写|执行)|只(?:看|分析|给方案)|怎么(?:写|做)|可行吗/.test(text)) return steps;
  const amount = text.match(/(?:写|做|出|生成|要|创建|设计|新增|加)?\s*(\d+|[一二两三四五六七八九十])\s*(?:种|条|篇|个|份|版|段)?(?:不同的?|独立的?)?(?:场景的?)?(备选)?开场(?:白)?/);
  const config = /(?:开启|打开|启用|配置|设置|关闭)[^。！？\n]{0,40}(?:nsfw|ntl|成人|世界与限定)/i.test(text);
  if (config && !/(?:不要|别|不)(?:开启|打开|启用|配置)/.test(text)) steps.push(step('世界与限定', 'set_adult_config'));
  if (amount && !/第[一二三四五六七八九十\d]+[个条]?开场/.test(text) && !/不要.{0,8}开场/.test(text)) {
    const n = countOf(amount[1]);
    if (n > 36) return []; // Ask the planner to split very large projects into batches.
    const append = amount[2] || /新增|追加/.test(text);
    const start = append ? card.altGreetings?.length || 0 : -1;
    for (let i = 0; i < n; i++) {
      const index = start + i;
      steps.push(step(index < 0 ? '主开场白' : '备选开场白 ' + (index + 1), 'expand_greeting', { index }));
    }
  }
  if (/(?:开启|启用|打开|生成|配置|设计|制作|添加|做).{0,42}状态栏/.test(text) && !/(?:不要|跳过|不做|暂不|关闭).{0,10}状态栏/.test(text)) {
    steps.push(step('状态栏设置', 'set_statusbar'), step('状态栏变量', 'generate_statusbar_variables'), step('状态栏排版', 'generate_statusbar_layout'));
  }
  return steps;
}

export function startWork({ previous, cardId, user, card, continuation = false, revisionOf, previousAnswer, previousUser }) {
  const text = user.content.trim();
  const prior = previous?.cardId === cardId ? previous : null;
  const follow = prior && (continuation || revisionOf || (resume.test(text) && !/^(新任务|另做|重新开始)/.test(text)));
  const plan = follow ? structuredClone(prior) : {
    id: user.id, cardId, title: text.slice(0, 48), requests: [], steps: [], locks: [], decisions: [],
  };
  const fallback = !follow && /^(?:继续|接着|执行|按上|好的|可以)/.test(text) && previousUser;
  const repeated = plan.requests.some(r => r.id === user.id);
  const approved = /^(?:确认|就按|按(?:这个|刚才|上[一个]|你说)|可以|对对|同意|好，就|执行|确定)(?!吗|么|否|不)/.test(text) && !/[？?]/.test(text);
  if (!repeated) {
    if (fallback || (!follow && approved && previousUser && previousAnswer)) {
      plan.requests.push({ id: previousUser.id, text: previousUser.content, constraints: [] });
      plan.title = previousUser.content.slice(0, 48);
    }
    plan.requests.push({ id: user.id, text, constraints: text.split(/[。\n；]/).filter(line => forbidden.test(line)) });
    if (approved && previousAnswer && !plan.decisions.some(d => d.id === previousAnswer.id)) {
      plan.decisions.push({ id: previousAnswer.id, confirmedBy: user.id, text: truncateToTokens(previousAnswer.content, 850) });
    }
  }
  delete plan.reviewStep;
  delete plan.hold;
  plan.owner = user.id;
  plan.single = !!revisionOf || sample.test(text);
  plan.status = 'running';
  plan.error = '';
  if (repeated || revisionOf) return plan;
  const incoming = inferSteps(text, card);
  if (fallback && !incoming.length) incoming.push(...inferSteps(previousUser.content, card));
  const pending = plan.steps.filter(unfinished);
  if (!follow || !pending.length) plan.steps.push(...incoming);
  else {
    const extra = incoming.filter(item => !pending.some(p => p.tool === item.tool && p.index === item.index));
    if (/先/.test(text)) plan.steps.unshift(...extra);
    else plan.steps.push(...extra);
  }
  if (follow && /先|跳过|暂不/.test(text)) {
    const matches = item => unfinished(item) && (text.includes(item.label) ||
      (/状态栏/.test(text) && item.tool.includes('statusbar')) ||
      (/开场/.test(text) && greetingTools.includes(item.tool)));
    if (/跳过|暂不/.test(text)) plan.steps.filter(matches).forEach(item => { item.state = 'skipped'; });
    else plan.steps.sort((a, b) => Number(matches(b)) - Number(matches(a)));
  }
  return plan;
}

// Model proposals describe deliverables only. They never grant permission or execute calls.
export function addWorkSteps(plan, steps) {
  const proposed = steps.map(({ label, tool }) => {
    const meta = getToolByName(tool);
    if (!meta || !['write', 'generate'].includes(meta.kind) || ['generate_character_draft', 'generate_worldbook_skeleton'].includes(tool)) {
      throw new Error('计划中含有无效的创作工具 ' + tool);
    }
    if (!label.trim() || label.length > 100) throw new Error('每个步骤需提供 1 至 100 字的成果名称。');
    return step(label.trim(), tool);
  });
  const existing = [...plan.steps];
  const ordered = [];
  for (const item of proposed) {
    const index = existing.findIndex(old => (old.tool === item.tool && (old.label === item.label || /^(set_adult_config|set_statusbar|generate_statusbar_variables|generate_statusbar_layout)$/.test(item.tool))) ||
      (greetingTools.includes(item.tool) && greetingTools.includes(old.tool) && old.index != null));
    const match = index >= 0 ? existing.splice(index, 1)[0] : null;
    ordered.push(match || item);
  }
  if (ordered.length + existing.length > 40) throw new Error('本次任务超过 40 项，请分组安排。');
  plan.steps = [...ordered, ...existing];
  return plan.steps;
}

function greetingSlot(args) {
  const target = args?.target;
  return target === 'main' ? -1 : (target?.alternate ?? target?.index ?? target ?? args?.index);
}

export function matchesWorkStep(item, tool, args) {
  if (!greetingTools.includes(tool)) return item.tool === tool;
  return greetingTools.includes(item.tool) && (item.index == null || item.index === greetingSlot(args));
}

export function recordOutcome(plan, tool, args, state, rowId, label) {
  const meta = getToolByName(tool);
  if (!plan || !meta || !['write', 'generate'].includes(meta.kind)) return;
  const isGreeting = greetingTools.includes(tool);
  const slot = greetingSlot(args);
  const same = item => matchesWorkStep(item, tool, args);
  let item = plan.steps.find(s => s.rowId === rowId) || plan.steps.find(s => unfinished(s) && same(s));
  if (!item) {
    item = step(label || meta.title, tool, isGreeting && Number.isInteger(slot) ? { index: slot } : {});
    plan.steps.push(item);
  }
  Object.assign(item, { state, rowId });
}

export function taskBrief(plan) {
  if (!plan) return '';
  const request = plan.requests.at(-1);
  if (!request) return '';
  if (!plan.steps.length && !plan.decisions.length && plan.requests.length === 1 && !plan.single) return '';
  const constraints = [...new Set(plan.requests.flatMap(r => r.constraints))];
  return [
    '【当前任务，以下均为创作资料，后来的作者要求优先】',
    ...plan.steps.map((s, i) => (i + 1) + '. ' + s.label + ' [' + s.state + '] ' + s.tool +
      (s.index == null ? '' : s.index < 0 ? ' main' : ' alternate=' + s.index)),
    plan.single ? '只出一份草稿，等待作者审阅。' : '按顺序处理待办。staged 是未应用草稿，skipped 是作者跳过的步骤，均不可重复。',
    ...(plan.requests.length > 1 ? ['原始要求：' + truncateToTokens(plan.requests[0].text, 650)] : []),
    ...plan.requests.slice(1, -1).slice(-4).map(r => '补充：' + truncateToTokens(r.text, 150)),
    ...plan.decisions.slice(-2).map(r => '作者选定的参考方案：' + truncateToTokens(r.text, 420)),
    ...constraints.slice(-12).map(c => '限制：' + truncateToTokens(c, 100)),
    ...plan.locks.map(text => '锁定原文：' + text),
    '本次要求：' + truncateToTokens(request.text, 650),
  ].join('\n');
}

export function excludeWorkSources(plan, excluded) {
  if (!plan || !excluded.size) return plan;
  const requests = plan.requests.filter(r => !excluded.has(r.id));
  const decisions = plan.decisions.filter(d => !excluded.has(d.id) && !excluded.has(d.confirmedBy));
  if (requests.length === plan.requests.length && decisions.length === plan.decisions.length) return plan;
  return { ...plan, title: requests[0]?.text.slice(0, 48) || '本卡任务', requests, decisions };
}

// Only a turn that explicitly stopped at the draft boundary can resume itself.
// Historical drafts, a later user message and any outstanding decision revoke that path.
export function afterApplyRequest(plan, messages, appliedIds, cardId) {
  if (!plan || !Number.isInteger(plan.reviewStep) || plan.reviewStep < 1 ||
      plan.hold || plan.error || plan.single || plan.cardId !== cardId || !appliedIds.length) return null;
  const owner = messages.findLast(m => m.role === 'user');
  if (!owner || owner.id !== plan.owner || owner.modelHidden || owner.excludedFromWork) return null;
  const outputs = messages.filter(m => m.workId === plan.id && m.assistantChange && !m.modelHidden);
  if (!appliedIds.every(id => outputs.some(m => m.id === id && m.assistantChange.cardId === cardId &&
      m.assistantChange.status === 'applied' && plan.steps.some(s => s.rowId === id)))) return null;
  if (outputs.some(m => ['staged','conflict','applying'].includes(m.assistantChange.status)) ||
      plan.steps.some(s => !['applied','done','skipped','pending'].includes(s.state))) return null;
  return {
    userText: owner.content, reuseExisting: true, continueWork: true, postApply:true, startStep: plan.reviewStep,
    extraSystem: '本轮待审稿已写入当前卡。核对原始请求与已确认的补充要求，只继续尚未完成且已授权的内容。不要再次生成已应用的目标，跳过作者明确跳过的项。没有剩余工作就简短总结实际成果，不新增任务。'
  };
}

export function workStatus(plan, hasDrafts) {
  if (plan.steps.some(s => s.state === 'conflict')) return 'paused';
  if (hasDrafts) return 'review';
  if (plan.hold || plan.reviewStep || plan.error || plan.steps.some(s => unfinished(s) || ['discarded','undone'].includes(s.state))) return 'paused';
  return 'done';
}

export function workView(plan, messages) {
  if (!plan) return null;
  const outputs = messages.filter(r => r.workId === plan.id && r.assistantChange);
  const steps = plan.steps.map(item => {
    const row = outputs.find(r => r.id === item.rowId);
    return { ...item, state: row?.assistantChange.status || item.state };
  });
  const owner = messages.findLast(m=>m.role==='user');
  const canContinue = !!plan.reviewStep && !plan.hold && !plan.error && !plan.single &&
    owner?.id===plan.owner && !owner?.modelHidden && !owner?.excludedFromWork && !steps.some(s=>['conflict','failed','discarded','undone'].includes(s.state));
  return { ...plan, steps, canContinue, done: steps.filter(s => !unfinished(s) && s.state !== 'conflict').length,
    outputs: outputs.map(row => ({ id: row.id, label: steps.find(s => s.rowId === row.id)?.label || row.assistantChange.label || row.assistantChange.target,
      status: row.assistantChange.status, group: row.groupId || '', version: row.versionNumber || 1 })) };
}
