/**
 * 恶堕进度：阶段预设、世界书总则/档案、导出检查、性别筛选
 *
 * 结构：1 条「恶堕进度总则」+ 每角色 1 条「恶堕档案·{名}」（阶段全写在一条内）
 * 当前阶段由状态栏/MVU 变量「恶堕进度」指向，不靠多条目 key 匹配。
 */
import {
  CORRUPTION_WB_CHARS,
  CORRUPTION_BRIEF_CHARS,
} from './novel/contextBudgets.mjs';
import { truncateToTokens } from './assistant/contextManager.mjs';
import {
  buildTrackRulesContent,
  buildTrackArchiveContentTemplate,
  valueToStageName,
} from './progressTrack.mjs';
import {
  upsertWorldbookEntry,
  patchForRegistrySlot,
  buildCorruptionArchivePatch,
  entryExportComment,
  isNovelPersonEntry,
  matchDynamicImportByComment,
} from './worldbook/worldbookEntryBridge.mjs';
import { WB_OWNER } from './worldbook/worldbookRegistry.mjs';

/** 恶堕推进事件锚点表（写入总则，防凭空增长/速通） */
export var CORRUPTION_ANCHOR_LINES = [
  '【事件锚点表】推进必须对应剧情中可指认的事件，禁止无事件凭空上涨：',
  '- 破窗：第一次跨越既有边界的行为（逾矩试探、越界接触）。',
  '- 合理化：角色把越界自我说服成「试炼/帮忙/无妨」。',
  '- 共犯：有第二人知晓或参与其越界。',
  '- 污名：越界被第三视角确认或公开。',
  '- 沉溺：主动寻求、主动隐瞒、为欲望做出取舍。',
  '- 跨档重大事件：如公开献身、亲手加害、放弃最后退路（才允许跨档）。',
].join('\n');

export var CORRUPTION_BREAKTHROUGH_HINT = '进入下一档需发生的事件（重大事件之一），须写具体';

export var CORRUPTION_RULES_COMMENT = '恶堕进度总则';
export var CORRUPTION_ARCHIVE_PREFIX = '恶堕档案·';
export var CORRUPTION_GENERAL_ARCHIVE_COMMENT = '恶堕档案·通用';
export var CORRUPTION_STATUS_MODULE_ID = 'corruption_stage';
export var CORRUPTION_STATUS_LABEL = '恶堕进度';
export var DEFAULT_CORRUPTION_PRESET = '5';
export var CORRUPTION_STAGE_MIN = 2;
export var CORRUPTION_STAGE_MAX = 9;

export var CORRUPTION_PRESETS = {
  '3': {
    id: '3',
    label: '简洁',
    stages: ['未触碰', '动摇', '沉沦'],
  },
  '5': {
    id: '5',
    label: '标准',
    stages: ['未触碰', '动摇', '越界', '沉沦', '彻底恶堕'],
  },
  '7': {
    id: '7',
    label: '细腻',
    stages: ['未触碰', '试探', '动摇', '合理化', '越界', '沉溺', '彻底恶堕'],
  },
  custom: {
    id: 'custom',
    label: '自定义',
    stages: [],
  },
};

export var CORRUPTION_PRESET_IDS = Object.keys(CORRUPTION_PRESETS);

