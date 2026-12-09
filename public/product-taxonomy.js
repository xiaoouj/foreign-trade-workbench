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
    [CERAMIC_PARTS, '磨盘及磨具', /磨盘|aluminum balls?|高铝球|氧化铝球|glaze (?:nozzle|filter)|grinding (?:wheel|disc)|polishing (?:wheel|disc)/],
    [KILN, '辊道窑', /辊道窑|roller (?:hearth )?kiln/],
    [KILN, '隧道窑', /隧道窑|tunnel kiln/],
    [KILN, '梭式窑', /梭式窑|shuttle kiln/],
    [KILN, '电窑及实验炉', /电窑|实验炉|electric kiln|laboratory (?:oven|furnace)/],
    [KILN, '工业炉', /钎焊炉|烧结炉|熔炼炉|热处理炉|\bfurnace\b/],
    [KILN, '其他窑炉', /窑炉|\bkiln\b/],
    [MODULAR, '塑料模块网带', /(?:塑料网带|塑钢网带|模块(?:化)?(?:塑料)?(?:网带|输送带)|塑料模块(?:化)?带).{0,8}输送|(?:plastic (?:mesh|modular) belt|modular (?:plastic )?(?:mesh )?belt|modular) conveyor/],
    [SLAT, '链板输送', /链板.{0,5}输送|板链.{0,5}输送|slat (?:chain )?conveyor|chain (?:plate|slat) conveyor|apron conveyor/],
    [ROLLER, '辊筒输送', /(?:辊筒|滚筒|辊道)(?:式)?.{0,5}输送|(?:输送|输送机).{0,4}(?:滚筒|辊筒)型|旋转滚?筒台|roller (?:table|conveyor|bed conveyor)|gravity roller (?:line|table)/],
    [CHAIN, '链条输送', /链条.{0,5}输送|链式.{0,4}输送|chain conveyor|drag chain (?:conveyor|transfer)/],
    [BELT, '皮带输送', /皮带.{0,5}(?:输送|线|机)|裙带爬坡机|belt.*conveyor|belt transfer/],
    [ROBOT, '码垛及拆垛', /码垛|拆垛|palletiz|palletis|depalletiz/],
    [ROBOT, '机械手及机器人', /机械手|机器人|(?:^|\b)robot(?:ic|s)?\b|manipulator/],
    [RACK, '货架及仓储', /货架|货柜|堆垛架|storage rack|pallet rack|shelving/],
    [RACK, '工装车及搬运车', /工装车|货架车|托盘车|储运架|pallet truck|\btrolley\b/],
    [CERAMIC_PARTS, '喷墨及施釉配件', /sg1024|starfire|打印头|喷墨头|print ?head|printer hub|喷釉喷嘴|喷墨机过滤器/],
    [PARTS, '校正铝板', /校正铝板|calibration alumin(?:um|ium) plate/],
    [PARTS, '筛网与筛框', /筛网|筛框|网架|clamp ring|bundle rings?|screen frame|(?:upper|bottom) frame/],
    [PARTS, '料斗与料盒', /尼龙斗|尼龙盒|nylon buckets?|^料斗\b|料斗\s*model/],
    [PARTS, '喷嘴与喷片', /喷嘴|喷片|旋流器|\bnozzles?\b|фильер|\b110°|\b1100[2347]-tc\b|\b19h\d{1,2}\s*\(|end plate\s*19\*3|пластина\s*\/\s*end plate/],
    [PARTS, '气动与真空元件', /真空发生器|vacuum generator|\bovem[- ]?\d|气缸|air cylinder|(?:海绵)?吸盘(?!式)|suction (?:pad|cup)|空压机|air compressor|housing valve|阀体/],
    [PARTS, '过滤器与滤芯', /滤芯|过滤器|\bfilters?\b|\bfliters?\b|filter plate/],
    [PARTS, '管路与快接头', /软管|快接头|快速.*接头|\btygon\b|\bhose\b|\bfittings?\b|\bcouplings?\b|\bcpc\b.*\bhsr|落水管/],
    [PARTS, '毛刷与刮刀', /圆盘刷|毛刷|刷轮|\bbrush(?:es)?\b|щетк|\bsqueegee\b|刮刀|刮料/],
    [PARTS, '泵与流体阀门', /泥浆泵|隔膜泵|柱塞泵|\bchemical pump\b|\bpump\s+ajp|\bflojet\b|\bpump\b/],
    [PARTS, '换热器与风机风管', /换热器|heat exchanger|吹灰器|热风管道/],
    [PARTS, '密封、胶粘与耐磨耗材', /密封|垫片|\bgaskets?\b|\bseals?\b|\btapes?\b(?!\s*cutter)|硅胶(?!皮带)|silicone(?!.*belt)|silica gel|硅油|底胶|uhmw-?pe|橡胶衬|内衬|(?<!anti-)adhesive/],
    [PARTS, '五金紧固与机加工件', /螺丝|螺栓|螺母|\bscrews?\b|\bbolts?\b|连接扣|\bbuckles?\b|柜锁|cabinet locks?|铁环|封刀|sealing cutter|割带机|tape cutter|导轨支架|支架座|支脚|烫金板|steel clip|copper washer|spring pocket/],
    [PARTS, '皮带轮、链轮与齿轮', /(?<!单|双)链轮(?!.*(?:滚筒|辊筒))|皮带轮|齿轮(?!.*减速)|齿条|\bpulleys?\b|\bsprockets?\b|\bgears?\b|\b1[bc](?:170|230|250)\b/],
    [PARTS, '轴承、轴承座与滑块', /轴承|滑块|monoblock|\bbearings?\b|\bs15vn\b|rubber wheel\+bearing/],
    [PARTS, '电机与减速机', /(?<!发)电机|减速机|减速器|变速箱|波箱|\bmotors?\b|\breducers?\b|\bnmrv\b|\bcmrv\b|\bspn\d/],
    [PARTS, '变频器、PLC与电控柜', /变频|电控|电器控制|控制柜|控制器|触摸屏|积量器|\bplc\b|vfd\d*|inverter|controller|touch screen|integrator|cx2030/],
    [PARTS, '传感器、热电偶与开关仪表', /传感|热电偶|电眼|光电开关|警示灯|按钮开关|电柜.*风扇|cabinet fan|\bsensors?\b|thermocouple|camlogic/],
    [PARTS, '加热元件、电阻与线缆', /加热管|发热管|加热片|hitting piece|heating (?:tube|piece)|制动电阻|brake resistor|电缆|滑线|\bcables?\b|\btrvv\b|\brvv\b/],
    [PARTS, '三角带与同步带', /同步带|三角带|timing belt|\bv[- ]?belt\b|megadyne|circular rubber c(?:r)? belt|\b(?:xp[zabc][ -]?\d{3,4}|sp[abc][ -]?\d{3,4}[a-z]*|\d{3,4}[hl]\d{2,3}|zx\s?\d{1,2}(?:\.\d)?|[abc][ -]?\d{2,4}|cr[- ]?\d{2,4}|7m\d{3,4}|\d*rpp\d*|13-p3t)\b|[bc]\s*型皮带/],
    [PARTS, '链条、链板与网带', /(?:双排|单排|\d+分|\d+寸|输送|倍速)?链条(?!.*(?:输送|线|机|移栽|移载|提升))|塑料(?:模块)?网带|转弯型塑料网带|链板(?!.*(?:输送|线|机))|double speed chain|\b(?:conveyor chains?|chain links?|slats?)\b|(?:plastic )?mesh belts?|\bchain\b(?!.*(?:conveyor|hoist|elevator))/],
    [PARTS, '输送皮带与导条', /导条|pu\s*(?:food\s*grade|食品级)|pvc.*(?:皮带|belt)|rubber belt|橡胶带|草地纹|防滑皮带|防粘.*(?:带|belt)|anti-adhesive belt|圆带|\bguide\b|groove profile belt|输送带(?!.*(?:机|线|下料口|电器))|皮带(?!轮|秤|整体升降|提升|改宽|机|线架|刮料)|\bbelts?\b/],
    [PARTS, '福来轮、气囊与输送附件', /福来轮|foley wheel|滚珠过渡板|牛眼|气囊|\bair bags?\b|辊筒支架|滚筒支架|挡板|挡砖板|挡块|\bstopper\b/],
    [PARTS, '输送滚筒与包胶辊', /(?:滚筒|辊筒|托辊)(?!.*(?:输送|线|机|台|升降|移栽|移载|转弯))|包胶辊|辊筒包胶|锥形?辊轮|\bconveyor rollers?\b|\bidler\b|\broller with(?:out)? keyway\b|\broller\s*&\s*roller pipe\b|\bd\.?\s*roller\s*-|\brollers?\b(?!.*(?:conveyor|table|line|kiln|ceramic|hoist|elevator|lifter))/],
    [PARTS, '架体、型材与金属板材', /支撑腿|support legs?|不锈钢(?:方管|圆管|板|板材)|stainless steel (?:square|round|sheet)|metal plate|side fences?|型材|槽钢|角钢|圆钢|龙门架|格栅|导料挡边|过渡斜坡板|下料口/],
    [AUX, '施釉与喷墨设备', /施釉|淋釉|喷釉|喷墨|glaz|inkjet printer/],
    [AUX, '压机、成型机及模具', /压机|压块|成型机|模具|\bpress\b|\bmou?lds?\b/],
    [AUX, '抛光、磨边及加工设备', /抛光机|磨边|磨轮|polisher|polishing machine|grinding machine|edging machine|disk\s*d?\.?\s*160|d\.160x2/],
    [AUX, '包装及封装设备', /包装机|打包机|封口机|封箱机|装箱机|塑封|packing machine|packaging machine|wrapping machine/],
    [AUX, '储坯及上下料设备', /储坯|上下料|stacker|\b(?:un)?loader\b/],
    [AUX, '除尘、风机及干燥设备', /除尘|风机|干燥|spray dryer|dust collector|\bblower\b|\bdryer\b/],
    [AUX, '除铁、磁选及筛分设备', /除铁|磁选|振动筛|magnetic separator|vibrating screen/],
    [AUX, '球磨与搅拌设备', /球磨|搅拌|ball mill|\bmixer\b/],
    [AUX, '整体生产线', /生产线|整线|流水线|production line|cleaning line/],
    [AUX, '发电及动力设备', /发电机|diesel generator/],
    [AUX, '其他输送设备', /链板输送|输送机|输送线|提升机|螺旋输送|\bconveyors?\b|\belevator\b|\blifter\b|\bhoist\b/],
    [AUX, '其他设备', /非标定制|pvd|coating machine|采摘机|称重.*机|checkweigher|检测机|\b(?:machine|machinery|equipment)\b|设备/]
  ];
  const legacy = new Map(Object.entries({
    '输送机-滚筒': [ROLLER, '辊筒输送'],
    '输送机-链条': [CHAIN, '链条输送'],
    '输送机-皮带': [BELT, '皮带输送'],
    '输送机-转弯/爬坡/伸缩': [AUX, '转弯、爬坡及伸缩输送'],
    '输送机-网带/螺旋/提升': [AUX, '网带、螺旋及提升设备'],
    '输送机-其他': [AUX, '其他输送设备'],
    '输送线-架体/结构件/型材': [PARTS, '架体、型材与金属板材'],
    '机械手/机器人/码垛机': [ROBOT, '机械手及机器人'],
    '仓储/货架/工装车': [RACK, '货架及仓储'],
    '配件-辊棒/胶套/磨盘': [CERAMIC_PARTS, '辊棒、胶套及磨盘'],
    '配件-轴承/齿轮/电机': [PARTS, '电机与减速机'],
    '配件-皮带/同步带/导条': [PARTS, '三角带与同步带'],
    '配件-喷嘴/毛刷/吸盘/五金': [PARTS, '五金紧固与机加工件'],
    '电气/控制/变频器': [PARTS, '变频器、PLC与电控柜'],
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
