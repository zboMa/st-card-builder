/**
 * 助手重试规划（纯函数，可单测）。
 * 重试不读输入框、不追加用户消息：
 * - 最后一条用户消息之后没有工具轨迹：去掉可重试错误，从 step 0 重跑
 * - 已有工具轨迹：保留轨迹与非错误气泡，去掉可重试错误，从工具结果续接
 */
import { isLongFormGuardError, isStatusBarGateError } from './generationContext.mjs';

/**
 * 重试按钮只属于会话最后一条，且这条必须是可重试错误。
 * 前面的红条不提供重试：按钮一律重发最后一条用户输入，点早先的失败会把后面已经继续的对话一起改掉。
 * @param {object[]} messages
 * @param {number} index
 * @returns {boolean}
 */
export function isTailRetryTarget(messages, index) {
  var list = Array.isArray(messages) ? messages : [];
  if (index !== list.length - 1) return false;
  return isRetryableAssistantError(list[index]);
}

/**
 * 「重新生成」按钮只属于会话最后一条正常 assistant 文本回复。
 * 错误红条走重试（isTailRetryTarget）；工具轨迹 / 压缩卡不算回复。
 * @param {object[]} messages
 * @param {number} index
 * @returns {boolean}
 */
export function isTailRegenerateTarget(messages, index) {
  var list = Array.isArray(messages) ? messages : [];
  if (index !== list.length - 1) return false;
  return isRegenerableAssistantReply(list[index]);
}

/**
 * 正常（非错误）assistant 文本回复，可被丢弃重生成。
 * @param {object} msg
 * @returns {boolean}
 */
export function isRegenerableAssistantReply(msg) {
  if (!msg || msg.role !== 'assistant' || msg.error || msg.compaction) return false;
  var text = String(msg.displayContent != null ? msg.displayContent : (msg.content || '')).trim();
  return text !== '';
}

/**
 * 失败红条是否可重试。
 * 新消息带 retryable；旧会话只有 error，正文可能是半角「错误:」或全角「错误：」。
 * 撤销失败 / 应用失败永远不可重试。
 * @param {object} msg
 * @returns {boolean}
 */
export function isRetryableAssistantError(msg) {
  if (!msg || msg.role !== 'assistant' || !msg.error) return false;
  var text = String(msg.displayContent != null ? msg.displayContent : (msg.content || '')).trim();
  if (/^撤销失败[:：]/.test(text) || /^应用失败[:：]/.test(text)) return false;
  if (msg.retryable) return true;
  if (/^错误[:：]/.test(text)) return true;
  if (/failed to fetch/i.test(text)) return true;
  return false;
}

/**
 * @param {object[]} uiMessages
 * @returns {null | {
 *   userIndex: number,
 *   userText: string,
 *   toolCount: number,
 *   mode: 'restart' | 'continue',
 *   startStep: number,
 *   nextMessages: object[],
 * }}
 */
/**
 * 确认后点「应用」的收场。
 * resume：应用成功，或长文守卫拦住后要规划重选工具。叫醒规划写下一步。
 * reopen：请求没到达，确认卡留着，不叫模型。
 * stop：工具返回业务失败，结束本轮，不叫模型。
 * @param {{ threw?: boolean, ok?: boolean, error?: string }} outcome
 * @returns {'resume'|'reopen'|'stop'}
 */
export function planApplyOutcome(outcome) {
  var o = outcome || {};
  if (o.threw) return 'reopen';
  if (o.ok) return 'resume';
  if (isLongFormGuardError(o.error) || isStatusBarGateError(o.error)) return 'resume';
  return 'stop';
}

export function planAssistantRetry(uiMessages) {
  var list = Array.isArray(uiMessages) ? uiMessages : [];
  var userIndex = -1;
  for (var i = list.length - 1; i >= 0; i--) {
    if (list[i] && list[i].role === 'user') {
      userIndex = i;
      break;
    }
  }
  if (userIndex < 0) return null;
  var userText = String(list[userIndex].content || '').trim();
  if (!userText) return null;

  var floor = userIndex;
  for (var c = list.length - 1; c > userIndex; c--) {
    if (list[c] && list[c].compaction && list[c].ok) {
      floor = c;
      break;
    }
  }
  var toolCount = 0;
  var next = [];
  for (var j = 0; j < list.length; j++) {
    var m = list[j];
    if (j > floor && m && m.role === 'tool' && !m.running) toolCount += 1;
    if (j > userIndex && isRetryableAssistantError(m)) continue;
    next.push(m);
  }

  const completed = list[userIndex].workPlan?.steps?.some(s => ['done','staged','applied'].includes(s.state));
  var continueTurn = toolCount > 0 || !!completed;
  return {
    userIndex: userIndex,
    userText: userText,
    toolCount: toolCount,
    mode: continueTurn ? 'continue' : 'restart',
    startStep: completed ? 1 : continueTurn ? Math.max(1, toolCount) : 0,
    nextMessages: next,
  };
}

/**
 * 重新生成规划：丢掉最后一条用户消息之后的最后一条正常 assistant 文本回复，
 * 保留已执行的 tool 轨迹 / 压缩卡 / 更早的 thought，再决定 restart 或 continue。
 * 有工具轨迹走 continue（从工具结果续写，不重跑已应用的写工具）；没有则从 step 0 重跑。
 * @param {object[]} uiMessages
 * @returns {null | {
 *   userIndex: number,
 *   userText: string,
 *   toolCount: number,
 *   mode: 'restart' | 'continue',
 *   startStep: number,
 *   nextMessages: object[],
 *   droppedReply: boolean,
 * }}
 */
export function planAssistantReroll(uiMessages) {
  var list = Array.isArray(uiMessages) ? uiMessages : [];
  var userIndex = -1;
  for (var i = list.length - 1; i >= 0; i--) {
    if (list[i] && list[i].role === 'user') {
      userIndex = i;
      break;
    }
  }
  if (userIndex < 0) return null;
  var userText = String(list[userIndex].content || '').trim();
  if (!userText) return null;

  var replyIndex = -1;
  for (var r = list.length - 1; r > userIndex; r--) {
    if (isRegenerableAssistantReply(list[r])) {
      replyIndex = r;
      break;
    }
  }

  var floor = userIndex;
  for (var c = list.length - 1; c > userIndex; c--) {
    if (list[c] && list[c].compaction && list[c].ok) {
      floor = c;
      break;
    }
  }
  var toolCount = 0;
  var next = [];
  for (var j = 0; j < list.length; j++) {
    var m = list[j];
    if (j === replyIndex) continue;
    if (j > floor && m && m.role === 'tool' && !m.running) toolCount += 1;
    next.push(m);
  }

  var continueTurn = toolCount > 0;
  return {
    userIndex: userIndex,
    userText: userText,
    toolCount: toolCount,
    mode: continueTurn ? 'continue' : 'restart',
    startStep: continueTurn ? Math.max(1, toolCount) : 0,
    nextMessages: next,
    droppedReply: replyIndex >= 0,
  };
}