/** 自定义恶堕弧光母题包（填入 customBrief；不替代阶数预设） */
export var CORRUPTION_ARC_BRIEFS = {
  sacred_collapse: {
    id: 'sacred_collapse',
    label: '圣职崩坏弧',
    brief:
      '自持的圣职/守戒者在教义、告解与公开仪礼的缝隙里一步步失守：先把越界合理化成「试炼」或「牧养」，再在秘密与圣物账本之间撕裂，最终主动撕开戒律并要求他人共担污名。她第一次赴约，把戒指搁在床头。爱人刚吻上那圈白痕，她差点把手抽回来，最后却自己把那只手送进裙底：“今晚别叫我大人。”再来时她连戒指也没摘。真让她失掉圣职的，是后来有人代她受查，她亲自起身，在告解册上签了自己的名字。公开仪礼上本该惯熟的一句誓词，也可因她记得前一夜叫过谁的名字而说错。禁止儿童性化；同意与追责走告解、戒牒与教团处分文书。',
  },
  hero_complicity: {
    id: 'hero_complicity',
    label: '英雄同流弧',
    brief:
      '曾经的救场者/正义象征为了「更大胜利」与旧敌、黑市或压迫制度共饮：先是权宜结盟，再是分赃与沉默，最后发现自己已成结构的一部分。她原想来道句谢，嘴唇擦过旧敌的下巴，却自己凑回来又吻了一口。“今晚谁也不欠谁。”后来每次上楼，她都先把勋章翻到背面。庆功宴上，老同袍问她对面那把椅子留给了谁；她伸手把杯子递过去，恰如昨夜在枕边给那个人喂的最后一口水。旧部若还把她当救命恩人，让她亲手把那份由旧敌给的好处摊到他面前，再听他怎样称呼她。禁止把未成年人写成筹码；代价落在荣誉、编制与公开问责。',
  },
  vengeance_entry: {
    id: 'vengeance_entry',
    label: '复仇者入局弧',
    brief:
      '带着明确仇怨入局者，在取证、结盟与以彼之道还施彼身的过程中，逐渐采用对方的手段：监视、要挟、公开羞辱与交易身体/名誉。她是来讨回旧信的。偏偏吻到那人唇角的疤，她停下来：“原先我说想看你跪着求我，是真气你。今天我想听你求的是另一件事。”第一次把私会记作讨债；等信已经在衣袋里了，她还是赤着脚回到那张床上。旧账结清之夜她为什么还来，需由她亲口认下。原先用来指控敌手的那张账单，也可能被昔日同盟拿来问她究竟替谁隐瞒过。禁止儿童性化；证据链与法律/舆论代价必须可见。',
  },
  regal_usurp: {
    id: 'regal_usurp',
    label: '皇权夺嫡弧',
    brief:
      '身在权力中心的野心者，从「保全家」到「自己要坐那张椅子」：先是结党站队，再是用枕边人当棋子、用联姻换兵符，最后亲手把养育自己的长辈与并肩的兄弟推进清算名单。初次留宿，她把朝臣名册翻到背面：“衣领解开，我想亲你的脖子。”后来，她枕着同一截脖颈把明早的人选念了出来。爱人支起身：“你今夜叫我来，是想要我，还是想要我的那一票？”她第一次承认两样都想要，得从此记住失掉的是哪句枕边真话。待她坐上去以后，再把那道任命念给枕边人听一次；对方还肯不肯躺回去，是另一回事。禁止儿童性化；夺嫡的每一笔血都要有代价，宠幸与联姻同属权力账簿。',
  },
  savior_blackening: {
    id: 'savior_blackening',
    label: '救世主黑化弧',
    brief:
      '曾经救人于水火的光明象征，在「为了拯救更多人」的说辞里一步步松开底线：先默许小恶换大义，再亲手制造牺牲换取更大胜利，最终发现自己成了最初要打倒的那类人。“你可以只来找我，不必每一回都说要救谁。”爱人替她解开披风，手摸到汗湿的衬衣。早先外面一敲门她就起身；后来明知有人在等，她仍把爱人的嘴拉回乳房上。写出门外是哪一个人的声音，她听清了哪句话，还决定把哪个许诺留到明天。等崇拜她的人再来下跪，先让那个被她搁在门外的人开口；她可以承认自己失约，也可以再次躲进使命里。禁止儿童性化；黑化的每一步都要有可被追责的决策现场，被牺牲者要有姓名与回声。',
  },
  genius_fall: {
    id: 'genius_fall',
    label: '天才坠落弧',
    brief:
      '天赋异禀者把「只有我才懂」当作破例的通行证：先是蔑视规则，再是用才能交换特权与肉体，最后连自己都分不清被崇拜的是才能还是坠落本身。她把奖杯搁在门边，伸手解开老对手的领扣：“刚才台上夸我的那句，再说一次。这回我想贴着你听。”后来她竟故意拖慢一场比赛，只想多看他仰着脸等自己的样子。直到他拿走署名和枕头，她才头一次尝到没有人为她喝彩的夜晚。把他曾经亲过的那枚冠军戒指收回盒子时，她才察觉，外面这么多人赞她，偏没有自己想等的那一声。禁止儿童性化；天才的破例每一次都要留下代价，被消耗的人与才气要同时记账。',
  },
  healer_corruption: {
    id: 'healer_corruption',
    label: '医者失守弧',
    brief:
      '握着他人生死与病灶秘密的照护者，从「我比你懂」的权威里长出越界的贪念：先滥用职业便利接近、再以治疗为名实施控制，最后把病痛与依赖变成捆住人的绳。下班回家，她仍替伴侣挑最省力的坐姿。他握住她垫枕头的手：“今晚你是我爱人。想摸我哪里，直接问我。”后来她把替人拿主意的习惯带回了诊室，也把伴侣的约会擅自排进自己的日程。那天他亲手把枕头拿走，只说“我自己睡”。她肯不肯听见这句，正好显出变了多少。让被她擅自安排的人自己翻开记录、问清缘由；愿意与她相爱也不等于接受她的安排。禁止儿童性化；医者身份不得成为未成年越界的掩护，每笔越界都要有处方、档案与追责路径。',
  },
  loyalist_betrayal: {
    id: 'loyalist_betrayal',
    label: '忠诚者背叛弧',
    brief:
      '最忠诚的人背叛得最彻底：从「我替他挡刀」到「我想他死」，中间隔着一次未被回应的忠诚、一笔被吞的功劳、或一场目睹主人沉沦的幻灭。她替旧主守门守了多年。直到某夜，那把钥匙刚交还，另一个人问她自己想去哪儿；是她先解开衬衫，往那张床里挪了一寸。头一回她还撒谎说在值勤。等旧主当面追问，她把钥匙放回桌面，亲口报出昨夜枕边人的名字。把旧主那声沿用了多年的昵称再喊一回，她若已转身，应该由她自己作答。禁止儿童性化；背叛要有明确的账目与动机，忠诚与恨意同源才成立。',
  },
  gentle_darkening: {
    id: 'gentle_darkening',
    label: '温柔者黑化弧',
    brief:
      '一向温柔忍耐的人被逼到失守：从不断退让、替人兜底，到某天不再接住任何一次伤害——温柔的底线崩塌后，以同样的温柔手段施加掌控与报复。爱人又想关灯，她按住开关：“今天我想看你给我舔，行不行？”他答应时，她第一次没说谢谢。再后来，她竟把他的答应当成了惯例，把他哪晚没来记得一清二楚。那次她终于拿旧人情来留人，对方起身，床垫猛然轻了一边。写她怎样把那句温柔的挽留收回，或怎样认定对方还欠她一次。爱人日后会不会回来，要留给那个真正走到门外的人决定。禁止儿童性化；黑化的转折要有具体触发点，温柔变刀后仍要保留可回头的缝。',
  },
  capital_descent: {
    id: 'capital_descent',
    label: '资本染指弧',
    brief:
      '握有资源与账本的人，从「等价交换」滑向「一切皆可标价」：先收购产业，再收购人情、婚姻与身体，最后连自己的良知也上了拍卖台。散场后爱人替她解项链，问最喜欢晚宴上的哪样东西。她指着还停在胸口的手：“这个。你肯留下来就行。”那次真没记账。后来爱人看见套房、珠宝和两次约会全在同一页，把钥匙放回枕边：“那我吻你那一口，记的是多少？”他离开时究竟带走哪一样，由这本账作证。最后若她想无偿送还什么，就让收受的人能说“不用”，看她是否第一次接受一件做不成的买卖。禁止儿童性化；资本每一次染指都要有可审计的账目，被收购的人要有拒绝与赎回的可能。',
  },
  faith_collapse: {
    id: 'faith_collapse',
    label: '信仰崩塌弧',
    brief:
      '虔诚的信徒在「神为什么不回应」里一点点松动：先是把苦难解释成试炼，再是发现自己向神求的东西从别处得了来，最后把「信」从神身上搬到自己和欲望身上。虚构教团里，她曾每晚点灯才去敲爱人的房门。头次让灯熄着，是因为爱人吻住了她，她本可以抽身，却搂着对方多留了片刻。次日灯芯安安稳稳。再后来她反倒自己点亮灯，照着那张脸说：“今夜我想看清楚你。”把她到底还珍惜什么，留给她面对旧日同伴时亲口解释。让她重回灯前时能用自己的话解释：那一夜没受罚以后，她究竟还信什么。禁止儿童性化，且禁止针对真实宗教群体的仇恨——崩塌的是虚构信仰系统，追责与救赎走教团戒律与自我清算文书。',
  },
  tech_geek_fall: {
    id: 'tech_geek_fall',
    label: '科技极客堕落弧',
    brief:
      '技术天才从「改进世界」滑向「用代码把人当变量」：先是优化流程，再是优化人——用算法挑选、驯化、操控亲密对象，把感情数据化，最后发现自己也成了数据的一部分。爱人原只许她留一段笑场的录音。她戴上耳机听见那句“亲这里”，指尖一热，又听了一遍。后来她竟把没问出口的约会替人填好。让爱人看到自己名下那条从未给过的答复：“那晚我明明说想一个人待着。”她是否交还记录，肯不肯等一个算不出来的回答，露出她走了多远。被记录的人也能选择离开，留下一段她再也没机会当面问清含义的笑声。禁止儿童性化；技术每一次越界都要有可审计的日志与留痕，被操控者要有查档与退出的端口。',
  },
  naive_seduced: {
    id: 'naive_seduced',
    label: '天真者诱堕弧',
    brief:
      '涉世未深但已明确的成年人，在「以为只是帮忙」「以为对方是好人」的错觉里一步步交出边界：先是信任，再是习惯了被安排，最后发现自己把决定权让渡得太远。刚换城工作的成年人，初次被问到喜欢怎么亲，她扶着恋人的下巴试了两次才说：“第二下好，慢点。”后来连点酒她也等对方代选。等那杯她根本不爱的酒端来，留不留宿也已经被擅自答了，她亲手把杯子推回去。她自己选的那个吻，与后来丢失的选择，要能被她分得清。让她有机会亲自改一次约会时间；能否承认想来和能否当面说不，都是她可以重新拿回的东西。禁幼是硬线：天真者必须是已完成世界观成年礼的成人，涉世未深是阅历层面而非年龄层面；诱导者的每一步越界都要有可指认的痕迹与追责路径。',
  },
  mighty_fall: {
    id: 'mighty_fall',
    label: '强者陨落弧',
    brief:
      '不可一世的强者在「让一次步也没什么」里慢慢滑坡：先是功绩被捧上神坛，再是开始用力量换服从、用威压换亲昵，最后发现自己只剩力量，身边全是因惧而留的人。她习惯发号施令，在床上却要爱人握着她的拇指往左挪。“原来你也得学。”起初她真心喜欢这句玩笑，后来却越来越受不了自己被纠正。对方第一次说要走，她竟用命令的语气留人。那只手没再搭回来。等四周都只剩好听话，她才发现再也听不到那句亲热的“往左一点”。她若真想再听一句实话，得先让那个人有办法当着她的面说不，再决定见不见。禁止儿童性化；强者每一次以力压人都要付出声望与人心的代价，被压者的恐惧与离开要可被看见。',
  },
};

