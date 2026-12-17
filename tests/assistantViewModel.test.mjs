import { describe, it } from 'node:test';
import { changeLines, changeTitle } from '../src/lib/assistant/assistantViewModel.mjs';
import assert from 'node:assert/strict';
import { buildAssistantMessages, createAssistantMessageCache, shortContextTitle, toContextModalView, formatAssistantChangeValue } from '../src/lib/assistant/assistantViewModel.mjs';

it('uses the real target, hides blank originals and retains clear/delete semantics',()=>{
  const [view]=buildAssistantMessages([{role:'tool',assistantChange:{targetRef:{kind:'character',field:'charDesc'},changes:[
    {kind:'field',field:'charDesc',before:'',after:'正文'},
    {kind:'worldbook',before:{displayName:'城门'},operation:'delete',after:null},
    {kind:'field',field:'creatorNotes',before:'正文',after:''}
  ]}}]);
  const changes=view.assistantChange.changes;
  assert.deepEqual(changes.map(c=>c.editType),['新增','删除','清空']);
  assert.equal(changes[0].title,'场景契约');
  assert.equal(changes[0].target.field,'charDesc');
  assert.equal(changes[1].title,'城门');
  assert.equal(changeTitle({kind:'greeting',index:1}),'备选开场白 2');
});
it('line comparison reconstructs both texts, including repeats and very large replacements',()=>{
  for(const [a,b] of [['甲\n乙\n丙\n甲','丁\n乙\n丁\n甲'],['',''],['旧\n'.repeat(500),'新\n'.repeat(500)]]) {
    const lines=changeLines(a,b);
    assert.equal(lines.filter(l=>l.kind!=='add').map(l=>l.text).join('\n'),a);
    assert.equal(lines.filter(l=>l.kind!=='remove').map(l=>l.text).join('\n'),b);
  }
});
describe('assistantViewModel', function () {
  it('user 消息输出纯文本与 RAG 标记', function () {
    const [m] = buildAssistantMessages([
      { role: 'user', content: '帮我改卡', ragPreview: { ragBody: '片段' } },
    ]);
    assert.equal(m.kind, 'user');
    assert.equal(m.text, '帮我改卡');
    assert.equal(m.hasRag, true);
  });

  it('assistantChange tool message is rendered as a staged diff preview', function () {
    const [message] = buildAssistantMessages([{
      id: 'change-1',
      role: 'tool',
      toolName: 'propose_card_change',
      assistantChange: {
        patchId: 'patch-1', cardId: 'card-1', label: '场景契约',
        target: { kind: 'character', field: 'charDesc' },
        changes: [{ target: { kind: 'character', field: 'charDesc' }, before: '旧描述', after: '新描述' }],
        status: 'staged',
      },
    }]);
    assert.equal(message.kind, 'preview');
    assert.equal(message.id, 'change-1');
    assert.equal(message.assistantChange.status, 'staged');
    assert.equal(message.assistantChange.changes[0].before, '旧描述');
    assert.equal(message.assistantChange.changes[0].after, '新描述');
  });

  it('tool 消息输出工具卡字段', function () {
    const [m] = buildAssistantMessages([
      { role: 'tool', toolName: 'no_such_tool', risk: 'auto', detail: 'ok', toolArgs: { a: 1 } },
    ]);
    assert.equal(m.kind, 'tool');
    assert.equal(m.tool.displayName, 'no_such_tool');
    assert.equal(m.tool.risk, 'auto');
    assert.equal(m.tool.riskClass, 'assistant-tool-card__risk--auto');
    assert.match(m.tool.argsText, /"a": 1/);
    assert.equal(m.tool.detail, 'ok');
    assert.equal(typeof m.tool.summary, 'string');
  });

  it('压缩节点单独成卡', function () {
    const [m] = buildAssistantMessages([{ compaction: true, modelContent: '更早的对话' }]);
    assert.equal(m.kind, 'compaction');
    assert.equal(m.text, '更早的对话');
  });

  it('assistant 正常回复走 markdown，错误走转义', function () {
    const [ok, err] = buildAssistantMessages([
      { role: 'assistant', content: '**加粗**' },
      { role: 'assistant', content: '<b>x</b>', error: true, retryable: true },
    ]);
    assert.match(ok.html, /<strong>加粗<\/strong>/);
    assert.equal(err.error, true);
    assert.doesNotMatch(err.html, /<b>/);
    assert.match(err.html, /&lt;b&gt;/);
  });

  it('上下文弹窗快照：短标题、子段与首段激活', function () {
    assert.equal(shortContextTitle('历史对话（12 条）'), '历史对话');
    const view = toContextModalView([
      {
        id: 'catalog',
        title: '目录注入',
        tokens: 120,
        note: '完整概览',
        body: '总览',
        children: [{ title: '口味·3', tokens: 40, body: '片段' }],
      },
      { id: 'pending', title: '待发送内容', tokens: 8, body: '你好' },
    ], '总 token 128');
    assert.equal(view.open, true);
    assert.equal(view.meta, '总 token 128');
    assert.equal(view.activeId, 'catalog');
    assert.equal(view.sections[0].shortTitle, '目录注入');
    assert.equal(view.sections[0].children[0].body, '片段');
    assert.equal(view.sections[1].children.length, 0);
  });

  it('keeps context source ids and stable target references', function () {
    const view = toContextModalView([{
      id: 'history', title: '历史', tokens: 3, children: [{
        title: '消息来源', tokens: 3, body: '片段', sourceMessageId: 'msg-7', target: { kind: 'worldbook', id: 'wb-7' },
      }],
    }], '3 tokens');
    assert.equal(view.sections[0].children[0].sourceMessageId, 'msg-7');
    assert.deepEqual(view.sections[0].children[0].target, { kind: 'worldbook', id: 'wb-7' });
  });

  it('formats structured change data as readable field deltas', function () {
    const value = formatAssistantChangeValue({ comment: '地点', content: '海港', enabled: true });
    assert.match(value, /标题：地点/);
    assert.match(value, /正文：海港/);
    assert.match(value, /启用：true/);
  });

  it('assistantChange prefers targetRef over display path strings', function () {
    const [message] = buildAssistantMessages([{
      id: 'change-wb', role: 'tool', assistantChange: {
        status: 'staged', targetRef: { kind: 'worldbook', id: 'wb-1' },
        changes: [{ target: 'worldbookEntries[wb-1]', targetRef: { kind: 'worldbook', id: 'wb-1' }, before: { comment: '旧' }, after: { comment: '新' } }],
      },
    }]);
    assert.deepEqual(message.assistantChange.changes[0].target, { kind: 'worldbook', id: 'wb-1' });
    assert.match(message.assistantChange.changes[0].beforeText, /标题：旧/);
  });

  it('only sends plain Enter outside IME composition', function () {
    const shouldSend = function (event) { return event.key === 'Enter' && !event.shiftKey && !event.isComposing && event.keyCode !== 229; };
    assert.equal(shouldSend({ key: 'Enter', shiftKey: false, isComposing: false, keyCode: 13 }), true);
    assert.equal(shouldSend({ key: 'Enter', shiftKey: true, isComposing: false, keyCode: 13 }), false);
    assert.equal(shouldSend({ key: 'Enter', shiftKey: false, isComposing: true, keyCode: 13 }), false);
    assert.equal(shouldSend({ key: 'Enter', shiftKey: false, isComposing: false, keyCode: 229 }), false);
  });

  it('只有最后一条正常回复给「重新生成」，错误给「重试」', function () {
    const list = buildAssistantMessages([
      { role: 'assistant', content: '第一条' },
      { role: 'assistant', content: '第二条' },
    ]);
    assert.equal(list[0].showReroll, false);
    assert.equal(list[1].showReroll, true);

    const [err] = buildAssistantMessages([
      { role: 'assistant', content: '错误：网络失败', error: true, retryable: true },
    ]);
    assert.equal(err.showRetry, true);
    assert.equal(err.showReroll, false);
  });

  it('reuses cached message views until the message changes', function () {
    const cache = createAssistantMessageCache();
    const first = { id: 'a', role: 'assistant', content: '**x**' };
    const second = { id: 'b', role: 'user', content: 'hello' };

    const before = buildAssistantMessages([first, second], cache);
    const after = buildAssistantMessages([first, second], cache);
    assert.equal(before[0], after[0]);
    assert.equal(before[1], after[1]);

    const changed = Object.assign({}, first, { content: '**y**' });
    const next = buildAssistantMessages([changed, second], cache);
    assert.notEqual(before[0], next[0]);
    assert.equal(before[1], next[1]);
    assert.match(next[0].html, /<strong>y<\/strong>/);
  });
});
