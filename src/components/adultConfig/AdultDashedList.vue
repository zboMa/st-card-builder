<script setup>
import {scopeFields, storyFields, voiceFields, sceneFields, flavorFields, writeSelectionNote} from '../../lib/adult/selectionScope.mjs';
const extraFields = { ntl:storyFields, speech:voiceFields, posture:sceneFields, flavor:flavorFields };
defineProps({
  kind: { type: String, required: true },
  rows: { type: Array, default: function () { return []; } },
  emptyText: { type: String, default: '' },
});
defineEmits(['remove', 'move', 'note']);
</script>

<template>
  <div class="adult-dashed-list">
    <span v-if="!rows.length" class="adult-wv-empty">{{ emptyText }}</span>
    <div
      v-for="(row, idx) in rows"
      :key="row.id"
      class="adult-dashed-item"
      :data-idx="idx"
      :data-kind="kind"
    >
      <div class="adult-dashed-item-head">
        <div class="adult-dashed-item-meta">
          <div class="adult-dashed-item-title">
            {{ row.title }}
            <span v-if="row.tag" class="adult-dashed-tag">{{ row.tag }}</span>
          </div>
          <div v-if="row.blurb" class="adult-dashed-item-desc">{{ row.blurb }}</div>
        </div>
      </div>
      <div class="adult-dashed-item-actions">
          <button
            v-if="row.canUp"
            type="button"
            class="adult-dashed-move"
            :data-flavor-up="kind === 'flavor' ? idx : null"
            title="上移"
            @click="$emit('move', idx, -1)"
          >↑</button>
          <button
            v-if="row.canDown"
            type="button"
            class="adult-dashed-move"
            :data-flavor-down="kind === 'flavor' ? idx : null"
            title="下移"
            @click="$emit('move', idx, 1)"
          >↓</button>
          <button
            type="button"
            class="adult-dashed-remove"
            :data-flavor-remove="kind === 'flavor' ? idx : null"
            @click="$emit('remove', idx)"
          >移除</button>
      </div>
      <details v-if="kind !== 'worldview'" class="adult-scope">
        <summary>作用范围 <span class="ui-meta">{{ Object.values(row.scope || {}).join(' / ') || '全卡' }}</span></summary>
        <div v-for="(fields,group) in [scopeFields, {excludePeople:'排除人物',...extraFields[kind]}]" :key="group"
          class="adult-scope__fields" :class="{ 'adult-scope__fields--extra': group === 1 }">
          <label v-for="(label,key) in fields" :key="key">
            {{ label }}
            <input type="text" class="ui-input" data-adult-selection-write :value="row.scope?.[key] || ''" :aria-label="label"
              @change="$emit('note', idx, writeSelectionNote({...row.scope,[key]:$event.target.value}, row.note))" />
          </label>
        </div>
      </details>
      <textarea
        :value="row.note"
        rows="1"
        :data-flavor-note="kind === 'flavor' ? idx : null"
        :placeholder="row.notePlaceholder"
        @change="$emit('note', idx, writeSelectionNote(row.scope || {}, $event.target.value))"
      ></textarea>
    </div>
  </div>
</template>

<style scoped>
.adult-dashed-item .adult-scope {
  margin-block: var(--space-2) 0;
  background: transparent;
}
.adult-dashed-item .adult-scope > summary { padding-block: var(--space-2); }
</style>
