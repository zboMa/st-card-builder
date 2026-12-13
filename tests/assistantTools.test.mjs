/**
 * AI 助手工具全覆盖执行测试：ASSISTANT_TOOLS + 空参校验 + 桥接缺口
 */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import { ASSISTANT_TOOLS } from '../src/lib/assistant/tools.mjs';
import { createToolExecutor, resolveWorldbookIndex } from '../src/lib/assistant/executor.mjs';
import { STOCK_CHAR_DESC, STOCK_GREETING, STOCK_WB } from '../src/lib/assistant/generationContext.mjs';
import { applyGreetingInitChange, baselineLeavesFromEntries } from '../src/lib/mvu/greetingInit.mjs';

/** 每个工具的最小合法参数（executeConfirmed 直跑，绕过 confirm） */
const TOOL_MIN_ARGS = {
  plan_card_work: { steps: [{ label: '开场', tool: 'expand_greeting' }] },
  review_card: {},
  get_character_fields: {},
  get_character_summary: {},
  get_worldbook_list: {},
  get_worldbook_entry: { index: 0 },
  get_statusbar: {},
  get_novel_workspace: {},
  get_export_preview: {},
  export_card_check: {},
  search_card_content: { query: '测' },
  search_card_history: { query: '测' },
  get_card_history: { messageId: 'm1' },
  search_card_memory: { query: '测' },
  search_novel_passages: { query: '林' },
  list_novel_entities: {},
  get_novel_entity: { target: { id: 'e1' } },
  audit_worldbook: {},
  lint_for_sillytavern: {},
  get_chat_feedback: {},
  list_cards: {},
  get_engine_options: {},
  get_prompt_ids: {},
  get_adult_config: {},
  get_adult_catalog: {},
  novel_list_outputs: {},
  update_character_fields: { fields: { charName: '新名' } },
  replace_character_section: { field: 'charDesc', content: '新描述' },
  expand_character_field: { field: 'charDesc', instruction: STOCK_CHAR_DESC },
  create_worldbook_entry: { entry: { comment: '新条', content: '内容' } },
  update_worldbook_entry: { index: 0, patch: { content: '改' } },
  delete_worldbook_entry: { index: 0 },
  rewrite_greeting: { target: 'main', instruction: STOCK_GREETING },
  expand_greeting: { target: { alternate: 0 }, instruction: STOCK_GREETING },
  update_alternate_greeting: { index: 0, content: '新备选' },
  set_greeting_init: { target: 'main', overrides: { '世界.当前时间': '亥时' } },
  generate_character_draft: {},
  generate_worldbook_skeleton: {},
  generate_worldbook_entry: { instruction: STOCK_WB },
  apply_worldbook_draft: { draftId: 'draft_1' },
  discard_worldbook_draft: { draftId: 'draft_1' },
  organize_worldbook: { apply: false },
  batch_fill_worldbook_keys: {},
  rewrite_worldbook_entry: { target: { index: 0 }, instruction: STOCK_WB },
  expand_worldbook_entry: { target: { index: 0 }, instruction: STOCK_WB },
  fix_from_lint: { apply: false },
  open_module: { view: 'worldbook' },
  open_entity_graph: {},
  apply_patch_bundle: { ops: [{ op: 'get_character_fields', args: {} }] },
  undo_last_bundle: {},
  suggest_fixes: {},
  switch_card: { id: 'draft_a' },
  create_card: { name: '新卡' },
  duplicate_card: {},
  rename_card: { name: '改名' },
  delete_card: { id: 'draft_b' },
  import_card: { cardJson: { charName: '导入', charDesc: '描述', firstMes: 'hi' } },
  set_novel_source: { text: '原文' },
  run_novel_extract_step: { mode: 'split' },
  novel_split_chapters: {},
  novel_extract_characters: {},
  novel_extract_worldbook: {},
  run_novel_rag_index: {},
  run_novel_analyze: {},
  enrich_novel_entity: { target: { id: 'e1' } },
  patch_novel_entity: { target: { id: 'e1' }, patch: { name: '改' } },
  merge_novel_entities: { keep: { id: 'e1' }, drop: { id: 'e2' } },
  sync_novel_entities: {},
  set_novel_adult_mode: { enabled: true },
  set_novel_ntl_mode: { enabled: false },
  set_adult_config: { enabled: true },
  draft_nsfw_statusbar: {},
  generate_corruption_lore: { templateOnly: true, selectedNames: ['测试'] },
  generate_affection_lore: { templateOnly: true, selectedNames: ['测试'] },
  novel_distill_style: {},
  novel_patch_chapters: { action: 'enable', id: 'ch1' },
  novel_expand_character: { target: { name: '林月' }, instruction: STOCK_CHAR_DESC },
  novel_rewrite_character: { target: { id: 'c1' }, instruction: STOCK_CHAR_DESC },
  novel_expand_worldbook: { target: { index: 0 }, instruction: STOCK_WB },
  novel_sync_outputs: { target: 'worldbook' },
  apply_novel_result_to_card: {},
  set_statusbar: { includeProtagonist: true, selectedNames: [] },
  generate_statusbar_variables: {},
  edit_statusbar_variables: { changes: [{ op: 'set', path: '角色.情绪', variable: { default: '平静' } }] },
  generate_statusbar_layout: { revise: false },
  set_engine_options: { skeletonCount: 8 },
  analyze_chat_feedback: {},
  apply_chat_feedback_fixes: { fixes: [{ tool: 'update_character_fields', args: { fields: { charDesc: '试聊反馈补句' } } }] },
  list_promotions: {},
  promote_chat_episode: { novelId: 'novel_test', messageIds: ['m1'] },
  seed_story_graph_from_card: {},
  promote_story_graph_to_card: { novelId: 'novel_test' },
  seed_story_from_novel_entities: {},
};

