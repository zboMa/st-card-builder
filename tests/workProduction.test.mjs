import test from 'node:test';
import assert from 'node:assert/strict';
import {designView,cardOpenings,openingIdsAfter} from '../src/lib/card-builder/workDesign.mjs';
import {delivery,applyDelivery,extractDesign,auditWork} from '../src/lib/card-builder/workProduction.mjs';
import {buildCardJSONFromDraft} from '../src/lib/card-builder/state.mjs';
import {trialInput,trialCases,entryChecks,trialRevision,exportRevision} from '../src/lib/chatRuntime/workLab.mjs';
import {currentValues,matchesRule} from '../src/lib/chatRuntime/workConditions.mjs';
import {missingConditions,writeSelectionNote,readSelectionNote} from '../src/lib/adult/selectionScope.mjs';
import {fromStImportEntry,entryStComment} from '../src/lib/worldbook/worldbookEntryBridge.mjs';
import {variableSource,variableUsage,validateVariables,manualLayout} from '../src/lib/statusBar/manual.mjs';
import {parseInitYaml,renderInitYaml} from '../src/lib/mvu/greetingInit.mjs';
import {needsKeys} from '../src/lib/worldbook/entryChecks.mjs';

function fixture(){
  return {draftId:'clock',charName:'旧表店',charDesc:'还表',firstMes:'这是你的吗？',
    worldbookEntries:[{id:'p',kind:'outline_person',owner:'user',displayName:'林岚',content:'店主，做事仔细。',strategy:'constant',enabled:true,keys:[]}],
    workDesign:{records:[{id:'r',type:'rule',target:'p',title:'开盖前核验',trigger:'打开表盖',action:'先核对寄存票号',effect:'核实后才允许开盖',prompt:'可以打开吗？',requireEntry:'p'}]}};
}
function plan(card) {
  const view=designView(card);
  const p=delivery(card,view,view.records[0]);
  return {...p,id:'r',text:p.replacement};
}
const run=(card,options={},history=[])=>trialInput(card,trialCases(card)[1],options,history);

test('参考笔记不干扰验收，实际落实后出现在试聊与导出，保留手写正文',()=>{
  const card=fixture();
  const updated=structuredClone(card);
  updated.workDesign.idea='想法';
  assert.equal(trialRevision(card),trialRevision(updated));
  assert.equal(exportRevision(card),exportRevision(updated));
  updated.workDesign.records[0].expected='票号';
  assert.notEqual(trialRevision(card),trialRevision(updated));
  assert.equal(exportRevision(card),exportRevision(updated));
  assert.doesNotMatch(JSON.stringify(run(card).messages),/核对寄存票号/);
  assert.equal(plan(card).status,'尚未落实');
  Object.assign(card,applyDelivery(card,plan(card)));
  assert.equal(plan(card).status,'已落实');
  assert.match(JSON.stringify(run(card).messages),/店主，做事仔细。.*核对寄存票号/);
  assert.match(JSON.stringify(buildCardJSONFromDraft(card)),/核对寄存票号/);
  assert.equal(entryChecks(trialCases(card)[1],run(card))[0].pass,true);
  const stale=plan(card);
  card.worldbookEntries[0].content+='\n作者手改';
  assert.equal(plan(card).status,'正文有手改');
  assert.throws(()=>applyDelivery(card,stale),/重新预览/);
  card.workDesign.records[0].action='检查暗记';
  assert.equal(plan(card).status,'双方有变更');
  Object.assign(card,applyDelivery(card,plan(card)));
  assert.match(card.worldbookEntries[0].content,/检查暗记[\s\S]*作者手改/);
  assert.doesNotMatch(card.worldbookEntries[0].content,/寄存票号/);
});

test('从旧卡建立关联、拒绝改系统条目、检测重复',()=>{
  const c=fixture();
  const rows=extractDesign(c,{});
  assert.equal(rows[0].owner,'wb:p');
  assert.equal(extractDesign(c,{records:rows}).length,0);
  c.worldbookEntries.push({...c.worldbookEntries[0],id:'q'});
  assert.ok(auditWork(c,designView(c)).some(x=>x.includes('正文相同')));
  c.worldbookEntries[0].owner='mvu';
  assert.throws(()=>applyDelivery(c,plan(c)),/系统条目/);
});

