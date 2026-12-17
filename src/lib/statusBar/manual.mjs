import { baselineLeavesFromEntries } from '../mvu/greetingInit.mjs';
import { fingerprint,designView } from '../card-builder/workDesign.mjs';
import { buildPlainStatusBody,plainStatusCss,pathsFromMvuDesign } from '../statusBarBuild.mjs';
export const types={number:'数值',string:'文本',boolean:'布尔',enum:'枚举',array:'列表',object:'对象'};
export function variableSource(card) {
  const saved=card.cardBuilderExtensions?.zmer_mvu_design?.variables||[];
  const values=baselineLeavesFromEntries(card.worldbookEntries||[]);
  const vars=saved.length?saved:Object.keys(values).map(path=>({path}));
  return vars.map(v=>{
    const value=v.default ?? values[v.path] ?? '';
    const type=v.type || (Array.isArray(value)?'array':typeof value);
    return {path:v.path,type,initial:typeof value==='string'?value:JSON.stringify(value),
      min:v.min??'',max:v.max??'',description:v.description||'',options:(v.options||[]).join('、'),
      check:[v.check||[]].flat().join('\n'),hidden:!!v.hidden,format:v.format||''};
  });
}
export const manualToken=card=>fingerprint([card.draftId,card.cardBuilderExtensions,card.worldbookEntries,card.regexScripts,card.tavernHelperScripts]);
export function validateVariables(rows) {
  if (!rows.length) throw Error('请先添加变量。');
  const paths=new Set();
  return rows.map(row=>{
    const path=String(row.path||'').trim();
    if (!path || path.split('.').some(p=>!p.trim()||p!==p.trim()||Object.hasOwn(Object.prototype,p)||p==='prototype'||/[\\/:\n\r<>"{}\[\]#]/.test(p))) throw Error('请检查路径 '+path);
    for (const p of paths) if (p===path || p.startsWith(path+'.') || path.startsWith(p+'.')) throw Error('路径重复或父子冲突 '+path);
    paths.add(path);
    const type=row.type;
    if (!Object.hasOwn(types,type)) throw Error('未知类型 '+path);
    const raw=String(row.initial??'');
    const variable={path,type,default:raw,description:row.description.trim(),hidden:!!row.hidden,format:row.format||'',check:row.check.split('\n').map(s=>s.trim()).filter(Boolean)};
    if (variable.check.length>6) throw Error(path+' 最多六条更新规则');
    if (type==='number') {
      if (!raw.trim() || !Number.isFinite(+raw)) throw Error(path+' 初值应为数字');
      variable.default=+raw;
      for (const key of ['min','max']) if (String(row[key]??'').trim()) {
        if (!Number.isFinite(+row[key])) throw Error(path+' 边界应为数字');
        variable[key]=+row[key];
      }
      if (+raw<variable.min || +raw>variable.max) throw Error(path+' 超出上下限');
    }
    if (type==='boolean') {
      if (!['true','false'].includes(raw)) throw Error(path+' 初值应为 true 或 false');
      variable.default=raw==='true';
    }
    if (type==='enum') {
      variable.options=[...new Set(row.options.split(/[,、，]/).map(x=>x.trim()).filter(Boolean))];
      if (variable.options.length>16 || !variable.options.includes(raw)) throw Error(path+' 枚举最多 16 项，须包含初值');
    }
    if (type==='array'||type==='object') {
      let parsed;
      try { parsed=JSON.parse(raw); } catch { throw Error(path+' 初值需要合法 JSON'); }
      if (type==='array' ? !Array.isArray(parsed)||parsed.some(x=>typeof x!=='string') :
        !parsed || typeof parsed!=='object'||Array.isArray(parsed)||Object.keys(parsed).some(k=>Object.hasOwn(Object.prototype,k))) throw Error(path+' 需要字符串数组或键值对象');
      variable.default=parsed;
    }
    return variable;
  });
}
export function manualLayout(variables) {
  const paths=pathsFromMvuDesign({variables:variables.filter(v=>!v.hidden)});
  if (!paths.length) throw Error('基础排版至少需要一个公开变量。');
  return {customBodyHtml:buildPlainStatusBody(paths,{},true),customCss:plainStatusCss()};
}
export function variableUsage(card,rows) {
  const view=designView(card);
  return rows.map(v=>{
    const refs=view.records.filter(r=>v.path && [r.path,r.when].includes(v.path)).map(r=>r.title);
    const readers=(card.worldbookEntries||[]).filter(e=>v.path&&String(e.reads||'').split(/[,，、\s]+/).includes(v.path)).map(e=>e.displayName);
    const messages=[];
    if (!v.check.trim()) messages.push('未手填更新规则');
    if (!refs.length && !readers.length) messages.push('未关联设计或读取条目');
    for(const o of view.openings) {
      const n=o.init[v.path];
      if(n!==undefined && v.type==='number' && ((v.min!==''&&n<+v.min)||(v.max!==''&&n>+v.max))) messages.push(o.label+' 初值越界');
    }
    for(const r of view.records.filter(r=>r.when===v.path && v.type==='number')) {
      if ((v.max!=='' && ['>','>=','='].includes(r.operator) && (+r.threshold>+v.max || r.operator==='>'&&+r.threshold===+v.max)) ||
          (v.min!=='' && ['<','<=','='].includes(r.operator) && (+r.threshold<+v.min || r.operator==='<'&&+r.threshold===+v.min))) messages.push(r.title+' 条件无法达到');
    }
    return [...refs,...readers,...messages].join(' · ');
  });
}
