<script setup>
import WorkDelivery from './WorkDelivery.vue';
import { delivery, extractDesign, auditWork, reviewRequest, titleOf } from '../../lib/card-builder/workProduction.mjs';
import WorkExamples from './WorkExamples.vue';
import WorkLab from './WorkLab.vue';
import WorkVersions from './WorkVersions.vue';
import { needsKeys } from '../../lib/worldbook/entryChecks.mjs';
import { trialRevision, exportRevision } from '../../lib/chatRuntime/workLab.mjs';
import { buildExportChecklist } from '../../lib/card-builder/exportChecklist.mjs';
import { computeCardProgress } from '../../lib/card-builder/cardProgress.mjs';
import { computed, ref, watch, toRaw, shallowRef, onMounted, onUnmounted } from 'vue';
import { useStore } from '@nanostores/vue';
import { stateVersion, cardState } from '../../lib/store/cardStore.mjs';
import { briefFields, categories, awareness, normalizeDesign, designView, designImpact, productionRequest } from '../../lib/card-builder/workDesign.mjs';
import { appFeedback } from '../../lib/ui/appMessage.mjs';
import { assistantApi } from '../../lib/assistant/assistantBridge.mjs';

const version = useStore(stateVersion);
const snapshot = computed(() => {
  version.value;
  return { ...cardState() };
});
const cardId = computed(() => snapshot.value.draftId);
const draft = ref(normalizeDesign());
const original = ref('');
const tab = ref('idea');
const selected = ref('');
const changed = computed(() => JSON.stringify(draft.value) !== original.value);
const variables = computed(() => snapshot.value.cardBuilderExtensions?.zmer_mvu_design?.variables || []);
const view = computed(() => designView(snapshot.value, draft.value, variables.value));
const list = computed(() => draft.value.records.filter(r => r.type === tab.value));
const record = computed(() => list.value.find(r => r.id === selected.value) || list.value[0]);
const row = computed(() => view.value.records.find(r => r.id === record.value?.id));
const impact = computed(() => designImpact(snapshot.value, draft.value, record.value?.id));
const pages = { idea:'创作设计', lab:'试玩与复测', versions:'分支与合并', samples:'样稿与偏好' };
const placeholders = {
  idea:'例如，两名证人各自记得同一晚的不同结局。',
  player:'玩家以什么身份入场，想得到什么？',
  loop:'例如，走访证人，核对证词，再带着疑点追问。',
  tension:'哪些目标互相冲突？选择一方会失去什么？',
  boundaries:'记录不可改动的事实、语气或叙事边界。',
};
const page = computed(() => categories[tab.value] ? 'idea' : tab.value);
const tabs = { idea: '概览', ...categories };
const empty = () => ({branches:[],reports:[]});
const local=shallowRef(empty());
const rev=computed(()=>trialRevision(snapshot.value));
const results=ref(null);
const progress=computed(()=>computeCardProgress(snapshot.value,{
  playtested:local.value.playtested===rev.value, exportChecked:local.value.exportChecked===exportRevision(snapshot.value),
}));
let sequence=0;
async function refresh() {
  const id=cardId.value, token=++sequence;
  if (!id || !window.__workDesign__) return;
  try {
    const data = await window.__workDesign__.local(id);
    if (sequence===token && id===cardId.value) local.value=data;
  } catch { appFeedback(null,{level:'error',message:'本机分支和试玩记录读取失败。'}); }
}
onMounted(()=>{window.addEventListener('card-work-changed',refresh);refresh();});
onUnmounted(()=>window.removeEventListener('card-work-changed',refresh));
watch(cardId,()=>{local.value=empty(); refresh();});
watch(rev,()=>{results.value=null;});
function checkDelivery() {
  const card=snapshot.value;
  results.value=window.__assistantCardApi__?.exportCheck?.() ?? buildExportChecklist({...card,worldbookCount:entries.value.length,
    worldbookNoKeys:entries.value.filter(needsKeys).length,
    hasAvatar:!!(card.activeAvatarId||card.avatarBase64||card.avatarInIdb)});
  if (results.value.ok) window.__workDesign__.evidence(cardId.value,'exportChecked');
}
const entries = computed(() => snapshot.value.worldbookEntries || []);
function reset() {
  draft.value = normalizeDesign(cardState().workDesign);
  original.value = JSON.stringify(draft.value);
  selected.value = '';
}
// Pending form edits belong to one card and survive switching cards in this tab.
const pending = new Map();
watch(cardId, (id,previous) => {
  if (previous && changed.value) pending.set(previous, { data:draft.value, original:original.value });
  const form = pending.get(id);
  reset();
  if (form) {
    draft.value = form.data;
    original.value = form.original;
    pending.delete(id);
  }
  tab.value = 'idea';
}, { immediate: true });
watch(() => snapshot.value.workDesign, () => {
  if (changed.value) return;
  const id=selected.value;
  reset();
  if (draft.value.records.some(r=>r.id===id)) selected.value=id;
});
function add() {
  const id = crypto.randomUUID();
  draft.value.records.push(normalizeDesign({ records: [{ id, type: tab.value }] }).records[0]);
  selected.value = id;
}
function edit(id) {
  tab.value = draft.value.records.find(r => r.id === id).type;
  selected.value = id;
}
function remove() {
  draft.value.records = draft.value.records.filter(r => r.id !== record.value.id);
  selected.value = '';
}
async function save() {
  if (!window.__workDesign__) return;
  const data = normalizeDesign(toRaw(draft.value));
  const source = cardId.value;
  const saved = await window.__workDesign__?.save(source, original.value, data);
  if (saved && source === cardId.value) original.value = JSON.stringify(data);
  if (saved && source !== cardId.value) pending.delete(source);
}
const audit=computed(()=>auditWork(snapshot.value,view.value));
const plans=computed(()=>view.value.records.map(r=>({r,status:delivery(snapshot.value,view.value,r).status})));
const candidates=computed(()=>extractDesign(snapshot.value,draft.value));
const quotes=computed(()=>view.value.records.filter(r=>r.traits.quote).map(r=>({name:view.value.cast.find(c=>c.id===r.owner)?.name||r.title,text:r.traits.quote})));
const tasks=['构思与玩法推演','人物动机和对白辨识度','世界书规划与缺漏','设定矛盾与重复','变量与条件','互动价值与文风','局部修改与保留清单'];
function review(task) {
  assistantApi.setMode('assistant');
  assistantApi.setInput(reviewRequest(task,view.value,audit.value));
  window.__openAssistantSheet__?.();
  appFeedback(null,{level:'success',message:'任务已放入助手输入框，请核对后发送'});
}
function compose() {
  const text = row.value ? productionRequest(snapshot.value,row.value)
    : '根据已保存的作品设计，先提出制作方案。标明人物、开场、规则和需要跟踪的变量，等我确认再改卡。';
  assistantApi.setMode('assistant');
  assistantApi.setInput(text);
  window.__openAssistantSheet__?.();
  appFeedback(null,{level:'success',message:'已放入助手输入框，可核对后发送'});
}
</script>

