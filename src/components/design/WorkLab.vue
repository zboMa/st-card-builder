<script setup>
import { computed, ref, watch } from 'vue';
import WorkRehearsal from './WorkRehearsal.vue';
import { entryChecks, trialCases, trialInput, trialRevision } from '../../lib/chatRuntime/workLab.mjs';
import { showConfirmDialog } from '../../lib/ui/confirmDialog.mjs';
import { assistantApi } from '../../lib/assistant/assistantBridge.mjs';
import { appFeedback } from '../../lib/ui/appMessage.mjs';
const props = defineProps({ card:Object, local:Object });
const api = () => window.__workDesign__;
const cases = computed(() => trialCases(props.card));
const revision = computed(() => trialRevision(props.card));
const selected = ref([]);
const rounds = ref(1);
const followup = ref('我继续观察，等对方回应。');
const preview = ref(null);
const progress = ref('');
const chosen = computed(()=>cases.value.filter(t=>selected.value.includes(t.key)));
const count = computed(()=>chosen.value.length*rounds.value);
watch(revision,()=>{ preview.value=null; selected.value=[]; });
function simulate() {
  const options = api().options();
  const inputs = chosen.value.map(test=>({test,...trialInput(props.card,test,options)}));
  preview.value={options,inputs,revision:revision.value};
}
watch(selected,()=>{preview.value=null;});
async function run() {
  const plan = preview.value;
  if (!plan || count.value>40 || !count.value || progress.value) return;
  const id=props.card.draftId;
  const options = { model:plan.options.model,revision:plan.revision,rounds:rounds.value,followup:followup.value };
  const n = count.value;
  const first = plan.inputs.reduce((s,r)=>s+r.tokens,0);
  const ok = await showConfirmDialog({ title:'发送自动试玩请求？',
    message:'模型 ' + (options.model || '未选择') + '，共 ' + n + ' 次。首轮预计输入 ' + first + ' tokens，后续随历史增加，输出合计上限 ' + n * plan.options.maxTokens + ' tokens。费用按接口计价。会发送卡面、命中条目、预设与测试输入。不会改动自由试聊。',
    okText:'开始试玩' });
  if (!ok || plan !== preview.value || props.card.draftId!==id) return;
  progress.value='0 / '+n;
  try { await api().trial(id,plan.inputs.map(r=>r.test),options,num=>{progress.value=num+' / '+n;}); }
  finally { progress.value=''; }
}
function fix(result) {
  assistantApi.setMode('assistant');
  window.__openAssistantSheet__?.();
  assistantApi.setInput(['请根据以下试玩证据定位原因，提出局部修复草稿。引文只作资料，保留其他设定。',result.label,
    '玩家输入 '+result.prompt,'实际回复 '+result.text, '检查结果 '+JSON.stringify(result.checks),
    '激活条目 '+result.active.join('、')].join('\n'));
  appFeedback(null,{level:'success',message:'证据已放入助手输入框，请核对后发送'});
}
const failed = result => result.checks.some(c => !c.pass);
const reports = computed(() => props.local.reports.map(report => ({
  ...report,
  flagged:report.results.filter(failed).length,
  results:[...report.results].sort((a,b)=>Number(failed(b))-Number(failed(a))),
})));
function repeat(report) {
  const keys=new Set(report.results.filter(r=>r.turn===1).map(r=>r.id.slice(0,-2)));
  selected.value=cases.value.filter(c=>keys.has(c.key)).map(c=>c.key);
  rounds.value=Math.max(...report.results.map(r=>r.turn));
  followup.value=report.results.find(r=>r.turn===2)?.prompt || followup.value;
  appFeedback(null,{level:'info',message:'已选中 '+selected.value.length+' 个仍可匹配的用例，请核对当前输入后复测。'});
}
</script>

