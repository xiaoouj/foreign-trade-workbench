// 分类同时用于产品档案和成交订单。原始历史分类保留为来源字段。
(function (root) {
  const groups = Object.freeze([
    '辊筒输送机', '链条输送机', '塑料网带输送机', '链板输送机', '皮带输送机',
    '机械手', '陶瓷配件', '货架', '陶瓷辅机', '窑炉', '配件'
  ]);
  const [ROLLER, CHAIN, MODULAR, SLAT, BELT, ROBOT, CERAMIC_PARTS, RACK, AUX, KILN, PARTS] = groups;
  const unknown = '待归类';
  const conveyorGroups = new Set(groups.slice(0, 5));
  const normalize = value => String(value ?? '').normalize('NFKC').trim().replace(/\s+/g, ' ').toLowerCase();
  const fee = /安装费|安装调试|installation|commission|\bems\b|insurance|\bfcl\b|crate|wooden case|运费|freight|海运|包装费|^\s*(fob|cif|cfr|exw|dap|ddp|fca)\b/i;
  const explicitFee = /^[\s\d().、-]*(?:运输费|快递费|保险费|木箱费|调试费|服务费|散杂费|(?:shipping|delivery) (?:fee|cost|charge)\b)/i;
  const isFee = value => {
    const name = normalize(value);
    return fee.test(name) || explicitFee.test(name);
  };
  const rules = [
    [KILN, '窑具及耐火材料', /窑具|耐火砖|耐火材料|kiln furniture|refractory (?:brick|material)/],
    [CERAMIC_PARTS, '陶瓷辊棒及胶套', /陶瓷辊(?:棒|棍)|辊棒|胶套|ceramic roller|roller rod|rubber sleeve/],
    [CERAMIC_PARTS, '磨盘及磨具', /磨盘|glaze (?:nozzle|filter)|grinding (?:wheel|disc)|polishing (?:wheel|disc)/],
    [KILN, '辊道窑', /辊道窑|roller (?:hearth )?kiln/],
    [KILN, '隧道窑', /隧道窑|tunnel kiln/],
    [KILN, '梭式窑', /梭式窑|shuttle kiln/],
    [KILN, '电窑及实验炉', /电窑|实验炉|electric kiln|laboratory (?:oven|furnace)/],
    [KILN, '工业炉', /钎焊炉|烧结炉|熔炼炉|热处理炉|\bfurnace\b/],
    [KILN, '其他窑炉', /窑炉|\bkiln\b/],
    [MODULAR, '塑料模块网带', /(?:塑料网带|塑钢网带|模块(?:化)?(?:塑料)?(?:网带|输送带)|塑料模块(?:化)?带).{0,8}输送|(?:plastic (?:mesh|modular) belt|modular (?:plastic )?(?:mesh )?belt|modular) conveyor/],
    [SLAT, '链板输送', /链板.{0,5}输送|板链.{0,5}输送|slat (?:chain )?conveyor|chain (?:plate|slat) conveyor|apron conveyor/],
    [ROLLER, '辊筒输送', /(?:辊筒|滚筒|辊道)(?:式)?.{0,5}输送|(?:输送|输送机).{0,4}(?:滚筒|辊筒)型|roller (?:table|conveyor|bed conveyor)|gravity roller (?:line|table)/],
    [CHAIN, '链条输送', /链条.{0,5}输送|链式.{0,4}输送|chain conveyor|drag chain (?:conveyor|transfer)/],
    [BELT, '皮带输送', /皮带.{0,5}(?:输送|线|机)|belt conveyor|belt transfer/],
    [ROBOT, '码垛及拆垛', /码垛|拆垛|palletiz|palletis|depalletiz/],
    [ROBOT, '机械手及机器人', /机械手|机器人|(?:^|\b)robot(?:ic|s)?\b|manipulator/],
    [RACK, '货架及仓储', /货架|货柜|堆垛架|storage rack|pallet rack|shelving/],
    [RACK, '工装车及搬运车', /工装车|货架车|托盘车|储运架|pallet truck|\btrolley\b/],
    [CERAMIC_PARTS, '喷墨及施釉配件', /sg1024|starfire|打印头|喷墨头|print ?head|printer hub|喷釉喷嘴/],
    [PARTS, '皮带、同步带及导条', /同步带|三角带|导条|\bv[- ]?belt\b|timing belt|\b(?:xp[zabc][ -]?\d{3,4}|\d{3,4}h\d{2,3}|zx\s?\d{1,2}(?:\.\d)?)\b/],
    [PARTS, '轴承、齿轮及电机', /轴承|齿轮|电机|减速机|减速器|链轮|\bbearings?\b|\bgears?\b|\bmotors?\b|\breducers?\b|sprockets?/],
    [PARTS, '链条、链板及网带', /链条|链板|网带|\b(?:conveyor chains?|chain links?|slats?)\b|mesh belts?/],
    [PARTS, '滚筒及输送配件', /(?:滚筒|辊筒|托辊)(?!输送)|conveyor rollers?|\bidler\b/],
    [PARTS, '电气控制及变频器', /电气|变频|传感|电控|制动电阻|电缆|\bplc\b|inverter|sensor|thermocouple|controller|camlogic/],
    [PARTS, '五金、耗材及通用件', /喷嘴|喷片|毛刷|吸盘|真空发生器|软管|密封|螺丝|五金|胶带|硅油|支脚|nozzles?|brush|suction|vacuum generator|\bhose\b|\bseals?\b|\bscrews?\b|\btape\b|adhesive|silicone/],
    [AUX, '施釉与喷墨设备', /施釉|淋釉|喷釉|喷墨|glaz|inkjet printer/],
    [AUX, '压机、成型机及模具', /压机|压块|成型机|模具|\bpress\b|\bmou?lds?\b/],
    [AUX, '抛光、磨边及加工设备', /抛光机|磨边|磨轮|polisher|polishing machine|grinding machine|edging machine|disk\s*d?\.?\s*160|d\.160x2/],
    [AUX, '包装及封装设备', /包装机|打包机|封口机|封箱机|装箱机|塑封|packing machine|packaging machine|wrapping machine/],
    [AUX, '储坯及上下料设备', /储坯|上下料|stacker|\b(?:un)?loader\b/],
    [AUX, '除尘、风机及干燥设备', /除尘|风机|干燥|spray dryer|dust collector|\bblower\b|\bdryer\b/],
    [AUX, '除铁、磁选及筛分设备', /除铁|磁选|振动筛|magnetic separator|vibrating screen/],
    [AUX, '球磨与搅拌设备', /球磨|搅拌|ball mill|\bmixer\b/],
    [AUX, '整体生产线', /生产线|整线|流水线|production line|cleaning line/],
    [AUX, '其他输送设备', /链板输送|输送机|输送线|提升机|螺旋输送|\bconveyors?\b|\belevator\b|\blifter\b/],
    [AUX, '其他设备', /非标定制|pvd|coating machine|采摘机|称重机|检测机|\b(?:machine|machinery|equipment)\b|设备/]
  ];
  const legacy = new Map(Object.entries({
    '输送机-滚筒': [ROLLER, '辊筒输送'],
    '输送机-链条': [CHAIN, '链条输送'],
    '输送机-皮带': [BELT, '皮带输送'],
    '输送机-转弯/爬坡/伸缩': [AUX, '转弯、爬坡及伸缩输送'],
    '输送机-网带/螺旋/提升': [AUX, '网带、螺旋及提升设备'],
    '输送机-其他': [AUX, '其他输送设备'],
    '输送线-架体/结构件/型材': [PARTS, '架体、结构件及型材'],
    '机械手/机器人/码垛机': [ROBOT, '机械手及机器人'],
    '仓储/货架/工装车': [RACK, '货架及仓储'],
    '配件-辊棒/胶套/磨盘': [CERAMIC_PARTS, '辊棒、胶套及磨盘'],
    '配件-轴承/齿轮/电机': [PARTS, '轴承、齿轮及电机'],
    '配件-皮带/同步带/导条': [PARTS, '皮带、同步带及导条'],
    '配件-喷嘴/毛刷/吸盘/五金': [PARTS, '五金、耗材及通用件'],
    '电气/控制/变频器': [PARTS, '电气控制及变频器'],
    '窑具/传动件/耐火材料': [KILN, '窑具及耐火材料'],
    '窑炉-辊道窑/隧道窑': [KILN, '辊道窑及隧道窑'],
    '窑炉-梭式窑': [KILN, '梭式窑'],
    '窑炉-钎焊炉/烧结炉/熔炼炉': [KILN, '工业炉'],
    '窑炉-电窑/实验炉': [KILN, '电窑及实验炉'],
    '施釉线/淋釉/喷釉/喷墨': [AUX, '施釉与喷墨设备'],
    '压机/成型机/模具': [AUX, '压机、成型机及模具'],
    '抛光机/磨边机/加工设备': [AUX, '抛光、磨边及加工设备'],
    '包装机/封口/塑封/装箱': [AUX, '包装及封装设备'],
    '储坯机/上下料/搬运': [AUX, '储坯及上下料设备'],
    '除尘/环保/风机/干燥': [AUX, '除尘、风机及干燥设备'],
    '除铁器/磁选机/振动筛': [AUX, '除铁、磁选及筛分设备'],
    '球磨机/搅拌机': [AUX, '球磨与搅拌设备'],
    '喷雾干燥塔': [AUX, '喷雾干燥塔'],
    'CNC机床/加工中心': [AUX, '机床及加工中心'],
    '发电/动力设备': [AUX, '发电及动力设备'],
    '非标车辆/移动设备': [AUX, '非标车辆及移动设备'],
    '生产线整线': [AUX, '整体生产线'],
    '非标定制': [AUX, '非标定制设备']
  }));
  const result = (group, detail = '') => ({ categoryGroup: group, subcategory: detail });
  function find(value) {
    const text = normalize(value);
    return text ? rules.find(([, , pattern]) => pattern.test(text)) : undefined;
  }
  function conveyorDetail(group, value) {
    if (!conveyorGroups.has(group)) return '';
    const text = normalize(value);
    if (/转弯|转角|弧形|\bcurv/.test(text)) return '转弯输送';
    if (/爬坡|斜坡|incline/.test(text)) return '爬坡输送';
    if (/伸缩|telescop/.test(text)) return '伸缩输送';
    if (group === ROLLER) {
      if (/无动力|重力|gravity/.test(text)) return '无动力辊筒';
      if (/动力|powered|motorized/.test(text)) return '动力辊筒';
      if (/重型|heavy.?duty/.test(text)) return '重型辊筒';
    }
    return '';
  }
  function classify({ name, nameEn, description, category, categoryGroup, subcategory } = {}, allowedGroups = groups) {
    const original = String(category ?? '').trim();
    if (categoryGroup === unknown) return result(unknown);
    if (allowedGroups.includes(categoryGroup)) return result(categoryGroup, String(subcategory ?? '').trim());
    const detailOverride = String(subcategory ?? '').trim();
    const title = [name, nameEn].filter(Boolean).join(' ').split(/\s+(?:for|用于)\s+/i)[0];
    const named = find(title);
    if (groups.includes(original)) {
      const group = original === PARTS && named?.[0] === CERAMIC_PARTS ? CERAMIC_PARTS : original;
      if (!allowedGroups.includes(group)) return result(unknown);
      return result(group, detailOverride || conveyorDetail(group, title) || (named?.[0] === group ? named[1] : ''));
    }
    const old = legacy.get(original) || find(original);
    // Broad title matches such as “machine” cannot override an informative old category.
    const generic = named?.[0] === AUX && ['其他设备', '其他输送设备'].includes(named[1]);
    const spec = !named || generic ? find(description) : null;
    const specificConveyor = spec && conveyorGroups.has(spec[0]) && (old?.[0] === AUX || conveyorGroups.has(old?.[0]));
    const match = (generic ? null : named) || (specificConveyor ? spec : null) || old || named || spec;
    if (match) {
      const [group, detail] = match;
      if (!allowedGroups.includes(group)) return result(unknown);
      return result(group, detailOverride || conveyorDetail(group, title) || detail);
    }
    return result(unknown);
  }

  root.FTWProductTaxonomy = Object.freeze({ groups, unknown, normalize, isFee, classify });
})(globalThis);
