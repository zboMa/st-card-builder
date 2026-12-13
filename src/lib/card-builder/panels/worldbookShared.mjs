/**
 * 世界书面板：共享闭包状态与逻辑（拆自 worldbook）
 */
import { getDefaultWBEntry, normalizeWBEntry, clampInt } from '../state.mjs';
import { strategyLabelZh } from '../../utils.mjs';
import { buildWorldviewHintFromItems } from '../../presets/worldviews/index.mjs';
import { createVirtualList } from '../../ui/virtualList.mjs';
import { SYSTEM_DIGEST_PREFIX } from '../../adult/systemDigest.mjs';
import { countTokens, formatTokenCount } from '../../tokenStats.mjs';
import {
  wbEntryTitle,
  wbEntrySearchHaystack,
  wbEntryFamily,
  wbKindLabel,
  wbKindLabelForEntry,
  wbTypeTagClass,
  wbTypeTagLabel,
  wbFamilyLabel,
  wbEntryTitleReadOnly,
  isSystemEntry,
  entryExportComment,
} from '../../worldbook/worldbookUi.mjs';
import { fromAiJsonEntry, normalizeDraftEntry } from '../../worldbook/worldbookEntryBridge.mjs';
import { buildGenerationPack, formatAdultModeLine, relationMentionWarning } from '../../assistant/generationContext.mjs';
import { normalizeIntentBrief, briefToPrompt, splitContract, briefChecklist, checkEntries, entryTextLength, limitsForEntry } from '../../assistant/intentBrief.mjs';

/** 世界书行估算高度（TanStack estimateSize + measure） */
export var WB_VL_ROW_HEIGHT = 72;

