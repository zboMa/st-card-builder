var LIST_LIMIT = 8;
var QUOTE_LIMIT = 5;
var CHECK_LIMIT = 12;

var ROLE_LIMITS = {
  person_base: { min: 400, target: 900, max: 2000 },
  person_nsfw: { min: 300, target: 800, max: 1800 },
  worldview: { min: 200, target: 1400, max: 2000 },
  location: { min: 200, target: 1600, max: 2000 },
  faction: { min: 200, target: 1600, max: 2000 },
  item: { min: 150, target: 1200, max: 1600 },
  ability: { min: 150, target: 1200, max: 1600 },
  event: { min: 300, target: 1800, max: 2400 },
  constant: { min: 200, target: 1200, max: 1200 },
  other: { min: 150, target: 1600, max: 2000 },
};

function text(value) {
  return String(value == null ? '' : value).trim();
}

function list(value, maxItems, maxChars) {
  var src = Array.isArray(value) ? value : (value == null ? [] : [value]);
  var out = [];
  for (var i = 0; i < src.length && out.length < maxItems; i++) {
    var v = text(src[i]);
    if (!v) continue;
    if (maxChars && v.length > maxChars) v = v.slice(0, maxChars);
    out.push(v);
  }
  return out;
}

function number(value, fallback) {
  var n = Number(value);
  return Number.isFinite(n) ? n : fallback;
}

function normalizeType(value) {
  var t = text(value).toLowerCase();
  if (['person', 'worldview', 'location', 'faction', 'item', 'event', 'ability', 'constant', 'other'].indexOf(t) >= 0) return t;
  return 'other';
}

function normalizeLength(value) {
  if (value && typeof value === 'object') {
    return {
      min: number(value.min, 0),
      max: number(value.max, 0),
    };
  }
  var s = text(value);
  var match = /^(\d+)\s*[-–—~至]\s*(\d+)$/.exec(s);
  if (match) return { min: Number(match[1]), max: Number(match[2]) };
  var single = Number(s);
  if (Number.isFinite(single) && single > 0) return { min: 0, max: single };
  return { min: 0, max: 0 };
}

function defaultPolicy(type, adultOn) {
  if (type === 'person') return adultOn ? 'person_base_nsfw' : 'single';
  if (type === 'worldview' || type === 'location' || type === 'faction' || type === 'event') return 'by_topic';
  return 'single';
}

function normalizeParts(value) {
  var src = Array.isArray(value) ? value : [];
  var out = [];
  for (var i = 0; i < src.length && out.length < 8; i++) {
    var p = src[i] || {};
    var role = text(p.role) || 'topic';
    if (['base', 'nsfw', 'topic', 'overview'].indexOf(role) < 0) role = 'topic';
    out.push({
      role: role,
      title: text(p.title).slice(0, 80),
      focus: text(p.focus).slice(0, 300),
      keys: list(p.keys, 8, 80),
      maxChars: number(p.maxChars, 0) || 0,
    });
  }
  return out;
}

export function normalizeSplit(raw, type, adultOn) {
  var src = raw && typeof raw === 'object' ? raw : {};
  var policy = text(src.policy);
  if (['auto', 'single', 'person_base_nsfw', 'by_topic'].indexOf(policy) < 0) policy = 'auto';
  if (policy === 'auto') policy = defaultPolicy(type, adultOn);
  var maxParts = Math.max(1, Math.min(8, Math.round(number(src.maxParts, type === 'person' ? 2 : 6))));
  return {
    policy: policy,
    maxChars: Math.max(0, Math.round(number(src.maxChars, 0))),
    maxParts: maxParts,
    parts: normalizeParts(src.parts),
  };
}

