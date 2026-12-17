export const libraryKey = 'stcb:authorExamples:v1';
export function authorExample(input) {
  const item = {};
  for (const k of ['name','before','after','why']) item[k] = String(input[k] || '').trim();
  if (!item.name || (!item.after && !item.why)) throw new Error('请填写样稿名称以及认可的写法或偏好。');
  if (item.name.length>80 || item.why.length>800 || item.before.length>4000 || item.after.length>4000) throw new Error('样稿过长，请截取最能体现差异的片段。');
  if (/sk-[\w-]{12,}|api[ _-]?key|密码|密钥/i.test(JSON.stringify(item))) throw new Error('请移除可能的敏感信息。');
  return item;
}

export function sampleInstruction(item) {
  return ['本次创作请遵循我选定的写作偏好。示例仅供参考，不要把样稿的人物和剧情引入本卡。',
    item.why && '希望保留的特点\n' + item.why,
    item.before && '不采用的写法\n' + item.before,
    item.after && '认可的写法\n' + item.after].filter(Boolean).join('\n\n');
}
