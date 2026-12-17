<script setup>
import { computed, ref, watch } from 'vue';
import { useStore } from '@nanostores/vue';
import { assistantStore } from '../../lib/store/assistantStore.mjs';
import { assistantMessagesStore } from '../../lib/store/assistantMessageStore.mjs';
import { assistantApi as api } from '../../lib/assistant/assistantBridge.mjs';
import { unfinished } from '../../lib/assistant/taskPlan.mjs';
import { itemText } from '../../lib/assistant/taskDrafts.mjs';

const view = useStore(assistantStore);
const messages = useStore(assistantMessagesStore);
const work = computed(() => view.value.work);
const review = computed(() => view.value.review);
const pending = computed(() => work.value?.steps.some(unfinished));
const selected = ref([]);
const version = ref('');
const index = ref(0);
const find = ref('');
const replacement = ref('');
const lock = ref('');
const preferences = ref('');
const run = api.workAction;
const labels = { running: '进行中', waiting: '待确认', paused: '已暂停', pending: '待处理',
  failed: '失败', review: '待审阅', done: '已完成', staged: '草稿', applying: '应用中', applied: '已应用',
  undone: '已撤销', skipped: '已跳过', superseded: '历史版', discarded: '已放弃', conflict: '冲突' };
const staged = computed(() => work.value?.outputs.filter(o => o.status === 'staged').map(o => o.id) || []);
const completed = computed(()=>work.value?.steps.filter(s=>['done','applied'].includes(s.state)).length || 0);
const total = computed(()=>work.value?.steps.filter(s=>s.state!=='skipped').length || 0);
const nextStep = computed(()=>work.value?.steps.find(s=>s.state==='running') || work.value?.steps.find(unfinished));
const caption = computed(()=>{
  const w=work.value;
  if (!w) return '';
  if (w.steps.some(s=>s.state==='conflict')) return '请核对冲突';
  if (w.status==='running') return nextStep.value?.label || '核对任务与卡面';
  if (staged.value.length) return w.canContinue ? '应用后继续' : '等待审阅';
  if (w.status==='paused' && w.hold==='question' && !nextStep.value) return '等你回复';
  if (w.status==='paused') return nextStep.value ? '待处理 · '+nextStep.value.label : '已暂停';
  return labels[w.status];
});
const change = id => messages.value.byId[id]?.assistantChange;
const source = computed(() => change(version.value));
const current = computed(() => staged.value.findLast(id => change(id)?.target === source.value?.target));
const text = computed(() => itemText(source.value?.changes[index.value] || {}));

watch(() => view.value.preferences, value => { preferences.value = value || ''; }, { immediate: true });
watch(staged, ids => { selected.value = selected.value.filter(id => ids.includes(id)); });
watch(() => work.value?.id, () => { version.value = ''; lock.value = ''; });
watch(version, () => { index.value = 0; });
watch(text, () => { find.value = ''; replacement.value = ''; });
</script>

