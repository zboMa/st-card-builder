<script setup>
import { computed,ref,watch } from 'vue';
import { trialInput, entryChecks, responseEvidence } from '../../lib/chatRuntime/workLab.mjs';
import { parseOverrideLines } from '../../lib/mvu/greetingInit.mjs';
import { designView } from '../../lib/card-builder/workDesign.mjs';
import { matchesRule } from '../../lib/chatRuntime/workConditions.mjs';
import { assistantApi } from '../../lib/assistant/assistantBridge.mjs';
import { appFeedback } from '../../lib/ui/appMessage.mjs';
const props=defineProps({card:Object,cases:Array});
const key=ref(''),prompt=ref(''),answer=ref(''),overrides=ref(''),rounds=ref([]),opened=ref(false);
const current=computed(()=>props.cases.find(c=>c.key===key.value)||props.cases[0]);
function reset(){
  prompt.value=current.value?.prompt||'';answer.value='';rounds.value=[];overrides.value='';
}
watch(key,reset,{immediate:true});
const history=computed(()=>rounds.value.flatMap(r=>[{role:'user',content:r.prompt},{role:'assistant',content:r.reply}]));
const test=computed(()=>({...current.value,prompt:prompt.value}));
const variables=computed(()=>props.card.cardBuilderExtensions?.zmer_mvu_design?.variables||[]);
const input=computed(()=>{
  if(!opened.value||!current.value)return null;
  try {
    const opts=window.__workDesign__.options();
    return trialInput(props.card,test.value,{...opts,overrides:parseOverrideLines(overrides.value)},history.value);
  } catch(e){ return {error:e.message} }
});
const predictions=computed(()=>designView(props.card).records.filter(r=>!['note','test'].includes(r.purpose)&&(!r.opening||r.opening===current.value.opening.id)&&(r.when||r.location||r.stage||r.scope==='event')).map(r=>({
  title:r.title,action:r.action,ok:matchesRule(r,input.value?.values||{},[{role:'assistant',content:current.value.opening.text},...history.value,{role:'user',content:prompt.value}])
})));
function number(v,e){
  const values=parseOverrideLines(overrides.value);
  values[v.path]=Number(e.target.value);
  overrides.value=Object.entries(values).map(([k,x])=>k+'='+x).join('\n');
}
function step(){
  const r=input.value;
  if(!r||r.error||!answer.value.trim()||!prompt.value.trim())return;
  const check=responseEvidence(test.value,answer.value,r);
  rounds.value.push({prompt:prompt.value,reply:answer.value,active:r.active,tokens:r.tokens,...check});
  answer.value='';prompt.value='我先等等，看对方会怎么做。';
}
function review(){
  assistantApi.setMode('assistant');
  assistantApi.setInput(['请按回合审查人物动机、知情边界、语气辨识度、连续性、玩家选择和推进空间。引用原句，区分硬错误、审美建议和证据不足。只给局部建议和复测输入。',current.value.label,
    ...rounds.value.slice(-6).map(r=>'玩家 '+r.prompt+'\n回复 '+r.reply+'\n激活 '+r.active.join('、'))].join('\n').slice(0,6400));
  window.__openAssistantSheet__?.();
  appFeedback(null,{level:'success',message:'已预填最近六轮以内的记录，请核对后发送'});
}
</script>
<template>
  <details @toggle="e=>opened=e.target.open">
    <summary>手动推演 · 不调用模型</summary>
    <p class="ui-hint">记录仅留在本页，换用例、切页或重置时清空。变量覆盖优先于回复里的更新，留空即随回复推进。</p>
    <label>推演用例<select v-model="key" class="ui-input cs-native-skip"><option value="" disabled>请选择，默认首项</option><option v-for="c in cases" :key="c.key" :value="c.key">{{c.label}}</option></select></label>
    <div class="grid">
      <label>本轮玩家输入<textarea v-model="prompt" rows="2" class="ui-input"></textarea></label>
      <label>模拟变量覆盖<textarea v-model="overrides" class="ui-input" rows="2" placeholder="每行一项，例如 角色.信任=40"></textarea></label>
    </div>
    <p v-if="input?.error" class="attention">{{input.error}}</p>
    <template v-else-if="input">
      <div class="grid">
        <label v-for="v in variables.filter(v=>v.type==='number'&&v.min!=null&&v.max!=null)" :key="v.path">{{v.path}} · {{input.values[v.path]??v.default}}
          <input type="range" :min="v.min" :max="v.max" :value="input.values[v.path]??v.default" @input="number(v,$event)"/>
        </label>
      </div>
      <p>第 {{rounds.length+1}} 轮 · {{input.tokens}} tokens · 激活 {{input.active.join('、')||'无'}}</p>
      <p v-for="line in input.notes" class="ui-meta">{{line}}</p>
      <p v-for="check in entryChecks(test,input)" :class="{attention:!check.pass}">{{check.kind}} · {{check.term}} · {{check.pass?'符合':'未满足'}}</p>
      <details><summary>变量与设计预测 · 按实际激活清单核对落实情况</summary>
        <pre>{{ JSON.stringify(input.values,null,2) }}</pre>
        <p v-for="r in predictions">{{r.ok?'满足':'未满足'}} · {{r.title}} · {{r.action}}</p>
      </details>
      <details><summary>本轮实际消息</summary><pre>{{JSON.stringify(input.messages,null,2)}}</pre></details>
      <label>手写或粘贴角色回复<textarea v-model="answer" class="ui-input" rows="3"></textarea></label>
      <div class="line">
        <button v-if="answer.trim()&&prompt.trim()" class="btn-inline btn-primary" @click="step">记录并推演下一轮</button>
        <button class="btn-inline" @click="reset">重置本次推演</button>
        <button v-if="rounds.length" class="btn-inline" @click="rounds.pop()">撤回上一轮</button>
        <button v-if="rounds.length" class="btn-inline" @click="review">交给助手做语义审查</button>
      </div>
    </template>
    <details v-for="(r,i) in rounds" :key="i">
      <summary>第 {{i+1}} 轮 · {{r.status}} · {{r.tokens}} tokens</summary>
      <p>{{r.prompt}}</p><pre>{{r.reply}}</pre>
      <p class="ui-meta">{{r.active.join('、')}}</p>
      <p v-for="c in r.checks">{{c.kind}} · {{c.term}} · {{c.pass?'符合':'需核对'}}</p>
    </details>
  </details>
</template>
<style scoped>
input[type=range]{display:block;width:100%;accent-color:var(--color-accent)}
</style>
