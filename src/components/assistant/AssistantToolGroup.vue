<script setup>
import AssistantToolCard from './AssistantToolCard.vue';

defineProps({ items: { type: Array, default: function () { return []; } } });
</script>

<template>
  <details class="assistant-tool-group">
    <summary class="assistant-tool-group__summary">读取卡片内容 · {{ items.length }} 项 <span class="ui-meta">展开查看来源与结果</span></summary>
    <AssistantToolCard v-for="item in items" :key="item.id" :tool="item.tool" />
  </details>
</template>
