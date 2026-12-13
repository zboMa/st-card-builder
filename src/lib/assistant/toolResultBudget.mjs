import { countTokens, truncateToTokens } from './contextManager.mjs';
import { modelFacingToolSummary, toolResultBodyForModel } from './toolTraceSummary.mjs';
import { catalogRows, queryAdultCatalog } from './catalogSearch.mjs';

const MAX_RESULT_TOKENS = 3500;

function readPage(row, body) {
  if (row.error || row.toolName !== 'get_adult_catalog') return null;
  try {
    const data = JSON.parse(body.replace(/^返回:\s*/, ''));
    if (!data?.kinds) return null;
    // Old archives can contain an unfiltered directory even for a narrow group query.
    return Number.isInteger(data.total) ? data : queryAdultCatalog(data.kinds, row.toolArgs || {});
  } catch {
    return null;
  }
}

function pageText(page, seen, room) {
  const rows = catalogRows(page.kinds);
  const lines = [];
  let firstOmitted = null;
  let repeats = 0;
  let left = room - 60;
  for (const [index, { kind, group, item }] of rows.entries()) {
    const key = kind + '/' + item.id;
    if (seen.has(key) && (seen.get(key) || !item.summary)) { repeats++; continue; }
    const label = [kind, group, item.id, item.label].filter(Boolean).join(' | ');
    const detail = item.summary ? ' | ' + item.summary : '';
    const line = countTokens(label + detail) + 2 <= left ? label + detail : label;
    const cost = countTokens(line) + 2;
    if (cost > left) { firstOmitted = index; break; }
    left -= cost;
    lines.push(line);
    seen.set(key, line !== label);
  }
  const nextOffset = firstOmitted == null ? page.nextOffset : page.offset + firstOmitted;
  return ['目录匹配 ' + page.total + ' 项，本次列出 ' + lines.length + ' 项，已列过 ' + repeats + ' 项'
    + (nextOffset == null ? '' : '，nextOffset=' + nextOffset), ...lines].join('\n');
}

function renderResult(row, cap, seen) {
  const body = toolResultBodyForModel(row);
  const page = readPage(row, body);
  const header = (row.error ? '[工具失败] ' : '[工具结果] ') + (page ? '目录检索' : modelFacingToolSummary(row));
  const id = row.id ? '\n[原始结果 ID：' + row.id + ']' : '';
  const room = cap - countTokens(header + '\n' + id) - 4;
  if (room < 32) return truncateToTokens(header + id, cap);
  const text = page ? pageText(page, seen, room) : truncateToTokens(body, room);
  return header + '\n' + text + id;
}

// Allocate only on new wire messages. The archive, call IDs and operation receipts stay intact.
export function fitToolResults(entries, budget) {
  const seen = new Map();
  let remaining = budget;
  for (const [index, { message, row }] of entries.entries()) {
    const cap = Math.max(48, Math.min(MAX_RESULT_TOKENS, Math.floor(remaining / (entries.length - index))));
    message.content = renderResult(row, cap, seen);
    remaining -= countTokens(message.content);
  }
}
