<script setup>
defineProps({
  text: { type: String, default: '' },
});
</script>

<template>
  <details class="assistant-tool-card assistant-compaction">
    <summary class="assistant-tool-card__head">
      <div class="assistant-tool-card__header-row">
        <span class="assistant-tool-card__name">上下文已压缩</span>
      </div>
    </summary>
    <div class="assistant-tool-card__detail">
      <p class="ui-meta">早期对话已汇总。当前任务的要求和进度单独保留。</p>
      <pre class="assistant-tool-card__body">{{ text }}</pre>
    </div>
  </details>
</template>
