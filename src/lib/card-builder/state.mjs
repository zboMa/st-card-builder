import { importSnapshot, retainedData } from './cardInterchange.mjs';
import { draftDesign } from './workDesign.mjs';
import {adultConfigSnapshot} from '../adult/configSnapshot.mjs';
import {buildAdultSystemDigest, isSystemDigestEntry} from '../adult/systemDigest.mjs';
/**
 * 制卡主侧状态工厂 — 纯 JS 层，不含 DOM/持久化
 */
import { normalizeCharTags } from '../charTags.mjs';
import {
  getDefaultWBEntryV2,
  normalizeDraftEntry,
  outlineTypeFromKind,
  toStExportEntry,
  normalizeWorldbookEntriesForDraft,
} from '../worldbook/worldbookEntryBridge.mjs';
import { positionToSpecString } from '../worldbook/entryPosition.mjs';
import {
  baselineLeavesFromEntries,
  composeGreetingText,
  copyOverrideMap,
} from '../mvu/greetingInit.mjs';

export { normalizeWorldbookEntriesForDraft };

export const CURRENT_KEY = 'st_v3_builder_current_id';
export const AI_KEY = 'st_v3_builder_ai_config';

export function createDefaultCardState() {
  return {
    draftId: '',
    charName: '',
    wbName: '',
    charDesc: '',
    firstMes: '',
    creatorNotes: '',
    charTags: [],
    worldbookEntries: [],
    regexScripts: [],
    tavernHelperScripts: [],
    retainedST: null,
    workDesign: null,
    cardBuilderExtensions: {},
    activeAvatarId: '',
    altGreetings: [],
    altGreetingIds: [],
    /** 主开场相对世界书保底的初始值差异，path → value */
    greetingInitMain: {},
    /** 与 altGreetings 下标对齐的差异表 */
    greetingInitAlts: [],
    nsfwEnabled: false,
    nsfwFlavor: '',
    nsfwFlavorItems: [],
    eroticPostureItems: [],
    eroticSpeechItems: [],
    ntlEnabled: false,
    ntlTabooTypes: [],
    ntlTabooItems: [],
    worldviewPresetItems: [],
    adultWorldframe: '',
    adultWorldframeForced: '',
    corruptionEnabled: false,
    corruptionPreset: '5',
    corruptionCustomBrief: '',
    corruptionExtraNotes: '',
    corruptionStageNames: [],
    corruptionSelectedNames: [],
    corruptionDefaultFemaleOnly: true,
    corruptionSyncStatusBar: true,
    affectionEnabled: false,
    affectionPreset: '6',
    affectionCustomBrief: '',
    affectionExtraNotes: '',
    affectionStageNames: [],
    affectionSelectedNames: [],
    affectionSyncStatusBar: true,
    /** ST data.character_version */
    characterVersion: '1.0',
    /** 运行时版本列表（持久化在 cardVersionsV1，不入 draft 快照） */
    versions: [],
    /** 本地更新标记（仅在真实保存时刷新；勿在快照读取时伪造） */
    updatedAt: '',
  };
}

export function genId() {
  return 'draft_' + Date.now();
}

export function draftDisplayName(d) {
  var n = (d && (d.charName || d.name)) || '';
  return n.trim() || '未命名';
}

