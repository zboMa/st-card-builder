import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { afterApplyRequest, workStatus, addWorkSteps, excludeWorkSources, inferSteps, recordOutcome, startWork, taskBrief, workView } from '../src/lib/assistant/taskPlan.mjs';
import { bundleChanges, checkLocks, draftContext, projectWork, reviseChain, reviseText, workDrafts } from '../src/lib/assistant/taskDrafts.mjs';
import { checkedFeedbackIssues, feedbackEvidence, reviewCard } from '../src/lib/assistant/cardReview.mjs';
import { createAssistantTurnGateway } from '../src/lib/assistant/turnGateway.mjs';
import { prepareCardAssistantTurn } from '../src/lib/assistant/turnContext.mjs';
import { validateToolCall } from '../src/lib/assistant/toolProtocol.mjs';
import { retractAppliedMemory, recallCardMemory } from '../src/lib/assistant/cardMemory.mjs';
import { planAssistantRetry } from '../src/lib/assistant/retryTurn.mjs';
import { asArchiveRow, fromArchiveRow } from '../src/lib/assistant/panelArchive.mjs';
import { projectAssistantBundle } from '../src/lib/assistant/archive.mjs';
import { stageAssistantCardChange, applyAssistantCardChange, undoAssistantCardChange, getAssistantCardChangeReceipt } from '../src/lib/assistant/cardChanges.mjs';
import { createDefaultCardState } from '../src/lib/card-builder/state.mjs';
import { createCardStateMachine } from '../src/lib/card-builder/stateMachine.mjs';
import { resetDraftsStoreForTests, hydrateDraftsStore } from '../src/lib/draftsStore.mjs';

const cardId = 'local-test-work';
const user = (content, id = 'u1') => ({ content, role: 'user', id });
const initial = user('三种场景做三个开场白，开局不知情，开启 nsfw、ntl 和状态栏');
const makePlan = () => startWork({ cardId, user: initial });
const call = (name, args) => ({ toolCalls: [{ id: 'call', function: { name, arguments: JSON.stringify(args) } }] });

