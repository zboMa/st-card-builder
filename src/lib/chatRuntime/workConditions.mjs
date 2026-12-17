import { splitGreetingText,baselineLeavesFromEntries } from '../mvu/greetingInit.mjs';
import { decodePointer } from '../mvu/updateBlock.mjs';
import { crc32 } from '../utils.mjs';
export const markText=text=>crc32(new TextEncoder().encode(text)).toString(36);

export function currentValues(entries,first,history=[],overrides={}) {
  const values={...baselineLeavesFromEntries(entries),...splitGreetingText(first).leaves};
  for(const m of history) {
    if(m.role!=='assistant') continue;
    for(const block of String(m.content||'').matchAll(/<JSONPatch>([\s\S]*?)<\/JSONPatch>/gi)) {
      let patch;
      try { patch=JSON.parse(block[1]); } catch {continue}
      if(!Array.isArray(patch)) continue;
      for(const item of patch) {
        const key=decodePointer(item?.path).join('.');
        if(!key||key==='__proto__')continue;
        if(item.op==='remove')delete values[key];
        if(['replace','add','insert'].includes(item.op))values[key]=item.value;
        if(item.op==='delta'&&Number.isFinite(+item.value)&&Number.isFinite(+values[key]))values[key]=+values[key]+ +item.value;
      }
    }
  }
  return {...values,...overrides};
}

export function matchesRule(r,values,history=[]) {
  if(r.location && r.location!==(values['地点']??values['世界.地点']))return false;
  if(r.stage && r.stage!==values['关系阶段'])return false;
  if(r.scope==='event') {
    let running=false;
    for(const m of history) {
      const text=String(m.content||'');
      const start=r.trigger ? text.lastIndexOf(r.trigger) : -1;
      const stop=r.ends ? text.lastIndexOf(r.ends) : -1;
      if(start>=0 || stop>=0)running=start>stop;
    }
    if(!running)return false;
  }
  if(!r.when)return true;
  if(!Object.hasOwn(values,r.when))return false;
  const a=values[r.when],b=r.threshold;
  switch(r.operator){
    case '=':return String(a)===String(b);
    case '!=':return String(a)!==String(b);
    case '>':return +a>+b;
    case '<':return +a<+b;
    case '>=':return +a>=+b;
    case '<=':return +a<=+b;
    default:return false;
  }
}

export function ruleGate(record,text) {
  const {when,operator,threshold,stage,location,scope,trigger,ends}=record;
  if(!when&&!stage&&!location&&scope!=='event')return null;
  return {when,operator,threshold,stage,location,scope,trigger,ends,hash:markText(text),size:text.length,head:markText(text.slice(0,64))};
}

// Only hide a uniquely located unchanged passage. Preserve surrounding prose.
export function resolveRules(entries,first,history=[],overrides={}) {
  const values=currentValues(entries,first,history,overrides);
  const notes=[];
  const rows=entries.map(entry=>{
    if(!entry.gates?.length)return entry;
    let text=entry.content||'';
    for(const g of entry.gates) {
      if(matchesRule(g,values,history))continue;
      const found=[];
      for(let i=0;i+g.size<=text.length;) {
        const end=i+g.size;
        if((end===text.length || text[end]==='\n') &&
            (!g.head || markText(text.slice(i,Math.min(i+64,end)))===g.head) &&
            markText(text.slice(i,end))===g.hash) found.push(i);
        const next=text.indexOf('\n',i);
        if(next<0 || found.length>1)break;
        i=next+1;
      }
      const name=entry.displayName || entry.comment || entry.id;
      if(found.length!==1){notes.push(name+' · 条件对应段落已变动，请重新落实');continue}
      const pos=found[0];
      text=(text.slice(0,pos)+text.slice(pos+g.size)).trim();
      notes.push(name+' · 条件未满足');
    }
    return {...entry,content:text,enabled:entry.enabled!==false&&!!text.trim()};
  });
  return {rows,values,notes};
}
