import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  normalizeIntentBrief,
  limitsForEntry,
  checkEntries,
  briefToPrompt,
  splitContract,
} from '../src/lib/assistant/intentBrief.mjs';
import { DEFAULT_PROMPTS, PROMPT_META } from '../src/lib/promptStore.mjs';

function baseEntry(title, content, type = 'person') {
  return { comment: title, content, keys: [title], strategy: 'selective', type };
}

describe('intentBrief', function() {
  it('人物默认拆基础与成人向，且上限翻倍', function() {
    var brief = normalizeIntentBrief({
      goal: '写林这个人',
      target: { type: 'person', title: '林' },
    }, { adultOn: true });
    assert.equal(brief.split.policy, 'person_base_nsfw');
    assert.equal(brief.split.maxParts, 2);
    assert.equal(limitsForEntry(baseEntry('人物基础｜林', 'x'), brief).max, 2000);
    assert.equal(limitsForEntry(baseEntry('人物成人向｜林', 'x'), brief).max, 1800);
    assert.match(splitContract(brief), /2000|1800/);
  });

  it('人物成人向开启时必须同时有基础与成人向', function() {
    var brief = normalizeIntentBrief({
      goal: '写林这个人',
      target: { type: 'person', title: '林' },
    }, { adultOn: true });
    var onlyBase = checkEntries([baseEntry('人物基础｜林', '身份、外貌与关系')], brief, { adultOn: true });
    assert.equal(onlyBase.pass, false);
    assert.ok(onlyBase.hard.some(function(x) { return x.indexOf('缺少基础条或成人向条') >= 0; }));
    var both = checkEntries([
      baseEntry('人物基础｜林', '身份、外貌与关系'),
      baseEntry('人物成人向｜林', '成人向互动与 Limits'),
    ], brief, { adultOn: true });
    assert.equal(both.pass, true);
  });

  it('AdultMode 关闭时拒绝成人向人物条', function() {
    var brief = normalizeIntentBrief({
      goal: '写林这个人',
      target: { type: 'person', title: '林' },
    }, { adultOn: false });
    var result = checkEntries([baseEntry('人物成人向｜林', '成人向互动')], brief, { adultOn: false });
    assert.equal(result.pass, false);
    assert.ok(result.hard.some(function(x) { return x.indexOf('不应生成成人向人物条') >= 0; }));
  });

  it('非人物条目默认 2000 字硬上限，超限拒绝', function() {
    var brief = normalizeIntentBrief({
      goal: '写魔法体系',
      target: { type: 'worldview', title: '魔法体系' },
    }, { adultOn: false });
    var ok = checkEntries([baseEntry('世界设定｜魔法体系｜来源', 'x'.repeat(2000), 'worldview')], brief, { adultOn: false });
    assert.equal(ok.pass, true);
    var tooLong = checkEntries([baseEntry('世界设定｜魔法体系｜来源', 'x'.repeat(2001), 'worldview')], brief, { adultOn: false });
    assert.equal(tooLong.pass, false);
    assert.ok(tooLong.hard.some(function(x) { return x.indexOf('超长') >= 0; }));
  });

  it('物品/能力 1600、事件 2400、常数 1200 硬上限', function() {
    var item = normalizeIntentBrief({ goal: '写物品', target: { type: 'item', title: '剑' } }, { adultOn: false });
    var event = normalizeIntentBrief({ goal: '写事件', target: { type: 'event', title: '战事' } }, { adultOn: false });
    var constant = normalizeIntentBrief({ goal: '写常数', target: { type: 'constant', title: '常数' } }, { adultOn: false });
    assert.equal(checkEntries([baseEntry('物品｜剑', 'x'.repeat(1600), 'item')], item, {}).pass, true);
    assert.equal(checkEntries([baseEntry('物品｜剑', 'x'.repeat(1601), 'item')], item, {}).pass, false);
    assert.equal(checkEntries([baseEntry('事件｜战事', 'x'.repeat(2400), 'event')], event, {}).pass, true);
    assert.equal(checkEntries([baseEntry('事件｜战事', 'x'.repeat(2401), 'event')], event, {}).pass, false);
    assert.equal(checkEntries([baseEntry('常数', 'x'.repeat(1200), 'constant')], constant, {}).pass, true);
    assert.equal(checkEntries([baseEntry('常数', 'x'.repeat(1201), 'constant')], constant, {}).pass, false);
  });

  it('重复标题与排除项硬失败', function() {
    var brief = normalizeIntentBrief({
      goal: '写林',
      target: { type: 'person', title: '林' },
      mustNot: ['主角'],
    }, { adultOn: true });
    var result = checkEntries([
      baseEntry('人物基础｜林', '身份与关系'),
      baseEntry('人物基础｜林', '主角相关'),
      baseEntry('人物成人向｜林', '成人向互动'),
    ], brief, { adultOn: true });
    assert.equal(result.pass, false);
    assert.ok(result.hard.some(function(x) { return x.indexOf('标题重复') >= 0; }));
    assert.ok(result.hard.some(function(x) { return x.indexOf('出现禁用内容') >= 0; }));
  });

  it('brief 渲染包含目标、必须与用户原话', function() {
    var brief = normalizeIntentBrief({
      goal: '写黑市行会',
      target: { type: 'faction', title: '黑市行会' },
      must: ['地下交易'],
      sourceQuotes: ['不要写成地点'],
    }, { adultOn: false });
    var text = briefToPrompt(brief);
    assert.match(text, /黑市行会/);
    assert.match(text, /地下交易/);
    assert.match(text, /不要写成地点/);
  });

  it('人物分部请求不会被提示成再拆两条', function() {
    var baseBrief = normalizeIntentBrief({
      goal: '写林的基础',
      target: { type: 'person', title: '人物基础｜林' },
      split: { policy: 'single' },
    }, { adultOn: true });
    var nsfwBrief = normalizeIntentBrief({
      goal: '写林的成人向',
      target: { type: 'person', title: '人物成人向｜林' },
      split: { policy: 'single' },
    }, { adultOn: true });
    assert.match(splitContract(baseBrief), /只写「人物基础」/);
    assert.match(splitContract(nsfwBrief), /只写「人物成人向」/);
  });

  it('拆条提示词与元数据已注册', function() {
    assert.match(DEFAULT_PROMPTS.assistantIntentBrief, /brief/);
    assert.match(DEFAULT_PROMPTS.wbIntentCheck, /2000|1800/);
    assert.ok(PROMPT_META.some(function(m) { return m.id === 'assistantIntentBrief'; }));
    assert.ok(PROMPT_META.some(function(m) { return m.id === 'wbIntentCheck'; }));
  });
});
