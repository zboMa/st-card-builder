<script setup>
import { computed } from 'vue';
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
const isWorking = computed(function () { return isApplying.value || props.preview.busy === true; });
</script>

<template>
  <section class="assistant-preview" :data-message-id="messageId" :class="{ 'is-conflict': isConflict, 'is-applied': isApplied, 'is-undone': isUndone, 'is-discarded': isDiscarded }" aria-label="卡片修改预览">
    <header class="assistant-preview__head">
      <strong>{{ preview.label || preview.title || '卡片修改预览' }}<template v-if="preview.version"> · V{{ preview.version }}</template></strong>
      <span v-if="isConflict" class="ui-meta">卡面已更新，请刷新预览</span>
      <span v-else-if="isWorking" class="ui-meta" role="status">{{ preview.status === 'applying' ? '正在应用…' : '正在处理…' }}</span>
      <span v-else-if="isUndoConflict" class="ui-meta">撤销未完成，请检查卡面是否已变化</span>
      <span v-else-if="isApplied" class="ui-meta">已应用</span>
      <span v-else-if="isUndone" class="ui-meta">已撤销本次</span>
      <span v-else-if="isDiscarded" class="ui-meta">{{ preview.status === 'superseded' ? '历史版本' : '已放弃' }}</span>
      <span v-else class="ui-meta">待确认</span>
    </header>
    <section v-for="(change, index) in changes" :key="change.label || index" class="assistant-preview__change">
      <strong v-if="change.label" class="assistant-preview__target">{{ change.label }}</strong>
      <button v-if="change.target" type="button" class="btn-inline" @click="assistantApi.locateTarget(change.target)">定位此项</button>
      <div class="assistant-preview__diff">
        <section><h4>原文</h4><pre>{{ change.beforeText ?? change.before ?? '（空）' }}</pre></section>
        <section><h4>新稿</h4><pre>{{ change.afterText ?? change.after ?? '（空）' }}</pre></section>
        <template v-if="change.overridesBeforeText || change.overridesAfterText">
          <section><h4>开场变量覆盖 · 原文</h4><pre>{{ change.overridesBeforeText }}</pre></section>
          <section><h4>开场变量覆盖 · 新稿</h4><pre>{{ change.overridesAfterText }}</pre></section>
        </template>
      </div>
    </section>
    <p v-if="preview.error" class="assistant-preview__error" role="status">{{ preview.error }}</p>
    <div v-if="isConflict" class="assistant-preview__actions">
      <button type="button" class="btn-inline" :disabled="isWorking" @click="assistantApi.refreshChange(messageId)">冲突更新预览</button>
      <button type="button" class="btn-inline" @click="assistantApi.locateTarget(target)">定位到卡面</button>
    </div>
    <div v-else-if="isApplied" class="assistant-preview__actions">
      <button type="button" class="btn-inline" :disabled="isWorking || isUndoConflict" :title="isUndoConflict ? '撤销失败，原目标已变化' : '撤销本次修改'" @click="assistantApi.undoChange(messageId)">{{ preview.groupId ? '撤销整组（' + preview.groupSize + ' 份）' : '撤销本次' }}</button>
      <button type="button" class="btn-inline" @click="assistantApi.locateTarget(target)">定位到卡面</button>
    </div>
    <div v-else-if="!isUndone && !isDiscarded" class="assistant-preview__actions">
      <button type="button" class="btn-inline btn-primary" :disabled="isWorking" @click="assistantApi.applyChange(messageId)">{{ isWorking ? '正在应用…' : '应用' }}</button>
      <button type="button" class="btn-inline" :disabled="isWorking" @click="assistantApi.refineChange(messageId)">继续调整</button>
      <button type="button" class="btn-inline" @click="assistantApi.locateTarget(target)">定位到卡面</button>
      <button type="button" class="btn-inline" @click="assistantApi.discardChange(messageId)">放弃</button>
    </div>
  </section>
</template>
