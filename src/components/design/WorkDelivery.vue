<script setup>
import { computed,ref,watch } from 'vue';
import { delivery, purposes, scenarioPrompts } from '../../lib/card-builder/workProduction.mjs';
import { traits } from '../../lib/card-builder/workDesign.mjs';
const props=defineProps({card:Object,view:Object,row:Object,record:Object,dirty:Boolean,variables:Array});
const emit=defineEmits(['review']);
const plan=computed(()=>delivery(props.card,props.view,props.row));
const preview=ref(null);
watch(()=>[props.card.draftId,props.record.id,props.record.target],([id,key,target],prev)=>{
  if(prev && (id!==prev[0] || key!==prev[1] || target!==prev[2])) preview.value=null;
});
function open(mode) {
  const p=plan.value;
  preview.value={token:p.token,id:props.row.id,text:mode==='keep'?p.source:p.replacement};
}
async function apply() {
  const original=preview.value;
  const saved=await window.__workDesign__.apply(props.card.draftId,{...original});
  if (saved && original===preview.value) preview.value=null;
}
</script>
<template>
  <div class="line">
    <label>用途
      <select class="ui-input cs-native-skip" :value="record.purpose || 'publish'" @change="record.purpose=$event.target.value">
        <option v-for="(text,key) in purposes" :value="key" :key="key">{{ text }}</option>
      </select>
    </label>
    <span class="ui-status-tip" :class="plan.status==='已落实'?'is-ok':'is-warn'">{{ plan.status }}</span>
    <span class="spacer"></span>
    <button v-if="record.linked" class="btn-inline" @click="Object.assign(record,{target:'',linked:'',fragment:'',syncKey:'',baseline:''})">解除关联并保留原文</button>
  </div>
  <details v-if="row.type==='person'">
    <summary>人物塑造与行为推演</summary>
    <div class="grid">
      <label v-for="(label,k) in traits" :key="k">{{ label }}<textarea rows="2" class="ui-input" v-model="record.traits[k]"></textarea></label>
    </div>
    <p class="ui-meta">选择情境填入下方的试玩要求，保存后可手动推演。</p>
    <div class="line"><button class="btn-inline" v-for="(text,name) in scenarioPrompts" :key="name" @click="record.prompt=text">{{ name }}</button></div>
    <p v-if="record.prompt">{{ record.prompt }}</p>
    <button class="btn-inline" @click="emit('review','用七种情境推演 '+row.title+' 的行为，检验独立目标与语言区别。'+Object.values(scenarioPrompts).join(' / '))">请助手推演</button>
  </details>
  <details>
    <summary>生效条件与退出</summary>
    <div class="grid">
      <label>持续方式<select class="ui-input cs-native-skip" v-model="record.scope"><option value="">随条目与条件</option><option value="event">事件持续</option></select></label>
      <label>地点<input type="text" class="ui-input" v-model.trim="record.location"></label>
      <label>关系阶段<input type="text" class="ui-input" v-model.trim="record.stage"></label>
      <label>条件变量<input class="ui-input" type="text" list="workPaths" v-model.trim="record.when"></label>
      <label>比较方式<select class="ui-input cs-native-skip" v-model="record.operator"><option value="">请选择</option><option v-for="op in ['=','!=','>=','<=','>','<']" :key="op">{{ op }}</option></select></label>
      <label>比较值<input type="text" class="ui-input" v-model.trim="record.threshold"></label>
      <label>事件结束条件<input type="text" class="ui-input" v-model.trim="record.ends"></label>
    </div>
    <p class="ui-hint">本地试聊读取「地点」「关系阶段」与条件变量。事件持续以触发条件、事件结束条件作为原文匹配词。建议新建常驻条目。外部酒馆按正文理解条件。</p>
  </details>
  <details v-if="!['note','test'].includes(record.purpose)" open>
    <summary>正文与设计对照</summary>
    <p v-if="plan.blocked" class="attention">{{ plan.blocked }}</p>
    <p v-else-if="dirty" class="ui-meta">先保存设计，再选择如何写入。</p>
    <template v-else>
      <div class="grid">
        <div><b>当前正文</b><pre>{{plan.source || '将新建一条常驻世界书'}}</pre></div>
        <div><b>按设计整理的片段</b><pre>{{plan.proposed}}</pre></div>
      </div>
      <details v-if="record.baseline && record.baseline!==plan.source"><summary>上次落实的正文</summary><pre>{{record.baseline}}</pre></details>
      <p v-if="row.when||row.location||row.stage||row.scope==='event'" class="ui-hint">条件按完整片段匹配。请让片段独占一段，修改其中内容时先改设计。</p>
      <p class="ui-hint">写入完整世界书条目。原片段无法唯一定位时保留当前全文，在末尾追加。解绑或移除设计不会删除正文。</p>
      <div class="line">
        <button class="btn-inline" @click="open('merge')">{{ plan.exact?'预览局部更新':plan.source?'预览追加':'预览新条目' }}</button>
        <button class="btn-inline" v-if="plan.source" @click="open('keep')">以当前正文为准或手改</button>
      </div>
      <template v-if="preview">
        <label>确认后的完整正文<textarea class="ui-input" rows="9" v-model="preview.text"></textarea></label>
        <div class="line">
          <button class="btn-inline" @click="preview=null">取消</button>
          <button v-if="preview.token===plan.token" class="btn-inline btn-primary" @click="apply">确认写入并保留快照</button>
          <span class="attention" v-else>原稿已变，请重新预览。</span>
        </div>
      </template>
    </template>
  </details>
</template>
