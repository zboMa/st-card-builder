import { ASSISTANT_TOOLS } from './tools.mjs';

// Only trim specialist groups. Card fields, greetings, history, references and navigation stay available.
const groups = [
  [/novel/, /小说|工坊|原文|原著|实体|章节|拆章|文风|知识库|novel|rag/i],
  [/story_graph/, /故事|图谱|剧情|story/i],
  [/chat_|promot.*episode|list_promotions/, /试聊|聊天|回流|反馈|晋升|chat/i],
  [/^(list_cards|switch_card|create_card|duplicate_card|rename_card|delete_card|import_card)$/, /切换|复制|新建|创建|删除|导入|重命名|改名|卡片管理|卡列表|card-manager/i],
  [/statusbar/, /状态栏|状态条|变量|面板|数值|mvu|statusbar/i],
  [/adult|affection|corruption/, /成人|限定|世界观|预设|框架|口味|姿势|话术|话风|恶堕|好感|纯爱|配卡|搭配|目录|nsfw|ntl|adult/i],
  [/export|lint|suggest_fixes/, /导出|检查|校验|诊断|修复|审查|审计|预览|lint|export|audit/i],
  [/engine|prompt_ids/, /引擎|提示词|参数|模型|配置|生成设置|ai-config|prompt-config/i],
  [/worldbook|entity_graph/, /世界书|设定集|条目|触发词|词条|图谱|骨架|地点|势力|worldbook|lorebook/i],
];

export function selectAssistantTools(records = [], view = '', plan = null, requested = []) {
  const prompts = records.filter(row => row.role === 'user' && !row.modelHidden).slice(-2);
  const current = prompts.at(-1);
  const source = [view, plan?.title, ...(plan?.steps || []).map(item => item.tool), ...requested, ...prompts.map(row => row.content), ...(current?.references || []).map(ref => ref.kind)].join(' ');
  const used = new Set(records.slice(prompts.length ? records.lastIndexOf(prompts[0]) : 0)
    .filter(row => !row.modelHidden && row.toolName).map(row => row.toolName));
  const activeGroups = groups.filter(([pattern, keywords]) =>
    keywords.test(source) || [...used].some(name => pattern.test(name)));
  return ASSISTANT_TOOLS.filter(({ name }) => {
    if (name === 'generate_character_draft' || name === 'generate_worldbook_skeleton') return false;
    if (used.has(name) || source.includes(name) || /完整工具|全部工具/.test(source)) return true;
    const group = groups.find(([pattern]) => pattern.test(name));
    return !group || activeGroups.includes(group);
  });
}