test('变量条件仅切换已确认的片段，保留普通人设，随 JSONPatch 变化',()=>{
  const c=fixture();
  Object.assign(c.workDesign.records[0],{when:'信任',operator:'>=',threshold:'50'});
  c.worldbookEntries.push({id:'init',comment:'[initvar]变量初始化勿开',content:'信任: 20',enabled:false});
  Object.assign(c,applyDelivery(c,plan(c)));
  const a=run(c);
  assert.match(a.first,/信任.*20/);
  assert.match(JSON.stringify(a.messages),/店主/);
  assert.doesNotMatch(JSON.stringify(a.messages),/寄存票号/);
  const h=[{role:'assistant',content:'<JSONPatch>[{"op":"delta","path":"/信任","value":30}]</JSONPatch>'}];
  assert.equal(currentValues(c.worldbookEntries,a.first,h).信任,50);
  assert.match(JSON.stringify(run(c,{},h).messages),/寄存票号/);
  assert.match(JSON.stringify(run(c,{overrides:{信任:55}}).messages),/寄存票号/);
  assert.equal(run(c).values.信任,20);
  const e=buildCardJSONFromDraft(c).data.character_book.entries[0];
  assert.equal(fromStImportEntry(e).gates.length,1);
});
test('无变量设计表时识别保底和开场变量，手改规则边界不会误删文字',()=>{
  const c=fixture();
  c.greetingInitMain={'关系阶段':'初识'};
  c.worldbookEntries.push({id:'init',comment:'[initvar]变量初始化勿开',content:'信任: 10',enabled:false});
  Object.assign(c.workDesign.records[0],{path:'关系阶段',when:'信任',operator:'>=',threshold:'30'});
  assert.deepEqual(designView(c,c.workDesign,[]).issues,[]);
  const p=plan(c);
  assert.throws(()=>applyDelivery(c,{...p,text:p.text+'改'}),/单独起行/);
  Object.assign(c,applyDelivery(c,p));
  c.worldbookEntries[0].content+='改';
  assert.match(JSON.stringify(run(c).messages),/寄存票号/);
  assert.match(run(c).notes.join(''),/已变动/);
  assert.equal(matchesRule({scope:'event',trigger:'接单',ends:'结单'},{},[{content:'结单后再次接单'}]),true);
});

test('事件持续跨越扫描窗口，出现退出词结束',()=>{
  const c=fixture();
  Object.assign(c.workDesign.records[0],{target:'',scope:'event',trigger:'接单',ends:'结单'});
  Object.assign(c,applyDelivery(c,plan(c)));
  const history=[{role:'user',content:'接单'},...Array.from({length:30},()=>({role:'assistant',content:'稍等。'}))];
  assert.match(JSON.stringify(run(c,{},history).messages),/寄存票号/);
  history.push({role:'user',content:'结单'});
  assert.doesNotMatch(JSON.stringify(run(c,{},history).messages),/寄存票号/);
  assert.equal(matchesRule({when:'x',operator:'!=',threshold:'2'},{}),false);
});

test('开场设计标识与聊天版本分离，移动及删除后关联跟随原项',()=>{
  const c={...fixture(),altGreetings:['清晨','晚间']};
  assert.equal(exportRevision(c),exportRevision({...c,altGreetingIds:['a','b']}));
  const old=cardOpenings(c)[1];
  const patch={altGreetings:['上午','晚间']};
  const next={...c,...patch,altGreetingIds:openingIdsAfter(c,patch)};
  assert.equal(cardOpenings(next)[1].id,old.id);
  assert.notEqual(cardOpenings(next)[1].sessionKey,old.sessionKey);
  assert.equal(openingIdsAfter(next,{altGreetings:['晚间','上午']},[1,0])[1],old.id);
  assert.ok(!openingIdsAfter(next,{altGreetings:['晚间']},[1]).includes(old.id));
});

test('非触发条目不误报，ST 往返保留人物类型，旧前缀不累加',()=>{
  assert.equal(needsKeys({strategy:'constant'}),false);
  assert.equal(needsKeys({enabled:false,strategy:'selective'}),false);
  assert.equal(needsKeys({strategy:'selective',keys:[' ']}),true);
  const e=buildCardJSONFromDraft(fixture()).data.character_book.entries[0];
  assert.equal(fromStImportEntry(e).kind,'outline_person');
  assert.equal(entryStComment(fromStImportEntry({comment:'[小说人物] [人物] 林岚'})),'[小说人物] 林岚');
});

test('按在场名单匹配，允许个人排除，保留备注',()=>{
  const scope={person:'林岚',excludePeople:'顾宁'};
  assert.deepEqual(missingConditions(scope,{person:'林岚、玩家'}),[]);
  assert.equal(missingConditions(scope,{person:'林岚、顾宁'}).length,1);
  assert.deepEqual(readSelectionNote(writeSelectionNote(scope,'备注')),{scope,note:'备注'});
});

test('手填文本经过初始化和开场序列化后保持原类型',()=>{
  const initial={编号:'001',确认:'false',提示:'下一行\n第二行',备注:'null',状态:'"知道"',别名:['甲','乙'],数量:2};
  assert.deepEqual(parseInitYaml(renderInitYaml(initial)),initial);
});

test('手工变量覆盖六种类型、边界和基础排版的隐藏字段',()=>{
  const vars=[{path:'信任',type:'number',default:30,min:0,max:100},{path:'秘密',type:'boolean',default:false,hidden:true},
    {path:'名字',type:'string',default:'林岚'},{path:'背包',type:'array',default:['怀表']},{path:'记录',type:'object',default:{x:1}},
    {path:'阶段',type:'enum',default:'初识',options:['初识','熟悉']}];
  const c={...fixture(),cardBuilderExtensions:{zmer_mvu_design:{variables:vars}}};
  const rows=variableSource(c);
  const list=validateVariables(rows);
  assert.deepEqual(list.map(v=>v.default),vars.map(v=>v.default));
  assert.match(manualLayout(list).customBodyHtml,/信任/);
  assert.doesNotMatch(manualLayout(list).customBodyHtml,/秘密/);
  assert.throws(()=>validateVariables([...rows,rows[0]]),/冲突/);
  assert.throws(()=>validateVariables([{...rows[0],initial:'130'}]),/超出/);
  assert.throws(()=>validateVariables([{...rows[0],path:'__proto__.x'}]),/路径/);
  assert.match(variableUsage(c,rows)[0],/更新规则/);
});
