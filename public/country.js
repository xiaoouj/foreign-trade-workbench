// Shared customer country names and representative time zones.
(function (root) {
  // One representative zone per region, based on IANA tzdb zone.tab (public domain).
  // Keep the CRM's existing city defaults where it already had a country clock.
  const zones = {
    AD: 'Europe/Andorra', AE: 'Asia/Dubai', AF: 'Asia/Kabul',
    AG: 'America/Antigua', AI: 'America/Anguilla', AL: 'Europe/Tirane',
    AM: 'Asia/Yerevan', AO: 'Africa/Luanda', AQ: '',
    AR: 'America/Argentina/Buenos_Aires', AS: 'Pacific/Pago_Pago', AT: 'Europe/Vienna',
    AU: 'Australia/Sydney', AW: 'America/Aruba', AX: 'Europe/Mariehamn',
    AZ: 'Asia/Baku', BA: 'Europe/Sarajevo', BB: 'America/Barbados',
    BD: 'Asia/Dhaka', BE: 'Europe/Brussels', BF: 'Africa/Ouagadougou',
    BG: 'Europe/Sofia', BH: 'Asia/Bahrain', BI: 'Africa/Bujumbura',
    BJ: 'Africa/Porto-Novo', BL: 'America/St_Barthelemy', BM: 'Atlantic/Bermuda',
    BN: 'Asia/Brunei', BO: 'America/La_Paz', BQ: 'America/Kralendijk',
    BR: 'America/Sao_Paulo', BS: 'America/Nassau', BT: 'Asia/Thimphu',
    BV: '', BW: 'Africa/Gaborone', BY: 'Europe/Minsk',
    BZ: 'America/Belize', CA: 'America/Toronto', CC: 'Indian/Cocos',
    CD: 'Africa/Kinshasa', CF: 'Africa/Bangui', CG: 'Africa/Brazzaville',
    CH: 'Europe/Zurich', CI: 'Africa/Abidjan', CK: 'Pacific/Rarotonga',
    CL: 'America/Santiago', CM: 'Africa/Douala', CN: 'Asia/Shanghai',
    CO: 'America/Bogota', CR: 'America/Costa_Rica', CU: 'America/Havana',
    CV: 'Atlantic/Cape_Verde', CW: 'America/Curacao', CX: 'Indian/Christmas',
    CY: 'Asia/Nicosia', CZ: 'Europe/Prague', DE: 'Europe/Berlin',
    DJ: 'Africa/Djibouti', DK: 'Europe/Copenhagen', DM: 'America/Dominica',
    DO: 'America/Santo_Domingo', DZ: 'Africa/Algiers', EC: 'America/Guayaquil',
    EE: 'Europe/Tallinn', EG: 'Africa/Cairo', EH: 'Africa/El_Aaiun',
    ER: 'Africa/Asmara', ES: 'Europe/Madrid', ET: 'Africa/Addis_Ababa',
    FI: 'Europe/Helsinki', FJ: 'Pacific/Fiji', FK: 'Atlantic/Stanley',
    FM: 'Pacific/Chuuk', FO: 'Atlantic/Faroe', FR: 'Europe/Paris',
    GA: 'Africa/Libreville', GB: 'Europe/London', GD: 'America/Grenada',
    GE: 'Asia/Tbilisi', GF: 'America/Cayenne', GG: 'Europe/Guernsey',
    GH: 'Africa/Accra', GI: 'Europe/Gibraltar', GL: 'America/Nuuk',
    GM: 'Africa/Banjul', GN: 'Africa/Conakry', GP: 'America/Guadeloupe',
    GQ: 'Africa/Malabo', GR: 'Europe/Athens', GS: 'Atlantic/South_Georgia',
    GT: 'America/Guatemala', GU: 'Pacific/Guam', GW: 'Africa/Bissau',
    GY: 'America/Guyana', HK: 'Asia/Hong_Kong', HM: '',
    HN: 'America/Tegucigalpa', HR: 'Europe/Zagreb', HT: 'America/Port-au-Prince',
    HU: 'Europe/Budapest', ID: 'Asia/Jakarta', IE: 'Europe/Dublin',
    IL: 'Asia/Jerusalem', IM: 'Europe/Isle_of_Man', IN: 'Asia/Kolkata',
    IO: 'Indian/Chagos', IQ: 'Asia/Baghdad', IR: 'Asia/Tehran',
    IS: 'Atlantic/Reykjavik', IT: 'Europe/Rome', JE: 'Europe/Jersey',
    JM: 'America/Jamaica', JO: 'Asia/Amman', JP: 'Asia/Tokyo',
    KE: 'Africa/Nairobi', KG: 'Asia/Bishkek', KH: 'Asia/Phnom_Penh',
    KI: 'Pacific/Tarawa', KM: 'Indian/Comoro', KN: 'America/St_Kitts',
    KP: 'Asia/Pyongyang', KR: 'Asia/Seoul', KW: 'Asia/Kuwait',
    KY: 'America/Cayman', KZ: 'Asia/Almaty', LA: 'Asia/Vientiane',
    LB: 'Asia/Beirut', LC: 'America/St_Lucia', LI: 'Europe/Vaduz',
    LK: 'Asia/Colombo', LR: 'Africa/Monrovia', LS: 'Africa/Maseru',
    LT: 'Europe/Vilnius', LU: 'Europe/Luxembourg', LV: 'Europe/Riga',
    LY: 'Africa/Tripoli', MA: 'Africa/Casablanca', MC: 'Europe/Monaco',
    MD: 'Europe/Chisinau', ME: 'Europe/Podgorica', MF: 'America/Marigot',
    MG: 'Indian/Antananarivo', MH: 'Pacific/Majuro', MK: 'Europe/Skopje',
    ML: 'Africa/Bamako', MM: 'Asia/Yangon', MN: 'Asia/Ulaanbaatar',
    MO: 'Asia/Macau', MP: 'Pacific/Saipan', MQ: 'America/Martinique',
    MR: 'Africa/Nouakchott', MS: 'America/Montserrat', MT: 'Europe/Malta',
    MU: 'Indian/Mauritius', MV: 'Indian/Maldives', MW: 'Africa/Blantyre',
    MX: 'America/Mexico_City', MY: 'Asia/Kuala_Lumpur', MZ: 'Africa/Maputo',
    NA: 'Africa/Windhoek', NC: 'Pacific/Noumea', NE: 'Africa/Niamey',
    NF: 'Pacific/Norfolk', NG: 'Africa/Lagos', NI: 'America/Managua',
    NL: 'Europe/Amsterdam', NO: 'Europe/Oslo', NP: 'Asia/Kathmandu',
    NR: 'Pacific/Nauru', NU: 'Pacific/Niue', NZ: 'Pacific/Auckland',
    OM: 'Asia/Muscat', PA: 'America/Panama', PE: 'America/Lima',
    PF: 'Pacific/Tahiti', PG: 'Pacific/Port_Moresby', PH: 'Asia/Manila',
    PK: 'Asia/Karachi', PL: 'Europe/Warsaw', PM: 'America/Miquelon',
    PN: 'Pacific/Pitcairn', PR: 'America/Puerto_Rico', PS: 'Asia/Gaza',
    PT: 'Europe/Lisbon', PW: 'Pacific/Palau', PY: 'America/Asuncion',
    QA: 'Asia/Qatar', RE: 'Indian/Reunion', RO: 'Europe/Bucharest',
    RS: 'Europe/Belgrade', RU: 'Europe/Moscow', RW: 'Africa/Kigali',
    SA: 'Asia/Riyadh', SB: 'Pacific/Guadalcanal', SC: 'Indian/Mahe',
    SD: 'Africa/Khartoum', SE: 'Europe/Stockholm', SG: 'Asia/Singapore',
    SH: 'Atlantic/St_Helena', SI: 'Europe/Ljubljana', SJ: 'Arctic/Longyearbyen',
    SK: 'Europe/Bratislava', SL: 'Africa/Freetown', SM: 'Europe/San_Marino',
    SN: 'Africa/Dakar', SO: 'Africa/Mogadishu', SR: 'America/Paramaribo',
    SS: 'Africa/Juba', ST: 'Africa/Sao_Tome', SV: 'America/El_Salvador',
    SX: 'America/Lower_Princes', SY: 'Asia/Damascus', SZ: 'Africa/Mbabane',
    TC: 'America/Grand_Turk', TD: 'Africa/Ndjamena', TF: 'Indian/Kerguelen',
    TG: 'Africa/Lome', TH: 'Asia/Bangkok', TJ: 'Asia/Dushanbe',
    TK: 'Pacific/Fakaofo', TL: 'Asia/Dili', TM: 'Asia/Ashgabat',
    TN: 'Africa/Tunis', TO: 'Pacific/Tongatapu', TR: 'Europe/Istanbul',
    TT: 'America/Port_of_Spain', TV: 'Pacific/Funafuti', TW: 'Asia/Taipei',
    TZ: 'Africa/Dar_es_Salaam', UA: 'Europe/Simferopol', UG: 'Africa/Kampala',
    UM: 'Pacific/Wake', US: 'America/New_York', UY: 'America/Montevideo',
    UZ: 'Asia/Tashkent', VA: 'Europe/Vatican', VC: 'America/St_Vincent',
    VE: 'America/Caracas', VG: 'America/Tortola', VI: 'America/St_Thomas',
    VN: 'Asia/Ho_Chi_Minh', VU: 'Pacific/Efate', WF: 'Pacific/Wallis',
    WS: 'Pacific/Apia', YE: 'Asia/Aden', YT: 'Indian/Mayotte',
    ZA: 'Africa/Johannesburg', ZM: 'Africa/Lusaka', ZW: 'Africa/Harare'
  };
  const multiZone = new Set('AQ AR AU BR CA CD CL CN CY DE EC ES FM GL ID KI KZ MH MN MX MY NZ PF PG PS PT RU UA UM US UZ'.split(' '));
  const labelOverrides = {AE:'阿联酋', HK:'中国香港', MO:'中国澳门', TW:'中国台湾'};
  const aliases = {
    AE:['UAE','ARE','迪拜','Dubai'],
    AU:['AUS','澳洲'], BR:['BRA'], CA:['CAN'], CN:['CHN','中华人民共和国','PRC','People’s Republic of China'],
    CZ:['Czech Republic','捷克共和国'], CD:['DR Congo','DRC','Democratic Republic of the Congo','刚果金'],
    CG:['Republic of the Congo','刚果布'], CI:['Ivory Coast','Cote d’Ivoire'],
    GB:['UK','GBR','Great Britain','Britain','England','Scotland','Wales','Northern Ireland','United Kingdom of Great Britain and Northern Ireland'],
    HK:['Hong Kong','香港','香港特别行政区'], ID:['IDN','印尼'], IN:['IND'],
    KR:['KOR','Korea','Republic of Korea','Korea, Republic of','韩国共和国','大韩民国','南韩'],
    KP:['North Korea','DPRK','Democratic People’s Republic of Korea','朝鲜民主主义人民共和国'],
    LA:['Lao PDR','Lao People’s Democratic Republic','老挝人民民主共和国'],
    MM:['Myanmar','Burma'], MN:['MNG','蒙古国'], MO:['Macau','Macao','澳门','澳门特别行政区'],
    NL:['Holland','The Netherlands'], PH:['PHL'], PL:['POL'], RU:['RUS','Russian Federation','俄国'],
    SA:['SAU','Saudi','沙特'], TH:['THA'], TR:['Turkey','Turkiye','TUR'], TW:['Taiwan','台湾'],
    US:['USA','America','United States of America','美利坚合众国'], VN:['VNM','Viet Nam'],
    SZ:['Swaziland','斯威士兰'], TL:['East Timor'], ZW:['ZWE'], DZ:['DZA'], BD:['BGD'],
  };
  const input = value => typeof value === 'string' ? value.trim() : '';
  const key = value => input(value).normalize('NFKD').replace(/\p{M}/gu,'').toLowerCase().replace(/[^\p{L}\p{N}]/gu,'');
  const formats = ['zh-CN','zh-Hant','en'].map(locale =>
    new Intl.DisplayNames(locale, {type:'region', fallback:'none'}));
  const regions = new Map();
  const byName = new Map();
  for (const [code,zone] of Object.entries(zones)) {
    const names = formats.map(format => format.of(code)).filter(Boolean);
    const label = labelOverrides[code] || names[0];
    if (!label) continue;
    const terms = [label,...names,code,...(aliases[code] || [])];
    const region = Object.freeze({code,label,zone,multiZone:multiZone.has(code),search:[...new Set(terms.map(key))].join(' ')});
    regions.set(code,region);
    for (const name of terms) byName.set(key(name),region);
  }

  function resolve(value) {
    const text = input(value).normalize('NFKC');
    const exact = byName.get(key(text));
    if (exact) return exact;
    // Older records may include a city or province after the country.
    const head = text.split(/[·,，(]/,1)[0].split(/(?<=\p{Script=Han})\s+/u,1)[0].trim();
    const region = byName.get(key(head));
    return region && key(head)!==region.code.toLowerCase() ? region : null;
  }

  const label = value => resolve(value)?.label || input(value);
  const matches = (value, query) => {
    const term = key(query);
    return !!term && (resolve(value)?.search || key(value)).includes(term);
  };
  const options = Object.freeze([...new Set([...regions.values()].map(region => region.label))]);

  root.FTWCountry = Object.freeze({resolve,label,key,matches,options});
})(globalThis);
