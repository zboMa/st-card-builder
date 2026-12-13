const aliases = new Map(Object.entries({
  flavors: ['flavor', 'nsfwFlavor', '口味'],
  ntl: ['ntlTaboo', 'ntlTabooTypes', '禁忌'],
  postures: ['posture', '姿势', '姿势语言'],
  speeches: ['speech', '话术', '话风'],
  worldframes: ['worldframe', '框架', '载体框架'],
  worldviews: ['worldviewPreset', 'worldview', 'worldviewPresets', '世界观', '世界观预设'],
}).flatMap(([key, names]) => [key, ...names].map(name => [name.toLowerCase(), key])));

const asList = value => (value == null ? [] : [value].flat()).map(v => String(v).trim()).filter(Boolean);
const lower = value => String(value || '').toLowerCase();
const segmenter = typeof Intl.Segmenter === 'function' ? new Intl.Segmenter('zh', { granularity: 'word' }) : null;

function termsFor(query) {
  const words = lower(query).slice(0, 512).split(/[\s,，、；;|/]+/u).filter(Boolean);
  const terms = new Set(words);
  for (const word of words) {
    if (!segmenter || !/[\u3400-\u9fff]/u.test(word)) continue;
    for (const part of segmenter.segment(word)) {
      if (part.isWordLike && part.segment.length > 1) terms.add(part.segment);
    }
  }
  return [...terms];
}

function relevance({ item, group }, terms) {
  const label = lower(item.label);
  const id = lower(item.id);
  const summary = lower(item.summary);
  return terms.reduce((sum, word) => sum + (
    id === word || label === word ? 20 :
    label.includes(word) || id.includes(word) ? 8 :
    lower(group).includes(word) ? 3 : summary.includes(word) ? 1 : 0
  ), 0);
}

export function catalogRows(data, args = {}) {
  const keys = asList(args.kinds);
  const kinds = new Set(keys.map(key => aliases.get(lower(key)) || key));
  const groups = new Set(asList(args.groups).map(lower));
  const ids = new Set(asList(args.ids ?? args.id));
  const terms = termsFor(args.query);
  const rows = [];
  for (const [kind, list] of Object.entries(data || {})) {
    if (!Array.isArray(list) || (kinds.size && !kinds.has(kind))) continue;
    for (const entry of list) {
      const grouped = Array.isArray(entry?.items);
      const group = grouped ? entry.group : null;
      if (groups.size && (!group || !groups.has(lower(group)))) continue;
      for (const item of grouped ? entry.items : [entry]) {
        if (!item?.id || (ids.size && !ids.has(item.id))) continue;
        const row = { kind, group, item };
        row.score = relevance(row, terms);
        if (!terms.length || row.score) rows.push(row);
      }
    }
  }
  return terms.length ? rows.sort((a, b) => b.score - a.score) : rows;
}

export function queryAdultCatalog(data, args = {}) {
  if (!data) return { available: false, note: '目录数据未就绪' };
  const rows = catalogRows(data, args);
  const offset = Math.max(0, Math.floor(Number(args.offset) || 0));
  const limit = Math.min(50, Math.max(1, Math.floor(Number(args.limit) || 20)));
  const page = rows.slice(offset, offset + limit);
  const kinds = {};
  for (const { kind, group, item } of page) {
    const list = kinds[kind] ??= [];
    const result = args.withSummary === false ? { id: item.id, label: item.label } : item;
    if (group == null) list.push(result);
    else {
      let bucket = list.find(g => g.group === group);
      if (!bucket) list.push(bucket = { group, items: [] });
      bucket.items.push(result);
    }
  }
  return {
    available: true, totalKinds: Object.keys(kinds).length, total: rows.length, offset, limit,
    nextOffset: offset + limit < rows.length ? offset + limit : null, kinds,
  };
}
