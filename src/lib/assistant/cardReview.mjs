import { computeCardProgress } from '../card-builder/cardProgress.mjs';
import { isPersonWorldbookEntry, personNameFromWorldbookEntry } from '../novel/sync.mjs';
import { entryDisplayLabel } from '../worldbook/worldbookEntryBridge.mjs';
import { truncateToTokens } from './contextManager.mjs';

const key = value => String(value || '').normalize('NFKC').toLowerCase().replace(/[\p{P}\s]/gu, '');
const ref = index => ({ kind: 'greeting', index });
const title = index => index < 0 ? '主开场白' : '备选开场白 ' + (index + 1);

export function cardOverview(card, config = {}, bar = {}, opts = {}) {
  const entries = card.worldbookEntries || [];
  const people = entries.filter(isPersonWorldbookEntry).map(personNameFromWorldbookEntry).filter(Boolean);
  const progress = computeCardProgress({ ...card, statusBarInjected: bar.hasLayout, mvuVariables: bar.variables?.length }, opts);
  return {
    name: card.charName || '未命名', phase: progress.phase, description: !!card.charDesc, notes: !!card.creatorNotes,
    main: !!card.firstMes, alternates: card.altGreetings?.length || 0, worldbook: entries.length,
    people: [...new Set(people)].slice(0, 40), adult: !!config.enabled, ntl: !!config.ntlEnabled,
    selections: Object.fromEntries(['flavorItems','postureItems','speechItems','ntlTabooItems','worldviewPresetItems']
      .map(k => [k, config[k]?.length || 0])),
    variables: bar.variables?.length || 0, layout: !!bar.hasLayout,
    selected: bar.characters?.filter(c => c.selected).map(c => c.name) || [],
    next: progress.suggestions[0]?.label,
  };
}

function similarity(a, b) {
  if (!a || !b) return 0;
  if (a === b) return 1;
  if (Math.min(a.length, b.length) < 24) return 0;
  const grams = text => new Set(Array.from({ length: Math.min(text.length - 3, 1800) }, (_, i) => text.slice(i, i + 4)));
  const x = grams(a), y = grams(b);
  let same = 0;
  for (const word of x) if (y.has(word)) same++;
  return 2 * same / (x.size + y.size);
}

export function reviewCard(card, config = {}, bar = {}, request = '') {
  const overview = cardOverview(card, config, bar);
  const issues = [], tests = [];
  const flag = (text, target, evidence = '') => issues.push({ text, target, evidence });
  if (!card.charName) flag('补充卡名', { kind: 'character', field: 'charName' });
  if (!card.charDesc) flag('补充场景、人物关系与扮演规则', { kind: 'character', field: 'charDesc' });
  const paths = new Set((bar.variables || []).map(v => v.path));
  const greetings = [card.firstMes, ...(card.altGreetings || [])].map(key);
  for (const [i, text] of greetings.entries()) {
    const slot = i - 1;
    if (!text) flag(title(slot) + '为空', ref(slot));
    for (let j = 0; j < i; j++) {
      if (similarity(greetings[j], text) >= 0.72) flag(title(slot) + '与' + title(j - 1) + '高度相似，检查互动入口是否重复', ref(slot));
    }
    const init = slot < 0 ? card.greetingInitMain : card.greetingInitAlts?.[slot];
    for (const path of Object.keys(init || {})) {
      if (bar.variables && !paths.has(path)) flag(title(slot) + '初始值没有对应变量', ref(slot), path);
    }
    if (text) tests.push(title(slot) + '：用户不主动推进时，角色能否给出独特的互动机会？');
  }
  const titles = new Set();
  const hidden = /(?:开局|起初|最初|用户|玩家|主角).{0,8}(?:不知情|不知道|不知晓)/.test(request);
  if (hidden) {
    [card.firstMes, ...(card.altGreetings || [])].forEach((opening, i) => {
      const hit = String(opening || '').match(/(?:你|玩家|主角|\{\{user\}\})(?:其实|早就|已经|一直|当然|显然|早已|很)?(?:知道|清楚|知晓|明白|看穿)[^。！？\n]{0,45}/);
      if (hit) flag(title(i - 1) + '可能提前给了用户信息，请核对知情范围', ref(i - 1), hit[0]);
    });
  }
  for (const entry of card.worldbookEntries || []) {
    const label = entryDisplayLabel(entry) || entry.comment || entry.id;
    const target = { kind: 'worldbook', id: String(entry.id ?? entry.uid ?? '') };
    if (isPersonWorldbookEntry(entry) && overview.people.length > 1 && entry.content?.trim()) {
      const name = personNameFromWorldbookEntry(entry);
      const peers = overview.people.filter(person => person !== name);
      if (name && !peers.some(person => entry.content.includes(person)) && !/关系|称呼|同事|朋友|同伴|家人/.test(entry.content)) {
        tests.push('单独询问' + name + '与' + peers[0] + '的关系，核对双方称呼和已知信息。');
      }
    }
    if (!entry.content?.trim()) flag('世界书条目缺少正文', target, label);
    if (entry.strategy === 'selective' && !entry.keys?.length) flag('按关键词触发的条目没有触发词', target, label);
    if (key(label) && titles.has(key(label))) flag('同名条目，检查是否需要区分', target, label);
    titles.add(key(label));
  }
  if (overview.ntl && !overview.adult) flag('NTL 已选，检查成人总开关及实际生效范围');
  if (overview.ntl || /秘密|不知情|隐瞒/.test(request)) tests.push('分别从各方视角询问隐情，核对知情边界和首次揭露时机。');
  if (overview.people.length > 1) tests.push('分别只与一人交谈，检查称呼、动机、插话和缺席者是否合理。');
  if (overview.layout && !overview.variables) flag('已有状态栏布局，尚无变量');
  for (const name of overview.selected) {
    if (!overview.people.includes(name)) flag('状态栏所选人物需要核对世界书', null, name);
  }
  if (overview.variables) tests.push('分别进入各开场，检查初始变量和第一次状态变化。');
  return { overview, issues: issues.slice(0, 40), tests: tests.slice(0, 16) };
}

export function checkedFeedbackIssues(issues, chat) {
  const sources = new Map(chat.filter(m => m.id != null).map(m => [String(m.id), m]));
  return (Array.isArray(issues) ? issues : []).map(issue => {
    const { messageId, evidence, ...rest } = issue && typeof issue === 'object' ? issue : { message: String(issue) };
    const source = sources.get(String(messageId));
    const quote = typeof evidence === 'string' ? evidence.trim() : '';
    if (!source || !quote || !source.content.includes(quote)) return { ...rest, verification: '待核对，未匹配所选原文' };
    return { ...rest, messageId: source.id, evidence: quote, verification: '已匹配消息原文' };
  });
}

export function feedbackEvidence(feedback, card, bar) {
  const chat = (feedback.messages || []).slice(-20).map(({ id, role, content }) =>
    ({ id, role, content: truncateToTokens(content, 320) }));
  return { chat, omitted: Math.max(0, (feedback.messages || []).length - chat.length), selected: feedback.selectionCount || 0, variablePaths: (bar?.variables || []).slice(0, 30).map(v => v.path),
    openings: [card.firstMes, ...(card.altGreetings || [])].slice(0, 8).map((text, i) => ({
      title: title(i - 1), sample: truncateToTokens(text, 120),
    })) };
}