<template>
  <section class="panel work-design">
    <header class="panel-header">
      <h2>作品设计</h2>
      <span class="card-title" :title="snapshot.charName">{{ snapshot.charName || '未命名' }}</span>
      <div v-if="changed" class="line">
        <span class="ui-meta" role="status">尚未保存</span>
        <button class="btn-inline" @click="reset">放弃改动</button>
        <button class="btn-inline btn-primary" @click="save">保存设计</button>
      </div>
    </header>
    <p v-if="!cardId" class="ui-empty-tip">请先创建或打开角色卡。</p>
    <template v-else>
      <nav class="ui-tabs" aria-label="制卡工作区">
        <button v-for="(label,key) in pages" :key="key" class="ui-tabs__tab" :class="{'is-active':page===key}"
          :aria-pressed="page===key" @click="tab=key">{{ label }}</button>
      </nav>
      <nav v-if="page==='idea'" class="topics" aria-label="作品设计视角">
        <button v-for="(label,key) in tabs" :key="key" :aria-pressed="tab===key" @click="tab=key">{{ label }}</button>
      </nav>
      <template v-if="tab === 'idea'">
        <div class="overview line">
          <span>人物 <b>{{ view.cast.length - 1 }}</b></span>
          <span>开场 <b>{{ view.openings.filter(o => o.text.trim()).length }}</b></span>
          <span>世界书 <b>{{ entries.length }}</b></span>
          <span>设计 <b>{{ view.records.length }}</b></span>
          <span class="spacer"></span>
          <span :class="{done:progress.signals.playtested}">{{ progress.signals.playtested?'已试玩':'待试玩' }}</span>
          <span :class="{done:progress.signals.exportChecked}">{{ progress.signals.exportChecked?'已检查':'待检查' }}</span>
          <button v-if="!changed" class="btn-inline" @click="checkDelivery">检查导出</button>
        </div>
        <details v-if="results" open>
          <summary>{{ results.summary }}</summary>
          <p v-for="item in results.items" :key="item.id">{{ item.message }}</p>
        </details>
        <details v-if="view.issues.length" class="issues">
          <summary>{{ view.issues.length }} 项设计待核对</summary>
          <p v-for="issue in view.issues" :key="issue.id+issue.text" class="line">{{ issue.text }}
            <button class="btn-inline" @click="edit(issue.id)">定位</button></p>
        </details>
        <details open>
          <summary>设计落实 · {{ plans.filter(p=>p.status==='已落实').length }} 项已写入</summary>
          <p v-if="!plans.length" class="ui-hint">可先写设定，也可以从下方的世界书导入人物和规则。</p>
          <div v-for="{r,status} in plans" :key="r.id" class="line work-row">
            <span class="ui-meta">{{ categories[r.type] }}</span><strong>{{ r.title || '未命名' }}</strong>
            <span class="spacer"></span><span class="ui-status-tip" :class="status==='已落实'?'is-ok':'is-warn'">{{ status }}</span>
            <button class="btn-inline" @click="edit(r.id)">查看与落实</button>
          </div>
        </details>
        <details>
          <summary>世界书规划与检查 · {{ entries.length }} 条，{{ audit.length }} 项建议</summary>
          <p class="ui-hint">常驻内容每轮占用上下文。临时事件可按关键词触发。已有正文只建立关联，未能确定的意图留作参考。</p>
          <p class="attention" v-for="(item,i) in audit" :key="i">{{ item }}</p>
          <div class="line">
            <button class="btn-inline" v-if="candidates.length" @click="draft.records.push(...candidates)">从已有条目建立 {{ candidates.length }} 项草稿</button>
            <button class="btn-inline" @click="review('从现有卡提取关系、秘密、认知、行为、事件与变量，标注原文证据，指出缺失内容并规划条目职责')">请助手分析已有卡</button>
          </div>
          <div class="work-row" v-for="e in entries" :key="e.id">
            <div class="line"><strong>{{titleOf(e)}}</strong><span class="ui-meta">{{e.enabled===false?'停用':e.strategy==='constant'?'常驻':e.keys?.join('、') || '无触发词'}} · {{e.content?.length||0}} 字</span><span class="spacer"></span>
              <button v-if="candidates.some(r=>r.target===String(e.id))" class="btn-inline" @click="draft.records.push(candidates.find(r=>r.target===String(e.id)))">建立设计</button>
            </div>
            <p class="ui-meta">{{e.job||'未注明职责'}} · {{ e.reads || '未指定读取变量' }}</p>
          </div>
        </details>
        <details v-if="quotes.length"><summary>对白辨识 · 隐去姓名对读</summary>
          <details v-for="(q,i) in quotes" :key="i"><summary>{{q.text}}</summary>{{q.name}}</details>
        </details>
        <details><summary>创作助手 · 选择任务后核对再发送</summary>
          <div class="line"><button class="btn-inline" v-for="task in tasks" :key="task" @click="review(task)">{{ task }}</button></div>
        </details>
        <div class="grid brief">
          <label v-for="(label,key) in briefFields" :key="key">{{ label }}
            <textarea class="ui-input" v-model="draft[key]" :rows="key==='idea' ? 2 : 3" :placeholder="placeholders[key]"></textarea>
          </label>
        </div>
        <p class="ui-meta">设计随草稿保存，供助手创作参考。导出角色卡时不含这些笔记。</p>
        <details v-if="snapshot.retainedST && Object.keys(snapshot.retainedST).length">
          <summary>导出保留的原卡字段</summary><p>{{ Object.keys(snapshot.retainedST).join('、') }}</p>
        </details>
        <details v-if="view.records.length"><summary>整卡设定一览</summary>
          <p v-for="r in view.records" :key="r.id">{{ r.line }} <button class="btn-inline" @click="edit(r.id)">编辑</button></p>
        </details>
      </template>
      <p v-else-if="changed && !categories[tab]" class="ui-meta">请先保存或放弃本轮修改，再使用已保存的卡面。</p>
      <WorkExamples v-else-if="tab==='samples'" :key="'samples:'+cardId" :card="snapshot" />
      <WorkLab v-else-if="tab==='lab'" :key="'lab:'+cardId" :card="snapshot" :local="local" />
      <WorkVersions v-else-if="tab==='versions'" :key="'versions:'+cardId" :card="snapshot" :local="local" />
      <template v-else-if="categories[tab]">
        <div class="line picker">
          <select v-if="record" class="ui-input cs-native-skip" :value="record.id" @change="selected = $event.target.value" aria-label="选择设计">
            <option v-for="(r,i) in list" :key="r.id" :value="r.id">{{ r.title || '未命名 ' + (i+1) }}</option>
          </select>
          <button class="btn-inline" @click="add">新增{{ tabs[tab] }}</button>
          <button v-if="record" class="btn-inline" @click="remove">移除此项</button>
        </div>
        <p v-if="!record" class="ui-empty-tip">尚无{{ tabs[tab] }}。新增一项后可以查看它与正文、开场和其他设定的联系。</p>
        <template v-else>
          <div class="grid">
            <label>{{ tab === 'secret' ? '秘密的真实内容' : '名称' }}<input type="text" class="ui-input" v-model="record.title" /></label>
            <label>适用开场
              <select class="ui-input cs-native-skip" v-model="record.opening"><option value="">{{tab === 'scene' ? '请选择开场' : '通用'}}</option>
                <option v-for="o in view.openings" :key="o.index" :disabled="o.ambiguous" :value="o.id">{{ o.label }} · {{ o.text.slice(0,32) }}{{ o.ambiguous ? '（重复）' : '' }}</option>
              </select>
            </label>
            <template v-if="tab !== 'secret'">
              <label v-for="field in ['owner','peer']" :key="field">{{ field==='owner' ? '行动者' : '面向谁' }}
                <select class="ui-input cs-native-skip" v-model="record[field]"><option value="">未指定</option>
                  <option v-for="c in view.cast" :key="c.id" :value="c.id">{{ c.name }}</option>
                </select>
              </label>
            </template>
            <template v-else>
              <label v-for="c in view.cast" :key="c.id">{{ c.name }}的认知
                <select class="ui-input cs-native-skip" :value="record.knowledge[c.id] || ''" @change="$event.target.value ? record.knowledge[c.id]=$event.target.value : delete record.knowledge[c.id]">
                  <option value="">未设定</option><option v-for="level in awareness" :key="level">{{ level }}</option>
                </select>
              </label>
              <button v-for="key in Object.keys(record.knowledge).filter(k => !view.cast.some(c => c.id === k))" :key="key" class="btn-inline" @click="delete record.knowledge[key]">移除已失效的人物引用</button>
            </template>
          </div>
          <div class="sequence grid">
            <label>{{ tab==='person' ? '欲望与压力来源' : tab==='scene' ? '时间、地点与初始局面' : '触发条件' }}
              <textarea class="ui-input" v-model="record.trigger" rows="3"></textarea>
            </label>
            <label>{{ tab==='secret' ? '透露方式与隐瞒边界' : tab==='scene' ? '玩家的第一个选择' : '具体行为与反馈' }}
              <textarea class="ui-input" v-model="record.action" rows="3"></textarea>
            </label>
            <label>后果与下一次变化<textarea class="ui-input" v-model="record.effect" rows="3"></textarea></label>
          </div>
          <div class="grid">
            <label>跟踪变量路径<input type="text" list="workPaths" class="ui-input" v-model.trim="record.path" placeholder="可选，如 角色.警觉" /></label>
            <label>关联世界书
              <select class="ui-input cs-native-skip" v-model="record.target"><option value="">未关联 · 落实时新建</option>
                <option v-for="e in entries" :key="e.id" :value="String(e.id)">{{ e.comment || e.displayName || e.id }}</option>
              </select>
            </label>
          </div>
          <datalist id="workPaths"><option v-for="v in variables" :key="v.path" :value="v.path" /></datalist>
          <WorkDelivery :key="cardId+record.id" :card="snapshot" :record="record" :row="row" :view="view" :dirty="changed" :variables="variables" @review="review"/>
          <details><summary>试玩要求</summary>
            <div class="grid">
              <label v-for="key in ['requireEntry','excludeEntry']" :key="key">{{ key==='requireEntry'?'需激活条目':'不可激活条目' }}
                <select class="ui-input cs-native-skip" v-model="record[key]"><option value="">不检查</option><option v-for="e in entries" :value="String(e.id)" :key="e.id">{{titleOf(e)}}</option></select>
              </label>
            </div>
            <label>玩家会说什么<textarea class="ui-input" v-model="record.prompt" rows="2"></textarea></label>
            <div class="grid"><label>回复需包含<input type="text" class="ui-input" v-model="record.expected" /></label>
              <label>不应出现<input type="text" class="ui-input" v-model="record.avoid" /></label></div>
          </details>
          <p v-for="i in view.issues.filter(i=>i.id===record.id)" :key="i.text" role="status">{{ i.text }}</p>
          <details open><summary>修改影响 · {{ impact.length }} 处</summary>
            <p v-for="(i,n) in impact" :key="n">{{ i.label }} · {{ i.reason }}</p>
          </details>
        </template>
      </template>
      <footer v-if="tab==='idea' || record" class="line">
        <span v-if="changed" class="ui-meta">切卡会暂存本页编辑，刷新或关闭前请保存。</span>
        <button v-else-if="!record || !view.issues.some(i=>i.id===record.id)" class="btn-inline btn-primary" @click="compose">{{ record ? '交给助手生成草稿' : '让助手规划制卡' }}</button>
      </footer>
    </template>
  </section>