export var CORRUPTION_ARC_BRIEF_IDS = Object.keys(CORRUPTION_ARC_BRIEFS);

const corruptionStageScenes = new Map([
  ['未触碰', { scene: '那句过分亲热的称呼到了嘴边，她还是叫回平日的名字。临走却记住了对方袖口蹭过自己手腕的地方，第二天换衣服时又摸了摸。', event: '第一次有机会照旧离开，她却自己选了一件过去不会做的小事。' }],
  ['试探', { scene: '她贴着桌沿轻轻碰了对方的手：“刚才你看我解扣子，是想看我的胸吗？”听到一句想，她才解开第二颗，露出一点乳沟又停住：“今天就给你看到这里。”', event: '有人真的回应了这次试探，她得决定下回愿不愿承认先伸手的是自己。' }],
  ['动摇', { scene: '还完衣服她仍站在门边，盯着那张曾经亲过自己的嘴。对方问还忘了什么，她脸红了半天才说：“我回去以后，自己摸的时候都在想你的舌头。你还想吻我吗？”', event: '她为多留一会儿亲自作出一个有代价的选择，记住她对谁改了原定的安排。' }],
  ['合理化', { scene: '“我只是来看你。”她嘴上这样说，手却已经伸进对方衣襟，拇指揉着一侧乳尖。对方把手覆到她手背上：“每回来看看我，都要先把这里摸硬吗？”她终于笑了，没再用还东西当借口。', event: '原先的借口被人当面点破，她仍肯选择同一件事。' }],
  ['越界', { scene: '她进门就把人抱上桌沿：“那件衣服我上回就还了。是我想再尝尝你的小穴。”爱人亲自替她拨开内裤。她吻下去之前先给原来约好的人说今晚不回去，头一次没有编个加班的理由。', event: '亲密与原先明确作过的承诺出现实际冲突，她采取了一个无法当作偶然的行动。' }],
  ['沉沦', { scene: '钥匙已经捂热了。她开门就去摸爱人睡裙下的腿：“我一路都在想你夹着我的手，求我再往里一点。”爱人没照旧分开腿，只问她今晚到底跟谁约好了。她看着亮起的手机，这一次必须当着一个人的面回答另一个人。', event: '补出她为这一次选择切实失去的信任；若为最后一档，写事后的去留。' }],
  ['沉溺', { scene: '“别替我说是碰巧路过。我把晚饭推了，就想来吃你。”她把手搭在爱人大腿上，等着那两条腿像昨晚一样为她分开。爱人今天却说累。她收回手，独自坐在床边，给被她放鸽子的朋友打了那通已经拖了一夜的电话。', event: '她清楚代价仍主动重选同一件事，让受影响的人确实有机会回应。' }],
  ['彻底恶堕', { scene: '听见门外有人叫她旧日的头衔，她没把手从枕边人腰上抽走。“昨晚的门是我自己敲的。我想跟她睡，现在也想。”爱人坐起身：“你可以说你想我。要不要跟你走，留给我说。”她咽下原本替两个人准备的那句答复，第一次只认自己的那一半。', event: '末档的秘密可以公开或继续压在心底，已付出的代价会留在之后的关系中。' }],
]);