export function normalizeIntentBrief(raw, opts) {
  opts = opts || {};
  if (raw == null || raw === '') {
    var fallback = text(opts.instruction);
    if (!fallback) return null;
    raw = { goal: fallback };
  }
  if (typeof raw === 'string') raw = { goal: raw };
  if (!raw || typeof raw !== 'object') return null;

  var target = raw.target && typeof raw.target === 'object' ? raw.target : {};
  var type = normalizeType(target.type || raw.type);
  var adultOn = !!opts.adultOn;
  var brief = {
    v: 1,
    goal: text(raw.goal || opts.instruction).slice(0, 400),
    target: {
      type: type,
      title: text(target.title).slice(0, 120),
      index: Number.isInteger(target.index) ? target.index : undefined,
      keys: list(target.keys, 8, 80),
    },
    must: list(raw.must, LIST_LIMIT, 200),
    mustNot: list(raw.mustNot, LIST_LIMIT, 200),
    voice: {
      pov: text(raw.voice && raw.voice.pov).slice(0, 40),
      tense: text(raw.voice && raw.voice.tense).slice(0, 40),
      length: normalizeLength(raw.voice && raw.voice.length),
      tone: text(raw.voice && raw.voice.tone).slice(0, 120),
    },
    sourceQuotes: [],
    sourceRefs: [],
    checks: [],
    split: normalizeSplit(raw.split, type, adultOn),
  };

  var quotes = Array.isArray(raw.sourceQuotes) ? raw.sourceQuotes : [];
  for (var i = 0; i < quotes.length && brief.sourceQuotes.length < QUOTE_LIMIT; i++) {
    var q = quotes[i];
    var qText = typeof q === 'string' ? q : (q && q.text);
    qText = text(qText).slice(0, 300);
    if (!qText) continue;
    brief.sourceQuotes.push({
      text: qText,
      messageId: typeof q === 'object' && q ? text(q.messageId) : '',
    });
  }

  var refs = Array.isArray(raw.sourceRefs) ? raw.sourceRefs : [];
  for (var j = 0; j < refs.length && brief.sourceRefs.length < LIST_LIMIT; j++) {
    var r = refs[j] || {};
    brief.sourceRefs.push({
      kind: text(r.kind).slice(0, 30),
      title: text(r.title).slice(0, 120),
      index: Number.isInteger(r.index) ? r.index : undefined,
    });
  }

  var checks = Array.isArray(raw.checks) ? raw.checks : [];
  for (var k = 0; k < checks.length && brief.checks.length < CHECK_LIMIT; k++) {
    var c = checks[k] || {};
    var kind = text(c.kind);
    if (['type', 'include', 'exclude', 'keys', 'length'].indexOf(kind) < 0) continue;
    if (kind === 'length') {
      var len = normalizeLength(c);
      brief.checks.push({ kind: 'length', min: len.min, max: len.max });
    } else if (kind === 'keys') {
      brief.checks.push({ kind: 'keys', value: list(c.value, 8, 80) });
    } else {
      brief.checks.push({ kind: kind, value: text(c.value).slice(0, 200) });
    }
  }

  return brief;
}

export function roleOfEntry(entry) {
  if (!entry || typeof entry !== 'object') return 'topic';
  var explicit = text(entry.splitRole).toLowerCase();
  if (explicit === 'base' || explicit === 'nsfw' || explicit === 'topic' || explicit === 'overview') return explicit;
  var title = text(entry.comment || entry.displayName || entry.title);
  if (/成人向|NSFW|情欲/i.test(title)) return 'nsfw';
  if (/基础|base/i.test(title)) return 'base';
  if (/总览|overview/i.test(title)) return 'overview';
  return 'topic';
}

export function entryTextLength(entry) {
  var body = typeof entry === 'string' ? entry : (entry && entry.content);
  return Array.from(String(body == null ? '' : body).replace(/\s+/g, '')).length;
}

export function limitsForEntry(entry, brief) {
  var role = roleOfEntry(entry);
  var type = normalizeType(entry && (entry.type || entry.outlineType) || brief && brief.target.type);
  var key = type === 'person'
    ? (role === 'nsfw' ? 'person_nsfw' : 'person_base')
    : type;
  var limits = ROLE_LIMITS[key] || ROLE_LIMITS.other;
  if (brief && brief.split && brief.split.maxChars) {
    limits = { min: limits.min, target: limits.target, max: brief.split.maxChars };
  }
  return limits;
}

export function briefToPrompt(brief) {
  if (!brief) return '';
  var lines = ['【本次意图·最高优先】'];
  if (brief.goal) lines.push('目标：' + brief.goal);
  if (brief.target.title || brief.target.type) {
    lines.push('目标条目：' + [brief.target.title, brief.target.type].filter(Boolean).join(' · '));
  }
  if (brief.must.length) lines.push('必须包含：\n- ' + brief.must.join('\n- '));
  if (brief.mustNot.length) lines.push('必须避免：\n- ' + brief.mustNot.join('\n- '));
  var voice = [];
  if (brief.voice.pov) voice.push('视角=' + brief.voice.pov);
  if (brief.voice.tense) voice.push('时态=' + brief.voice.tense);
  if (brief.voice.tone) voice.push('语气=' + brief.voice.tone);
  if (brief.voice.length.min || brief.voice.length.max) {
    voice.push('长度=' + [brief.voice.length.min || '?', brief.voice.length.max || '?'].join('-'));
  }
  if (voice.length) lines.push('表达：' + voice.join('；'));
  if (brief.sourceQuotes.length) {
    lines.push('用户原话（优先保留原意）：\n' + brief.sourceQuotes.map(function(q) {
      return '「' + q.text + '」';
    }).join('\n'));
  }
  return lines.join('\n');
}