/** 空参应明确失败（非 read/none 类误操作） */
const EMPTY_ARGS_SHOULD_FAIL = new Set([
  'update_character_fields',
  'replace_character_section',
  'expand_character_field',
  'create_worldbook_entry',
  'update_worldbook_entry',
  'delete_worldbook_entry',
  'update_alternate_greeting',
  'set_greeting_init',
  'open_module',
  'edit_statusbar_variables',
  'novel_patch_chapters',
  'merge_novel_entities',
  'import_card',
  'get_novel_entity',
  'get_worldbook_entry',
  'run_novel_extract_step',
]);

function createFullMockBridge(seed) {
  var state = {
    character: Object.assign({
      charName: '测试',
      charDesc: '描述够长'.repeat(10),
      firstMes: '你好',
      creatorNotes: '',
      wbName: '',
      tags: [],
      altGreetings: ['备选甲', '备选乙'],
    }, (seed && seed.character) || {}),
    worldbook: ((seed && seed.worldbook) || [
      { comment: '条', content: '内容', keys: ['k'], id: 'wb1' },
    ]).slice(),
    mvu: { design: { variables: [{ path: 'stat.hp', label: 'HP' }] } },
    novel: {
      available: true,
      draftCount: 0,
      chapters: [{ id: 'ch1', title: '第一章', enabled: true }],
      characters: [{ id: 'c1', name: '林月', profile: { 'Chinese name': '林月' } }],
      wbEntries: [{ name: '青云宗', content: '短设定', keys: ['青云'] }],
      entities: [
        { id: 'e1', name: '实体甲', type: 'char' },
        { id: 'e2', name: '实体乙', type: 'char' },
      ],
      novelBucket: { sourceText: '原文', chapters: [] },
    },
    cards: [{ id: 'draft_a', name: '卡A', current: true }, { id: 'draft_b', name: '卡B', current: false }],
    engine: { skeletonCount: 6 },
    opened: null,
    snapshots: [],
  };

  return {
    state: state,
    searchCardHistory: async function() { return [{ id: 'm1', text: '测试' }]; },
    getCardHistory: async function(id) { return id === 'm1' ? { id: id, text: '测试' } : null; },
    searchCardMemory: async function() { return [{ id: 'memory1', text: '已确认约束' }]; },
    planCardWork: steps => ({ steps }),
    reviewCard: () => ({ issues: [] }),
    getCharacter: function() {
      return Object.assign({}, state.character, {
        altGreetings: (state.character.altGreetings || []).slice(),
      });
    },
    setCharacter: function(f) {
      Object.assign(state.character, f || {});
      if (Array.isArray(f && f.altGreetings)) state.character.altGreetings = f.altGreetings.slice();
    },
    getWorldbook: function() { return state.worldbook.slice(); },
    setWorldbook: function(e) { state.worldbook = (e || []).slice(); },
    getMvu: function() { return state.mvu; },
    inferMvuVariables: function() {
      return {
        candidates: [
          {
            name: '好感',
            path: '角色.好感度',
            type: 'number',
            initial: 0,
            updateHint: '互动增减',
            source: 'statusbar:affection',
          },
        ],
        corruptionGap: { gap: false, message: '', missingHint: '' },
      };
    },
    upsertMvu: function(d) { state.mvu.design = d; return { count: (d.variables || []).length }; },
    upsertMvuDesign: function(p) {
      state.mvu.design = (p && p.design) || p;
      return { count: (state.mvu.design.variables || []).length, inject: false };
    },
    upsertMvuVariables: function(p) {
      state.mvu.design = (p && p.design) || p;
      return { count: (state.mvu.design.variables || []).length, inject: true };
    },
    clearMvu: function() { state.mvu.design = null; return { cleared: true }; },
    patchMvuNode: function(opts) {
      var vars = (state.mvu.design && state.mvu.design.variables) || [];
      var i = vars.findIndex(function(v) { return v.path === opts.path; });
      if (i < 0) throw new Error('no node');
      vars[i] = Object.assign({}, vars[i], opts.patch || {});
      return { path: opts.path };
    },
    getStatusBar: function() {
      return {
        includeProtagonist: false,
        characters: [{ name: '秦玥', selected: false }],
        moduleFlags: { emotion: true },
        extra: '',
        layoutPrompt: '',
        hasLayout: false,
        variables: [{ path: '角色.情绪', type: 'string', default: '平静', description: '情绪' }],
      };
    },
    setStatusBar: function(patch) {
      state.statusbar = patch;
      return { ok: true };
    },
    generateStatusBarVariables: async function() {
      return { ok: true, variableCount: 1, pathCount: 1 };
    },
    editStatusBarVariables: function(changes) {
      state.edits = changes;
      return { ok: true, variableCount: 1, pathCount: 1 };
    },
    generateStatusBarLayout: async function(revise) {
      return { ok: true, revise: !!revise };
    },
    getNovel: function() { return state.novel; },
    listNovelOutputs: function() {
      return { characters: state.novel.characters, worldbook: [], styleLen: 0 };
    },
    setNovelSource: function(p) {
      state.novel.novelBucket.sourceText = (p && p.text) || '';
      return { sourceLen: String((p && p.text) || '').length };
    },
    runNovelExtract: async function(opts) {
      var mode = (opts && opts.mode) || 'characters';
      if (mode === 'split') return { mode: 'split', chapterCount: 3 };
      if (mode === 'worldbook') return { mode: 'worldbook', draftCount: 2 };
      if (mode === 'style') return { mode: 'style', styleLen: 120 };
      return { mode: 'characters', characterCount: 2 };
    },
    searchNovelPassages: async function(query) {
      return { hits: [{ text: String(query || ''), score: 1 }] };
    },
    listNovelEntities: function() { return state.novel.entities.slice(); },
    getNovelEntity: function(key) {
      return state.novel.entities.find(function(e) {
        return e.id === key || e.name === key;
      }) || null;
    },
    patchNovelEntity: function(opts) {
      return { target: opts.target, patchKeys: Object.keys(opts.patch || {}) };
    },
    mergeNovelEntities: function() { return { merged: true }; },
    runNovelRagIndex: async function() { return { indexed: true }; },
    runNovelAnalyze: async function() { return { analyzed: true }; },
    enrichNovelEntity: async function() { return { enriched: true }; },
    syncNovelEntities: function() { return { synced: true }; },
    syncNovelOutputs: function(opts) {
      return { target: (opts && opts.target) || 'worldbook', applied: 1 };
    },
    applyNovel: function(opts) { return this.syncNovelOutputs(opts); },
    setNovelAdultMode: function(on) { state.novel.adultMode = on; return on; },
    setNovelNtlMode: function(on) { state.novel.ntlMode = on; return on; },
    draftNsfwStatusBar: function() { return { draft: true, variables: [] }; },
    generateCorruptionLore: async function(opts) {
      return {
        ok: true,
        stageNames: ['未触碰', '动摇', '越界', '沉沦', '彻底恶堕'],
        archiveCount: (opts && opts.selectedNames && opts.selectedNames.length) || 1,
        usedAi: false,
        templateOnly: !!(opts && opts.templateOnly),
      };
    },
    generateAffectionLore: async function(opts) {
      return {
        ok: true,
        stageNames: ['陌生', '相识', '亲近', '信赖', '亲密', '灵魂伴侣'],
        archiveCount: (opts && opts.selectedNames && opts.selectedNames.length) || 1,
        usedAi: false,
        templateOnly: !!(opts && opts.templateOnly),
      };
    },
    getNsfwConfig: function() {
      return { enabled: true, corruptionEnabled: true, corruptionPreset: '5' };
    },
    setNsfwConfig: function() { return true; },
    getAdultCatalog: function(a) {
      var base = { flavors: [{ group: '情绪基调', items: [{ id: 'vanilla', label: '经典纯爱', summary: '纯爱向' }] }] };
      if (a && a.withSummary === false) {
        return {
          available: true,
          totalKinds: 1,
          kinds: {
            flavors: [{ group: '情绪基调', items: [{ id: 'vanilla', label: '经典纯爱' }] }],
          },
        };
      }
      return { available: true, totalKinds: 1, kinds: base };
    },
    patchNovelChapters: function(opts) { return { action: opts.action, ok: true }; },
    mutateNovelCharacter: async function(opts) {
      var t = opts.target || opts;
      var ch = state.novel.characters.find(function(c) {
        return c.id === t.id || c.name === t.name;
      });
      if (!ch) throw new Error('人物未找到');
      return { id: ch.id, name: ch.name, mode: opts.mode || 'expand' };
    },
    expandNovelWorldbook: async function(opts) {
      var t = opts.target || opts;
      var list = state.novel.wbEntries || [];
      var idx = t.index != null ? Number(t.index) : list.findIndex(function(e) {
        return e.name === t.name;
      });
      if (idx < 0 || !list[idx]) throw new Error('世界书条目未找到');
      return { index: idx, name: list[idx].name };
    },
    getExportPreview: function() {
      return { name: state.character.charName, worldbookCount: state.worldbook.length };
    },
    exportCardCheck: function() {
      return { ok: true, issues: [], note: '仅校验，不触发下载' };
    },
    auditWorldbook: function() {
      var noKeys = state.worldbook.filter(function(e) { return !e.keys || !e.keys.length; }).length;
      return { total: state.worldbook.length, noKeys: noKeys, skeleton: 0 };
    },
    lintCard: function() {
      return { ok: true, issues: [] };
    },
    getChatFeedback: function() {
      return { messages: [{ id: 'm1', role: 'user', content: 'hi' }], started: true };
    },
    getCurrentDraftId: function() { return 'draft_a'; },
    listPromotions: async function() { return { promotions: [] }; },
    promoteChatEpisode: async function() { return { ok: true, episodeId: 'ep1' }; },
    seedStoryGraphFromCard: async function() { return { ok: true, novelId: 'novel_test', nodeCount: 2 }; },
    promoteStoryGraphToCard: async function() { return { ok: true, added: 1, updated: 0 }; },
    seedStoryFromNovelEntities: async function() { return { ok: true, novelId: 'novel_new', nodeCount: 2 }; },
    analyzeChatFeedback: async function() {
      return { source: 'llm', issues: [], fixes: [] };
    },
    openModule: function(v) { state.opened = v; },
    listCards: function() { return { currentId: 'draft_a', cards: state.cards }; },
    manageCard: async function(action, args) {
      args = args || {};
      if (action === 'import_card' && args.cardJson == null && args.json == null) {
        throw new Error('缺少 cardJson');
      }
      if (action === 'rename_card') return { id: args.id || 'draft_a', name: args.name };
      if (action === 'create_card') return { id: 'draft_new', name: args.name || '未命名' };
      if (action === 'switch_card') return { id: args.id || 'draft_b' };
      if (action === 'delete_card') return { deleted: args.id };
      if (action === 'duplicate_card') return { id: 'draft_dup' };
      if (action === 'import_card') return { id: 'draft_imp', name: args.cardJson.charName || '导入' };
      throw new Error('unknown ' + action);
    },
    getEngineOptions: function() { return Object.assign({ note: '不含 API Key' }, state.engine); },
    setEngineOptions: function(o) {
      if (o.skeletonCount != null) state.engine.skeletonCount = o.skeletonCount;
      return { skeletonCount: state.engine.skeletonCount };
    },
    getPromptIds: function() { return { ids: ['assistantSystem'] }; },
    generateCharacter: async function() { return { charName: '生成' }; },
    generateSkeleton: async function() { return { added: 1 }; },
    generateWorldbookEntry: async function() { return { added: 1 }; },
    applyWorldbookDraft: async function(opts) { return { added: 1, draftId: opts.draftId }; },
    discardWorldbookDraft: async function(opts) { return { discarded: true, draftId: opts.draftId }; },
    organizeWorldbook: async function(opts) { return { applied: opts.apply !== false }; },
    batchFillWorldbookKeys: async function() { return { updated: 1 }; },
    mutateWorldbookEntry: async function(opts) {
      var idx = resolveWorldbookIndex(state.worldbook, opts);
      if (idx < 0) throw new Error('条目未找到');
      return { index: idx, mode: opts.mode || 'expand' };
    },
    expandEntry: async function(opts) {
      return this.mutateWorldbookEntry(Object.assign({}, opts, { mode: 'expand' }));
    },
    expandCharacterField: async function(opts) {
      return { field: opts.field, length: 10 };
    },
    mutateGreeting: async function(opts) {
      return { target: opts.target || 'main', mode: opts.mode || 'rewrite' };
    },
    setGreetingInit: function(opts) {
      var baseline = baselineLeavesFromEntries(state.worldbook);
      if (!Object.keys(baseline).length) baseline = { '世界.当前时间': '08:00' };
      var result = applyGreetingInitChange({
        greetingInitMain: state.character.greetingInitMain,
        greetingInitAlts: state.character.greetingInitAlts,
        altCount: (state.character.altGreetings || []).length,
        baseline: baseline,
      }, opts);
      if (!result.ok) throw new Error(result.error);
      state.character.greetingInitMain = result.greetingInitMain;
      state.character.greetingInitAlts = result.greetingInitAlts;
      return { target: result.target, overrides: result.overrides, cleared: result.cleared };
    },
    captureSnapshot: function() {
      return {
        character: Object.assign({}, state.character),
        worldbook: state.worldbook.slice(),
        novel: JSON.parse(JSON.stringify(state.novel.novelBucket)),
        at: Date.now(),
      };
    },
    restoreSnapshot: function(s) {
      state.character = Object.assign({}, s.character);
      state.worldbook = (s.worldbook || []).slice();
      if (s.novel) state.novel.novelBucket = s.novel;
    },
  };
}

