<script setup>
import {computed,ref} from 'vue';
import {cardState} from '../../lib/store/cardStore.mjs';
import {castOf} from '../../lib/card-builder/workDesign.mjs';
import {manualToken,variableSource,variableUsage,types,validateVariables} from '../../lib/statusBar/manual.mjs';
import {appFeedback} from '../../lib/ui/appMessage.mjs';
import {showConfirmDialog} from '../../lib/ui/confirmDialog.mjs';
const rows=ref([]), token=ref(''), plain=ref(false), batch=ref(''), people=ref([]);
const usage=computed(()=>variableUsage(cardState(),rows.value));
const result=computed(()=>{try{return {vars:validateVariables(rows.value)}}catch(e){return {error:e.message}}});
function reset(){
  const card=cardState();
  token.value=manualToken(card);
  rows.value=variableSource(card);
  people.value=castOf(card).filter(c=>c.id!=='player');
  plain.value=!window.__statusBarApi__?.getSnapshot()?.hasLayout;
}
function add(path='',initial='0'){
  rows.value.push({fresh:true,path,type:Number.isFinite(+initial)?'number':'string',initial,description:'',min:'',max:'',options:'',check:'',hidden:false});
}
function append(){
  const list=batch.value.trim().split('\n').filter(Boolean);
  if(list.some(line=>line.indexOf('=')<1))return appFeedback(null,{level:'error',message:'每行请填写路径=初值'});
  for(const line of list){const [path,...parts]=line.split('=');add(path.trim(),parts.join('=').trim())}
  batch.value='';
}
async function save(){
  const card=cardState(), id=card.draftId, stamp=token.value, data=JSON.parse(JSON.stringify(rows.value)), layout=plain.value;
  if (!await showConfirmDialog({title:'将变量写回当前卡？',message:'将按表格重建 '+data.length+' 个变量、初始化、更新规则及相关脚本。'+(layout?'基础排版将替换当前状态栏布局。':'保留现有布局并重新绑定。')+'原稿会保存到本机分支。',okText:'写入当前卡'}))return;
  if (await window.__workDesign__.variables(id,stamp,data,layout) && id===cardState().draftId) reset();
}
</script>
<template>
  <details class="manual-vars" @toggle="e=>{if(e.target.open&&!token)reset()}">
    <summary>手动设计变量与排版</summary>
    <template v-if="token">
      <p class="ui-hint">这里的编辑在写入后才会保存。开场单独设置的初值优先。隐藏只控制基础排版，模型仍能读取变量。</p>
      <div class="tools"><button class="btn-inline" @click="add()">新增变量</button>
        <button v-if="people.length" class="btn-inline" @click="people.forEach(c=>add('NPC.'+c.name+'.好感','30'))">为每位人物添加好感</button>
        <button class="btn-inline" @click="reset">放弃编辑并重载</button></div>
      <details><summary>批量录入</summary><textarea class="ui-input" rows="3" aria-label="变量列表" placeholder="每行一项，例如 角色.信任=30" v-model="batch"></textarea>
        <button class="btn-inline" @click="append">追加到列表</button></details>
      <details v-for="(v,i) in rows" :key="i" :open="v.fresh">
        <summary>{{v.path || '未命名变量'}} · {{v.initial}} {{v.hidden?' · 隐藏':''}}</summary>
        <div class="fields">
          <label>路径<input type="text" class="ui-input" v-model.trim="v.path" placeholder="角色.信任"></label>
          <label>类型<select class="ui-input cs-native-skip" v-model="v.type"><option v-for="(name,k) in types" :key="k" :value="k">{{name}}</option></select></label>
          <label>初始值<input type="text" class="ui-input" v-model="v.initial"></label>
          <label>显示名称<input type="text" class="ui-input" v-model="v.description"></label>
          <template v-if="v.type==='number'"><label>下限<input class="ui-input" type="number" v-model="v.min"></label><label>上限<input class="ui-input" type="number" v-model="v.max"></label></template>
          <label v-if="v.type==='enum'">枚举项（顿号分隔）<input type="text" class="ui-input" v-model="v.options"></label>
        </div>
        <label>更新规则（每行一条）<textarea class="ui-input" rows="2" v-model="v.check"></textarea></label>
        <div class="tools"><label><input type="checkbox" v-model="v.hidden"> 不在基础排版显示</label>
          <button class="btn-inline" @click="rows.splice(i,1)">移除此项</button></div>
        <p class="ui-meta">{{ usage[i] }}</p>
      </details>
      <p class="ui-status-tip is-warn" v-if="result.error">{{result.error}}</p>
      <template v-else>
        <label><input type="checkbox" v-model="plain"> 使用基础排版，替换已有布局</label>
        <div v-if="plain" class="fields sample"><span v-for="v in result.vars.filter(v=>!v.hidden)" :key="v.path">{{v.description||v.path}}　<b>{{v.default}}</b></span></div>
        <button class="btn-inline btn-primary" @click="save">预览写入范围 · {{rows.length}} 项</button>
      </template>
    </template>
  </details>
</template>
<style scoped>
.manual-vars {container-type:inline-size;padding:var(--space-3);border-block:1px solid var(--color-border-subtle);margin-bottom:var(--space-3);overflow-wrap:anywhere}
.manual-vars summary {cursor:pointer;color:var(--color-text-label);font-weight:600;padding-block:var(--space-2)}
.manual-vars details {border-bottom:1px solid var(--color-border-subtle);font-size:.84rem}
.fields {display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,12rem),1fr));gap:var(--space-2)}
.tools {display:flex;gap:var(--space-2);flex-wrap:wrap;align-items:center;margin-block:var(--space-3)}
.manual-vars .ui-input {display:block;min-width:0;width:100%;margin-block:var(--space-2)}
.manual-vars label {font-size:.8rem;color:var(--color-text-label)}
.sample {margin-block:var(--space-3);padding:var(--space-3);background:var(--color-surface-inset);font-size:.86rem}
</style>
