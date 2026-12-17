<script setup>
import { computed, nextTick, onMounted, ref, watch } from 'vue';
import { useStore } from '@nanostores/vue';
import { assistantStore, assistantStageStore } from '../../lib/store/assistantStore.mjs';
import { assistantMessageViewsStore } from '../../lib/store/assistantMessageStore.mjs';
import { assistantApi } from '../../lib/assistant/assistantBridge.mjs';
import AssistantMessage from './AssistantMessage.vue';
import AssistantToolCard from './AssistantToolCard.vue';
import AssistantToolGroup from './AssistantToolGroup.vue';
import AssistantCompaction from './AssistantCompaction.vue';
import AssistantWork from './AssistantWork.vue';
import AssistantPreview from './AssistantPreview.vue';
import AssistantPending from './AssistantPending.vue';
import AssistantComposer from './AssistantComposer.vue';
import AssistantModals from './AssistantModals.vue';

const view = useStore(assistantStageStore);
const panelView = useStore(assistantStore);
const views = useStore(assistantMessageViewsStore);
const messagesEl = ref(null);
const showLatest = ref(false);
let initialScroll = true;
let loadingOlder = false;
const groupedViews = computed(function () {
  var out = [];
  (views.value || []).forEach(function (item) {
    var previous = out[out.length - 1];
    var readTool = item.kind === 'tool' && item.tool && item.tool.readOnly && !item.tool.pendingConfirm;
    if (readTool && previous && previous.kind === 'read-tools') previous.items.push(item);
    else if (readTool) out.push({ kind: 'read-tools', id: 'read-' + item.id, items: [item] });
    else out.push(item);
  });
  return out;
});

function scrollToBottom(force) {
  nextTick(function () {
    var el = messagesEl.value;
    if (!el) return;
    var nearBottom = el.scrollHeight - el.scrollTop - el.clientHeight < 160;
    if (force === true || nearBottom) el.scrollTop = el.scrollHeight;
  });
}

function onScroll() {
  var el = messagesEl.value;
  if (!el) return;
  showLatest.value = el.scrollHeight - el.scrollTop - el.clientHeight >= 80;
}

function onMessagesScroll() {
  onScroll();
  var el = messagesEl.value;
  if (!el || loadingOlder || !panelView.value.historyHasMore || el.scrollTop > 48) return;
  if (panelView.value.historyLoading) return;
  loadingOlder = true;
  var oldHeight = el.scrollHeight;
  Promise.resolve(assistantApi.loadOlder()).finally(function () {
    nextTick(function () {
      if (messagesEl.value) messagesEl.value.scrollTop = messagesEl.value.scrollHeight - oldHeight;
      loadingOlder = false;
    });
  });
}

function jumpLatest() {
  showLatest.value = false;
  scrollToBottom(true);
}

watch(function () { return panelView.value.historyJump && panelView.value.historyJump.nonce; }, function () {
  var targetId = panelView.value.historyJump && panelView.value.historyJump.id;
  if (!targetId) return;
  nextTick(function () {
    var target = messagesEl.value && messagesEl.value.querySelector('[data-message-id="' + String(targetId).replace(/"/g, '\\"') + '"]');
    if (target) target.scrollIntoView({ block: 'center', behavior: 'smooth' });
  });
});

watch(() => panelView.value.cardId, () => { initialScroll = true; showLatest.value = false; });
// Measure the old log before Vue appends a tall draft. Never pull a reader away from earlier messages.
watch([views, () => view.value.pendingHint], () => {
  const el = messagesEl.value;
  if (!el || loadingOlder) return;
  const first = initialScroll && views.value.length > 0;
  if (first) initialScroll = false;
  const follow = first || el.scrollHeight - el.scrollTop - el.clientHeight < 80;
  nextTick(() => {
    if (loadingOlder || el !== messagesEl.value) return;
    if (follow) el.scrollTop = el.scrollHeight;
    onScroll();
  });
}, { flush: 'pre' });

onMounted(function () {
  if (views.value.length) initialScroll = false;
  scrollToBottom(true);
});
</script>

<template>
  <div class="assistant-stage">
    <AssistantWork :key="panelView.cardId" />
    <div class="assistant-panel__messages" id="assistantMessages" ref="messagesEl" role="log" aria-live="polite" @scroll.passive="onMessagesScroll">
      <template v-for="(message, index) in groupedViews" :key="message.id || index">
        <AssistantToolGroup v-if="message.kind === 'read-tools'" :items="message.items" />
        <AssistantToolCard v-else-if="message.kind === 'tool'" :tool="message.tool" :message-id="message.id" />
        <AssistantCompaction v-else-if="message.kind === 'compaction'" :text="message.text" />
        <AssistantPreview v-else-if="message.kind === 'preview'" :preview="message.assistantChange || message.preview" :message-id="message.id" />
        <AssistantMessage
          v-else
          :message="message"
          @rag="assistantApi.ragPreviewForMessage(message.id || index)"
          @retry="assistantApi.retry()"
          @reroll="assistantApi.reroll()"
        />
      </template>
      <div v-if="view.pendingHint" class="assistant-msg assistant-msg--pending" aria-live="polite">
        <span class="assistant-typing-dots"><span></span><span></span><span></span></span>
        {{ view.pendingHint }}
      </div>
    </div>
    <button v-if="showLatest" type="button" class="assistant-stage__latest btn-inline" @click="jumpLatest">回到最新</button>
    <AssistantPending v-if="view.pending" :pending="view.pending" :show-auto-apply="view.showAutoApplyButton" />
    <AssistantComposer />
    <AssistantModals />
  </div>
</template>

<style scoped>
.assistant-stage {
  display: flex;
  flex-direction: column;
  flex: 1;
  min-height: 0;
}
</style>
