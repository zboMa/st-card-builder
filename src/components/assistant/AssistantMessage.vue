<script setup>
import { assistantApi } from '../../lib/assistant/assistantBridge.mjs';

defineProps({
  message: { type: Object, required: true },
});

defineEmits(['rag', 'retry', 'reroll']);
</script>

<template>
  <div v-if="message.kind === 'user'" class="assistant-msg-wrap assistant-msg-wrap--user" :data-message-id="message.id">
    <div class="assistant-msg assistant-msg--user">
      <span>{{ message.text }}</span>
      <span v-if="message.references && message.references.length" class="assistant-msg-references" aria-label="引用的卡面内容">
        <button v-for="(ref, index) in message.references" :key="ref.id || ref.kind + ':' + ref.field + ':' + ref.index + ':' + index" type="button" class="btn-inline" @click="assistantApi.locateTarget(ref)">{{ ref.label }} · 定位</button>
      </span>
    </div>
    <div v-if="message.hasRag" class="assistant-msg-actions">
      <button
        type="button"
        class="btn-icon btn-icon--sm assistant-msg-rag-btn"
        title="查看本回合 RAG"
        aria-label="查看本回合 RAG"
        @click="$emit('rag')"
      >
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
          <circle cx="11" cy="11" r="7" />
          <path d="M20 20l-3.5-3.5" />
          <path d="M8 11h6M11 8v6" />
        </svg>
      </button>
    </div>
  </div>

  <div v-else class="assistant-msg-wrap assistant-msg-wrap--assistant" :data-message-id="message.id">
    <div
      class="assistant-msg assistant-msg--assistant"
      :class="{ 'assistant-msg--error': message.error }"
      v-html="message.html"
    ></div>
    <div v-if="message.showRetry || message.showReroll" class="assistant-msg-actions">
      <button
        v-if="message.showRetry"
        type="button"
        class="btn-icon btn-icon--sm"
        title="重试"
        aria-label="重试"
        @click="$emit('retry')"
      >
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
          <path d="M21 12a9 9 0 1 1-2.64-6.36" />
          <path d="M21 3v6h-6" />
        </svg>
      </button>
      <button
        v-else
        type="button"
        class="btn-icon btn-icon--sm"
        title="重新生成"
        aria-label="重新生成"
        @click="$emit('reroll')"
      >
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
          <path d="M21 12a9 9 0 1 1-2.64-6.36" />
          <path d="M21 3v6h-6" />
        </svg>
      </button>
    </div>
  </div>
</template>