</template>

<style>
/* Shared only by the four sections of the design workspace. */
.work-design {
  container: design / inline-size;
  min-width: 0;
  overflow-wrap: anywhere;
  color: var(--color-text-secondary);
  font-size: .875rem;
  line-height: 1.6;
}
.work-design .panel-header { flex-wrap: wrap; margin-bottom: var(--space-4); }
.work-design .panel-header h2 { margin: 0; }
.work-design .card-title {
  flex: 1 1 6rem;
  min-width: 0;
  font-size: .83rem;
  color: var(--color-text-muted);
  white-space: nowrap;
  text-overflow: ellipsis;
  overflow: hidden;
}
.work-design .ui-tabs { display: grid; grid-template-columns: repeat(4,minmax(0,1fr)); margin-bottom: var(--space-4); }
.work-design .ui-tabs__tab { font-size: .84rem; padding: .56rem .2rem; }
.work-design .topics {
  display: flex;
  flex-wrap: wrap;
  gap: 0 var(--space-5);
  margin-bottom: var(--space-4);
  border-bottom: 1px solid var(--color-border);
}
.work-design .topics button {
  background: none;
  border: 0;
  border-bottom: 2px solid transparent;
  border-radius: 0;
  padding: .3rem .1rem .56rem;
  color: var(--color-text-muted);
  font: inherit;
  font-size: .84rem;
  cursor: pointer;
}
.work-design .topics button:hover { color: var(--color-text); }
.work-design .topics [aria-pressed=true] { color: var(--color-accent-hover); border-color: var(--color-accent); font-weight: 650; }
.work-design :is(summary,button):focus-visible { outline: 2px solid var(--color-accent); outline-offset: 2px; }
.work-design .line { display:flex; flex-wrap:wrap; align-items:center; gap:var(--space-2); }
.work-design .line > :is(select,input[type=text]) { flex:1 1 12rem; min-width:0; margin:0; }
.work-design .spacer { flex:1; }
.work-design :is(.overview,.picker) { margin-block:var(--space-3) var(--space-5); }
.work-design .overview { gap:var(--space-2) var(--space-3); color:var(--color-text-muted); font-size:.8rem; }
.work-design .overview b { color:var(--color-text); font-variant-numeric:tabular-nums; }
.work-design .done { color:var(--color-success); }
.work-design .grid { display:grid; grid-template-columns:repeat(2,minmax(0,1fr)); gap:var(--space-4); margin-block:var(--space-4); }
.work-design .brief > :first-child { grid-column:1/-1; font-size:.96rem; color:var(--color-text); }
.work-design label { display:block; min-width:0; font-weight:550; font-size:.82rem; color:var(--color-text-label); }
.work-design .ui-input { display:block; min-width:0; width:100%; max-width:100%; margin:6px 0 0; font-weight:400; font-size:.88rem; line-height:1.6; }
.work-design .ui-input:not(:focus) { border-color:var(--color-border); }
.work-design textarea.ui-input { resize:vertical; min-height:4rem; }
.work-design .sequence { grid-template-columns:1fr; counter-reset:sequence; }
.work-design .sequence label::before { counter-increment:sequence; content:counter(sequence,decimal-leading-zero); margin-right:.6em; font: .8rem var(--font-mono); color:var(--color-accent-hover); }
.work-design details { padding-block:var(--space-3); border-top:1px solid var(--color-border-subtle); }
.work-design summary { cursor:pointer; font-weight:600; color:var(--color-text); }
.work-design summary::marker { color:var(--color-text-muted); }
.work-design .issues summary,.work-design .attention { color:var(--color-danger); }
.work-design details[open] > summary { margin-bottom:var(--space-2); }
.work-design .work-row { padding-block:var(--space-2); border-bottom:1px solid var(--color-border-subtle); }
.work-design .work-row .line { margin:0; }
.work-design .work-row .ui-meta { margin-block:var(--space-1); }
.work-design details > .line {margin-block:var(--space-2);}
.work-design footer { border-top:1px solid var(--color-border-subtle); margin-top:var(--space-4); padding-top:var(--space-3); justify-content:flex-end; }
.work-design .btn-inline { min-height:28px; }
.work-design pre { white-space:pre-wrap; overflow-wrap:anywhere; font:inherit; line-height:1.7; background:var(--color-surface-inset); padding:var(--space-3); border-radius:var(--radius-sm); max-height:22rem; overflow:auto; margin:var(--space-1) 0; }
@container design (min-width: 48rem) {
  .work-design .sequence { grid-template-columns: repeat(3,minmax(0,1fr)); }
}
@container design (max-width: 34rem) {
  .work-design .line.picker > select { flex-basis:100%; }
  .work-design .topics { display:grid; grid-template-columns:repeat(3,1fr); gap:4px; }
  .work-design .grid { grid-template-columns:minmax(0,1fr); gap:var(--space-3); }
  .work-design .overview .spacer { flex-basis:100%; height:0; }
}
@container design (max-width: 25rem) {
  .work-design .ui-tabs { grid-template-columns:repeat(2,minmax(0,1fr)); }
  .work-design .btn-inline { min-height:32px; }
}
</style>