describe('assistant work plans and continuity', () => {
  it('resumes a committed batch on the original message and consumes the original step budget',()=>{
    const owner = user('写场景契约和人物设定','u1');
    const plan = startWork({ cardId, user:owner });
    const rows = ['a','b'].map(id=>({role:'tool', id, workId:plan.id, assistantChange:{cardId,status:'applied'}}));
    const messages = [owner, ...rows];
    plan.steps = rows.map(row=>({rowId:row.id, state:'applied'}));
    plan.reviewStep=8;
    assert.equal(workStatus(plan,1),'review');
    assert.equal(workView(plan,messages).canContinue,true);
    rows[1].assistantChange.status='staged';
    assert.equal(afterApplyRequest(plan,messages,['a'],cardId),null);
    rows[1].assistantChange.status='applied';
    const opts=afterApplyRequest(plan,messages,['a','b'],cardId);
    assert.equal(opts.reuseExisting,true);
    assert.equal(opts.userText,owner.content);
    assert.equal(opts.startStep,8);
    assert.deepEqual(afterApplyRequest(plan,messages,['b'],cardId),opts);
    const next=startWork({cardId,user:owner,previous:plan,continuation:true});
    assert.equal(next.requests.length,1);
    assert.equal(afterApplyRequest(next,messages,['b'],cardId),null);
    assert.equal(workStatus(next,0),'done');
    assert.equal(afterApplyRequest(plan,[...messages,user('先暂停','u2')],['a'],cardId),null);
    assert.equal(afterApplyRequest(plan,messages,['a'],'other'),null);
    assert.equal(afterApplyRequest(plan,messages,['old'],cardId),null);
    for(const guard of [{single:true},{hold:'manual'},{error:'失败'},{reviewStep:undefined}])
      assert.equal(afterApplyRequest({...plan,...guard},messages,['a'],cardId),null);
    for(const state of ['failed','undone','conflict','discarded','applying','waiting']){
      plan.steps[0].state=state;
      assert.equal(afterApplyRequest(plan,messages,['b'],cardId),null);
    }
  });
  it('keeps one main, two alternates and separate configuration steps', () => {
    const plan = makePlan();
    assert.deepEqual(plan.steps.map(s => s.index ?? s.tool), ['set_adult_config', -1, 0, 1, 'set_statusbar', 'generate_statusbar_variables', 'generate_statusbar_layout']);
    assert.equal(inferSteps('先讨论三个开场白').length, 0);
    assert.equal(inferSteps('三个不同场景的开场白').length, 3);
    assert.equal(inferSteps('追加两个备选开场白', { altGreetings: ['old'] })[0].index, 1);
    assert.equal(inferSteps('不要开启 NSFW 和状态栏').length, 0);
  });

  it('pauses after a sample, preserves prior decisions across interruptions, isolates cards', () => {
    const answer = { id: 'a1', content: '先去车站。' };
    const example = startWork({ cardId, previous: makePlan(), user: user('先写一个我看看', 'u2') });
    assert.equal(example.single, true);
    recordOutcome(example, 'expand_greeting', { target: 'main' }, 'staged', 't1');
    const owner = user('就按这个，继续', 'u3');
    const plan = startWork({ cardId, previous: example, user: owner, previousAnswer: answer });
    const restored = fromArchiveRow(structuredClone(asArchiveRow({ ...owner, workPlan: plan })));
    assert.deepEqual(restored.workPlan, plan);
    assert.deepEqual(projectAssistantBundle([asArchiveRow(restored)]), [{ role: 'user', content: owner.content }]);
    assert.equal(plan.single, false);
    assert.match(taskBrief(plan), /开局不知情/);
    assert.match(taskBrief(plan), /先去车站/);
    assert.doesNotMatch(taskBrief(excludeWorkSources(plan, new Set(['u3', 'u1']))), /先去车站|开局不知情/);
    assert.equal(startWork({ cardId: 'other', user: owner, previous: plan }).steps.length, 0);
    assert.equal(planAssistantRetry([restored, { compaction: true, ok: true }]).mode, 'continue');
    assert.equal(workView(plan, []).done, 1);
  });

  it('does not treat a question as approval or duplicate work on retry', () => {
    const plan = startWork({ cardId, user: user('可以吗？','u2'), previous: makePlan(), previousAnswer: { id: 'a1', content: '猜测' } });
    assert.deepEqual(plan.decisions, []);
    const completed = makePlan();
    completed.steps.forEach(s => { s.state = 'applied'; });
    assert.equal(startWork({ cardId, user: initial, previous: completed, continuation: true }).steps.length, 7);
    const resumed = startWork({ cardId, previousUser: initial, user: user('继续','u2') });
    assert.equal(resumed.steps.length, 7);
  });

  it('validates model plans, rejects read steps, preserves matching items', () => {
    const plan = makePlan();
    const steps = [{ label: '切换开关', tool: 'set_adult_config' }, { label: '车站', tool: 'rewrite_greeting' }];
    assert.ok(validateToolCall({ name: 'plan_card_work', args: { steps } }).ok);
    addWorkSteps(plan, steps);
    assert.equal(plan.steps.length, 7);
    assert.throws(() => addWorkSteps(plan, [{ label: '读卡', tool: 'review_card' }]));
    assert.ok(validateToolCall({ name: 'set_adult_config', args: { enabled: true, ntlEnabled: true, flavorItems: [{ id: 'sample', scope: { person: ['A'] } }] } }).ok);
    assert.equal(validateToolCall({ name: 'set_adult_config', args: { ntlEnabled: 'yes' } }).ok, false);
  });

  it('removes only the matching applied facts from recall after group undo', async () => {
    const entries = ['t1','t2','user'].map(id => ({ id, sourceId: id, text: '事实' + id, updatedAt: 1 }));
    const archive = { memoryTransaction(_, run) {
      const { put, value } = run({ entries });
      for (const item of put || []) entries[entries.findIndex(e => e.id === item.id)] = item;
      return value;
    } };
    assert.equal(await retractAppliedMemory(archive, ['t1','t2']), 2);
    assert.deepEqual((await recallCardMemory(archive)).map(e => e.id), ['user']);
  });

  it('keeps a budgeted task section on a reduced request', () => {
    const prepared = prepareCardAssistantTurn({ records: [initial], system: 'core', workContext: taskBrief(makePlan()) + '旧稿'.repeat(5000), reduced: true });
    assert.equal(prepared.messages[0].content, 'core');
    assert.equal(prepared.sections[0].id, 'taskWork');
    assert.ok(prepared.sections[0].tokens < 650);
    assert.ok(prepared.total <= prepared.budget.input);
  });

  it('blocks skipped calls and previously confirmed identical writes after continue', async () => {
    const plan = makePlan();
    const args = { enabled: true };
    const request = createAssistantTurnGateway(async () => call('set_adult_config', args));
    const records = [initial, { role: 'tool', id: 't1', toolName: 'set_adult_config', toolArgs: args, workId: plan.id }, user('继续','u2')];
    plan.steps[0].state = 'skipped';
    await assert.rejects(request({ records, plan, config: {}, system: 'test' }), /跳过/);
    Object.assign(plan.steps[0], { state: 'applied', rowId: 't1' });
    await assert.rejects(request({ records, plan, config: {}, system: 'test' }), /重复/);
  });

  it('blocks reworded calls to an applied field during automatic continuation only',async()=>{
    const plan=makePlan();
    const records=[initial,{role:'tool',id:'t1',workId:plan.id,toolName:'expand_character_field',
      toolArgs:{field:'charDesc',instruction:'写场景'},assistantChange:{status:'applied',changes:[{kind:'field',field:'charDesc'}]}}];
    const request=createAssistantTurnGateway(async()=>call('expand_character_field',{field:'charDesc',instruction:'继续编写场景契约'}));
    await assert.rejects(request({records,plan,postApply:true,config:{},system:'test'}),/重复生成/);
    const fresh=await request({records:[...records,user('调整场景','u3')],plan,config:{},system:'test'});
    assert.equal(fresh.parsed.type,'tools');
  });

  it('requests the missing schema once and discards the original proposal', async () => {
    let count = 0;
    const request = createAssistantTurnGateway(async (_messages, _t, _s, opts) => {
      if (++count === 1) return call('set_statusbar', { includeProtagonist: true });
      assert.ok(opts.extraBody.tools.some(t => t.function.name === 'set_statusbar'));
      return { content: '请确认范围' };
    });
    assert.equal((await request({ records: [user('继续')], config: {}, system: 'test' })).parsed.type, 'final');
    assert.equal(count, 2);
  });
});