export function splitContract(brief) {
  if (!brief) return '';
  var split = brief.split || normalizeSplit(null, brief.target.type, false);
  var lines = ['【拆条与长度】', '- 一条只讲一件事；不要用一条长文塞进多个主题。'];
  if (brief.target.type === 'person' && split.policy === 'person_base_nsfw') {
    lines.push('- 人物在 AdultMode 开启时拆成「人物基础」和「人物成人向」两条；未开启时只写基础条。');
    lines.push('- 单条硬上限：基础 2000 字，成人向 1800 字；基础目标 900 字，成人向目标 800 字。');
  } else if (brief.target.type === 'person') {
    var isNsfwPart = /成人向|NSFW|情欲/i.test(brief.target.title || '');
    lines.push(isNsfwPart
      ? '- 本次只写「人物成人向」一条：NSFW_information、Limits、Kinks、成人向互动与代价；不重复人物基础设定。'
      : '- 本次只写「人物基础」一条：身份、外貌、性格、关系、说话方式、行为边界；不写私密身体与成人向互动。');
    lines.push(isNsfwPart ? '- 成人向单条硬上限 1800 字，目标 800 字。' : '- 人物基础单条硬上限 2000 字，目标 900 字。');
  } else if (split.policy === 'by_topic') {
    lines.push('- 世界设定/地点/势力/事件按主题拆条；每条只写一个子主题，标题写「主题｜子主题」。');
    lines.push('- 单条目标 200–1800 字，硬上限 2000–2400 字；超过上限必须拆条。');
  } else if (brief.target.type === 'item' || brief.target.type === 'ability') {
    lines.push('- 单条目标 1200 字，硬上限 1600 字；超过上限必须拆条。');
  } else if (brief.target.type === 'constant') {
    lines.push('- 单条目标 1200 字，硬上限 1200 字；超过上限必须拆条。');
  } else {
    lines.push('- 单条目标 1600 字，硬上限 2000 字；超过上限必须拆条。');
  }
  lines.push('- 最多 ' + split.maxParts + ' 条；拆分时标题写清本条目只负责什么，并填写 splitRole=base/nsfw/topic。');
  if (split.parts.length) {
    lines.push('- 建议拆分：' + split.parts.map(function(p) {
      return (p.title || p.role) + (p.focus ? '（' + p.focus + '）' : '');
    }).join('；'));
  }
  return lines.join('\n');
}

export function briefChecklist(brief) {
  if (!brief) return '';
  var lines = ['【交稿前核对】', '- 条目类型、标题、keys 是否与目标一致。', '- 每条是否只讲一件事，是否重复了其他条目的总述。'];
  if (brief.must.length) lines.push('- 必须包含：' + brief.must.join('；'));
  if (brief.mustNot.length) lines.push('- 必须避免：' + brief.mustNot.join('；'));
  if (brief.target.type === 'person' && (brief.split && brief.split.policy) === 'person_base_nsfw') {
    lines.push('- 人物是否按「基础 / 成人向」拆分；成人向是否只在 AdultMode 开启时出现。');
  } else if (brief.target.type === 'person') {
    lines.push('- 本次是否只写要求的那一个人物分部，没有混入另一分部的内容。');
  } else if ((brief.split && brief.split.policy) === 'by_topic') {
    lines.push('- 世界设定是否按子主题拆分，每条是否只有一个主题。');
  }
  lines.push('- 是否超过各条硬上限；超过时必须拆条，不要删掉关键事实硬压。');
  return lines.join('\n');
}

function collectContent(entries) {
  return entries.map(function(e) { return String(e && e.content || ''); }).join('\n');
}

function collectKeys(entries) {
  var out = [];
  entries.forEach(function(e) {
    (Array.isArray(e && e.keys) ? e.keys : []).forEach(function(k) {
      var v = text(k);
      if (v) out.push(v);
    });
  });
  return out;
}