<template>
  <details class="work" v-if="view.cardId">
    <summary class="task-head">
      <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" aria-hidden="true"><path d="m6 3 5 5-5 5"/></svg>
      <strong>{{ work ? (total ? '任务 '+completed+'/'+total : '当前任务') : '卡片检查与偏好' }}</strong>
      <span v-if="work" class="work-caption">{{caption}}</span>
      <span v-if="staged.length" class="draft-count">{{ staged.length }} 份待确认</span>
      <span v-if="review?.issues.length" class="ui-meta">{{ review.issues.length }} 项待核对</span>
      <progress v-if="total && work.status!=='done'" aria-label="任务完成进度" :max="total" :value="completed"></progress>
    </summary>
    <section v-if="work">
      <strong>{{ work.title }}</strong>
      <p v-if="work.error" class="error" role="status">{{ work.error }}</p>
      <div class="actions">
        <button v-if="work.status === 'running'" type="button" class="btn-inline" @click="run('pause')">本步后暂停</button>
        <button v-else-if="work.canContinue && staged.length && !view.busy" type="button" class="btn-inline" @click="run('pause')">本次仅应用</button>
        <button v-else-if="!view.busy && !staged.length && (pending || work.status==='paused' || work.outputs.some(o=>o.status==='applied'))" type="button" class="btn-inline" @click="run('resume')">{{pending?'继续未完成项':'继续本任务'}}</button>
        <button type="button" class="btn-inline" @click="api.jumpToMessage(work.owner)">查看要求</button>
      </div>
      <div class="actions step" v-for="(s, i) in work.steps" :key="i">
        <span>{{ i + 1 }}. {{ s.label }}</span>
        <small :class="{error:s.state==='failed'}">{{ labels[s.state] || s.state }}</small>
        <template v-if="!view.busy && unfinished(s)">
          <button v-if="i" class="btn-inline" type="button" @click="run('first', { index: i })">先做</button>
          <button class="btn-inline" type="button" @click="run('skip', { index: i })">跳过</button>
        </template>
        <button v-if="!view.busy && s.state === 'skipped'" class="btn-inline" type="button" @click="run('restoreStep', { index: i })">恢复</button>
      </div>
      <section v-if="work.outputs.length">
        <strong>稿件与版本</strong>
        <div v-for="o in work.outputs" :key="o.id" class="actions">
          <label><input v-if="o.status === 'staged'" v-model="selected" type="checkbox" :value="o.id" />
            {{ o.label }} · V{{ o.version }} · {{ labels[o.status] }}</label>
          <button class="btn-inline" type="button" @click="api.jumpToMessage(o.id)">预览</button>
          <button v-if="['staged','superseded'].includes(o.status)" class="btn-inline" type="button" @click="version = version === o.id ? '' : o.id">{{ o.status === 'staged' ? '改句' : '对比' }}</button>
        </div>
        <div v-if="staged.length && !view.busy" class="actions">
          <button class="btn-inline" type="button" @click="selected = selected.length === staged.length ? [] : staged">{{ selected.length === staged.length ? '取消全选' : '全选草稿' }}</button>
          <button v-if="selected.length" class="btn-inline btn-primary" type="button" @click="run('apply', { ids: selected })">{{work.canContinue && selected.length===staged.length?'应用并继续':'应用所选'}} {{ selected.length }} 份</button>
        </div>
        <section v-if="source && current && !view.busy">
          <select class="cs-native-skip" v-if="source.changes.length > 1" v-model="index" aria-label="修改项">
            <option v-for="(item,i) in source.changes" :key="i" :value="i">{{ item.target }}</option>
          </select>
          <strong>所选版本 · {{ source.changes[index]?.target }}</strong>
          <pre>{{ text || '请在原预览查看结构化变更' }}</pre>
          <template v-if="current !== version">
            <strong>当前稿</strong>
            <pre>{{ itemText(change(current).changes[index] || {}) }}</pre>
            <button class="btn-inline" type="button" @click="run('revise', { id: version, restore: true })">以此版整份另存为新稿</button>
          </template>
          <template v-else-if="text">
            <textarea v-model="find" rows="2" aria-label="原句" placeholder="粘贴只出现一次的原句"></textarea>
            <textarea v-model="replacement" rows="2" aria-label="替换内容" placeholder="替换为（留空删除原句）"></textarea>
            <button v-if="find" class="btn-inline" type="button" @click="run('revise', { id: version, index, find, replacement })">只改此处并保留旧稿</button>
          </template>
        </section>
      </section>
      <details>
        <summary>锁定原句 · {{ work.locks.length }}</summary>
        <p v-for="(line, i) in work.locks" :key="i">{{ line }}
          <button class="btn-inline" type="button" @click="run('unlock', { index: i })">解除</button>
        </p>
        <textarea v-model="lock" maxlength="300" aria-label="锁定原句" placeholder="粘贴本任务中需要原样保留的句子"></textarea>
        <button v-if="lock.trim()" type="button" class="btn-inline" @click="run('lock', { text: lock })">锁定</button>
      </details>
    </section>
    <section>
      <button class="btn-inline" type="button" @click="run('review')">检查卡面与当前草稿</button>
      <template v-if="review">
        <p class="ui-meta">{{ review.overview.name }} · 人物 {{ review.overview.people.length }} · 世界书 {{ review.overview.worldbook }} · 变量 {{ review.overview.variables }}</p>
        <p v-if="!review.issues.length">基础检查未发现问题</p>
        <p v-for="(issue, i) in review.issues" :key="i">{{ issue.text }} {{ issue.evidence }}
          <button v-if="issue.target" class="btn-inline" type="button" @click="api.locateTarget(issue.target)">定位</button>
        </p>
        <details v-if="review.tests.length">
          <summary>试聊建议 · {{ review.tests.length }}</summary>
          <p v-for="test in review.tests" :key="test">{{ test }}</p>
        </details>
      </template>
    </section>
    <details>
      <summary>本机跨卡偏好{{ view.preferences ? ' · 已启用' : '' }}</summary>
      <p class="ui-meta">保存后，同一浏览器中所有卡的助手都会将这些偏好发给所用模型。清空并保存即可关闭。</p>
      <textarea rows="3" v-model="preferences" maxlength="1200" aria-label="本机跨卡偏好" placeholder="例如，优先给样稿，保留我指定的原句"></textarea>
      <button type="button" class="btn-inline" @click="run('preferences', { text: preferences })">保存偏好</button>
    </details>
  </details>
