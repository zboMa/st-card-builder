<script setup>
import { onMounted,ref } from 'vue';
import { authorExample, libraryKey, sampleInstruction } from '../../lib/card-builder/workLibrary.mjs';
import { assistantApi } from '../../lib/assistant/assistantBridge.mjs';
import { appFeedback } from '../../lib/ui/appMessage.mjs';
import { showConfirmDialog } from '../../lib/ui/confirmDialog.mjs';
const props=defineProps({card:Object});
const saved=ref([]);
const item=ref({});
function load() {
  try { saved.value=JSON.parse(localStorage.getItem(libraryKey)||'[]'); }
  catch { appFeedback(null,{level:'error',message:'本机样稿库读取失败。'}); }
}
onMounted(load);
async function save(remove=false) {
  const id=props.card.draftId;
  if (remove && !await showConfirmDialog({title:'移除这份样稿？',message:'该样稿会从本浏览器的跨卡样稿库移除。',okText:'移除',danger:true})) return;
  if (await window.__workDesign__.example(id,item.value,remove)) {
    load();item.value={};
  }
}
function use(extract) {
  try {
    const text=sampleInstruction(authorExample(item.value));
    assistantApi.setMode('assistant');
    assistantApi.setInput(extract ? '请根据以下对比，提炼可验证的写作偏好供我确认。只给建议，不写卡。\n'+text : text+'\n\n本次任务：');
    window.__openAssistantSheet__?.();
    appFeedback(null,{level:'success',message:'已放入助手输入框，核对后再发送。'});
  } catch (err) { appFeedback(null,{level:'error',message:err.message}); }
}
</script>
<template>
  <p class="ui-panel-lead">样稿仅保存在本浏览器，同一浏览器的账号共用。选用后由你核对并发送给助手。</p>
  <div class="line picker">
    <select class="ui-input cs-native-skip" aria-label="选择样稿" :value="item.id || ''"
      @change="item={...saved.find(row=>row.id===$event.target.value)}">
      <option value="">新样稿</option>
      <option v-for="r in saved" :key="r.id" :value="r.id">{{ r.name }}</option>
    </select>
    <button class="btn-inline" @click="item={}">新建样稿</button>
    <button v-if="item.id" class="btn-inline" @click="save(true)">移除</button>
  </div>
  <label>样稿名称<input type="text" v-model="item.name" maxlength="80" class="ui-input" placeholder="给这组写法起个名字" /></label>
  <div class="grid">
    <label>原稿<textarea class="ui-input" rows="7" v-model="item.before" maxlength="4000" placeholder="需要改进的原文"></textarea></label>
    <label>定稿<textarea class="ui-input" rows="7" v-model="item.after" maxlength="4000" placeholder="想在其他卡里沿用的写法"></textarea></label>
  </div>
  <label>希望保留的特点<textarea class="ui-input" rows="3" v-model="item.why" maxlength="800"></textarea></label>
  <footer class="line">
    <button class="btn-inline btn-primary" @click="save()">保存样稿</button>
    <span class="spacer"></span>
    <button class="btn-inline" @click="use(true)">让助手提炼偏好</button>
    <button class="btn-inline" @click="use(false)">用于本次创作</button>
  </footer>
</template>