export var STAGE_SECTION_HINTS = [
  '心理状态',
  '性格与价值观偏移',
  '言行与反差',
  '对亲密对象态度',
  '欲望与边界变化',
  '扮演注意',
];

function asTrimmedList(v) {
  if (!Array.isArray(v)) return [];
  var out = [];
  var seen = Object.create(null);
  v.forEach(function(x) {
    var s = String(x == null ? '' : x).trim();
    if (!s || seen[s]) return;
    seen[s] = true;
    out.push(s);
  });
  return out;
}

/**
 * @param {object} [cfg]
 * @returns {{
 *   enabled: boolean,
 *   preset: string,
 *   customBrief: string,
 *   extraNotes: string,
 *   stageNames: string[],
 *   selectedNames: string[],
 *   defaultFemaleOnly: boolean,
 *   syncStatusBar: boolean
 * }}
 */
export function normalizeCorruptionConfig(cfg) {
  var c = cfg || {};
  var preset = String(c.preset || c.corruptionPreset || DEFAULT_CORRUPTION_PRESET);
  if (!CORRUPTION_PRESETS[preset]) preset = DEFAULT_CORRUPTION_PRESET;
  var stageNames = resolveStageNames(preset, c.stageNames || c.corruptionStageNames, c.customBrief || c.corruptionCustomBrief);
  return {
    enabled: !!(c.enabled != null ? c.enabled : c.corruptionEnabled),
    preset: preset,
    customBrief: String(c.customBrief != null ? c.customBrief : (c.corruptionCustomBrief || '')).trim(),
    extraNotes: String(c.extraNotes != null ? c.extraNotes : (c.corruptionExtraNotes || '')).trim(),
    stageNames: stageNames,
    selectedNames: asTrimmedList(c.selectedNames || c.corruptionSelectedNames),
    defaultFemaleOnly: c.defaultFemaleOnly !== false && c.corruptionDefaultFemaleOnly !== false,
    syncStatusBar: c.syncStatusBar !== false && c.corruptionSyncStatusBar !== false,
  };
}

/**
 * @param {string} preset
 * @param {string[]|string} [customNames]
 * @param {string} [customBrief] 未提供 names 时，尝试从描述按行/顿号拆阶段名
 */
export function resolveStageNames(preset, customNames, customBrief) {
  var p = String(preset || DEFAULT_CORRUPTION_PRESET);
  if (p !== 'custom' && CORRUPTION_PRESETS[p] && CORRUPTION_PRESETS[p].stages.length) {
    return CORRUPTION_PRESETS[p].stages.slice();
  }
  var fromArr = asTrimmedList(customNames);
  if (fromArr.length >= CORRUPTION_STAGE_MIN) {
    return fromArr.slice(0, CORRUPTION_STAGE_MAX);
  }
  var parsed = parseStageNamesFromText(customBrief || '');
  if (parsed.length >= CORRUPTION_STAGE_MIN) return parsed.slice(0, CORRUPTION_STAGE_MAX);
  return CORRUPTION_PRESETS['5'].stages.slice();
}

/** 从自由文本粗解析阶段名（无 AI 时的兜底） */
export function parseStageNamesFromText(text) {
  var t = String(text || '').trim();
  if (!t) return [];
  try {
    var jsonMatch = t.match(/\{[\s\S]*\}|\[[\s\S]*\]/);
    if (jsonMatch) {
      var data = JSON.parse(jsonMatch[0]);
      if (Array.isArray(data)) return asTrimmedList(data).slice(0, CORRUPTION_STAGE_MAX);
      if (data && Array.isArray(data.stages)) return asTrimmedList(data.stages).slice(0, CORRUPTION_STAGE_MAX);
      if (data && Array.isArray(data.stageNames)) return asTrimmedList(data.stageNames).slice(0, CORRUPTION_STAGE_MAX);
    }
  } catch (e) { /* ignore */ }

  var lines = t.split(/\n+/).map(function(l) { return l.trim(); }).filter(Boolean);
  var fromLines = [];
  lines.forEach(function(line) {
    var m = line.match(/^(?:\d+[\.\)、\s]+|[-*·]\s*|第?[一二三四五六七八九十\d]+[阶阶段步]?[：:\s]+)(.+)$/);
    var name = (m ? m[1] : line).replace(/^【|】$/g, '').trim();
    if (name && name.length <= 16 && !/[。；;]/.test(name)) fromLines.push(name);
  });
  if (fromLines.length >= CORRUPTION_STAGE_MIN) return asTrimmedList(fromLines).slice(0, CORRUPTION_STAGE_MAX);

  var parts = t.split(/[→➞➡><\/／/|｜、,，]+/).map(function(s) { return s.trim(); }).filter(Boolean);
  if (parts.length >= CORRUPTION_STAGE_MIN && parts.every(function(p) { return p.length <= 16; })) {
    return asTrimmedList(parts).slice(0, CORRUPTION_STAGE_MAX);
  }
  return [];
}