export function buildDraftSnapshot(state) {
  var s = state || {};
  return {
    charName: (s.charName || '').trim(),
    wbName: (s.wbName || '').trim(),
    charDesc: (s.charDesc || '').trim(),
    firstMes: (s.firstMes || '').trim(),
    creatorNotes: (s.creatorNotes || '').trim(),
    charTags: normalizeTags(s.charTags),
    worldbookEntries: s.worldbookEntries || [],
    regexScripts: s.regexScripts || [],
    tavernHelperScripts: s.tavernHelperScripts || [],
    ...draftDesign(s.workDesign),
    ...importSnapshot(s.retainedST),
    cardBuilderExtensions: Object.assign({}, s.cardBuilderExtensions || {}),
    activeAvatarId: String(s.activeAvatarId || '').trim(),
    altGreetings: s.altGreetings || [],
    ...(s.altGreetingIds?.length ? {altGreetingIds:s.altGreetingIds.slice()} : {}),
    greetingInitMain: copyOverrideMap(s.greetingInitMain),
    greetingInitAlts: Array.isArray(s.greetingInitAlts)
      ? s.greetingInitAlts.map(function(item) { return copyOverrideMap(item); })
      : [],
    nsfwEnabled: !!s.nsfwEnabled,
    nsfwFlavor: s.nsfwFlavor || '',
    nsfwFlavorItems: Array.isArray(s.nsfwFlavorItems)
      ? s.nsfwFlavorItems.map(function(it) {
          return { id: String((it && it.id) || ''), note: String((it && it.note) || '') };
        }).filter(function(it) { return it.id; })
      : (s.nsfwFlavor ? [{ id: s.nsfwFlavor, note: '' }] : []),
    eroticPostureItems: Array.isArray(s.eroticPostureItems)
      ? s.eroticPostureItems.map(function(it) {
          return { id: String((it && it.id) || ''), note: String((it && it.note) || '') };
        }).filter(function(it) { return it.id; })
      : [],
    eroticSpeechItems: Array.isArray(s.eroticSpeechItems)
      ? s.eroticSpeechItems.map(function(it) {
          return { id: String((it && it.id) || ''), note: String((it && it.note) || '') };
        }).filter(function(it) { return it.id; })
      : [],
    ntlEnabled: !!s.ntlEnabled,
    ntlTabooTypes: (s.ntlTabooTypes || []).slice(),
    ntlTabooItems: Array.isArray(s.ntlTabooItems)
      ? s.ntlTabooItems.map(function(it) {
          return { id: String((it && it.id) || ''), note: String((it && it.note) || '') };
        }).filter(function(it) { return it.id; })
      : (s.ntlTabooTypes || []).map(function(id) { return { id: String(id), note: '' }; }),
    worldviewPresetItems: Array.isArray(s.worldviewPresetItems)
      ? s.worldviewPresetItems.map(function(it) {
          return { id: String((it && it.id) || ''), note: String((it && it.note) || '') };
        }).filter(function(it) { return it.id; })
      : [],
    adultWorldframe: s.adultWorldframe || '',
    adultWorldframeForced: s.adultWorldframeForced || '',
    corruptionEnabled: !!s.corruptionEnabled,
    corruptionPreset: s.corruptionPreset || '5',
    corruptionCustomBrief: s.corruptionCustomBrief || '',
    corruptionExtraNotes: s.corruptionExtraNotes || '',
    corruptionStageNames: Array.isArray(s.corruptionStageNames) ? s.corruptionStageNames.slice() : [],
    corruptionSelectedNames: Array.isArray(s.corruptionSelectedNames) ? s.corruptionSelectedNames.slice() : [],
    corruptionDefaultFemaleOnly: s.corruptionDefaultFemaleOnly !== false,
    corruptionSyncStatusBar: s.corruptionSyncStatusBar !== false,
    affectionEnabled: !!s.affectionEnabled,
    affectionPreset: s.affectionPreset || '6',
    affectionCustomBrief: s.affectionCustomBrief || '',
    affectionExtraNotes: s.affectionExtraNotes || '',
    affectionStageNames: Array.isArray(s.affectionStageNames) ? s.affectionStageNames.slice() : [],
    affectionSelectedNames: Array.isArray(s.affectionSelectedNames) ? s.affectionSelectedNames.slice() : [],
    affectionSyncStatusBar: s.affectionSyncStatusBar !== false,
    characterVersion: String(s.characterVersion != null ? s.characterVersion : '1.0').trim() || '1.0',
    updatedAt: s.updatedAt || '',
  };
}

/** 生成本地草稿更新时间戳（与云同步基线比较用） */
export function stampDraftUpdatedAt() {
  return new Date().toLocaleTimeString('zh-CN', { hour12: false });
}

/** 比较两份草稿正文（忽略 updatedAt；均经 buildDraftSnapshot 归一化） */
export function draftContentEqual(a, b) {
  if (!a || !b) return false;
  var left = buildDraftSnapshot(a);
  var right = buildDraftSnapshot(b);
  left.updatedAt = '';
  right.updatedAt = '';
  return JSON.stringify(left) === JSON.stringify(right);
}

export function normalizeTags(input) {
  var list = Array.isArray(input) ? input : [];
  var seen = Object.create(null);
  var out = [];
  for (var i = 0; i < list.length; i++) {
    var t = String(list[i] == null ? '' : list[i]).trim();
    if (!t || seen[t]) continue;
    seen[t] = true;
    out.push(t);
  }
  return out;
}

export function tagsFromImportJson(json) {
  if (!json || typeof json !== 'object') return [];
  if (json.data && Array.isArray(json.data.tags)) return normalizeTags(json.data.tags);
  if (Array.isArray(json.tags)) return normalizeTags(json.tags);
  return [];
}

export function getDefaultWBEntry() {
  return getDefaultWBEntryV2();
}

export function clampInt(value, fallback, min, max) {
  var v = parseInt(value, 10);
  if (isNaN(v)) return fallback;
  if (min !== undefined && v < min) return min;
  if (max !== undefined && v > max) return max;
  return v;
}

export function normalizeWBEntry(entry) {
  return normalizeDraftEntry(entry);
}

