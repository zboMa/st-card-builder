import { buildTrialChatMessages, applyDisplayRegex } from './browserChat.mjs';
import { cardOpenings, designView, fingerprint } from '../card-builder/workDesign.mjs';
import { baselineLeavesFromEntries, composeTrialGreeting } from '../mvu/greetingInit.mjs';
import { prepareChatCompletionMessages, countMessagesTokens } from '../assistant/contextManager.mjs';
import { buildDraftSnapshot } from '../card-builder/state.mjs';

export function trialRevision(card) {
  const { updatedAt, workDesign, ...content } = buildDraftSnapshot(card);
  return fingerprint([content,trialCases(card).map(t=>[t.key,t.prompt,t.expected,t.avoid,t.assertions])]);
}

export function exportRevision(card) {
  const { updatedAt, workDesign, altGreetingIds, ...content } = buildDraftSnapshot(card);
  return fingerprint(content);
}

export function trialCases(card) {
  const view = designView(card);
  const cases = [];
  for (const o of view.openings.filter(o => o.text.trim())) {
    const prompts = view.records.filter(r => r.prompt && (!r.opening || r.origin?.id === o.id));
    for (const item of [{ id:'default', title:'自由互动', prompt:'我先不做决定，看看接下来会发生什么。' }, ...prompts]) {
      cases.push({ key: o.id + (o.ambiguous ? '-' + o.index : '') + ':' + item.id, opening:o,
        label:o.label + ' · ' + (item.title || item.prompt.slice(0,24)), prompt:item.prompt,
        expected:item.expected || '', avoid:item.avoid || '', assertions:[item.requireEntry||'',item.excludeEntry||''] });
    }
  }
  return cases;
}

export function responseEvidence(test, text, input) {
  const checks = [];
  if (test.expected) checks.push({ term:test.expected, pass:text.includes(test.expected), kind:'需出现' });
  if (test.avoid) checks.push({ term:test.avoid, pass:!text.includes(test.avoid), kind:'不应出现' });
  if (input) checks.push(...entryChecks(test,input));
  return { checks, status: !checks.length ? '待人工判断' : checks.every(c => c.pass) ? '字面检查通过' : '需要复核' };
}

export function entryChecks(test,input) {
  return (test.assertions||[]).flatMap((id,i)=>id?[{kind:i?'不可激活':'需激活',term:input.names[id]||'引用已失效',
    pass:!!input.names[id] && input.activeIds.includes(id)===(i===0)}]:[]);
}
export function trialInput(card, test, options = {}, history = []) {
  const o = test.opening;
  const first = composeTrialGreeting(o.text,o.init,baselineLeavesFromEntries(card.worldbookEntries || []));
  const char = { name:card.charName, description:card.charDesc, creatorNotes:card.creatorNotes, firstMes:first,
    personality:card.retainedST?.personality, scenario:card.retainedST?.scenario,
    mesExample:card.retainedST?.mes_example, systemPrompt:card.retainedST?.system_prompt };
  const messages = [{role:'assistant',content:first},...history,{role:'user',content:test.prompt}];
  const built = buildTrialChatMessages({ char, worldbookEntries:card.worldbookEntries, regexScripts:card.regexScripts,
    history:messages, overrides:options.overrides,scanDepth:options.scanDepth ?? 2, userName:options.userName || '玩家',
    presetMessages:options.presets || [], rpCoreText:options.rpCoreText || '请根据当前场景与人物设定继续互动。' });
  const prepared = prepareChatCompletionMessages(built.messages, { limit:options.limit || 32768, reserveReply:options.maxTokens || 600 });
  const label = entry => entry.comment || entry.displayName || '未命名';
  return { messages:prepared.messages, tokens:countMessagesTokens(prepared.messages), originalTokens:countMessagesTokens(built.messages),
    level:prepared.level || prepared.breakdown.level, first, active:built.debug.activated.map(label),
    skipped:built.debug.skipped.map(s=>label(s.entry) + ' · ' + (s.reason==='probability' ? '概率未命中' : '未触发')),
    activeIds:built.debug.activated.map(e=>String(e.id)), names:Object.fromEntries((card.worldbookEntries||[]).map(e=>[e.id,label(e)])),
    notes:built.debug.conditionNotes,values:built.debug.values,regex:built.debug.regexLog };
}

export async function runTrials(card, cases, options, send, signal, onProgress) {
  const results = [];
  if (!cases.length || ![1,2,3,4,5].includes(options.rounds) || cases.length * options.rounds > 40) throw new Error('每次可选 1 至 40 次请求，请调整用例或轮数。');
  const revision = trialRevision(card);
  for (const test of cases) {
    const history = [];
    for (let step=0; step<options.rounds; step++) {
      signal?.throwIfAborted();
      const prompt = step ? options.followup || '我继续观察，等对方回应。' : test.prompt;
      const input = trialInput(card,{...test,prompt},options,history);
      if (input.tokens + options.maxTokens > options.limit) throw new Error('请求超出模型窗口，请减少常驻设定。');
      const response = await send(input.messages,signal);
      signal?.throwIfAborted();
      if (!response?.trim()) throw new Error('试玩返回空内容');
      history.push({role:'user',content:prompt},{role:'assistant',content:response});
      const text = applyDisplayRegex(response,card.regexScripts || []);
      const result = { revision, id:test.key + ':' + step, label:test.label, turn:step+1,
        model:options.model, at:Date.now(), prompt, text, tokens:input.tokens, active:input.active,
        ...responseEvidence(test,text,input) };
      results.push(result);
      onProgress?.(result,results.length);
    }
  }
  return results;
}