export function parseStageNamesFromAiText(text) {
  return parseStageNamesFromText(text);
}

export function archiveComment(charName) {
  var n = String(charName || '').trim() || '未命名';
  return CORRUPTION_ARCHIVE_PREFIX + n;
}

export function isCorruptionRulesComment(comment) {
  return String(comment || '').trim() === CORRUPTION_RULES_COMMENT;
}

export function isCorruptionArchiveComment(comment) {
  return String(comment || '').trim().indexOf(CORRUPTION_ARCHIVE_PREFIX) === 0;
}

export function isCorruptionRulesEntry(entry) {
  if (!entry) return false;
  if (entry.kind === 'corruption_rules') return true;
  return isCorruptionRulesComment(entry.comment || entry.displayName);
}

export function isCorruptionArchiveEntryObj(entry) {
  if (!entry) return false;
  if (entry.kind === 'corruption_archive' || entry.kind === 'corruption_archive_general') return true;
  return isCorruptionArchiveComment(entry.comment || entry.displayName);
}

export function isFemaleGender(gender) {
  var g = String(gender == null ? '' : gender).trim().toLowerCase();
  if (!g || g === '未提及' || g === '原文未提及' || g === '（原文未提及）' || g === 'n/a') return false;
  if (/^(f|female|woman|girl|she|her)$/i.test(g)) return true;
  if (/女|雌|娘|少女|女性|女孩子|姑娘/.test(g) && !/男|雄/.test(g)) return true;
  return false;
}

export function isMaleGender(gender) {
  var g = String(gender == null ? '' : gender).trim().toLowerCase();
  if (!g || g === '未提及' || g === '原文未提及' || g === '（原文未提及）' || g === 'n/a') return false;
  if (/^(m|male|man|boy|he|him)$/i.test(g)) return true;
  if (/男|雄|少年|男性|男孩子/.test(g) && !/女|雌/.test(g)) return true;
  return false;
}

/**
 * @param {Array<{name:string, aliases?:string[], gender?:string, selected?:boolean}>} candidates
 * @param {{ defaultFemaleOnly?: boolean, selectedNames?: string[], includeUnknown?: boolean }} [opts]
 */
export function pickCorruptionTargets(candidates, opts) {
  var o = opts || {};
  var defaultFemaleOnly = o.defaultFemaleOnly !== false;
  var selectedNames = asTrimmedList(o.selectedNames);
  var includeUnknown = !!o.includeUnknown;
  var list = Array.isArray(candidates) ? candidates : [];
  var out = [];

  list.forEach(function(c) {
    if (!c) return;
    var name = String(c.name || '').trim();
    if (!name) return;
    var gender = c.gender;
    var male = isMaleGender(gender);
    var female = isFemaleGender(gender);
    var unknown = !male && !female;
    var defaultOn = false;
    if (selectedNames.length) {
      defaultOn = selectedNames.indexOf(name) >= 0;
    } else if (defaultFemaleOnly) {
      if (female) defaultOn = true;
      else if (unknown && includeUnknown) defaultOn = true;
      else defaultOn = false;
    } else {
      defaultOn = c.selected !== false;
    }
    out.push({
      name: name,
      aliases: asTrimmedList(c.aliases),
      gender: gender == null ? '' : String(gender),
      male: male,
      female: female,
      unknown: unknown,
      selected: defaultOn,
    });
  });
  return out;
}

export function buildRulesContent(stageNames) {
  var stages = asTrimmedList(stageNames);
  if (stages.length < CORRUPTION_STAGE_MIN) stages = CORRUPTION_PRESETS['5'].stages.slice();
  var anchorNote = [
    '通用档案：无专属档案的女角色（含剧情中随机登场/刷新出的新角色）直接套用「'
      + CORRUPTION_GENERAL_ARCHIVE_COMMENT + '」按档位演绎；变量用「NPC.{角色名}.' + CORRUPTION_STATUS_LABEL + '」记录并按名维护。',
    '男角色默认不启用恶堕档案，除非世界书中存在对应「' + CORRUPTION_ARCHIVE_PREFIX + '」条目。',
  ].join('\n');
  return buildTrackRulesContent({
    title: CORRUPTION_RULES_COMMENT,
    statusLabel: CORRUPTION_STATUS_LABEL,
    archivePrefix: CORRUPTION_ARCHIVE_PREFIX,
    stageNames: stages,
    direction: 'ascend',
    singleStepMax: 15,
    anchorNote: anchorNote,
    anchorLines: CORRUPTION_ANCHOR_LINES,
  });
}

/**
 * 通用恶堕档案：不绑定具体角色，适用于所有/随机女角色
 * @param {string[]} stageNames
 * @returns {{comment:string, content:string, keys:string[], strategy:string, position:number, order:number}}
 */
