<script setup>
import { computed, ref, watch } from 'vue';
import { compareSource, publishedSource, mergeSource } from '../../lib/card-builder/workHistory.mjs';
import { showConfirmDialog } from '../../lib/ui/confirmDialog.mjs';
import { designView } from '../../lib/card-builder/workDesign.mjs';

const props=defineProps({card:Object,local:Object});
const api=()=>window.__workDesign__;
const branchName=ref('');
const sourceId=ref('');
const picked=ref([]);
const sources=computed(()=>[...props.local.branches,...(props.card.versions||[]).filter(v=>v.cardJson).map(publishedSource)]);
const source=computed(()=>sources.value.find(b=>b.id===sourceId.value));
const comparison=computed(()=>source.value && compareSource(props.card,source.value));
const conflicts=computed(()=>{
  if (!picked.value.length || !comparison.value || !picked.value.every(id => comparison.value.diff.some(item => item.id === id))) return [];
  const patch = mergeSource(props.card,source.value,picked.value,comparison.value.revision);
  return designView({...props.card,...patch}).issues;
});
watch(()=>comparison.value?.revision,()=>{ picked.value=[]; });
watch(sourceId,()=>{picked.value=[];});
const display=value=>value==null?'（无）':typeof value==='string'?value:JSON.stringify(value,null,2);
async function save() {
  if (await api().checkpoint(props.card.draftId,branchName.value,source.value?.name || '')) branchName.value='';
}
async function discard() {
  const id=props.card.draftId, branch=sourceId.value;
  if (!await showConfirmDialog({title:'移除此本机分支？',message:'不会修改当前卡面。',danger:true,okText:'移除'})) return;
  if (await api().discard(id,branch)) sourceId.value='';
}
async function restore() {
  const card=props.card.draftId, branch=sourceId.value, rev=comparison.value.revision, ids=[...picked.value];
  const fields=comparison.value.diff.filter(d=>ids.includes(d.id)).map(d=>d.label);
  if (!await showConfirmDialog({title:'合并到当前草稿？',message:'将替换 '+fields.join('、')+'。合并前自动保留本机快照，请在完成后复测。',okText:'确认合并'})) return;
  if (await api().restore(card,branch,ids,rev)) picked.value=[];
}
</script>
<template>
  <p class="ui-panel-lead">将当前稿保存在本机。合并时只替换勾选的内容，系统会先备份当前稿。</p>
  <h3>保存当前稿</h3>
  <div class="line">
    <input type="text" class="ui-input" v-model="branchName" aria-label="分支名称" placeholder="输入分支名称，例如隐藏身份版" maxlength="80" />
    <button class="btn-inline btn-primary" @click="save">保存为分支</button>
  </div>
  <p class="ui-meta">快照不含头像、试聊记录和模型密钥。</p>
  <h3>与当前稿比较</h3>
  <p v-if="!sources.length" class="ui-empty-tip">保存一份分支，或发布卡片版本后，即可在这里逐项比较。</p>
  <div v-if="sources.length" class="line">
    <select class="ui-input cs-native-skip" v-model="sourceId" aria-label="比较来源">
      <option value="">选择分支或版本进行比较</option>
      <option v-for="b in sources" :key="b.id" :value="b.id">{{ b.name }} {{ b.at?new Date(b.at).toLocaleString():'' }}</option>
    </select>
    <button v-if="source && !source.published" class="btn-inline" @click="discard">移除分支</button>
  </div>
  <template v-if="comparison">
    <p v-if="source.parent" class="ui-meta">建立时对照 · {{ source.parent }}</p>
    <p v-if="!comparison.diff.length" class="ui-empty-tip">可比较的内容一致。</p>
    <div v-else class="line">
      <strong>{{ comparison.diff.length }} 项差异</strong>
      <span class="spacer"></span>
      <button class="btn-inline" @click="picked=picked.length===comparison.diff.length?[]:comparison.diff.map(d=>d.id)">{{ picked.length===comparison.diff.length?'清空选择':'选择全部差异' }}</button>
      <button v-if="picked.length" class="btn-inline btn-primary" @click="restore">合并 {{ picked.length }} 项</button>
    </div>
    <p class="attention" v-for="issue in conflicts" :key="issue.id+issue.text">{{ issue.text }}</p>
    <section v-for="item in comparison.diff" :key="item.id" :class="{chosen:picked.includes(item.id)}">
      <input type="checkbox" :aria-label="'合并'+item.label" v-model="picked" :value="item.id" />
      <details><summary>{{ item.label }}</summary>
        <div class="grid"><div>当前稿<pre>{{ display(item.before) }}</pre></div>
          <div>来源 · {{ source.name }}<pre>{{ display(item.after) }}</pre></div></div>
      </details>
    </section>
  </template>
</template>
<style scoped>
.line { margin-block: var(--space-3); }
section { display:grid; grid-template-columns:auto minmax(0,1fr); align-items:baseline; gap:var(--space-2); padding-inline:var(--space-2); border-top:1px solid var(--color-border-subtle); }
.chosen { background:var(--color-accent-soft); }
details { border:0; }
.grid > div { min-width:0; color:var(--color-text-label); font-size:.8rem; }
.grid pre { color:var(--color-text); background:var(--color-surface-input); font-size:.88rem; }
</style>
