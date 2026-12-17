/** Readable, portable conditions preserved by existing {id,note} consumers. */
export const scopeFields = {person:'在场人物',partner:'关系对象',opening:'开场',place:'地点',stage:'关系阶段'};
export const storyFields = {role:'剧情用途',knowledge:'知情范围',evidence:'发现依据',outcome:'可能后果'};
export const voiceFields = {address:'惯用称谓',avoid:'避用表达',register:'公开与私下语域'};
export const sceneFields = {support:'可用承托',mobility:'活动限制',exit:'转换与退出'};
export const flavorFields = {weight:'出现频率与主辅'};
const fields = {...scopeFields,excludePeople:'排除人物',...storyFields,...voiceFields,...sceneFields,...flavorFields};
const start = '【适用约定 v1】';
const end = '【作者备注】';
export function readSelectionNote(note = '') {
  const text = String(note || '');
  const lines = text.split('\n');
  const last = lines.indexOf(end);
  if (lines[0] !== start || last < 2) return {scope:{}, note:text};
  const scope = {};
  for (const line of lines.slice(1,last)) {
    const entry = Object.entries(fields).find(([,label]) => line.startsWith(label + '：'));
    if (!entry || Object.hasOwn(scope,entry[0])) return {scope:{}, note:text};
    scope[entry[0]] = line.slice(entry[1].length + 1);
  }
  return {scope,note:lines.slice(last + 1).join('\n')};
}
export function writeSelectionNote(scope,note) {
  const lines = [];
  for (const [key,label] of Object.entries(fields)) {
    const value = String(scope[key] || '').replace(/[\r\n]+/g,' ').trim();
    if (value) lines.push(label + '：' + value);
  }
  return lines.length ? [start,...lines,end,note || ''].join('\n').trimEnd() : note || '';
}
export function missingConditions(scope,scene) {
  const split=s=>String(s||'').split(/[、,，]/).map(t=>t.trim()).filter(Boolean);
  const present=new Set(split(scene.person));
  const excluded=split(scope.excludePeople).filter(name=>present.has(name));
  const reasons=Object.entries(scopeFields).filter(([key]) => {
    if (!scope[key]) return false;
    const actual=String(scene[key] || '').trim();
    if (key!=='person') return scope[key]!==actual;
    return !split(scope[key]).every(name=>present.has(name));
  }).map(([key,label])=>label+'：'+scope[key]);
  return excluded.length?[...reasons,'排除人物：'+excluded.join('、')]:reasons;
}
export const scopeInstruction = '仅在全部适用条件成立时引用对应条目。人物离场或条件变化时结束适用。知情范围以已获得的证据为准，背景冲突可保持潜伏。偏好相同时只体现一次；人物当下的拒绝、暂停与撤回立即生效。';