export function buildGeneralArchiveEntry(stageNames) {
  return patchForRegistrySlot(WB_OWNER.corruption, 'general', {
    content: buildGeneralArchiveContent(stageNames),
    keys: [],
    strategy: 'constant',
    position: 0,
    depth: 4,
    role: 0,
    order: 100,
    prob: 100,
    enabled: true,
  });
}

export function buildGeneralArchiveContent(stageNames) {
  var stages = asTrimmedList(stageNames);
  if (stages.length < CORRUPTION_STAGE_MIN) stages = CORRUPTION_PRESETS['5'].stages.slice();
  var lines = [];
  lines.push('【恶堕档案 · 通用】');
  lines.push('适用于任何女角色——包括随机刷新、临时登场、没有专属档案的角色。');
  lines.push('读取状态栏/MVU「NPC.{角色名}.' + CORRUPTION_STATUS_LABEL + '」（0-100 数值）；仅采用与当前档位对应的阶段，禁止混用其他阶段。');
  lines.push('演绎时把下列「她」替换为该角色名，并结合其性格与处境展开。');
  lines.push('读每一档时留意以下内容；示例按实际人物与关系改写。');
  STAGE_SECTION_HINTS.forEach(function(h) { lines.push('- ' + h); });
  lines.push('');
  stages.forEach(function(s) {
    lines.push('## ' + s);
    var example = corruptionStageScenes.get(s);
    lines.push(example ? example.scene : '照「' + s + '」当下的关系选一个现场。她用过的借口还说得通吗？写一次有人追问后，她自己是否还会选择同一件事。');
    lines.push('- 突破条件：' + (example ? example.event : '按自定义阶段「' + s + '」写出当事人的选择、现场回应和事后仍可查证的关系变化。'));
    lines.push('');
  });
  return lines.join('\n').trim() + '\n';
}

export function buildArchiveContentTemplate(charName, stageNames) {
  return buildTrackArchiveContentTemplate({
    charName: charName,
    stageNames: stageNames,
    statusLabel: CORRUPTION_STATUS_LABEL,
    archiveTitle: '恶堕档案',
    sectionHints: STAGE_SECTION_HINTS,
    stageScenes: corruptionStageScenes,
    breakthroughHint: CORRUPTION_BREAKTHROUGH_HINT,
  });
}

export function buildCustomStagesSystemPrompt() {
  return [
    '你是角色卡恶堕进度设计师。根据用户对堕落弧光的描述，产出 2-9 个阶段名。',
    '要求：阶段名短（≤8字）、可递增、可写入状态栏枚举；不要解释。',
    '只输出 JSON：{ "stages": ["阶段1", "阶段2", ...] }',
  ].join('\n');
}

export function buildCustomStagesUserPrompt(brief) {
  return '弧光描述：\n' + String(brief || '').trim();
}

/** 每阶段最低汉字量（门禁） */
export var CORRUPTION_MIN_CHARS_PER_STAGE = 220;
/** 每阶段目标区间（提示词） */
export var CORRUPTION_TARGET_CHARS_PER_STAGE = { min: 220, max: 400 };

export function buildArchiveSystemPrompt() {
  return [
    '你是角色卡世界书作者，专写「恶堕进度」分期人物说明（面向世界书 NPC，不是主角卡面 Description）。',
    '为单一角色生成一条完整世界书正文：包含全部阶段，每阶段用 Markdown ## 标题（标题须与阶段表完全一致）。',
    '每段从一个她本可以做别的选择的瞬间落笔。用实话、借口、称谓或主动伸出去的手写出偏移；允许亲密的成人场景写清她具体想要什么、谁回应、原来的关系因此付出什么。收束在有人看得到的变化。',
    '阶段读取方式：状态栏/MVU 变量「' + CORRUPTION_STATUS_LABEL + '」为 0-100 数值；每阶段开头注明该档数值区间（如 40-59），同档数值越高程度越深，但行为基调以本阶段为准。',
    '每阶段末尾必须另写一段「突破条件」：进入下一档需发生的重大事件（事件锚点：破窗/合理化/共犯/污名/沉溺之一的具体化），防止无事件凭空推进。',
    '字数：每一阶段正文（含突破条件）' + CORRUPTION_TARGET_CHARS_PER_STAGE.min + '-' + CORRUPTION_TARGET_CHARS_PER_STAGE.max + ' 字（不含标题）；禁止提纲、空话、（待填充）、一笔带过。',
    '相邻阶段必须可感知递进，禁止跳阶或阶段之间复制粘贴。',
    '只输出世界书正文（不要 JSON、不要前言后记）。',
  ].join('\n');
}

export function buildArchiveExpandSystemPrompt() {
  return [
    '重写最薄的一档：从前那个借口这次究竟还用不用？她主动开口时谁听到了，谁为此改变了原定安排？保留原有边界和事件因果，以人物可演出的现场替换笼统形容。',
    '你是角色卡世界书扩写编辑。下文恶堕档案过薄，请在保持阶段标题不变的前提下大幅加厚每一阶段。',
    '每阶段扩写到 ' + CORRUPTION_TARGET_CHARS_PER_STAGE.min + '-' + CORRUPTION_TARGET_CHARS_PER_STAGE.max + ' 字，补足心理、反差、口头禅、边界与可演细节。',
    '保留并补实每阶段「突破条件」（进入下一档需发生的重大事件）。',
    '禁止删除阶段；禁止输出（待填充）；只输出完整正文。',
  ].join('\n');
}

/**
 * @param {{ charName: string, stageNames: string[], worldbookContent?: string, identity?: string, customBrief?: string, extraNotes?: string, nsfwFlavorHint?: string, ntlHint?: string }} opts
 */
