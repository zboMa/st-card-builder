<script setup>
import { computed, ref, watch } from 'vue';
import { changeLines } from '../../lib/assistant/assistantViewModel.mjs';
import { assistantApi } from '../../lib/assistant/assistantBridge.mjs';
const props = defineProps({ change:Object, multiple:Boolean });
const mode = ref('新稿');
const full = ref(false);
const original = computed(()=>String(props.change.beforeText ?? props.change.before ?? '（空）'));
const draft = computed(()=>String(props.change.afterText ?? props.change.after ?? '（空）'));
const removing = computed(()=>['删除','清空'].includes(props.change.editType));
const content = computed(()=>mode.value==='原文' || removing.value ? original.value : draft.value);
const lines = computed(()=>changeLines(original.value,draft.value));
const long = computed(()=>mode.value==='差异' ? lines.value.length>10 || original.value.length+draft.value.length>320 :
  content.value.length>220 || content.value.split('\n').length>9);
watch(mode,()=>{ full.value=false; });
</script>
<template>
  <section class="assistant-preview__change">
    <div class="draft-nav">
      <strong v-if="multiple">{{change.title || change.label || '卡片字段'}}</strong>
      <span v-if="removing" class="draft-remove">将{{change.editType}}以下内容</span>
      <div v-else-if="change.editType!=='新增'" class="draft-switch" role="group" aria-label="对照方式">
        <button v-for="tab in ['新稿','原文','差异']" :key="tab" type="button" class="btn-inline btn-text"
          :aria-pressed="mode===tab" @click="mode=tab">{{tab}}</button>
      </div>
      <small v-if="!removing && mode!=='差异'">{{ Array.from(content).length }} 字</small>
      <button v-if="multiple && change.target" class="btn-inline btn-text" type="button" @click="assistantApi.locateTarget(change.target)">定位</button>
    </div>
    <div class="draft-copy" :class="{'is-short':long && !full}">
      <template v-if="mode==='差异'">
        <div v-for="(line,i) in lines" :key="i" class="draft-line" :class="line.kind">
          <span>{{line.kind==='remove'?'−':line.kind==='add'?'+':''}}</span><span>{{line.text || ' '}}</span>
        </div>
      </template>
      <template v-else>{{content}}</template>
    </div>
    <button v-if="long" type="button" class="btn-inline btn-text draft-expand" :aria-expanded="full" @click="full=!full">{{full?'收起':mode==='差异'?'展开全部差异':'展开全文'}}</button>
    <details v-if="change.overridesBeforeText || change.overridesAfterText" class="draft-overrides">
      <summary>开场变量对照</summary>
      <b>原值</b><div>{{change.overridesBeforeText}}</div>
      <b>新值</b><div>{{change.overridesAfterText}}</div>
    </details>
  </section>
</template>