function createExecutorWithStack(bridge) {
  var stack = [];
  return {
    stack: stack,
    ex: createToolExecutor(bridge, {
      pushSnapshot: function(s) { stack.push(s); },
      popSnapshot: function() { return stack.pop(); },
    }),
  };
}

describe('assistant tools execution audit', function() {
  it('注册表与 TOOL_MIN_ARGS 一一对应', function() {
    assert.equal(Object.keys(TOOL_MIN_ARGS).length, ASSISTANT_TOOLS.length);
    ASSISTANT_TOOLS.forEach(function(t) {
      assert.ok(TOOL_MIN_ARGS[t.name], '缺少最小参数映射: ' + t.name);
    });
  });

  for (var ti = 0; ti < ASSISTANT_TOOLS.length; ti++) {
    (function(toolMeta) {
      it('execute: ' + toolMeta.name, async function() {
        var bridge = createFullMockBridge();
        var ctx = createExecutorWithStack(bridge);
        var args = Object.assign({}, TOOL_MIN_ARGS[toolMeta.name]);

        if (toolMeta.name === 'undo_last_bundle') {
          ctx.stack.push(bridge.captureSnapshot());
        }

        var r = await ctx.ex.executeConfirmed(toolMeta.name, args);
        if (toolMeta.name === 'generate_character_draft' || toolMeta.name === 'generate_worldbook_skeleton') {
          assert.equal(r.ok, false, toolMeta.name + ' 应拒绝一次写完');
          assert.match(r.error, /逐篇生成/);
          return;
        }
        assert.equal(r.ok, true, toolMeta.name + ' 失败: ' + (r.error || ''));
      });
    })(ASSISTANT_TOOLS[ti]);
  }

  it('patch_novel_entity 缺 patch 时不泄漏 target', async function() {
    var captured = null;
    var bridge = createFullMockBridge();
    bridge.patchNovelEntity = function(opts) {
      captured = opts;
      return { ok: true };
    };
    var ex = createToolExecutor(bridge);
    var r = await ex.executeConfirmed('patch_novel_entity', { target: { id: 'e1' } });
    assert.equal(r.ok, true);
    assert.deepEqual(captured.patch, {});
    assert.deepEqual(captured.target, { id: 'e1' });

    var r2 = await ex.executeConfirmed('patch_novel_entity', {
      target: { id: 'e1' },
      patch: { name: '改' },
    });
    assert.equal(r2.ok, true);
    assert.deepEqual(captured.patch, { name: '改' });
    assert.ok(!('target' in captured.patch));
  });

  it('update_worldbook_entry 支持多索引补丁', async function() {
    var bridge = createFullMockBridge({
      worldbook: [
        { comment: '甲', content: '一', keys: [], id: 'w1' },
        { comment: '乙', content: '二', keys: [], id: 'w2' },
        { comment: '丙', content: '三', keys: [], id: 'w3' },
      ],
    });
    var ex = createToolExecutor(bridge);
    var r = await ex.executeConfirmed('update_worldbook_entry', {
      indices: [0, 2],
      patch: { content: '改', keys: 'k1, k2' },
    });
    assert.equal(r.ok, true);
    assert.deepEqual(r.data.indices, [0, 2]);
    assert.equal(bridge.getWorldbook()[0].content, '改');
    assert.equal(bridge.getWorldbook()[1].content, '二');
    assert.equal(bridge.getWorldbook()[2].content, '改');
    assert.deepEqual(bridge.getWorldbook()[0].keys, ['k1', 'k2']);
  });

  it('create/get_worldbook_entry 返回 AI 形 comment+type', async function() {
    var bridge = createFullMockBridge({ worldbook: [] });
    var ex = createToolExecutor(bridge);
    var cr = await ex.executeConfirmed('create_worldbook_entry', {
      entry: { comment: '北境', content: '苦寒之地', type: 'location', keys: ['北境'] },
    });
    assert.equal(cr.ok, true);
    assert.equal(cr.data.added, 1);
    assert.equal(cr.data.entries[0].comment, '北境');
    assert.equal(cr.data.entries[0].type, 'location');
    assert.equal(bridge.getWorldbook()[0].kind, 'outline_location');
    assert.equal(bridge.getWorldbook()[0].owner, 'user');

    var gr = await ex.executeConfirmed('get_worldbook_entry', { index: 0 });
    assert.equal(gr.ok, true);
    assert.equal(gr.data.entry.comment, '北境');
    assert.equal(gr.data.entry.type, 'location');
  });

  it('get_adult_catalog 返回分组目录并可去摘要', async function() {
    var bridge = createFullMockBridge();
    var ex = createToolExecutor(bridge);
    var r = await ex.executeConfirmed('get_adult_catalog', {});
    assert.equal(r.ok, true);
    assert.equal(r.data.available, true);
    assert.equal(r.data.kinds.flavors[0].items[0].id, 'vanilla');
    var r2 = await ex.executeConfirmed('get_adult_catalog', { withSummary: false });
    assert.equal(r2.ok, true);
    assert.ok(!('summary' in r2.data.kinds.flavors[0].items[0]));
  });

  it('空参应失败的工具', async function() {    var bridge = createFullMockBridge();
    var ex = createToolExecutor(bridge);
    for (var i = 0; i < ASSISTANT_TOOLS.length; i++) {
      var name = ASSISTANT_TOOLS[i].name;
      if (!EMPTY_ARGS_SHOULD_FAIL.has(name)) continue;
      var r = await ex.executeConfirmed(name, {});
      assert.equal(r.ok, false, name + ' 空参应失败');
      assert.ok(r.error, name + ' 应有 error 信息');
    }
  });

  it('桥接缺失时返回明确错误', async function() {
    var bare = {
      getCharacter: function() { return {}; },
      setCharacter: function() {},
      getWorldbook: function() { return []; },
      setWorldbook: function() {},
    };
    var ex = createToolExecutor(bare);
    var cases = [
      ['search_novel_passages', { query: 'x' }, /小说检索桥接未就绪/],
      ['list_novel_entities', {}, /知识库桥接未就绪/],
      ['list_cards', {}, /多卡桥接未就绪/],
      ['expand_character_field', { field: 'charDesc', instruction: STOCK_CHAR_DESC }, /角色字段扩写桥接未就绪/],
      ['rewrite_greeting', { target: 'main', instruction: STOCK_GREETING }, /开场白桥接未就绪/],
      ['set_greeting_init', { target: 'main', overrides: { '世界.当前时间': '亥时' } }, /开场初始值桥接未就绪/],
    ];
    for (var ci = 0; ci < cases.length; ci++) {
      var c = cases[ci];
      var r = await ex.executeConfirmed(c[0], c[1]);
      assert.equal(r.ok, false);
      assert.match(r.error, c[2]);
    }
  });

  it('set_greeting_init 合并到对应开场，没有保底时拒绝', async function() {
    var state = {
      greetingInitMain: {},
      greetingInitAlts: [{}],
      altCount: 1,
      baseline: { '世界.当前时间': '08:00', '世界.当前地点': '大厅' },
    };
    var bridge = createFullMockBridge();
    bridge.setGreetingInit = function(opts) {
      var result = applyGreetingInitChange(state, opts);
      if (!result.ok) throw new Error(result.error);
      state.greetingInitMain = result.greetingInitMain;
      state.greetingInitAlts = result.greetingInitAlts;
      return { target: result.target, overrides: result.overrides, cleared: result.cleared };
    };
    var ex = createToolExecutor(bridge);
    var main = await ex.executeConfirmed('set_greeting_init', {
      target: 'main',
      overrides: { '世界.当前时间': '亥时' },
    });
    assert.equal(main.ok, true);
    assert.deepEqual(main.data.overrides, { '世界.当前时间': '亥时' });
    var alt = await ex.executeConfirmed('set_greeting_init', {
      target: { alternate: 0 },
      overrides: '世界.当前地点=水榭',
    });
    assert.equal(alt.ok, true);
    assert.deepEqual(state.greetingInitAlts[0], { '世界.当前地点': '水榭' });
    assert.deepEqual(state.greetingInitMain, { '世界.当前时间': '亥时' });

    state.baseline = {};
    var refused = await ex.executeConfirmed('set_greeting_init', {
      target: 'main',
      overrides: { '世界.当前时间': '子时' },
    });
    assert.equal(refused.ok, false);
    assert.match(refused.error, /请先生成变量/);
    assert.deepEqual(state.greetingInitMain, { '世界.当前时间': '亥时' });
  });
});