describe('assistant draft chain', () => {
  it('revises a previous alternate, preserves sequence checks, commits and undoes atomically', async () => {
    const store = new Map();
    globalThis.localStorage = { getItem: k => store.get(k) ?? null, setItem: (k, v) => store.set(k, String(v)), removeItem: k => store.delete(k) };
    resetDraftsStoreForTests();
    const state = createDefaultCardState();
    state.draftId = cardId;
    const sm = createCardStateMachine(state);
    sm.saveDraft();
    await hydrateDraftsStore();
    const rows = [];
    for (const [i, target] of ['main', { alternate: 0 }, { alternate: 1 }].entries()) {
      const assistantChange = await stageAssistantCardChange({ cardId, name: 'expand_greeting', args: { target },
        state: projectWork(state, rows), generate: async () => ({ text: '场景' + i + '，原句' }) });
      rows.push({ id: 'r' + i, workId: 'u1', assistantChange });
    }
    assert.deepEqual(state.altGreetings, []);
    assert.match(draftContext(rows), /场景1/);
    assert.throws(() => projectWork(state, [rows[2]]), /前序/);
    assert.throws(() => bundleChanges(rows, 'another', 'p'));
    const prior = rows[1];
    assert.throws(() => reviseText(prior.assistantChange, 0, '原句', '新句', 'p', ['原句']), /锁定/);
    assert.throws(() => checkLocks({ changes: [{ before: '关键句', after: '另一句' }] }, ['关键句']));
    const next = reviseText(prior.assistantChange, 0, '原句', '改句', 'p');
    assert.throws(() => reviseChain({ ...state, firstMes: '手改' }, rows, prior, next), /前序/);
    const [revised, update] = reviseChain(state, rows, prior, next);
    prior.assistantChange.status = 'superseded';
    rows[2].assistantChange = update.change;
    rows.push({ id: 'r3', orderId: prior.id, workId: 'u1', assistantChange: revised.change });
    const drafts = workDrafts(rows, makePlan());
    assert.deepEqual(drafts.map(r => r.id), ['r0','r3','r2']);
    const group = bundleChanges(drafts, cardId, 'group_test');
    assert.equal((await applyAssistantCardChange(group, state)).status, 'applied');
    assert.deepEqual(state.altGreetings, ['场景1，改句','场景2，原句']);
    assert.equal((await getAssistantCardChangeReceipt(cardId, group.patchId)).status, 'applied');
    assert.equal((await applyAssistantCardChange(group, state)).status, 'already_applied');
    state.altGreetings[1] = '手改';
    assert.equal((await undoAssistantCardChange(group, state)).status, 'conflict');
    assert.equal(state.firstMes, '场景0，原句');
    state.altGreetings[1] = '场景2，原句';
    assert.equal((await undoAssistantCardChange(group, state)).status, 'undone');
    assert.equal(state.firstMes, '');
    assert.deepEqual(state.altGreetings, []);
    assert.equal((await undoAssistantCardChange(group, state)).status, 'already_undone');
  });
});

describe('assistant review and feedback', () => {
  it('flags similar openings, knowledge risks, references and status drift', () => {
    const text = '你早就知道他的身份。';
    const card = { firstMes: text, altGreetings: [text], greetingInitMain: { missing: 1 },
      worldbookEntries: [{ id: 'a', kind: 'outline_person', displayName: '小林', content: '好奇' },
        { id: 'b', kind: 'outline_person', displayName: '老王', content: '谨慎' }] };
    const report = reviewCard(card, { ntlEnabled: true }, { hasLayout: true, variables: [] }, '开局不知情');
    assert.deepEqual(report.overview.people, ['小林', '老王']);
    assert.ok(report.tests.some(test => test.includes('称呼')));
    for (const word of ['高度相似','提前','初始值','布局','总开关']) assert.ok(report.issues.some(issue => issue.text.includes(word)), word);
  });

  it('labels unsupported claims, only cites selected material, and discloses clipping', () => {
    const messages = Array.from({ length: 22 }, (_, i) => ({ id: 'm' + i, content: '原文' + i }));
    const { chat, omitted } = feedbackEvidence({ messages }, {}, {});
    assert.equal(omitted, 2);
    const issues = checkedFeedbackIssues([{ messageId: 'm0', evidence: '原文0' }, { messageId: 'm21', evidence: '猜测' }, { messageId: 'm21', evidence: '原文21' }], chat);
    assert.ok(!issues[0].messageId && !issues[1].messageId);
    assert.equal(issues[2].messageId, 'm21');
  });
});
