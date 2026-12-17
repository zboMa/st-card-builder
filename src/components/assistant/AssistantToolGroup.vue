<script setup>
import AssistantToolCard from './AssistantToolCard.vue';

defineProps({ items: { type: Array, default: function () { return []; } } });
</script>

<template>
  <details class="assistant-tool-group">
    <summary class="assistant-tool-group__summary">
      {{items.some(i=>i.tool.running)?'正在读取':items.length===1?items[0].tool.displayName:'已读取 '+items.length+' 项卡片资料'}}
      <span v-if="items.some(i=>i.tool.error)" class="assistant-tool-card__error">读取异常</span>
    </summary>
    <AssistantToolCard v-for="item in items" :key="item.id" :tool="item.tool" :message-id="item.id" />
  </details>
</template>
