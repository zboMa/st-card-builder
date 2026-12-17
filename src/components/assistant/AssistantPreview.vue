<script setup>
import AssistantDiff from './AssistantDiff.vue';
import { useStore } from '@nanostores/vue';
import { assistantStore } from '../../lib/store/assistantStore.mjs';
import { ref, watch, computed } from 'vue';
import { assistantApi } from '../../lib/assistant/assistantBridge.mjs';

const props = defineProps({ preview: { type: Object, required: true }, messageId: { type: String, default: '' } });
const changes = computed(function () { return Array.isArray(props.preview.changes) ? props.preview.changes : []; });
const isConflict = computed(function () { return props.preview.status === 'conflict' || !!props.preview.conflict; });
const isApplied = computed(function () { return props.preview.status === 'applied' || !!props.preview.applied; });
const isApplying = computed(function () { return props.preview.status === 'applying'; });
const isUndoConflict = computed(function () { return isApplied.value && !!props.preview.error; });
const isUndone = computed(function () { return props.preview.status === 'undone'; });
const isDiscarded = computed(function () { return ['discarded', 'superseded'].includes(props.preview.status); });
const target = computed(function () { return props.preview.targetRef || (props.preview.target && typeof props.preview.target === 'object' ? props.preview.target : null) || (changes.value[0] && (changes.value[0].targetRef || (changes.value[0].target && typeof changes.value[0].target === 'object' ? changes.value[0].target : null))); });
const view = useStore(assistantStore);
const isWorking = computed(()=>isApplying.value || view.value.busy || props.preview.busy === true);
const compact = computed(()=>isApplied.value || isUndone.value || isDiscarded.value);
const expanded = ref(!compact.value);
watch(compact, value=>{ expanded.value=!value; });
const single = computed(()=>changes.value.length===1 ? changes.value[0] : null);
const title = computed(()=>single.value?.title || single.value?.label || props.preview.label || props.preview.title || '卡片修改');
const resume = computed(()=>{
  const work=view.value.work;
  const drafts=work?.outputs?.filter(o=>o.status==='staged') || [];
  return work?.canContinue && drafts.length===1 && drafts[0].id===props.messageId;
});
const state = computed(()=>isConflict.value?'有冲突':isApplying.value?'应用中':isApplied.value?'已应用':
  isUndone.value?'已撤销':isDiscarded.value?(props.preview.status==='superseded'?'历史版':'已放弃'):'待确认');
</script>

<template>
  <section class="assistant-preview" :data-message-id="messageId" :class="{ 'is-conflict': isConflict, 'is-applied': isApplied, 'is-muted': isUndone||isDiscarded, 'is-folded': !expanded }" aria-label="卡片修改预览">
    <button type="button" class="assistant-preview__head" :aria-expanded="expanded" @click="expanded=!expanded">
      <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" aria-hidden="true"><path d="m6 3 5 5-5 5"/></svg>
      <strong>{{title}}</strong>
      <span v-if="preview.version" class="draft-version">V{{preview.version}}</span>
      <span class="draft-status" role="status">{{state}}</span>
    </button>
    <div class="draft-meta" v-if="changes.length">
      <span>{{single ? single.editType : changes.length+' 处修改'}}</span>
      <span v-if="single && compact && !expanded && !['删除','清空'].includes(single.editType)">{{Array.from(single.afterText||'').length}} 字</span>
      <button v-if="target && single" type="button" class="btn-inline btn-text" @click="assistantApi.locateTarget(target)">定位到卡面</button>
      <button v-if="isApplied" type="button" class="btn-inline btn-text" :disabled="isWorking || isUndoConflict" @click="assistantApi.undoChange(messageId)">{{ preview.groupId ? '撤销整组（' + preview.groupSize + ' 份）' : '撤销本次' }}</button>
    </div>
    <template v-if="expanded">
      <AssistantDiff v-for="(change,index) in changes" :key="index" :change="change" :multiple="!single"/>
    </template>
    <p v-if="preview.error" class="assistant-preview__error" role="status">{{ preview.error }}</p>
    <div v-if="isConflict" class="assistant-preview__actions">
      <button type="button" class="btn-inline" :disabled="isWorking" @click="assistantApi.refreshChange(messageId)">冲突更新预览</button>
    </div>
    <div v-else-if="!compact" class="assistant-preview__actions">
      <button type="button" class="btn-inline btn-primary" :disabled="isWorking" @click="assistantApi.applyChange(messageId)">{{ isApplying ? '正在应用…' : resume ? '应用并继续' : '应用' }}</button>
      <button type="button" class="btn-inline" :disabled="isWorking" @click="assistantApi.refineChange(messageId)">继续调整</button>
      <button type="button" class="btn-inline btn-text" :disabled="isWorking" @click="assistantApi.discardChange(messageId)">放弃</button>
    </div>
  </section>
</template>
