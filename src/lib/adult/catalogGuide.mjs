/** Navigation metadata. Old preset IDs and authored material remain portable. */
const facets = {
  flavor: {情绪基调:'关系底色',关系动态:'关系互动',形貌变身:'人物特征',机械赛博:'科技题材',异质物质:'物质题材',迷幻药物:'世界设定',超自然接触:'超自然题材',表演仪式:'事件与仪式',场景环境:'场景地点'},
  ntl: {bond:'关系与纽带',coercion:'施压手段',rupture:'关系后果',identity:'身份与错认',duty:'职责与义务',temporal:'时间条件',species:'超自然关系',institution:'制度与契约',folklore:'民俗与仪式',psyche:'心理与依附',digital:'数字环境'},
  posture: {人类学姿势库:'仪式与职业动作灵感',场景特化:'空间与环境',非标准空间:'空间与环境',多人轮转:'多人分工与轮换',多人动作:'多人分工与轮换',多人组合细分:'多人分工与轮换',体感适配:'舒适与活动限制',器械辅助:'支撑条件',精致挑逗:'互动节奏'},
  speech: {温柔确认:'确认与询问',低语命令:'指令与协调',玩法联动:'场景协调',事后安抚:'安抚与复盘',声线特质:'惯用声音',角色声线:'人物惯用表达',文化语域:'文化与称谓',情绪口吻:'暂时情绪',叫声风格:'非语言表现',情境口吻:'现场语域',双语半语:'语言习惯'},
};
const families = [
  ['服饰与材质','服饰偏好','全员女性黑丝 全员女性白丝 全员女性丝袜变体 乳胶皮革触感 织物触感'],
  ['关系发展','关系路线','破镜重圆 先婚后爱'],
  ['观看与留档','观看方式','镜像向 镜像窥视加深'],
  ['感情基调','关系底色','纯爱向 甜蜜向 日常向'],
  ['秘密暴露','发现与传播','公开曝光 邻里曝光 直播曝光 网暴处刑秀'],
  ['居留担保','关系与冲突','移民担保人 签证居留杠杆'],
  ['继承','利益与义务','继承权争夺 遗产继承'],
  ['关系冲突','自定义模板','情感禁忌 道德冲突 情境禁忌'],
  ['电梯','空间与环境','电梯风险幻想边界 电梯角落'],
  ['台阶','空间与环境','阶梯错高停靠 楼梯转角 窄梯探身'],
  ['软垫与支撑','辅助条件','垫枕抬高找角 软垫抬高承托'],
  ['口头协调','指令与协调','姿态指令 体位口令'],
  ['音量与表达能力','声音表现','只剩气音 气音耳语'],
  ['方言与音量','语言组合','口音方言 口音耳语'],
  ['确认与照顾','沟通阶段','还好吗节拍 落地问句 下次商量'],
];
const byName = new Map();
for (const [family, facet, names] of families) {
  for (const name of names.split(' ')) byName.set(name, {family, facet});
}
const labels = {镜像向:'镜中自观',镜像窥视加深:'被观看与留档',安全词依赖:'反复确认需求',冷拒再允:'拒绝后的自主决定'};
export function catalogGuide(kind, preset) {
  const oldName = preset.label;
  const choice = byName.get(oldName);
  const facet = choice?.facet || facets[kind]?.[preset.group] || preset.group || '其他';
  const label = labels[oldName] || oldName;
  const family = choice?.family || '';
  const decision = label !== oldName ? '重写命名' : oldName === '口音耳语' ? '快捷组合' : facet === '自定义模板' ? facet : family ? '主题变体' : facet !== preset.group ? '调整分组' : '保留';
  return {label, oldName, facet, family, decision, distinction: preset.summary || ''};
}
export function flavorUsesSlot(preset) {
  if (!preset) return true;
  return !['服饰偏好','人物特征','场景地点','事件与仪式','超自然题材','科技题材','物质题材','世界设定'].includes(catalogGuide('flavor', preset).facet);
}
export function limitFlavorSelection(items, presets, limit) {
  let slots = 0;
  return items.filter(item => !flavorUsesSlot(presets[item.id]) || ++slots <= limit);
}