/** @param {object} ctx */
export function createWorldbookShared(ctx) {
  var escapeHtml = ctx.escapeHtml;
  var entriesList, btnCreateEntry;

  // ============================================================
  //  本地可变状态
  // ============================================================
  var editingIndex = -1;
  var isCreatingEntry = false;
  var pendingOrganizeData = null;
  var cachedSearchResults = null;
  var KEYGEN_BATCH_CHAR_LIMIT = 20000;
  var KEYGEN_BATCH_ITEM_LIMIT = 8;
  var KEYGEN_MAX_RETRY_ROUNDS = 3;
  var wbFamilyFilter = 'all';
  var wbVl = null;
  var wbDelegated = false;
  var publishView = null;

  function entryPassesFamilyFilter(rawEntry) {
    if (wbFamilyFilter === 'all') return true;
    return wbEntryFamily(rawEntry) === wbFamilyFilter;
  }

  // token 估算缓存：挂原始条目引用（WeakMap），避免序列化污染；normalizeWBEntry 返回新对象不丢缓存
  var wbTokCache = new WeakMap();

  function getWorldviewHintBlock() {
    var items = [];
    if (ctx.panels.aiEngine && typeof ctx.panels.aiEngine.getWorldviewPresetItems === 'function') {
      items = ctx.panels.aiEngine.getWorldviewPresetItems() || [];
    } else if (Array.isArray(ctx.state.worldviewPresetItems) && ctx.state.worldviewPresetItems.length) {
      items = ctx.state.worldviewPresetItems;
    } else if (ctx.panels.aiEngine && typeof ctx.panels.aiEngine.getWorldviewPresetId === 'function') {
      var id = ctx.panels.aiEngine.getWorldviewPresetId() || '';
      if (id) items = [{ id: id, note: '' }];
    }
    return buildWorldviewHintFromItems(items, { stage: 'worldbook' }) || '';
  }

  // ============================================================
  //  工具函数
  // ============================================================
  function truncatePreviewLine(text, maxLen) {
    var cap = maxLen || 100;
    var one = String(text || '').replace(/\s+/g, ' ').trim();
    if (!one) return '';
    return one.length > cap ? one.slice(0, cap) + '\u2026' : one;
  }

  function setStatusBar(el, text, color) {
    if (!el) return;
    if (!text) {
      el.style.display = 'none';
      el.textContent = '';
      return;
    }
    el.style.display = 'flex';
    el.innerHTML = text;
    if (color) el.style.color = color;
  }

  // ============================================================
  //  弹窗管理
  // ============================================================
  var WB_MODAL_IDS = ['wbModalSingle', 'wbModalOrganize', 'wbModalKeygen', 'wbModalEdit'];

  function openWbModal(id) {
    var el = ctx.$(id);
    if (!el) return;
    if (!el._wbModalHome) el._wbModalHome = el.parentNode;
    document.body.appendChild(el);
    el.hidden = false;
    el.setAttribute('aria-hidden', 'false');
    document.body.classList.add('wb-modal-open');
  }

  function closeWbModal(id) {
    var el = ctx.$(id);
    if (!el) return;
    el.hidden = true;
    el.setAttribute('aria-hidden', 'true');
    if (el._wbModalHome && el.parentNode !== el._wbModalHome) {
      el._wbModalHome.appendChild(el);
    }
    if (id === 'wbModalEdit') {
      editingIndex = -1;
      isCreatingEntry = false;
      updateCreateEntryButtonState();
    }
    var anyOpen = WB_MODAL_IDS.some(function(mid) {
      var m = ctx.$(mid);
      return m && !m.hidden;
    });
    if (!anyOpen) document.body.classList.remove('wb-modal-open');
  }

  // ============================================================
  //  编辑器表单渲染 / 读写
  // ============================================================
  function renderSelectOptions(options, selectedValue) {
    var selected = String(selectedValue);
    var html = '';
    options.forEach(function(option) {
      html += '<option value="' + escapeHtml(option.value) + '"' + (selected === String(option.value) ? ' selected' : '') + '>' + escapeHtml(option.label) + '</option>';
    });
    return html;
  }

  function strategyTagClass(strategy) {
    if (strategy === 'constant') return 'is-constant';
    if (strategy === 'vectorized') return 'is-vectorized';
    return 'is-selective';
  }

  function renderStrategyTag(strategy) {
    var s = strategy || 'selective';
    return '<span class="wb-strategy-tag ' + strategyTagClass(s) + '">'
      + '<span class="wb-strategy-dot" aria-hidden="true"></span>'
      + escapeHtml(strategyLabelZh(s))
      + '</span>';
  }

  function renderWbEditorFields(index, entry, isNew) {
    entry = normalizeWBEntry(entry);
    var editorId = isNew ? 'wb_editor_new' : 'wb_editor_' + index;
    var strategyOptions = renderSelectOptions([
      { value: 'constant', label: '\u5E38\u9A7B' },
      { value: 'selective', label: '\u53EF\u9009' },
      { value: 'vectorized', label: '\u5411\u91CF\u5316' },
    ], entry.strategy);
    var positionOptions = renderSelectOptions([
      { value: '0', label: '0 \u2014 \u89D2\u8272\u5B9A\u4E49\u4E4B\u524D' },
      { value: '1', label: '1 \u2014 \u89D2\u8272\u5B9A\u4E49\u4E4B\u540E' },
      { value: '2', label: '2 \u2014 \u793A\u4F8B\u6D88\u606F\u4E4B\u524D' },
      { value: '3', label: '3 \u2014 \u793A\u4F8B\u6D88\u606F\u4E4B\u540E' },
      { value: '4', label: '4 \u2014 \u6309\u6DF1\u5EA6\u63D2\u5165' },
      { value: '5', label: '5 \u2014 \u4F5C\u8005\u6CE8\u91CA\u4E4B\u524D' },
      { value: '6', label: '6 \u2014 \u4F5C\u8005\u6CE8\u91CA\u4E4B\u540E' },
    ], entry.position);
    var roleOptions = renderSelectOptions([
      { value: '0', label: '\u7CFB\u7EDF' },
      { value: '1', label: '\u7528\u6237' },
      { value: '2', label: '\u52A9\u624B' },
    ], entry.role);
    var titleVal = escapeHtml(entry.displayName || wbEntryTitle(entry));
    var titleReadOnly = wbEntryTitleReadOnly(entry) ? ' readonly' : '';
    return ''
      + '<div class="wb-inline-editor" id="' + editorId + '" data-editor-index="' + index + '">'
      +   '<div class="form-group">'
      +     '<label>\u6761\u76EE\u6807\u9898</label>'
      +     '<input type="text" data-field="displayName" placeholder="\u4F8B\u5982\uFF1A===\u7279\u6B8A\u6B66\u5668===" value="' + titleVal + '"' + titleReadOnly + ' />'
      +   '</div>'
      +   '<div class="form-group">'
      +     '<label>\u8BBE\u5B9A\u5185\u5BB9</label>'
      +     '<textarea data-field="content" placeholder="\u5177\u4F53\u8BBE\u5B9A\u8BE6\u60C5...">' + escapeHtml(entry.content) + '</textarea>'
      +   '</div>'
      +   '<div class="form-group">'
      +     '<label>\u89E6\u53D1\u8BCD \u2014 \u591A\u4E2A\u7528\u82F1\u6587\u9017\u53F7\u9694\u5F00</label>'
      +     '<input type="text" data-field="keys" placeholder="\u7A7A\u4E3A\u5E38\u9A7B\uFF0C\u6709\u8BCD\u4E3A\u89E6\u53D1" value="' + escapeHtml((entry.keys || []).join(', ')) + '" />'
      +   '</div>'
      +   '<div class="form-group">'
      +     '<label>职责</label>'
      +     '<input type="text" data-field="job" placeholder="这条进上下文时要完成的事，可空" value="' + escapeHtml(entry.job || '') + '" />'
      +   '</div>'
      +   '<div class="grid-2">'
      +     '<div class="form-group">'
      +       '<label>同组名</label>'
      +       '<input type="text" data-field="group" placeholder="可空" value="' + escapeHtml(entry.group || '') + '" />'
      +     '</div>'
      +     '<div class="form-group">'
      +       '<label>读取路径</label>'
      +       '<input type="text" data-field="reads" placeholder="变量路径，可空" value="' + escapeHtml(entry.reads || '') + '" />'
      +     '</div>'
      +   '</div>'
      +   '<div class="grid-2">'
      +     '<div class="form-group">'
      +       '<label>\u89E6\u53D1\u7B56\u7565</label>'
      +       '<select data-field="strategy">' + strategyOptions + '</select>'
      +     '</div>'
      +     '<div class="form-group">'
      +       '<label>\u63D2\u5165\u4F4D\u7F6E</label>'
      +       '<select data-field="position">' + positionOptions + '</select>'
      +     '</div>'
      +   '</div>'
      +   '<div class="grid-3">'
      +     '<div class="form-group">'
      +       '<label>\u6DF1\u5EA6</label>'
      +       '<input type="number" data-field="depth" value="' + escapeHtml(entry.depth) + '" min="0" />'
      +     '</div>'
      +     '<div class="form-group">'
      +       '<label>\u89D2\u8272</label>'
      +       '<select data-field="role">' + roleOptions + '</select>'
      +     '</div>'
      +     '<div class="form-group">'
      +       '<label>\u987A\u5E8F</label>'
      +       '<input type="number" data-field="order" value="' + escapeHtml(entry.order) + '" />'
      +     '</div>'
      +   '</div>'
      +   '<div class="form-group">'
      +     '<label>\u6982\u7387 (%)</label>'
      +     '<input type="number" data-field="prob" value="' + escapeHtml(entry.prob) + '" min="1" max="100" />'
      +   '</div>'
      + '</div>';
  }

  function getInlineEditorRoot(index) {
    return document.getElementById(index < 0 ? 'wb_editor_new' : 'wb_editor_' + index);
  }

  function readInlineEditorValue(root, field) {
    var el = root ? root.querySelector('[data-field="' + field + '"]') : null;
    return el ? el.value : '';
  }

  function readInlineEditorEntry(root, existing) {
    var base = getDefaultWBEntry();
    var patch = {
      displayName: readInlineEditorValue(root, 'displayName').trim(),
      content: readInlineEditorValue(root, 'content').trim(),
      keys: readInlineEditorValue(root, 'keys').split(/[,，]/).map(function(k) { return k.trim(); }).filter(function(k) { return k; }),
      job: readInlineEditorValue(root, 'job').trim(),
      group: readInlineEditorValue(root, 'group').trim(),
      reads: readInlineEditorValue(root, 'reads').trim(),
      strategy: readInlineEditorValue(root, 'strategy') || base.strategy,
      position: clampInt(readInlineEditorValue(root, 'position'), base.position, 0, 6),
      depth: clampInt(readInlineEditorValue(root, 'depth'), base.depth, 0, 999),
      role: clampInt(readInlineEditorValue(root, 'role'), base.role, 0, 2),
      order: clampInt(readInlineEditorValue(root, 'order'), base.order, 0, 999),
      prob: clampInt(readInlineEditorValue(root, 'prob'), base.prob, 1, 100),
    };
    if (existing && typeof existing === 'object') {
      return normalizeWBEntry(Object.assign({}, existing, patch));
    }
    return normalizeWBEntry(Object.assign({}, base, patch));
  }

  function focusWbModalEditor() {
    setTimeout(function() {
      var body = ctx.$('wbModalEditBody');
      if (!body) return;
      var target = body.querySelector('[data-field="displayName"]');
      if (target) target.focus();
    }, 0);
  }

  function openWbEditModal(index, entry, isNew) {
    var titleEl = ctx.$('wbModalEditTitle');
    var tipEl = ctx.$('wbModalEditTip');
    var errEl = ctx.$('wbModalEditError');
    var bodyEl = ctx.$('wbModalEditBody');
    var saveBtn = ctx.$('btnWbModalSave');
    if (!bodyEl) return;
    if (titleEl) titleEl.textContent = isNew ? '\u65B0\u5EFA\u4E16\u754C\u4E66\u6761\u76EE' : '\u7F16\u8F91\u4E16\u754C\u4E66\u6761\u76EE';
    if (tipEl) {
      tipEl.hidden = false;
      tipEl.textContent = isNew
        ? '\u624B\u52A8\u5F55\u5165\u4F1A\u63D2\u5165\u5230\u6761\u76EE\u5217\u8868 \u00B7 Esc / \u906E\u7F69\u5173\u95ED'
        : '\u4FDD\u5B58\u540E\u8986\u76D6\u672C\u6761 \u00B7 Esc / \u906E\u7F69\u5173\u95ED';
    }
    if (errEl) {
      errEl.hidden = true;
      errEl.textContent = '';
    }
    if (saveBtn) saveBtn.textContent = isNew ? '\u4FDD\u5B58\u65B0\u6761\u76EE' : '\u4FDD\u5B58\u4FEE\u6539';
    bodyEl.innerHTML = renderWbEditorFields(index, entry, isNew);
    openWbModal('wbModalEdit');
    focusWbModalEditor();
  }

  // ============================================================
  //  条目 CRUD 辅助
  // ============================================================
  function updateCreateEntryButtonState() {
    if (!btnCreateEntry) return;
    btnCreateEntry.textContent = isCreatingEntry ? '\u53D6\u6D88\u65B0\u5EFA' : '\u65B0\u5EFA';
  }

  function resetWBForm() {
    editingIndex = -1;
    isCreatingEntry = false;
    updateCreateEntryButtonState();
  }

  function toggleCreateEntryForm() {
    if (isCreatingEntry) {
      closeWbModal('wbModalEdit');
      return;
    }
    editingIndex = -1;
    isCreatingEntry = true;
    updateCreateEntryButtonState();
    openWbEditModal(-1, getDefaultWBEntry(), true);
  }

  function editEntry(index) {
    if (editingIndex === index && !isCreatingEntry) {
      closeWbModal('wbModalEdit');
      return;
    }
    editingIndex = index;
    isCreatingEntry = false;
    updateCreateEntryButtonState();
    openWbEditModal(index, ctx.state.worldbookEntries[index] || getDefaultWBEntry(), false);
  }

  function cancelInlineEdit() {
    closeWbModal('wbModalEdit');
  }

  function showWbEditError(msg) {
    var tipEl = ctx.$('wbModalEditTip');
    var errEl = ctx.$('wbModalEditError');
    if (tipEl) tipEl.hidden = true;
    if (errEl) {
      errEl.hidden = false;
      errEl.textContent = msg || '';
    }
  }

  function saveInlineEntry(index) {
    var editorRoot = getInlineEditorRoot(index);
    if (!editorRoot) return;
    var existing = index >= 0 ? ctx.state.worldbookEntries[index] : null;
    var nextEntry = readInlineEditorEntry(editorRoot, existing);
    if (!nextEntry.content.trim()) {
      showWbEditError('\u5185\u5BB9\u4E0D\u80FD\u4E3A\u7A7A');
      var contentEl = editorRoot.querySelector('[data-field="content"]');
      if (contentEl) contentEl.focus();
      return;
    }
    if (index >= 0) ctx.state.worldbookEntries[index] = nextEntry;
    else ctx.state.worldbookEntries.push(nextEntry);
    closeWbModal('wbModalEdit');
    renderEntriesList();
    ctx.save();
  }

  // ============================================================
  //  NSFW / NTL 提示构建
  // ============================================================
  function buildNsfwFlavorHint() {
    if (typeof window.__buildAdultPromptHints__ === 'function') {
      var hints = window.__buildAdultPromptHints__() || {};
      return hints.nsfw || '';
    }
    var data = window.__nsfwFlavorData__;
    if (!ctx.state.nsfwEnabled || !data) return '';
    var items = Array.isArray(ctx.state.nsfwFlavorItems) ? ctx.state.nsfwFlavorItems : [];
    if (!items.length && ctx.state.nsfwFlavor) items = [{ id: ctx.state.nsfwFlavor, note: '' }];
    if (!items.length) return '';
    if (typeof data.buildHintFromItems === 'function') {
      return data.buildHintFromItems(items);
    }
    return '';
  }

  function buildNtlHintForPrompt() {
    if (typeof window.__buildAdultPromptHints__ === 'function') {
      var hints = window.__buildAdultPromptHints__() || {};
      return hints.ntl || '';
    }
    var data = window.__nsfwFlavorData__;
    if (!ctx.state.ntlEnabled || !data) return '';
    var items = Array.isArray(ctx.state.ntlTabooItems) && ctx.state.ntlTabooItems.length
      ? ctx.state.ntlTabooItems
      : (ctx.state.ntlTabooTypes || []).map(function(id) { return { id: id, note: '' }; });
    if (!items.length) return '';
    if (typeof data.buildNtlHintFromTypes === 'function') {
      return data.buildNtlHintFromTypes(items, { tabooTypes: data.tabooTypes });
    }
    var lines = ['\n\u3010NTL \u7981\u5FCC\u65B9\u5411\u3011'];
    items.forEach(function(it) {
      var id = it && it.id ? it.id : it;
      var info = data.tabooTypes[id];
      if (info) {
        lines.push('- ' + info.label + '\uFF1A' + info.description
          + (it && it.note ? '\uFF1B\u7528\u6237\u8865\u5145\uFF1A' + it.note : ''));
      }
    });
    return lines.join('\n');
  }

  function buildAdultCanonHint() {
    if (typeof window.__buildAdultPromptHints__ === 'function') {
      var hints = window.__buildAdultPromptHints__() || {};
      return hints.canon || '';
    }
    return '';
  }

  // ============================================================
  //  预设 / 联网搜索
  // ============================================================
  function getActivePresetsStr() {
    var bridge = typeof window !== 'undefined' ? window.__getActivePresetsStr__ : null;
    if (typeof bridge === 'function') return String(bridge() || '');
    var list = window.__parsedPresetList__ || [];
    return list.filter(function(p) { return p.enabled; })
      .map(function(p) { return '[\u89C4\u5219: ' + p.name + ']\n' + p.content; }).join('\n\n');
  }

  function buildAINativeSearchPrompt(query) {
    var ps = window.__promptStore__;
    if (!ps) return '';
    var text = ps.get('aiNativeSearch') || '';
    if (text && ps.applyTemplate) {
      return ps.applyTemplate(text, { query: query });
    }
    return text;
  }

  async function performSearchIfEnabled(userQuery) {
    var sc = window.__searchConfig__;
    if (!sc || !sc.isEnabled()) return { searchText: '', searchResults: null, mode: 'off' };
    var engine = sc.getEngine();
    var customQuery = sc.getCustomQuery();
    var query = customQuery || userQuery;
    var count = sc.getResultCount();
    var lang = sc.getLang();
    if (engine !== 'none') {
      try {
        var results = await sc.executeSearch(query, count, lang);
        if (results && results.length > 0) {
          cachedSearchResults = results;
          return { searchText: sc.formatForPrompt(results), searchResults: results, mode: 'engine' };
        }
      } catch (err) {
        return { searchText: buildAINativeSearchPrompt(query), searchResults: null, mode: 'ai_fallback', error: err.message };
      }
    }
    return { searchText: buildAINativeSearchPrompt(query), searchResults: null, mode: 'ai_native' };
  }

  // ============================================================
  //  AI 单条生成（供 UI 按钮 + 助手复用）
  // ============================================================
  async function generatePersonSplit(customDirection, stepInfo, signal, contextOpts, brief) {
    var title = String(brief.target.title || '该人物').replace(/^人物(基础|成人向)｜/, '') || '该人物';
    var baseTitle = '人物基础｜' + title;
    var nsfwTitle = '人物成人向｜' + title;
    var baseBrief = Object.assign({}, brief, {
      target: Object.assign({}, brief.target, { title: baseTitle }),
      mustNot: (brief.mustNot || []).concat(['私密身体', '露骨性描写']),
      split: { policy: 'single', maxChars: 0, maxParts: 1, parts: [] },
    });
    var nsfwBrief = Object.assign({}, brief, {
      target: Object.assign({}, brief.target, { title: nsfwTitle }),
      split: { policy: 'single', maxChars: 0, maxParts: 1, parts: [] },
    });
    var baseDirection = [
      customDirection || '',
      '【本次只写人物基础】只写身份、外貌、性格、关系、说话方式、行为边界；不写 NSFW_information、私密身体、成人向互动。',
      '标题固定为「' + baseTitle + '」。',
    ].filter(Boolean).join('\n\n');
    var baseResult = await generateContextAwareWBEntry(baseDirection, stepInfo, signal, Object.assign({}, contextOpts, {
      multi: false,
      preview: true,
      brief: baseBrief,
      basePart: true,
      skipPersonPairCheck: true,
      includeCharData: true,
      includeOtherEntries: true,
    }));
    var baseEntries = (baseResult && baseResult.entries) || [];
    if (!baseEntries.length || (baseResult.intentCheck && !baseResult.intentCheck.pass)) {
      return {
        entries: baseEntries,
        intentCheck: baseResult && baseResult.intentCheck,
        split: brief.split,
        needsReview: true,
        linkWarnings: [],
        linkWarning: '',
      };
    }
    var baseEntry = baseEntries[0];
    var nsfwDirection = [
      customDirection || '',
      '【本次只写人物成人向】只写 NSFW_information、Limits、Kinks、成人向互动与代价；不重复人物基础设定。',
      '标题固定为「' + nsfwTitle + '」。',
      '【人物基础参考】\n' + String(baseEntry.content || '').slice(0, 1200),
    ].filter(Boolean).join('\n\n');
    var nsfwResult = await generateContextAwareWBEntry(nsfwDirection, stepInfo, signal, Object.assign({}, contextOpts, {
      multi: false,
      preview: true,
      brief: nsfwBrief,
      skipPersonPairCheck: true,
      includeCharData: false,
      includeOtherEntries: true,
    }));
    var entries = baseEntries.concat((nsfwResult && nsfwResult.entries) || []);
    var finalCheck = checkEntries(entries, brief, { adultOn: true });
    var result = {
      entries: entries,
      intentCheck: finalCheck,
      split: brief.split,
      linkWarnings: [],
      linkWarning: '',
    };
    if (!finalCheck.pass) {
      result.needsReview = true;
      return result;
    }
    if (contextOpts.preview) return result;
    entries.forEach(function(entry) {
      var warning = relationMentionWarning(entry.content, ctx.state.worldbookEntries);
      if (warning) result.linkWarnings.push(warning);
      ctx.state.worldbookEntries.push(entry);
    });
    result.linkWarning = result.linkWarnings[0] || '';
    return result;
  }

  async function generateContextAwareWBEntry(customDirection, stepInfo, signal, contextOpts) {
    if (!stepInfo) stepInfo = '';
    contextOpts = contextOpts || {};
    var assistantContext = String(contextOpts.assistantContext || '');
    var multi = !!contextOpts.multi;
    var preview = !!contextOpts.preview;
    var basePart = !!contextOpts.basePart;
    var adultOn = !!(ctx.state.nsfwEnabled || ctx.state.ntlEnabled);
    var brief = contextOpts.brief
      ? normalizeIntentBrief(contextOpts.brief, { adultOn: adultOn, instruction: customDirection })
      : (multi ? normalizeIntentBrief(customDirection, { adultOn: adultOn }) : null);
    if (multi && brief && brief.target.type === 'person' && adultOn && brief.split.policy === 'person_base_nsfw') {
      return await generatePersonSplit(customDirection, stepInfo, signal, contextOpts, brief);
    }
    var url = String(ctx.$('apiUrl').value).replace(/\/$/, '') + '/chat/completions';
    var key = ctx.val('apiKey');
    var model = ctx.val('modelSelect');
    var searchInjection = '';
    if (window.__searchConfig__ && window.__searchConfig__.isEnabled()) {
      var sq = customDirection || ctx.val('charName') + ' ' + ctx.val('charDesc').substring(0, 100);
      var sr = await performSearchIfEnabled(sq);
      searchInjection = sr.searchText || '';
    }
    var wbIncludeOtherEntries = ctx.$('wbIncludeOtherEntries');
    var includeOthers = contextOpts.includeOtherEntries != null
      ? !!contextOpts.includeOtherEntries
      : (!!(contextOpts.forceLinks) || !wbIncludeOtherEntries || wbIncludeOtherEntries.checked);
    var presetsStr = getActivePresetsStr();
    var presetBlock = presetsStr ? '\n\n【文风约束】：\n' + presetsStr : '';
    var wbIncludeCharData = ctx.$('wbIncludeCharData');
    var includeChar = contextOpts.includeCharData != null
      ? !!contextOpts.includeCharData
      : (!!(contextOpts.forceScene) || (wbIncludeCharData && wbIncludeCharData.checked));
    var adultHints = (typeof window.__buildAdultPromptHints__ === 'function')
      ? (window.__buildAdultPromptHints__() || {})
      : {};
    var wvHint = getWorldviewHintBlock();
    var pack = buildGenerationPack({
      instruction: customDirection || '',
      entries: includeOthers ? (preview && contextOpts.projectedState?.worldbookEntries || ctx.state.worldbookEntries) : [],
      character: preview && contextOpts.projectedState || { charName: ctx.val('charName'), charDesc: ctx.val('charDesc') },
      worldviewHint: wvHint,
      adultHints: {
        gate: adultHints.gate || formatAdultModeLine(!!ctx.state.nsfwEnabled, !!ctx.state.ntlEnabled),
        nsfw: basePart ? '' : buildNsfwFlavorHint(),
        ntl: basePart ? '' : buildNtlHintForPrompt(),
        canon: basePart ? '' : buildAdultCanonHint(),
        vessel: basePart ? '' : (adultHints.vessel || ''),
      },
      includeCharacter: includeChar,
      includeRelations: includeOthers,
      charDescCap: (wbIncludeCharData && wbIncludeCharData.checked) ? 2000 : 400,
    });
    var intentBlock = brief ? (briefToPrompt(brief) + '\n\n' + splitContract(brief)) : '';
    var intentGuide = brief ? (ctx.promptText('wbIntentCheck', '') || '') : '';
    var checkBlock = brief ? briefChecklist(brief) : '';
    var sysPrompt = (intentBlock ? intentBlock + '\n\n' : '')
      + ctx.promptText('wbSingle', '') + stepInfo + '\n' + pack + presetBlock
      + (assistantContext ? '\n【助手上下文】\n' + assistantContext : '')
      + '\n【冲突处理】若「本次任务」与「世界观预设」冲突，以本次任务为准，已确认的 Limits 仍优先。'
      + searchInjection
      + (intentGuide ? '\n' + intentGuide : '')
      + (checkBlock ? '\n' + checkBlock : '')
      + (multi
        ? '\n【输出】：1个JSON对象 { "entries": [ { "comment": "标题", "type": "worldview|location|faction|person|event|item|ability|other", "content": "按职责写完", "keys": ["触发词"], "strategy": "selective 或 constant", "splitRole": "base|nsfw|topic" } ] }。按拆条规则输出 1–N 条；每条只讲一件事；人物在 AdultMode 开启时拆基础与成人向。不要用一条长文代替拆条。type 必填，人物用 person。标题用命名规则，不要加 [小说人物]。已有的 <% %> 与 {{ }} 原样保留。'
        : '\n【输出】：1个JSON对象 { "comment": "标题", "type": "worldview|location|faction|person|event|item|ability|other", "content": "按职责写完", "keys": ["触发词"], "strategy": "selective 或 constant" }。type 必填，人物用 person。标题用人名，不要加 [小说人物]。短事实保持短。已有的 <% %> 与 {{ }} 原样保留。');
    var userPrompt = multi
      ? '按【本次任务】和拆条规则生成 1–N 条，一次返回 entries；不要重复索引里已有条目，并写清和它们的关系。'
      : (customDirection
        ? '按【本次任务】生成仅仅 1 条，不要重复索引里已有条目，并写清和它们的关系。'
        : '自由发挥一条，拒绝重复已有条目；有世界观预设则紧贴其语汇，并写清和已有人物、物品、地点的关系。');
    var headers = { 'Content-Type': 'application/json' };
    if (key) headers['Authorization'] = 'Bearer ' + key;
    var aiResp = await ctx.fetchAIContent({
      context: multi ? '世界书拆条生成' : '世界书单条生成',
      url: url,
      headers: headers,
      model: model,
      messages: [{ role: 'system', content: sysPrompt }, { role: 'user', content: userPrompt }],
      temperature: 0.8,
      httpErrorPrefix: '请求失败 HTTP ',
      signal: signal,
    });
    var rows = [];
    if (multi) {
      try {
        var arr = ctx.extractJsonArray(aiResp.content, '世界书拆条生成');
        if (Array.isArray(arr) && arr.length) rows = arr;
      } catch (e) { /* fallback to object */ }
      if (!rows.length) {
        var obj = ctx.extractJsonObj(aiResp.content, '世界书拆条生成');
        rows = Array.isArray(obj && obj.entries) ? obj.entries : [obj];
      }
    } else {
      rows = [ctx.extractJsonObj(aiResp.content, multi ? '世界书拆条生成' : '世界书单条生成')];
    }
    rows = rows.filter(function(row) { return row && typeof row === 'object'; });
    var entries = rows.map(function(row) { return fromAiJsonEntry(row, getDefaultWBEntry()); })
      .filter(function(entry) { return entry && String(entry.content || '').trim(); });
    var check = brief ? checkEntries(rows, brief, {
      adultOn: adultOn,
      skipPersonPair: !!contextOpts.skipPersonPairCheck,
    }) : null;
    var result = {
      entries: entries,
      intentCheck: check,
      split: brief ? brief.split : null,
      linkWarnings: [],
      linkWarning: '',
    };
    if (check && !check.pass) {
      result.needsReview = true;
      return result;
    }
    if (preview) return result;
    entries.forEach(function(entry) {
      var warning = relationMentionWarning(entry.content, ctx.state.worldbookEntries);
      if (warning) result.linkWarnings.push(warning);
      ctx.state.worldbookEntries.push(entry);
    });
    result.linkWarning = result.linkWarnings[0] || '';
    return result;
  }

  // ============================================================
  //  AI 重写 / 扩写
  // ============================================================
  async function aiRewriteEntry(index, req, btn, opts) {
    opts = opts || {};
    var brief = opts.brief
      ? normalizeIntentBrief(opts.brief, { adultOn: !!(ctx.state.nsfwEnabled || ctx.state.ntlEnabled), instruction: req || '' })
      : null;
    var url = String(ctx.$('apiUrl').value).replace(/\/$/, '') + '/chat/completions';
    var key = ctx.val('apiKey');
    var model = ctx.val('modelSelect');
    if (!model) {
      alert('请先选择模型！');
      throw new Error('请先选择模型');
    }
    var projected = opts.preview && opts.projectedState;
    var sourceEntries = projected?.worldbookEntries || ctx.state.worldbookEntries;
    var old = sourceEntries[index];
    var oldText = btn && btn.textContent;
    if (btn) { btn.disabled = true; btn.textContent = '⏳ 重铸中...'; }
    var isSkeleton = old.content.length < 60;
    var taskType = isSkeleton ? 'wb_expand' : 'wb_rewrite';
    try {
      var run = async function(task) {
        var presetsStr = getActivePresetsStr();
        var expandHint = isSkeleton ? '\n\n【重要】：原条目还是占位。按它的职责写完，短事实保持短，并写清与已有条目的关系。' : '';
        var searchInjection = '';
        if (window.__searchConfig__ && window.__searchConfig__.isEnabled()) {
          var sq = entryExportComment(old) + ' ' + (req || '');
          var sr = await performSearchIfEnabled(sq);
          searchInjection = sr.searchText || '';
        }
        var adultHints = (typeof window.__buildAdultPromptHints__ === 'function')
          ? (window.__buildAdultPromptHints__() || {})
          : {};
        var pack = buildGenerationPack({
          instruction: req || '',
          entries: sourceEntries,
          excludeIndex: index,
          focusTitle: entryExportComment(old),
          character: projected || { charName: ctx.val('charName'), charDesc: ctx.val('charDesc') },
          worldviewHint: getWorldviewHintBlock(),
          adultHints: {
            gate: adultHints.gate || formatAdultModeLine(!!ctx.state.nsfwEnabled, !!ctx.state.ntlEnabled),
            nsfw: buildNsfwFlavorHint(),
            ntl: buildNtlHintForPrompt(),
            canon: buildAdultCanonHint(),
            vessel: adultHints.vessel || '',
          },
          includeCharacter: true,
          charDescCap: 400,
        });
        var intentBlock = brief ? (briefToPrompt(brief) + '\n\n' + splitContract(brief)) : '';
        var intentGuide = brief ? (ctx.promptText('wbIntentCheck', '') || '') : '';
        var checkBlock = brief ? briefChecklist(brief) : '';
        var sys = (intentBlock ? intentBlock + '\n\n' : '')
          + ctx.promptText('wbRewrite', '') + '\n' + pack
          + '\n【原词条】: 标题: ' + entryExportComment(old) + ' | 策略: ' + old.strategy + ' | 触发词: ' + old.keys.join(',')
          + '\n内容: ' + old.content
          + (presetsStr ? '\n【文风】：\n' + presetsStr : '')
          + expandHint
          + '\n【冲突处理】若「本次任务」与「世界观预设」冲突，以本次任务为准，已确认的 Limits 仍优先。'
          + searchInjection
          + (intentGuide ? '\n' + intentGuide : '')
          + (checkBlock ? '\n' + checkBlock : '')
          + '\n【任务】：重写。输出JSON：{ "comment": "标题", "type": "worldview|location|faction|person|event|item|ability|other", "content": "按职责写完", "keys": ["触发词"], "strategy": "selective 或 constant", "position": ' + old.position + ' }。type 必填：原条目已有类型就沿用，没有则按这条是什么补上，人物用 person。标题用人名，不要加 [小说人物]。已有的 <% %> 与 {{ }} 原样保留。';
        var h = { 'Content-Type': 'application/json' };
        if (key) h['Authorization'] = 'Bearer ' + key;
        var aiResp = await ctx.fetchAIContent({
          context: '世界书重写/索引' + index,
          url: url,
          headers: h,
          model: model,
          messages: [{ role: 'system', content: sys }, { role: 'user', content: '按本次任务重写这一条，只输出 JSON。' }],
          temperature: 0.8,
          httpErrorPrefix: 'HTTP ',
          signal: task.signal,
        });
        var ed = ctx.extractJsonObj(aiResp.content, '世界书重写/索引' + index);
        var merged = fromAiJsonEntry(ed, old);
        var lengthWarning = '';
        if (brief) {
          var limits = limitsForEntry(merged, brief);
          var length = entryTextLength(merged);
          if (length > limits.target) {
            lengthWarning = '内容偏长：' + length + ' 字，目标 ' + limits.target + ' 字；仍已写入，可手动精简。';
          }
        }
        if (opts.preview) {
          var previewOthers = sourceEntries.filter(function(entry) { return String(entry && entry.id || '') !== String(old.id || ''); });
          var previewWarning = relationMentionWarning(merged.content, previewOthers);
          return { entry: merged, linkWarning: [lengthWarning, previewWarning].filter(Boolean).join('；') };
        }
        ctx.state.worldbookEntries[index] = merged;
        renderEntriesList();
        ctx.save();
        var others = ctx.state.worldbookEntries.filter(function(_, i) { return i !== index; });
        var mentionWarning = relationMentionWarning(merged.content, others);
        return [lengthWarning, mentionWarning].filter(Boolean).join('；');
      };
      if (opts.preview) return await run({ signal: opts.signal });
      var tracked = await ctx.runTracked({ type: taskType, title: isSkeleton ? '世界书扩写' : '世界书重写', target: wbEntryTitle(old) || ('#' + index) }, run);
      return { linkWarning: tracked || '' };
    } catch (err) {
      if (!ctx.isTrackedAbort(err)) {
        alert('\u91CD\u5199\u5931\u8D25: ' + err.message);
        throw err;
      }
    } finally {
      if (btn) { btn.disabled = false; btn.textContent = oldText || '\u2728 AI\u91CD\u5199'; }
    }
  }

  // ============================================================
  //  核心渲染：条目列表（虚拟列表 + 事件委托）
  // ============================================================
  function cachedEntryTokens(entry) {
    if (!entry || typeof entry !== 'object') return 0;
    var content = String((entry && entry.content) || '');
    var sig = content.length + '|' + content.slice(0, 24);
    var c = wbTokCache.get(entry);
    if (c && c.sig === sig) return c.t;
    var t = countTokens(content);
    wbTokCache.set(entry, { sig: sig, t: t });
    return t;
  }

  function refreshWbTokenCount() {
    var el = ctx.$('wbTokenCount');
    if (!el) return;
    var list = ctx.state.worldbookEntries || [];
    var n = list.length;
    if (!n) {
      el.textContent = '0 条 · 0 tok';
      el.title = '0 tokens';
      return;
    }
    el.textContent = '…';
    var total = 0;
    var i = 0;
    (function step() {
      var end = Math.min(i + 30, n);
      for (; i < end; i++) {
        total += cachedEntryTokens(list[i]);
      }
      if (i < n) { setTimeout(step, 0); return; }
      el.textContent = n + ' 条 · ' + formatTokenCount(total) + ' tok';
      el.title = total + ' tokens';
    })();
  }

  function renderWbTypeTag(rawEntry) {
    var cls = wbTypeTagClass(rawEntry);
    var label = wbTypeTagLabel(rawEntry);
    if (!cls || !label) return '';
    return '<span class="' + cls + '">' + escapeHtml(label) + '</span>';
  }

  function renderWbEntryRow(entry, index) {
    var rawEntry = entry; // 原始引用：token 缓存挂这里（normalize 返回新对象）
    var entry = normalizeWBEntry(rawEntry);
    var isSk = entry.content.length < 60 || String(entry.content || '').indexOf('\u5F85\u5C55\u5F00') >= 0;
    var posMap = ['\u89D2\u8272\u524D', '\u89D2\u8272\u540E', '\u793A\u4F8B\u524D', '\u793A\u4F8B\u540E', '\u6309\u6DF1\u5EA6', '\u6CE8\u91CA\u524D', '\u6CE8\u91CA\u540E'];
    var safeComment = escapeHtml(wbEntryTitle(rawEntry));
    var previewLine = truncatePreviewLine(entry.content, 80);
    var metaLine = '\u4F4D\u7F6E: ' + (posMap[entry.position] || entry.position) + ' | \u987A\u5E8F: ' + entry.order + ' | \u6DF1\u5EA6: ' + entry.depth + ' | \u6982\u7387: ' + entry.prob + '%';
    var entryTok = cachedEntryTokens(rawEntry);
    if (entryTok != null) metaLine += ' | \u6B63\u6587 ' + entryTok + ' tok';
    var skBadge = isSk ? '<span class="wb-skel-badge">\u9AA8\u67B6</span>' : '';
    var strategyBadge = renderStrategyTag(entry.strategy);
    var typeTag = renderWbTypeTag(rawEntry);
    var sysBadge = isSystemEntry(rawEntry)
      ? '<span class="wb-sys-badge">\u4F53\u7CFB</span>' : '';
    var aiTitle = isSk ? 'AI \u5C55\u5F00' : 'AI \u91CD\u5199';
    return '<div class="entry-item" data-wb-index="' + index + '" id="wbEntryItem_' + index + '">'
      + '<div class="entry-item-header">'
      + '<div class="entry-info">'
      + '<div class="entry-info-title-row">'
      + '<span class="entry-title-group">'
      + '<button type="button" class="entry-title-btn" data-wb-act="edit" data-wb-index="' + index + '" title="\u7F16\u8F91\u6761\u76EE">' + safeComment + '</button>'
      + typeTag
      + '</span>'
      + '<span class="entry-title-badges">' + strategyBadge + skBadge + sysBadge + '</span>'
      + '</div>'
      + (previewLine ? '<p class="entry-preview-line">' + escapeHtml(previewLine) + '</p>' : '')
      + '<p class="entry-meta-line">' + escapeHtml(metaLine) + '</p>'
      + '</div>'
      + '<div class="entry-actions">'
      + '<button class="entry-icon-btn" type="button" data-wb-act="edit" data-wb-index="' + index + '" title="\u7F16\u8F91" aria-label="\u7F16\u8F91">\u270E</button>'
      + '<button class="entry-icon-btn' + (isSk ? ' btn-ai-expand' : '') + '" type="button" data-wb-act="ai" data-wb-index="' + index + '" title="' + aiTitle + '" aria-label="' + aiTitle + '">\u2726</button>'
      + '<button class="entry-icon-btn is-danger" type="button" data-wb-act="delete" data-wb-index="' + index + '" title="\u5220\u9664" aria-label="\u5220\u9664">\u00D7</button>'
      + '</div></div></div>';
  }

  function ensureWbVirtualList() {
    if (!entriesList) return null;
    if (wbVl && wbVl._el === entriesList) return wbVl;
    if (wbVl) wbVl.destroy();
    entriesList.classList.add('is-vl');
    wbVl = createVirtualList({
      viewport: entriesList,
      rowHeight: WB_VL_ROW_HEIGHT,
      overscan: 10,
      gap: 8,
      renderRow: function(item) { return renderWbEntryRow(item.entry, item.index); },
      emptyHtml: '<div class="wb-entries-empty ui-empty-tip">\u6682\u65E0\u4E16\u754C\u4E66\u6761\u76EE\uFF0C\u70B9\u51FB\u53F3\u4E0A\u300C\u65B0\u5EFA\u300D\u6216\u300C\u5355\u6761\u751F\u6210\u300D</div>',
    });
    wbVl._el = entriesList;
    wbVl.mount();
    return wbVl;
  }

  function ensureWbDelegation() {
    if (!entriesList || wbDelegated) return;
    wbDelegated = true;
    entriesList.addEventListener('click', function(ev) {
      var el = ev.target;
      if (!el || !el.closest) return;
      var actEl = el.closest('[data-wb-act]');
      if (!actEl) return;
      ev.stopPropagation();
      var act = actEl.getAttribute('data-wb-act');
      var index = parseInt(actEl.getAttribute('data-wb-index'), 10);
      if (!Number.isFinite(index)) return;
      if (act === 'edit') {
        editEntry(index);
        return;
      }
      if (act === 'ai') {
        promptAiRewrite(index, actEl);
        return;
      }
      if (act === 'delete') {
        deleteWbEntryAt(index);
      }
    });
  }

  async function promptAiRewrite(index, btn) {
    var old = ctx.state.worldbookEntries[index];
    if (!old) return;
    var isSk = String(old.content || '').length < 60;
    var req = '';
    if (!isSk) {
      var ans = await ctx.showPromptDialog({
        icon: '✦',
        title: 'AI 重写世界书',
        message: '填写修改要求（将覆盖该条目正文）。',
        okText: '开始重写',
        cancelText: '取消',
        defaultValue: '',
        placeholder: '怎么修改？',
      });
      if (ans == null) return;
      req = String(ans || '').trim();
      if (!req) return alert('\u8BF7\u586B\u5199\u4FEE\u6539\u8981\u6C42\uFF01');
    } else {
      var ans2 = await ctx.showPromptDialog({
        icon: '✦',
        title: 'AI 展开骨架',
        message: '可留空直接展开，或输入额外要求。',
        okText: '展开',
        cancelText: '取消',
        defaultValue: '',
        placeholder: '可选额外要求…',
      });
      if (ans2 == null) return;
      req = String(ans2 || '').trim();
    }
    await aiRewriteEntry(index, req, btn);
  }

  async function deleteWbEntryAt(index) {
    var ok = await ctx.showConfirmDialog({
      icon: '🗑️',
      title: '删除世界书条目？',
      message: '确认删除该世界书条目？此操作不可撤销。',
      okText: '删除',
      cancelText: '取消',
    });
    if (!ok) return;
    ctx.state.worldbookEntries.splice(index, 1);
    if (editingIndex === index) closeWbModal('wbModalEdit');
    else if (editingIndex > index) editingIndex--;
    renderEntriesList();
    ctx.flushSave();
  }

  function renderEntriesList() {
    if (publishView) { publishView(); return; }
    if (!entriesList) return;
    entriesList.style.display = '';
    ensureWbDelegation();
    var vlist = ensureWbVirtualList();
    var wbEntries = (ctx.state.worldbookEntries || []).map(function(entry, index) {
      return { entry: entry, index: index };
    }).filter(function(row) {
      return entryPassesFamilyFilter(row.entry);
    });
    updateCreateEntryButtonState();

    if (!wbEntries.length) {
      if (vlist) vlist.setItems([], { resetScroll: true });
      entriesList.innerHTML = '<div class="wb-entries-empty ui-empty-tip">\u6682\u65E0\u4E16\u754C\u4E66\u6761\u76EE\uFF0C\u70B9\u51FB\u53F3\u4E0A\u300C\u65B0\u5EFA\u300D\u6216\u300C\u5355\u6761\u751F\u6210\u300D</div>';
    } else if (vlist) {
      vlist.setItems(wbEntries);
    }

    window.dispatchEvent(new CustomEvent('worldbook-changed'));
    refreshWbTokenCount();
    var wbSearchInput = ctx.$('wbSearchInput');
    if (wbSearchInput && wbSearchInput.value) renderWbSearchResults(wbSearchInput.value);
  }

  // ============================================================
  //  搜索
  // ============================================================
  function escapeRegex(s) {
    return String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  }

  function highlightMatch(text, query) {
    var safeText = escapeHtml(text || '');
    if (!query) return safeText;
    var safeQuery = escapeHtml(query);
    if (!safeQuery) return safeText;
    var re;
    try { re = new RegExp(escapeRegex(safeQuery), 'gi'); }
    catch (e) { return safeText; }
    return safeText.replace(re, function(m) { return '<mark>' + m + '</mark>'; });
  }

  function buildWbHitSnippet(text, q, queryLen) {
    var raw = String(text || '');
    if (!raw) return '';
    var idx = raw.toLowerCase().indexOf(q);
    if (idx === -1) {
      return raw.length > 72 ? raw.substring(0, 72) + '\u2026' : raw;
    }
    var start = Math.max(0, idx - 24);
    var end = Math.min(raw.length, idx + queryLen + 40);
    return (start > 0 ? '\u2026' : '') + raw.substring(start, end) + (end < raw.length ? '\u2026' : '');
  }

  function renderWbSearchResults(query) {
    var wbSearchResults = ctx.$('wbSearchResults');
    var wbSearchCount = ctx.$('wbSearchCount');
    var wbSearchClear = ctx.$('wbSearchClear');
    var wbSearchInput = ctx.$('wbSearchInput');
    if (!wbSearchResults) return;
    var trimmed = query ? query.trim() : '';
    if (!trimmed) {
      wbSearchResults.style.display = 'none';
      wbSearchResults.innerHTML = '';
      if (wbSearchCount) wbSearchCount.textContent = '';
      if (wbSearchClear) wbSearchClear.style.display = 'none';
      return;
    }
    if (wbSearchClear) wbSearchClear.style.display = 'flex';
    var q = trimmed.toLowerCase();
    var wbScopeTitle = ctx.$('wbScopeTitle');
    var wbScopeKeys = ctx.$('wbScopeKeys');
    var wbScopeContent = ctx.$('wbScopeContent');
    var scopeTitle = !wbScopeTitle || wbScopeTitle.checked;
    var scopeKeys = !wbScopeKeys || wbScopeKeys.checked;
    var scopeContent = !wbScopeContent || wbScopeContent.checked;
    if (!scopeTitle && !scopeKeys && !scopeContent) {
      scopeTitle = scopeKeys = scopeContent = true;
    }
    var matches = [];
    ctx.state.worldbookEntries.forEach(function(rawEntry, index) {
      if (!entryPassesFamilyFilter(rawEntry)) return;
      var entry = normalizeWBEntry(rawEntry);
      var titleText = wbEntryTitle(rawEntry);
      var keysText = (entry.keys || []).join(', ');
      var content = entry.content || '';
      var titleMatch = scopeTitle && titleText.toLowerCase().indexOf(q) !== -1;
      var keysMatch = scopeKeys && keysText.toLowerCase().indexOf(q) !== -1;
      var contentMatch = scopeContent && content.toLowerCase().indexOf(q) !== -1;
      if (titleMatch || keysMatch || contentMatch) {
        matches.push({
          index: index,
          entry: entry,
          rawEntry: rawEntry,
          keysText: keysText,
          titleText: titleText,
          titleMatch: titleMatch,
          keysMatch: keysMatch,
          contentMatch: contentMatch,
        });
      }
    });

    if (wbSearchCount) wbSearchCount.textContent = '\u547D\u4E2D ' + matches.length + ' / ' + ctx.state.worldbookEntries.length + ' \u6761';
    wbSearchResults.style.display = 'flex';

    if (matches.length === 0) {
      wbSearchResults.innerHTML = '<div class="wb-search-empty">\u65E0\u547D\u4E2D</div>';
      return;
    }

    var html = matches.map(function(m) {
      var entry = m.entry;
      var fields = [];
      if (m.titleMatch) fields.push('<strong>\u6807\u9898</strong>');
      if (m.keysMatch) fields.push('<strong>\u89E6\u53D1\u8BCD</strong>');
      if (m.contentMatch) fields.push('<strong>\u5185\u5BB9</strong>');
      var snippetSrc = '';
      if (m.contentMatch) snippetSrc = entry.content || '';
      else if (m.keysMatch) snippetSrc = m.keysText || '';
      else snippetSrc = entry.content || m.keysText || '';
      var snippet = buildWbHitSnippet(snippetSrc, q, trimmed.length);
      var hitTitle = m.titleText || wbEntryTitle(m.rawEntry) || '';
      var titleHtml = highlightMatch(hitTitle || '\u672A\u547D\u540D', trimmed);
      var snippetHtml = highlightMatch(snippet, trimmed);
      return '<div class="wb-search-hit" role="button" tabindex="0" data-jump-index="' + m.index + '" title="\u8DF3\u8F6C\u5E76\u5C55\u5F00\u8BE5\u6761\u76EE">' +
        '<div class="wb-search-hit-main">' +
          '<span class="wb-search-hit-title" title="' + escapeHtml(hitTitle || '') + '">' + titleHtml + '</span>' +
          renderStrategyTag(entry.strategy) +
          '<span class="wb-search-hit-fields">' + fields.join(' \u00B7 ') + '</span>' +
        '</div>' +
        (snippet ? '<div class="wb-search-hit-snippet">' + snippetHtml + '</div>' : '') +
      '</div>';
    }).join('');
    wbSearchResults.innerHTML = html;

    wbSearchResults.querySelectorAll('.wb-search-hit').forEach(function(row) {
      function go() {
        var idx = parseInt(row.getAttribute('data-jump-index'), 10);
        jumpToWbEntry(idx);
      }
      row.addEventListener('click', go);
      row.addEventListener('keydown', function(e) {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          go();
        }
      });
    });
  }

  function jumpToWbEntry(idx) {
    if (!Number.isFinite(idx) || idx < 0 || idx >= ctx.state.worldbookEntries.length) return;
    renderEntriesList();
    if (wbVl) {
      var vlItems = wbVl.getItems();
      var vlPos = -1;
      for (var vi = 0; vi < vlItems.length; vi++) {
        if (vlItems[vi] && vlItems[vi].index === idx) {
          vlPos = vi;
          break;
        }
      }
      if (vlPos >= 0) wbVl.scrollToIndex(vlPos);
    }
    var targetDiv = document.getElementById('wbEntryItem_' + idx);
    if (targetDiv) {
      targetDiv.classList.add('is-search-focus');
      targetDiv.style.transition = 'box-shadow 0.3s ease';
      targetDiv.style.boxShadow = '0 0 0 2px rgba(56, 189, 248, 0.6)';
      setTimeout(function() {
        targetDiv.style.boxShadow = '';
        targetDiv.classList.remove('is-search-focus');
      }, 1800);
    } else if (entriesList) {
      entriesList.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
    editEntry(idx);
  }

  // ============================================================
  //  AI 批量触发词生成
  // ============================================================
  function sanitizeGeneratedKeys(keys, oldKeys) {
    var source = Array.isArray(keys) ? keys : [];
    var merged = source.concat(Array.isArray(oldKeys) ? oldKeys : []);
    var out = [];
    var seen = {};
    merged.forEach(function(k) {
      var t = String(k || '').trim();
      if (!t) return;
      if (t.length > 24) return;
      var low = t.toLowerCase();
      if (seen[low]) return;
      seen[low] = true;
      out.push(t);
    });
    return out.slice(0, 8);
  }

  function buildKeygenCompactEntries(batch) {
    return batch.map(function(item) {
      return {
        index: item.index,
        comment: entryExportComment(item.entry) || wbEntryTitle(item.entry) || '',
        current_keys: item.entry.keys || [],
        content_preview: (item.entry.content || '').trim().substring(0, 240),
      };
    });
  }

  function estimateKeygenPayloadChars(charBlock, batch) {
    var compactEntries = buildKeygenCompactEntries(batch);
    var userPrompt = '\u89D2\u8272\u53C2\u8003\uFF1A\n' + JSON.stringify(charBlock, null, 2)
      + '\n\n\u8BF7\u4E3A\u4EE5\u4E0B\u4E16\u754C\u4E66\u6761\u76EE\u751F\u6210\u66F4\u5408\u9002\u7684\u89E6\u53D1\u8BCD\uFF1A\n'
      + JSON.stringify(compactEntries, null, 2);
    return userPrompt.length;
  }

  function splitTargetsForKeygen(targets, charBlock) {
    var batches = [];
    var current = [];

    targets.forEach(function(item) {
      var tentative = current.concat([item]);
      var size = estimateKeygenPayloadChars(charBlock, tentative);
      if (current.length > 0 && (size > KEYGEN_BATCH_CHAR_LIMIT || tentative.length > KEYGEN_BATCH_ITEM_LIMIT)) {
        batches.push(current);
        current = [item];
        return;
      }
      current = tentative;
    });

    if (current.length > 0) batches.push(current);
    return batches;
  }

  async function generateTriggerKeysBatch(batch, signal, opts) {
    opts = opts || {};
    var url = String(ctx.$('apiUrl').value).replace(/\/$/, '') + '/chat/completions';
    var key = ctx.val('apiKey');
    var model = ctx.val('modelSelect');
    if (!model) throw new Error('\u8BF7\u5148\u9009\u62E9 AI \u6A21\u578B\uFF01');

    var headers = { 'Content-Type': 'application/json' };
    if (key) headers['Authorization'] = 'Bearer ' + key;

    var charBlock = {
      name: ctx.val('charName'),
      worldbook: ctx.val('wbName'),
      description_preview: ctx.val('charDesc').substring(0, 300),
    };

    var compactEntries = buildKeygenCompactEntries(batch);

    var sysPrompt = ctx.promptText('wbTriggerKeys', '');

    var userPrompt = '\u89D2\u8272\u53C2\u8003\uFF1A\n' + JSON.stringify(charBlock, null, 2)
      + '\n\n\u8BF7\u4E3A\u4EE5\u4E0B\u4E16\u754C\u4E66\u6761\u76EE\u751F\u6210\u66F4\u5408\u9002\u7684\u89E6\u53D1\u8BCD\uFF1A\n'
      + JSON.stringify(compactEntries, null, 2);

    var aiResp = await ctx.fetchAIContent({
      context: '\u4E16\u754C\u4E66\u89E6\u53D1\u8BCD\u6279\u6B21',
      url: url,
      headers: headers,
      model: model,
      messages: [
        { role: 'system', content: sysPrompt + (opts.assistantContext ? '\n【助手上下文】\n' + String(opts.assistantContext) : '') },
        { role: 'user', content: userPrompt },
      ],
      temperature: 0.4,
      httpErrorPrefix: 'HTTP ',
      signal: signal,
    });
    var raw = aiResp.content;
    var arr;
    try {
      arr = ctx.extractJsonArray(raw, '\u4E16\u754C\u4E66\u89E6\u53D1\u8BCD\u6279\u6B21');
    } catch (pe) {
      arr = [ctx.extractJsonObj(raw, '\u4E16\u754C\u4E66\u89E6\u53D1\u8BCD\u6279\u6B21/fallback')];
    }

    if (!Array.isArray(arr)) throw new Error('AI \u8FD4\u56DE\u683C\u5F0F\u5F02\u5E38');
    return arr;
  }

  function applyTriggerKeySuggestionsPure(suggestions) {
    var applied = 0; var matched = {}; var patches = [];
    (Array.isArray(suggestions) ? suggestions : []).forEach(function(item) {
      var idx = Number(item && item.index);
      if (!Number.isFinite(idx) || idx < 0 || idx >= ctx.state.worldbookEntries.length) return;
      var before = ctx.state.worldbookEntries[idx];
      var keys = sanitizeGeneratedKeys(item.keys, before.keys);
      if (!keys.length) return;
      matched[idx] = true;
      if (JSON.stringify(keys) !== JSON.stringify(before.keys || [])) {
        applied++;
        patches.push({ id: String(before.id || ''), entry: Object.assign({}, before, { keys: keys }) });
      }
    });
    return { applied: applied, matched: matched, patches: patches };
  }

  function applyTriggerKeySuggestions(suggestions) {
    var applied = 0;
    var matched = {};
    (Array.isArray(suggestions) ? suggestions : []).forEach(function(item) {
      var idx = Number(item && item.index);
      if (!Number.isFinite(idx) || idx < 0 || idx >= ctx.state.worldbookEntries.length) return;
      var prevKeys = (ctx.state.worldbookEntries[idx].keys || []).join('||');
      var nextKeys = sanitizeGeneratedKeys(item.keys, ctx.state.worldbookEntries[idx].keys);
      if (!nextKeys.length) return;
      matched[idx] = true;
      ctx.state.worldbookEntries[idx].keys = nextKeys;
      if (prevKeys !== nextKeys.join('||')) applied++;
    });
    return { applied: applied, matched: matched };
  }

  async function completeTriggerKeysBatch(batch, batchIndex, batchCount, processed, totalTargets, signal, opts) {
    opts = opts || {};
    var pending = batch.slice();
    var round = 0;
    var updated = 0;
    var matchedAny = {};
    var keygenStatus = opts.dryRun ? null : ctx.$('keygenStatus');

    while (pending.length > 0 && round < KEYGEN_MAX_RETRY_ROUNDS) {
      if (signal && signal.aborted) throw new DOMException('\u5DF2\u53D6\u6D88', 'AbortError');
      round++;
      var retryHint = round > 1 ? '\uFF0C\u8865\u8DD1\u7B2C ' + round + ' \u8F6E\uFF08\u5269\u4F59 ' + pending.length + ' \u6761\uFF09' : '';
      setStatusBar(keygenStatus, '\uD83E\uDDE0 \u6B63\u5728\u751F\u6210\u89E6\u53D1\u8BCD... ' + processed + '/' + totalTargets + '\uFF08\u7B2C ' + (batchIndex + 1) + '/' + batchCount + ' \u6279' + retryHint + '\uFF09', '#38bdf8');
      if (!opts.dryRun) setStatusBar(keygenStatus, '正在生成触发词...', '#38bdf8');
      var suggestions = await generateTriggerKeysBatch(pending, signal, opts);
      var result = opts.dryRun ? applyTriggerKeySuggestionsPure(suggestions) : applyTriggerKeySuggestions(suggestions);
      updated += result.applied;
      Object.keys(result.matched).forEach(function(idx) { matchedAny[idx] = true; });
      pending = pending.filter(function(item) { return !matchedAny[item.index]; });
    }

    return {
      updated: updated,
      missing: pending,
    };
  }

  // ============================================================
  //  AI 智能整理
  // ============================================================
  function normalizeOrganizeSuggestion(item) {
    var idx = Number(item && item.index);
    if (!Number.isFinite(idx) || idx < 0 || idx >= ctx.state.worldbookEntries.length) return null;
    var entry = ctx.state.worldbookEntries[idx];
    var position = clampInt(item.position, entry.position != null ? entry.position : 4, 0, 6);
    var role = clampInt(item.role, entry.role != null ? entry.role : 0, 0, 2);
    return {
      index: idx,
      position: position,
      role: role,
      depth: clampInt(item.depth, entry.depth != null ? entry.depth : 4, 0, 999),
      order: clampInt(item.order, entry.order != null ? entry.order : 100, 0, 999),
      prob: clampInt(item.prob != null ? item.prob : item.probability, entry.prob != null ? entry.prob : 100, 1, 100),
      reason: String(item.reason || '').trim() || '\u2014',
    };
  }

  function positionLabel(position) {
    return ({
      0: '\u2191 Char',
      1: '\u2193 Char',
      2: '\u2191 EM',
      3: '\u2193 EM',
      4: '@D',
      5: '\u2191 AN',
      6: '\u2193 AN',
    })[Number(position)] || '@D';
  }

  function roleLabel(role) {
    return ({
      0: '\u7CFB\u7EDF\u2699',
      1: '\u7528\u6237\uD83D\uDC64',
      2: 'AI\uD83E\uDD16',
    })[Number(role)] || '\u7CFB\u7EDF\u2699';
  }

  function formatInsertSlot(position, role) {
    position = Number(position);
    if (position === 4) return roleLabel(role) + ' @D';
    return positionLabel(position);
  }

  function renderOrgValue(oldValue, newValue) {
    return oldValue !== newValue
      ? '<span class="org-old">' + oldValue + '</span><span class="org-changed">' + newValue + '</span>'
      : String(oldValue);
  }

  function renderOrganizePreview(suggestions) {
    var organizePreview = ctx.$('organizePreview');
    var organizeStatus = ctx.$('organizeStatus');
    if (!organizePreview) return;

    var changeCount = 0;
    suggestions.forEach(function(s) {
      var idx = s.index;
      if (idx === undefined || idx < 0 || idx >= ctx.state.worldbookEntries.length) return;
      var e = ctx.state.worldbookEntries[idx];
      if (e.position !== s.position || e.role !== s.role || e.depth !== s.depth || e.order !== s.order || e.prob !== s.prob) changeCount++;
    });

    var html = '<div class="organize-preview-header">';
    html += '<span class="preview-header-title">\uD83D\uDCCA \u53C2\u6570\u4F18\u5316\u9884\u89C8</span>';
    html += '<span class="preview-header-badge">\u5171 ' + suggestions.length + ' \u6761</span>';
    html += '</div>';
    html += '<div class="organize-table-wrap"><table class="organize-table">';
    html += '<thead><tr><th>\u6761\u76EE</th><th>\u63D2\u5165\u4F4D\u7F6E</th><th>\u6DF1\u5EA6</th><th>\u987A\u5E8F</th><th>\u6982\u7387</th><th>AI \u5EFA\u8BAE</th></tr></thead>';
    html += '<tbody>';
    suggestions.forEach(function(s) {
      var idx = s.index;
      if (idx === undefined || idx < 0 || idx >= ctx.state.worldbookEntries.length) return;
      var e = ctx.state.worldbookEntries[idx];
      var oldSlot = formatInsertSlot(e.position, e.role);
      var newSlot = formatInsertSlot(s.position, s.role);
      var dC = e.depth !== s.depth, oC = e.order !== s.order, pC = e.prob !== s.prob;
      html += '<tr>';
      html += '<td class="org-name-cell" title="' + escapeHtml(wbEntryTitle(e) || '').replace(/"/g, '&quot;') + '">' + escapeHtml(wbEntryTitle(e) || '\u672A\u547D\u540D') + '</td>';
      html += '<td class="org-value-cell">' + renderOrgValue(oldSlot, newSlot) + '</td>';
      html += '<td class="org-value-cell">' + (dC ? '<span class="org-old">' + e.depth + '</span><span class="org-changed">' + s.depth + '</span>' : e.depth) + '</td>';
      html += '<td class="org-value-cell">' + (oC ? '<span class="org-old">' + e.order + '</span><span class="org-changed">' + s.order + '</span>' : e.order) + '</td>';
      html += '<td class="org-value-cell">' + (pC ? '<span class="org-old">' + e.prob + '%</span><span class="org-changed">' + s.prob + '%</span>' : e.prob + '%') + '</td>';
      html += '<td class="org-reason-cell">' + (s.reason || '\u2014') + '</td>';
      html += '</tr>';
    });
    html += '</tbody></table></div>';
    html += '<div class="organize-footer">';
    html += '<span class="organize-stats">\u53D1\u73B0 <strong>' + changeCount + '</strong> \u5904\u53EF\u4F18\u5316\u53C2\u6570</span>';
    html += '<div class="organize-actions">';
    html += '<button class="btn-org-cancel" id="btnOrgCancel">\u53D6\u6D88</button>';
    html += '<button class="btn-org-apply" id="btnOrgApply">\u2705 \u5E94\u7528\u4F18\u5316</button>';
    html += '</div></div>';

    organizePreview.innerHTML = html;
    organizePreview.style.display = 'block';

    var btnOrgApply = document.getElementById('btnOrgApply');
    if (btnOrgApply) {
      btnOrgApply.addEventListener('click', function() {
        if (!pendingOrganizeData) return;
        var applied = 0;
        pendingOrganizeData.forEach(function(s) {
          var idx = s.index;
          if (idx === undefined || idx < 0 || idx >= ctx.state.worldbookEntries.length) return;
          var changed = false;
          if (s.position !== undefined && s.position !== ctx.state.worldbookEntries[idx].position) { ctx.state.worldbookEntries[idx].position = s.position; changed = true; }
          if (s.role !== undefined && s.role !== ctx.state.worldbookEntries[idx].role) { ctx.state.worldbookEntries[idx].role = s.role; changed = true; }
          if (s.depth !== undefined && s.depth !== ctx.state.worldbookEntries[idx].depth) { ctx.state.worldbookEntries[idx].depth = s.depth; changed = true; }
          if (s.order !== undefined && s.order !== ctx.state.worldbookEntries[idx].order) { ctx.state.worldbookEntries[idx].order = s.order; changed = true; }
          if (s.prob !== undefined && s.prob !== ctx.state.worldbookEntries[idx].prob) { ctx.state.worldbookEntries[idx].prob = s.prob; changed = true; }
          if (changed) applied++;
        });
        renderEntriesList();
        ctx.save();
        organizePreview.style.display = 'none';
        pendingOrganizeData = null;
        setStatusBar(organizeStatus, '\uD83C\uDF89 \u5DF2\u5E94\u7528 <strong>' + applied + '</strong> \u5904\u4F18\u5316\uFF01', '#34d399');
        setTimeout(function() { setStatusBar(organizeStatus, ''); }, 3000);
      });
    }

    var btnOrgCancel = document.getElementById('btnOrgCancel');
    if (btnOrgCancel) {
      btnOrgCancel.addEventListener('click', function() {
        organizePreview.style.display = 'none';
        pendingOrganizeData = null;
        setStatusBar(organizeStatus, '\u5DF2\u53D6\u6D88', 'var(--color-text-muted)');
        setTimeout(function() { setStatusBar(organizeStatus, ''); }, 2000);
      });
    }
  }

  // ============================================================
  //  bind — 事件绑定 + window.__assistantWbAi__
  // ============================================================

  async function previewKeygen(opts) {
    opts = opts || {};
    var entries = ctx.state.worldbookEntries || [];
    var targets = entries.map(function(entry, index) { return { entry: entry, index: index }; })
      .filter(function(item) { return item.entry.strategy !== 'constant' && (!opts.onlyMissing || !item.entry.keys || !item.entry.keys.length); });
    var charBlock = { name: ctx.val('charName'), worldbook: ctx.val('wbName'), description_preview: ctx.val('charDesc').substring(0, 300) };
    var batches = splitTargetsForKeygen(targets, charBlock);
    var patches = []; var processed = 0;
    for (var i = 0; i < batches.length; i++) {
      if (opts.signal && opts.signal.aborted) throw new DOMException('已取消', 'AbortError');
      processed += batches[i].length;
      var result = await completeTriggerKeysBatch(batches[i], i, batches.length, processed, targets.length, opts.signal, { dryRun: true, assistantContext: opts.assistantContext || '' });
      patches = patches.concat(result.patches || []);
    }
    return { entries: patches.slice(0, 8), changeCount: Math.min(patches.length, 8), truncated: patches.length > 8 };
  }

  async function previewOrganize(opts) {
    opts = opts || {};
    var entries = ctx.state.worldbookEntries || [];
    var targets = entries.map(function(e, i) { return { e: e, i: i }; }).filter(function(x) { return !worldbookSkipOrganize(x.e); });
    if (!targets.length) return { entries: [], changeCount: 0 };
    var summaries = targets.map(function(x) { return { index: x.i, title: wbEntryTitle(x.e) || '未命名', content_preview: String(x.e.content || '').slice(0, 150), strategy: x.e.strategy, keys: (x.e.keys || []).join(', '), current_position: x.e.position, current_role: x.e.role, current_depth: x.e.depth, current_order: x.e.order, current_prob: x.e.prob }; });
    var headers = { 'Content-Type': 'application/json' }; var key = ctx.val('apiKey'); if (key) headers.Authorization = 'Bearer ' + key;
    var assistantBlock = opts.assistantContext ? '\n【助手上下文】\n' + String(opts.assistantContext) : '';
    var aiResp = await ctx.fetchAIContent({ context: '世界书整理参数优化/助手预览', url: String(ctx.$('apiUrl').value).replace(/\/$/, '') + '/chat/completions', headers: headers, model: ctx.val('modelSelect'), messages: [{ role: 'system', content: ctx.promptText('wbOrganize', '') + assistantBlock }, { role: 'user', content: '以下是 ' + targets.length + ' 条世界书条目，请分析并优化参数：\\n\\n' + JSON.stringify(summaries, null, 2) }], temperature: 0.3, signal: opts.signal });
    var suggestions;
    try { suggestions = ctx.extractJsonArray(aiResp.content, '世界书整理/助手预览'); } catch (e) { suggestions = [ctx.extractJsonObj(aiResp.content, '世界书整理/助手预览')]; }
    var normalized = (suggestions || []).map(normalizeOrganizeSuggestion).filter(Boolean);
    var patches = [];
    normalized.forEach(function(s) {
      var old = entries[s.index]; var next = Object.assign({}, old, { position: s.position, role: s.role, depth: s.depth, order: s.order, prob: s.prob });
      if (['position', 'role', 'depth', 'order', 'prob'].some(function(k) { return old[k] !== next[k]; })) patches.push({ id: String(old.id || ''), entry: next });
    });
    return { entries: patches.slice(0, 8), changeCount: Math.min(patches.length, 8), truncated: patches.length > 8 };
  }

  var panel = null;
  function bindPanel(p) { panel = p; }

  return {
    bindPanel,
    setPublisher: function(fn) { publishView = typeof fn === 'function' ? fn : null; },
    getWorldviewHintBlock: getWorldviewHintBlock,
    truncatePreviewLine: truncatePreviewLine,
    setStatusBar: setStatusBar,
    openWbModal: openWbModal,
    closeWbModal: closeWbModal,
    renderSelectOptions: renderSelectOptions,
    strategyTagClass: strategyTagClass,
    renderStrategyTag: renderStrategyTag,
    renderWbEditorFields: renderWbEditorFields,
    getInlineEditorRoot: getInlineEditorRoot,
    readInlineEditorValue: readInlineEditorValue,
    readInlineEditorEntry: readInlineEditorEntry,
    focusWbModalEditor: focusWbModalEditor,
    openWbEditModal: openWbEditModal,
    updateCreateEntryButtonState: updateCreateEntryButtonState,
    resetWBForm: resetWBForm,
    toggleCreateEntryForm: toggleCreateEntryForm,
    editEntry: editEntry,
    cancelInlineEdit: cancelInlineEdit,
    saveInlineEntry: saveInlineEntry,
    buildNsfwFlavorHint: buildNsfwFlavorHint,
    buildNtlHintForPrompt: buildNtlHintForPrompt,
    buildAdultCanonHint: buildAdultCanonHint,
    getActivePresetsStr: getActivePresetsStr,
    buildAINativeSearchPrompt: buildAINativeSearchPrompt,
    renderEntriesList: renderEntriesList,
    escapeRegex: escapeRegex,
    highlightMatch: highlightMatch,
    buildWbHitSnippet: buildWbHitSnippet,
    renderWbSearchResults: renderWbSearchResults,
    jumpToWbEntry: jumpToWbEntry,
    sanitizeGeneratedKeys: sanitizeGeneratedKeys,
    buildKeygenCompactEntries: buildKeygenCompactEntries,
    estimateKeygenPayloadChars: estimateKeygenPayloadChars,
    splitTargetsForKeygen: splitTargetsForKeygen,
    applyTriggerKeySuggestions: applyTriggerKeySuggestions,
    normalizeOrganizeSuggestion: normalizeOrganizeSuggestion,
    generateContextAwareWBEntry: generateContextAwareWBEntry,
    aiRewriteEntry: aiRewriteEntry,
    completeTriggerKeysBatch: completeTriggerKeysBatch,
    previewKeygen: previewKeygen,
    previewOrganize: previewOrganize,
    positionLabel: positionLabel,
    roleLabel: roleLabel,
    formatInsertSlot: formatInsertSlot,
    renderOrgValue: renderOrgValue,
    renderOrganizePreview: renderOrganizePreview,
    setWbFamilyFilter: function(v) {
      wbFamilyFilter = String(v || 'all').trim() || 'all';
      renderEntriesList();
    },
    getWbFamilyFilter: function() { return wbFamilyFilter; },
    get editingIndex() { return editingIndex; },
    set editingIndex(v) { editingIndex = v; },
    get isCreatingEntry() { return isCreatingEntry; },
    set isCreatingEntry(v) { isCreatingEntry = v; },
    get pendingOrganizeData() { return pendingOrganizeData; },
    set pendingOrganizeData(v) { pendingOrganizeData = v; },
    get cachedSearchResults() { return cachedSearchResults; },
    set cachedSearchResults(v) { cachedSearchResults = v; },
    get entriesList() { return entriesList; },
    set entriesList(v) { entriesList = v; },
    get btnCreateEntry() { return btnCreateEntry; },
    set btnCreateEntry(v) { btnCreateEntry = v; },
    WB_MODAL_IDS: WB_MODAL_IDS,
    KEYGEN_BATCH_CHAR_LIMIT: KEYGEN_BATCH_CHAR_LIMIT,
    KEYGEN_BATCH_ITEM_LIMIT: KEYGEN_BATCH_ITEM_LIMIT,
    KEYGEN_MAX_RETRY_ROUNDS: KEYGEN_MAX_RETRY_ROUNDS,
  };
}