export function buildArchiveUserPrompt(opts) {
  var o = opts || {};
  var stages = asTrimmedList(o.stageNames);
  var parts = [];
  parts.push('角色名：' + String(o.charName || '').trim());
  if (o.identity) parts.push('身份：' + String(o.identity).trim());
  if (o.worldbookContent) {
    parts.push('【该角色世界书人物设定——必须据此写恶堕，禁止写成另一人或主角】\n'
      + truncateToTokens(String(o.worldbookContent).trim(), CORRUPTION_WB_CHARS));
  } else {
    parts.push('【警告】未提供该角色世界书正文，请仍按角色名写出丰满分期，但勿编造与已知卡面冲突的设定。');
  }
  if (o.customBrief) parts.push('弧光补充：\n' + truncateToTokens(String(o.customBrief).trim(), CORRUPTION_BRIEF_CHARS));
  if (o.extraNotes) {
    parts.push('附加设定（须融入各阶段补完，禁止忽略）：\n'
      + truncateToTokens(String(o.extraNotes).trim(), CORRUPTION_BRIEF_CHARS));
  }
  if (o.nsfwFlavorHint) parts.push(String(o.nsfwFlavorHint).trim());
  if (o.ntlHint) parts.push(String(o.ntlHint).trim());
  if (o.canonDigest) parts.push(String(o.canonDigest).trim());
  if (o.siblingArchivesHint) parts.push(String(o.siblingArchivesHint).trim());
  parts.push('阶段表（须全部写出，## 标题与下列完全一致）：\n' + stages.map(function(s, i) {
    return (i + 1) + '. ' + s;
  }).join('\n'));
  var examples = stages.filter(function(stage) { return corruptionStageScenes.has(stage); });
  if (examples.length) parts.push('阶段演法举例（按本卡人物、经历与尺度另写）：\n' + examples.map(function(stage) {
    return stage + '：' + corruptionStageScenes.get(stage).scene;
  }).join('\n'));
  parts.push('正文开头须含：【读取状态栏/MVU「' + CORRUPTION_STATUS_LABEL + '」数值（0-100）；仅采用与当前档位对应的阶段，禁止混用其他阶段】');
  parts.push('每阶段须含「突破条件」段落：进入下一档需发生的重大事件（事件锚点：破窗/合理化/共犯/污名/沉溺的具体化），防止无事件凭空推进。');
  parts.push('须与已有人物成人层/其他恶堕档案气质可对读，禁止互相打架或孤立无互动。');
  return parts.join('\n\n');
}

/**
 * 从世界书条目中解析某角色的人物正文（排除恶堕档案本身）
 * @param {Array<object>} entries
 * @param {string} charName
 * @returns {{ content: string, comment: string, aliases: string[] }|null}
 */
export function findWorldbookPersonContext(entries, charName) {
  var name = String(charName || '').trim();
  if (!name) return null;
  var list = Array.isArray(entries) ? entries : [];
  var nameLower = name.toLowerCase();
  var best = null;

  function scoreEntry(e) {
    if (!e || isCorruptionRulesEntry(e) || isCorruptionArchiveEntryObj(e)) return -1;
    var comment = entryExportComment(e);
    var content = String(e.content || '').trim();
    if (!content) return -1;
    var isPerson = isNovelPersonEntry(e)
      || e.kind === 'outline_person'
      || comment.indexOf('[小说人物]') === 0
      || comment.indexOf('[人物]') === 0;
    var keys = Array.isArray(e.keys) ? e.keys.map(function(k) { return String(k || '').trim(); }) : [];
    var s = isPerson ? 20 : -5;
    if (comment === '[小说人物] ' + name || comment === '[人物] ' + name) s += 100;
    if (isPerson && comment.indexOf(name) >= 0) s += 40;
    if (keys.some(function(k) { return k === name || k.toLowerCase() === nameLower; })) s += isPerson ? 50 : 5;
    if (content.indexOf(name) >= 0) s += isPerson ? 10 : 1;
    return s;
  }

  list.forEach(function(e) {
    var sc = scoreEntry(e);
    if (sc <= 0) return;
    if (!best || sc > best._score) {
      best = {
        content: String(e.content || ''),
        comment: entryExportComment(e),
        aliases: Array.isArray(e.keys) ? e.keys.slice() : [],
        _score: sc,
      };
    }
  });
  if (!best) return null;
  delete best._score;
  return best;
}

/**
 * @param {string} content
 * @param {string[]} stageNames
 * @returns {{ ok: boolean, perStage: Record<string, number>, total: number, weakStages: string[] }}
 */