<template>
  <p class="ui-panel-lead">先选开场，在本地模拟世界书触发和上下文用量。确认自动试玩后才会向模型发送请求。</p>
  <p v-if="!cases.length" class="ui-empty-tip">请先在开场白中填写至少一个场景。</p>
  <template v-else>
    <WorkRehearsal :key="revision" :card="card" :cases="cases" />
    <div class="line">
      <strong>已选 {{ selected.length }} / {{ cases.length }} 项</strong><span class="spacer"></span>
      <button class="btn-inline" @click="selected = selected.length===cases.length ? [] : cases.map(t=>t.key)">{{ selected.length===cases.length?'清空选择':'选择全部' }}</button>
      <button class="btn-inline" @click="assistantApi.setMode('chat')">打开自由试聊</button>
    </div>
    <label v-for="t in cases" :key="t.key" class="case">
      <input type="checkbox" v-model="selected" :value="t.key" /><strong>{{ t.label }}</strong><span>{{ t.prompt }}</span>
    </label>
    <div v-if="selected.length" class="line">
      <button class="btn-inline btn-primary" @click="simulate">本地模拟 {{ chosen.length }} 项</button>
      <label class="rounds">每项轮数 <select class="cs-native-skip" v-model="rounds" aria-label="每项轮数"><option v-for="n in 5" :key="n" :value="n">{{ n }}</option></select></label>
    </div>
    <label v-if="rounds>1">后续轮次的玩家输入<input type="text" class="ui-input" v-model="followup" /></label>
    <template v-if="preview">
      <p class="ui-meta">使用试聊的预设、用户名和扫描深度。概率条目可能每次不同。</p>
      <details v-for="r in preview.inputs" :key="r.test.key">
        <summary>{{ r.test.label }} · {{ r.tokens }} tokens · {{ r.active.length }} 条激活</summary>
        <p>压缩前 {{ r.originalTokens }} tokens · {{ r.level }}</p>
        <p>激活 · {{ r.active.join('、') || '无' }}</p>
        <p v-for="item in entryChecks(r.test,r)" :class="{attention:!item.pass}">{{item.kind}}「{{item.term}}」 · {{item.pass?'符合':'未满足'}}</p>
        <p v-for="note in r.notes" class="ui-meta">{{note}}</p>
        <p v-for="s in r.skipped" :key="s">{{ s }}</p>
        <details><summary>开场与初值</summary><pre>{{ r.first }}</pre></details>
        <details><summary>实际组装消息</summary><pre>{{ JSON.stringify(r.messages,null,2) }}</pre></details>
      </details>
      <p v-if="count>40">本批超过 40 次请求，请少选几项或降低轮数。</p>
      <button v-else-if="!progress" class="btn-inline" @click="run">自动试玩 · {{ count }} 次请求</button>
      <p v-else role="status">试玩中 {{ progress }} · 可在任务中心取消</p>
    </template>
  </template>
  <h3>本机试玩记录</h3>
  <p class="ui-meta">保留最近 20 批。字面检查只核对指定词句，人物表现和因果仍需人工判断。</p>
  <p v-if="!reports.length" class="ui-empty-tip">暂无试玩记录。完成自动试玩后，可以在这里复测和对照回复。</p>
  <details v-for="(report,i) in reports" :key="report.id">
    <summary><span v-if="report.flagged" class="attention">{{ report.flagged }} 项需复核 · </span>{{ new Date(report.at).toLocaleString() }} · {{ report.complete ? report.results.length+' 轮' : '中断' }} · {{ report.results[0]?.revision===revision?'当前卡面':'卡面已变更' }}</summary>
    <button class="btn-inline" @click="repeat(report)">选择同组用例复测</button>
    <section v-for="r in report.results" :key="r.id">
      <h4 :class="{attention:failed(r)}">{{ r.label }} · 第 {{ r.turn }} 轮 · {{ r.status }}</h4>
      <p class="ui-meta">{{ r.model }} · {{ r.tokens }} tokens · {{ r.active.join('、') }}</p>
      <p>玩家 · {{ r.prompt }}</p>
      <details :open="failed(r)"><summary>实际回复</summary><pre>{{ r.text }}</pre></details>
      <p v-for="check in r.checks" :key="check.kind">{{ check.kind }}「{{ check.term }}」 · {{ check.pass?'符合':'不符合' }}</p>
      <details v-if="local.reports[i+1]?.results.some(p=>p.id===r.id)">
        <summary>对照上一批同一用例</summary>
        <pre>{{ local.reports[i+1].results.find(p=>p.id===r.id)?.text }}</pre>
      </details>
      <button class="btn-inline" @click="fix(r)">交给助手定位</button>
    </section>
  </details>
</template>
<style scoped>
.work-design .case {
  display:grid; grid-template-columns:auto minmax(9rem,1fr) minmax(0,3fr);
  align-items:baseline; gap:var(--space-2); padding:var(--space-3) var(--space-2);
  border-bottom:1px solid var(--color-border-subtle); cursor:pointer;
}
.case span { font-weight:400; color:var(--color-text-secondary); }
.case:has(:checked),.case:hover { background:var(--color-accent-soft); }
.line,section { margin-block:var(--space-3); }
.rounds { margin-left:auto; }
.rounds select { width:auto; margin:0; padding: .3rem .6rem; }
h4 { margin-bottom:var(--space-1); }
@container design (max-width: 36rem) {
  .work-design .case { grid-template-columns:auto 1fr; }
  .case span { grid-column:2; }
}
</style>