</template>

<style scoped>
.work {
  flex:none; max-height:min(42vh,360px); overflow:auto; overscroll-behavior:contain; overflow-wrap:anywhere;
  padding:0 var(--space-3); border-bottom:1px solid var(--color-border-subtle);
  font-size:.82rem; line-height:1.55; color:var(--color-text-secondary);
}
.work[open] { padding-bottom:var(--space-3); background:var(--color-surface); }
summary { cursor:pointer; }
.task-head { display:flex; flex-wrap:wrap; align-items:center; gap:4px 8px; padding:10px 0; color:var(--color-text); list-style:none; font-variant-numeric:tabular-nums; }
.task-head::-webkit-details-marker {display:none}
.task-head svg {flex:none;color:var(--color-text-muted)}
.work[open] > .task-head svg {transform:rotate(90deg)}
.work-caption {flex:1 1 5rem;min-width:0;color:var(--color-text-secondary);font-size:.76rem;overflow-wrap:anywhere}
progress {flex:1 0 100%;width:100%;height:3px;margin-top:3px;appearance:none;border:0;border-radius:2px;background:var(--color-border-subtle)}
progress::-webkit-progress-bar {background:transparent}
progress::-webkit-progress-value {background:var(--color-accent);border-radius:2px}
progress::-moz-progress-bar {background:var(--color-accent)}
.draft-count { font-weight:600; color:var(--color-accent-hover); }
section, details details { margin-top:var(--space-2); padding-top:var(--space-2); border-top:1px solid var(--color-border-subtle); }
.work > section:first-of-type { margin-top:0; }
.actions { display:flex; flex-wrap:wrap; gap:var(--space-1); align-items:center; margin-block:var(--space-2); }
.actions > :first-child { margin-right:auto; }
.actions > :is(span,label) { flex:1 1 8rem; min-width:0; }
.step small { color:var(--color-text-muted); font-size:.72rem; }
.work .error { color:var(--color-danger); }
pre,p { margin:var(--space-2) 0; white-space:pre-wrap; font:inherit; }
pre { max-height:12em; overflow:auto; background:var(--color-surface-inset); padding:var(--space-2); border-radius:var(--radius-sm); }
textarea, select { display:block; width:100%; margin-block:var(--space-2); }
</style>