export function buildCardJSONFromDraft(d) {
  d = d || {};
  var entries = Array.isArray(d.worldbookEntries) ? d.worldbookEntries : [];
  const original = retainedData(d.retainedST);
  const ext = {...d.cardBuilderExtensions};
  const snapshotKey = 'st-builder.adultConfig';
  if (typeof d.nsfwEnabled === 'boolean' || typeof d.ntlEnabled === 'boolean') {
    ext[snapshotKey] = {...ext[snapshotKey], ...adultConfigSnapshot(d)};
  }
  if (ext[snapshotKey] && !entries.some(isSystemDigestEntry)) {
    entries = [...buildAdultSystemDigest(ext[snapshotKey]), ...entries];
  }
  var fe = entries.map(function(e, i) {
    var src = normalizeDraftEntry(e);
    var st = toStExportEntry(src);
    var stcb = {};
    const outline = outlineTypeFromKind(src.kind);
    if (outline) stcb.outlineType = outline;
    if (src.gates?.length) stcb.gates=src.gates;
    if (src.job) stcb.job = src.job;
    if (src.reads) stcb.reads = src.reads;
    var extensions = {
      position: st.position,
      exclude_recursion: src.excludeRecursion === true,
      display_index: i,
      probability: st.prob || 100,
      useProbability: true,
      depth: st.depth || 4,
      selectiveLogic: 0,
      outlet_name: '',
      group: src.group || '',
      group_override: false,
      group_weight: 100,
      prevent_recursion: src.preventRecursion === true,
      delay_until_recursion: false,
      role: st.role || 0,
      vectorized: st.strategy === 'vectorized',
    };
    if (Object.keys(stcb).length) extensions.stcb = stcb;
    return {
      id: i,
      keys: st.keys || [],
      secondary_keys: [],
      comment: st.comment,
      content: st.content,
      constant: st.strategy === 'constant',
      selective: st.strategy === 'selective' || st.strategy === 'vectorized',
      insertion_order: st.order || 100,
      enabled: st.enabled !== false,
      position: positionToSpecString(st.position),
      use_regex: false,
      extensions: extensions,
    };
  });
  var cn = String(d.charName || '').trim() || '无名角色';
  var wn = String(d.wbName || '').trim() || '无名世界书';
  ext.world = wn;
  if (d.regexScripts && d.regexScripts.length > 0) ext.regex_scripts = d.regexScripts;
  else delete ext.regex_scripts;
  if (d.tavernHelperScripts && d.tavernHelperScripts.length > 0) {
    var prevTh = (ext.tavern_helper && typeof ext.tavern_helper === 'object') ? ext.tavern_helper : {};
    var thVars = (prevTh.variables && typeof prevTh.variables === 'object') ? prevTh.variables : {};
    ext.tavern_helper = Object.assign({}, prevTh, {
      scripts: d.tavernHelperScripts,
      variables: thVars,
    });
  } else if (ext.tavern_helper && ext.tavern_helper.variables
      && typeof ext.tavern_helper.variables === 'object'
      && Object.keys(ext.tavern_helper.variables).length) {
    ext.tavern_helper = Object.assign({}, ext.tavern_helper, { scripts: [] });
  } else {
    delete ext.tavern_helper;
  }
  var baseline = baselineLeavesFromEntries(entries);
  var firstMesOut = composeGreetingText(d.firstMes || '', d.greetingInitMain, baseline);
  var altG = (d.altGreetings || []).map(function(g, i) {
    var ov = d.greetingInitAlts && d.greetingInitAlts[i];
    return composeGreetingText(g, ov, baseline);
  }).filter(function(g) { return g && String(g).trim(); });
  var tags = normalizeTags(d.charTags || d.tags || []);
  var characterVersion = String(d.characterVersion != null ? d.characterVersion : '1.0').trim() || '1.0';
  return {
    name: cn,
    description: d.charDesc || '',
    personality: original.personality || '',
    scenario: original.scenario || '',
    first_mes: firstMesOut,
    mes_example: original.mes_example || '',
    creatorcomment: d.creatorNotes || '',
    avatar: 'none',
    talkativeness: '0.5',
    fav: false,
    tags: tags,
    spec: 'chara_card_v3',
    spec_version: '3.0',
    data: {
      name: cn,
      description: d.charDesc || '',
      personality: '',
      scenario: '',
      first_mes: firstMesOut,
      mes_example: '',
      creator_notes: d.creatorNotes || '',
      system_prompt: '',
      post_history_instructions: '',
      tags: tags.slice(),
      creator: '',
      ...original,
      character_version: characterVersion,
      alternate_greetings: altG,
      extensions: ext,
      character_book: { name: wn, entries: fe },
    },
  };
}

export function generateCardJSON(state) {
  return buildCardJSONFromDraft({
    retainedST: state.retainedST,
    charName: state.charName,
    wbName: state.wbName,
    charDesc: state.charDesc,
    firstMes: state.firstMes,
    creatorNotes: state.creatorNotes,
    charTags: state.charTags,
    worldbookEntries: state.worldbookEntries,
    regexScripts: state.regexScripts,
    tavernHelperScripts: state.tavernHelperScripts,
    cardBuilderExtensions: state.cardBuilderExtensions,
    altGreetings: state.altGreetings || [],
    greetingInitMain: state.greetingInitMain,
    greetingInitAlts: state.greetingInitAlts,
    characterVersion: state.characterVersion,
  });
}