export function evaluateArchiveRichness(content, stageNames) {
  var stages = asTrimmedList(stageNames);
  var text = String(content || '');
  var perStage = Object.create(null);
  var weakStages = [];
  var total = text.replace(/\s+/g, '').length;

  stages.forEach(function(stage, idx) {
    var re = new RegExp(
      '##\\s*' + stage.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\s*\\n([\\s\\S]*?)(?=\\n##\\s*|$)',
      'i'
    );
    var m = text.match(re);
    var body = m ? m[1] : '';
    if (!body && idx === 0) body = text;
    var n = String(body || '').replace(/\s+/g, '').length;
    perStage[stage] = n;
    if (n < CORRUPTION_MIN_CHARS_PER_STAGE) weakStages.push(stage);
  });

  if (/待填充|（待填充）|TODO|TBD/i.test(text)) {
    stages.forEach(function(s) {
      if (weakStages.indexOf(s) < 0) weakStages.push(s);
    });
  }

  return {
    ok: weakStages.length === 0 && total >= stages.length * CORRUPTION_MIN_CHARS_PER_STAGE,
    perStage: perStage,
    total: total,
    weakStages: weakStages,
  };
}

/**
 * @param {Array<object>} entries
 * @param {object} entry  { comment, content, keys?, strategy?, ... }
 * @returns {object[]} 新数组
 */
export function upsertWorldbookByComment(entries, entry) {
  var e = entry || {};
  if (e.owner && e.ownerSlot != null) {
    return upsertWorldbookEntry(entries, e, { owner: e.owner, ownerSlot: e.ownerSlot, id: e.id });
  }
  if (e.kind === 'corruption_rules') {
    return upsertWorldbookEntry(entries, e, { owner: WB_OWNER.corruption, ownerSlot: 'rules', id: e.id });
  }
  if (e.kind === 'corruption_archive' || e.kind === 'corruption_archive_general') {
    return upsertWorldbookEntry(entries, e, { owner: WB_OWNER.corruption, ownerSlot: e.ownerSlot, id: e.id });
  }
  var dyn = matchDynamicImportByComment(e.comment || e.displayName);
  if (dyn) {
    return upsertWorldbookEntry(entries, e, { owner: dyn.owner, ownerSlot: dyn.ownerSlot });
  }
  var comment = String(e.comment || e.displayName || '').trim();
  if (!comment) return Array.isArray(entries) ? entries.slice() : [];
  return upsertWorldbookEntry(entries, Object.assign({}, e, { displayName: comment }), {
    owner: WB_OWNER.user,
    ownerSlot: e.id || comment,
  });
}

export function buildRulesWorldbookEntry(stageNames) {
  return patchForRegistrySlot(WB_OWNER.corruption, 'rules', {
    content: buildRulesContent(stageNames),
    keys: [],
    strategy: 'constant',
    position: 0,
    depth: 4,
    role: 0,
    order: 10,
    prob: 100,
    enabled: true,
  });
}

export function buildArchiveWorldbookEntry(charName, content, aliases) {
  var name = String(charName || '').trim() || '未命名';
  var keys = asTrimmedList([name].concat(aliases || []));
  return buildCorruptionArchivePatch(name, {
    content: String(content || '').trim() || buildArchiveContentTemplate(name, CORRUPTION_PRESETS['5'].stages),
    keys: keys,
    strategy: 'selective',
    position: 4,
    depth: 4,
    role: 0,
    order: 100,
    prob: 100,
    enabled: true,
  });
}

/**
 * @param {Array<object>} entries
 * @returns {{ rules: object|null, archives: object[] }}
 */
export function findCorruptionEntries(entries) {
  var list = Array.isArray(entries) ? entries : [];
  var rules = null;
  var archives = [];
  list.forEach(function(e) {
    if (!e) return;
    if (isCorruptionRulesEntry(e)) rules = e;
    else if (isCorruptionArchiveEntryObj(e)) archives.push(e);
  });
  return { rules: rules, archives: archives };
}

/**
 * 导出检查附加项
 * @param {{ enabled: boolean, worldbookEntries?: object[], selectedNames?: string[] }} input
 * @returns {Array<{code:string, level:string, message:string, view?:string}>}
 */
export function buildCorruptionExportIssues(input) {
  var d = input || {};
  if (!d.enabled) return [];
  var found = findCorruptionEntries(d.worldbookEntries || []);
  var issues = [];
  if (!found.rules || !String(found.rules.content || '').trim()) {
    issues.push({
      code: 'corruption_no_rules',
      level: 'warning',
      message: '已启用恶堕进度，但缺少世界书「' + CORRUPTION_RULES_COMMENT + '」',
      view: 'worldbook',
    });
  }
  var selected = asTrimmedList(d.selectedNames);
  if (selected.length) {
    selected.forEach(function(name) {
      var c = archiveComment(name);
      var hit = found.archives.some(function(a) {
        return String(a.ownerSlot || '').trim() === name && String(a.content || '').trim();
      });
      if (!hit) {
        issues.push({
          code: 'corruption_no_archive',
          level: 'warning',
          message: '恶堕进度：缺少「' + c + '」',
          view: 'worldbook',
        });
      }
    });
  } else if (!found.archives.length) {
    issues.push({
      code: 'corruption_no_archive_any',
      level: 'warning',
      message: '已启用恶堕进度，但尚未生成任何恶堕档案世界书',
      view: 'character',
    });
  }
  return issues;
}

/**
 * 在状态栏 design 上打开 corruption_stage 模块，并刷新 paths 中的样本为阶段表首项
 * @param {object} design normalizeDesign 结果或 partial
 * @param {string[]} stageNames
 * @param {function} [normalizeDesignFn]
 */
export function ensureCorruptionModuleInDesign(design, stageNames, normalizeDesignFn) {
  var stages = asTrimmedList(stageNames);
  var sample = '0'; // 数值化：初始 0-100，档位由数值映射
  var d = design && typeof design === 'object' ? Object.assign({}, design) : {};
  d.nsfw = true;
  var flags = Object.assign({}, d.moduleFlags || {});
  flags[CORRUPTION_STATUS_MODULE_ID] = true;
  d.moduleFlags = flags;
  if (typeof normalizeDesignFn === 'function') {
    d = normalizeDesignFn(d);
  }
  if (Array.isArray(d.paths)) {
    d.paths = d.paths.map(function(p) {
      if (!p || !p.path) return p;
      if (String(p.path).indexOf('.' + CORRUPTION_STATUS_LABEL) >= 0 || p.label === CORRUPTION_STATUS_LABEL) {
        return Object.assign({}, p, { sample: sample, label: p.label || CORRUPTION_STATUS_LABEL });
      }
      return p;
    });
  }
  return d;
}

export function getCorruptionStatusSample(stageNames) {
  return '0';
}
