<script setup>
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { useStore } from '@nanostores/vue';
import { assistantStore } from '../../lib/store/assistantStore.mjs';
import { assistantApi } from '../../lib/assistant/assistantBridge.mjs';

const view = useStore(assistantStore);
const inputEl = ref(null);
const quickWrap = ref(null);
const quickOpen = ref(false);
const composing = ref(false);
const references = computed(function () { return Array.isArray(view.value.references) ? view.value.references : []; });

function onInput(e) {
  if (!composing.value && !e.isComposing) assistantApi.setInput(e.target.value);
}

function onCompositionEnd(e) {
  composing.value = false;
  onInput(e);
}

function onKeydown(e) {
  if (e.key === 'Enter' && !e.shiftKey && !e.isComposing && !composing.value && e.keyCode !== 229) {
    e.preventDefault();
    if (!view.value.busy && view.value.canSend && !e.repeat) assistantApi.primaryAction();
  }
}

function toggleQuick() {
  quickOpen.value = !quickOpen.value;
}

function pick(index) {
  assistantApi.quickInsert(index);
  quickOpen.value = false;
  nextTick(function () {
    if (inputEl.value) inputEl.value.focus();
  });
}

function onDocClick(e) {
  if (!quickOpen.value) return;
  if (quickWrap.value && !quickWrap.value.contains(e.target)) quickOpen.value = false;
}

onMounted(function () {
  document.addEventListener('click', onDocClick);
});

onBeforeUnmount(function () {
  document.removeEventListener('click', onDocClick);
});

watch(function () { return view.value.focusNonce; }, function () {
  nextTick(function () {
    if (inputEl.value) inputEl.value.focus();
  });
});
</script>

<template>
  <div class="assistant-panel__composer">
    <div v-if="references.length" class="assistant-composer-references" aria-label="已引用卡面内容">
      <span v-for="ref in references" :key="ref.key" class="ui-chip">
        <span class="ui-chip__text">{{ ref.label }}</span>
        <button type="button" class="ui-chip__remove" :aria-label="'移除引用 ' + ref.label" @click="assistantApi.removeReference(ref.key)">×</button>
      </span>
    </div>
    <textarea
      id="assistantInput"
      ref="inputEl"
      class="assistant-panel__input" aria-label="发送给制卡助手的消息"
      rows="2"
      placeholder="写下构思，或告诉我想改哪一处…"
      :value="view.input"
      @input="onInput"
      @compositionstart="composing = true"
      @compositionend="onCompositionEnd"
      @keydown="onKeydown"
    ></textarea>
    <div class="composer-bar assistant-panel__composer-bar">
      <div class="composer-bar__left assistant-panel__quick-wrap" ref="quickWrap">
        <button
          type="button"
          class="assistant-btn-quick"
          id="assistantQuickBtn"
          aria-haspopup="listbox"
          :aria-expanded="quickOpen ? 'true' : 'false'"
          @click.stop="toggleQuick"
        >快捷</button>
        <button
          type="button"
          class="btn-icon btn-icon--sm assistant-btn-rag-preview"
          id="assistantRagPreviewBtn"
          title="查看当前匹配 RAG"
          aria-label="查看当前匹配 RAG"
          :disabled="view.ragPreviewBusy"
          @click="assistantApi.ragPreview()"
        >
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="M20 20l-3.5-3.5"/><path d="M8 11h6M11 8v6"/></svg>
        </button>
        <div class="assistant-quick-menu" id="assistantQuickMenu" role="listbox" :hidden="!quickOpen">
          <button
            v-for="(chip, index) in view.quickChips"
            :key="index"
            type="button"
            class="assistant-quick-item"
            role="option"
            :data-tool="chip.tool || undefined"
            @click="pick(index)"
          >{{ chip.label }}</button>
        </div>
      </div>
      <span
        id="assistantTokenCount"
        class="assistant-token-count composer-bar__meta ui-meta"
        role="button"
        tabindex="0"
        aria-label="查看上下文内容"
        aria-live="polite"
        :title="view.tokenTitle"
        @click="assistantApi.openContext()"
        @keydown.enter.prevent="assistantApi.openContext()"
        @keydown.space.prevent="assistantApi.openContext()"
      >{{ view.tokenLabel }}</span>
      <div class="composer-bar__actions assistant-panel__composer-actions">
        <button
          type="button"
          class="btn-icon assistant-btn-undo"
          id="assistantUndoBtn"
          title="撤销上一补丁"
          aria-label="撤销上一补丁"
          :disabled="view.busy"
          @click="assistantApi.undoLastBundle()"
        >
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 7H5v4"/><path d="M5 11a7 7 0 1 1 2 5.2L5 11z"/></svg>
        </button>
        <button
          type="button"
          class="btn-icon btn-icon--primary assistant-btn-action"
          id="assistantActionBtn"
          :class="{ 'is-stop': view.busy }"
          :title="view.busy ? '停止' : '发送'"
          :aria-label="view.busy ? '停止' : '发送'"
          :disabled="!view.busy && !view.canSend"
          @click="assistantApi.primaryAction()"
        >
          <svg class="btn-icon__glyph--send" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12l14-7-7 14-2-5-5-2z"/></svg>
          <svg class="btn-icon__glyph--stop" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><rect x="7" y="7" width="10" height="10" rx="1.5"/></svg>
        </button>
      </div>
    </div>
  </div>
</template>