export function checkEntries(entries, brief, opts) {
  opts = opts || {};
  var list = Array.isArray(entries) ? entries.filter(Boolean) : [];
  var hard = [];
  var soft = [];
  var split = brief && brief.split ? brief.split : null;
  var adultOn = !!opts.adultOn;
  if (!list.length) hard.push('没有生成任何条目');
  if (split && list.length > split.maxParts) hard.push('条目数 ' + list.length + ' 超过上限 ' + split.maxParts);

  var seenTitles = {};
  var seenContent = {};
  var seenKeys = {};
  var roles = {};
  list.forEach(function(entry, index) {
    var role = roleOfEntry(entry);
    roles[role] = true;
    var title = text(entry.comment || entry.displayName || entry.title);
    var key = title.toLowerCase();
    if (key && seenTitles[key] != null) hard.push('标题重复：' + title);
    if (key) seenTitles[key] = index;

    var body = String(entry.content || '');
    var bodyKey = body.trim();
    if (bodyKey && seenContent[bodyKey] != null) hard.push('内容重复：' + (title || ('第 ' + (index + 1) + ' 条')));
    if (bodyKey) seenContent[bodyKey] = index;

    var entryKeys = {};
    (Array.isArray(entry.keys) ? entry.keys : []).forEach(function(rawKey) {
      var keyText = text(rawKey);
      if (!keyText) return;
      if (entryKeys[keyText]) hard.push((title || ('第 ' + (index + 1) + ' 条')) + ' 触发词重复：' + keyText);
      entryKeys[keyText] = true;
      if (seenKeys[keyText] != null && seenKeys[keyText] !== index) {
        soft.push('触发词跨条重复：' + keyText);
      }
      seenKeys[keyText] = index;
    });

    var limits = limitsForEntry(entry, brief);
    var len = entryTextLength(entry);
    if (len > limits.max) hard.push((title || ('第 ' + (index + 1) + ' 条')) + ' 超长：' + len + ' > ' + limits.max);
    if (len > limits.target) soft.push((title || ('第 ' + (index + 1) + ' 条')) + ' 偏长：' + len + ' > 建议 ' + limits.target);
    if (len && len < limits.min) soft.push((title || ('第 ' + (index + 1) + ' 条')) + ' 偏短：' + len + ' < ' + limits.min);

    if (brief && brief.target.type && brief.target.type !== 'other') {
      var type = text(entry.type || entry.outlineType).toLowerCase();
      if (type && type !== brief.target.type) hard.push((title || ('第 ' + (index + 1) + ' 条')) + ' 类型不符：' + type + ' ≠ ' + brief.target.type);
    }
  });

  if (brief && brief.target.type === 'person' && !opts.skipPersonPair) {
    if (adultOn && (!roles.base || !roles.nsfw)) hard.push('人物条目缺少基础条或成人向条');
    if (!adultOn && roles.nsfw) hard.push('AdultMode 关闭时不应生成成人向人物条');
  }

  if (brief) {
    var allText = collectContent(list);
    brief.mustNot.forEach(function(term) {
      if (term && allText.indexOf(term) >= 0) hard.push('出现禁用内容：' + term);
    });
    brief.must.forEach(function(term) {
      if (term && allText.indexOf(term) < 0) soft.push('未检出必须内容：' + term);
    });
    var keys = collectKeys(list);
    brief.checks.forEach(function(check) {
      if (check.kind === 'include' && check.value && allText.indexOf(check.value) < 0) hard.push('缺少检查项：' + check.value);
      if (check.kind === 'exclude' && check.value && allText.indexOf(check.value) >= 0) hard.push('出现排除项：' + check.value);
      if (check.kind === 'keys') {
        (check.value || []).forEach(function(k) {
          if (keys.indexOf(k) < 0) hard.push('缺少触发词：' + k);
        });
      }
      if (check.kind === 'type' && check.value) {
        var ok = list.some(function(e) {
          return text(e.type || e.outlineType).toLowerCase() === text(check.value).toLowerCase();
        });
        if (!ok) hard.push('类型检查失败：' + check.value);
      }
      if (check.kind === 'length') {
        list.forEach(function(e, i) {
          var n = entryTextLength(e);
          if (check.min && n < check.min) hard.push('第 ' + (i + 1) + ' 条低于长度下限 ' + check.min);
          if (check.max && n > check.max) hard.push('第 ' + (i + 1) + ' 条超过长度上限 ' + check.max);
        });
      }
    });
  }

  return {
    pass: hard.length === 0,
    hard: hard,
    soft: soft,
    roles: Object.keys(roles),
    count: list.length,
  };
}
