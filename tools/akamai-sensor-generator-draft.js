// 来源:灵光 A5#16,2026-12-09。sensor_data 生成器雏形:AL 68 字母表+SHIFT 表全代码化,110 字段采集逻辑齐,自带 5 项回归自测;encodeWire 留 throw 待 wire 层破解。原注释保留于下。
// sensor_data 生成器雏形 —— A5 (#16)
// 依据：真实浏览器断点转储（.tmp/akamai_page/signals_dump1.txt / signals_decoded.txt）
// 明文结构（已验证）：{ ver: string, signals: { QoNNN: string }, perf: number }
// 值混淆（已验证）：68 字符自定义字母表 + 每字段凯撒移位 s，encode(c)=AL[(idx(c)-s)%68]
// 编码层（未验证）：wire 格式 {"body":"<密文>"}，非 9xz v2/v3，密码层未破解

'use strict';

// ---- 字母表（由已知明文对反推，68 字符，wrap 已验证）----
const AL = "{'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ1234567890([.:";
const N = AL.length; // 68
const IDX = {};
for (let i = 0; i < N; i++) IDX[AL[i]] = i;

// encode: 明文 -> 密文（decode 反向）
function encodeValue(plain, s) {
  let out = '';
  for (const ch of plain) {
    out += ch in IDX ? AL[(IDX[ch] - s % N + N) % N] : ch; // 表外字符保留
  }
  return out;
}
function decodeValue(cipher, s) {
  let out = '';
  for (const ch of cipher) {
    out += ch in IDX ? AL[(IDX[ch] + s) % N] : ch;
  }
  return out;
}

// ---- 每字段移位表（实测；派生规则待 VM 反汇编收口）----
// s=0: 原样上报；s=1/s=2 见 signals_decoded.txt
const SHIFT = {
  Qo002: 2, Qo088: 2, Qo241: 1, Qo245: 1, Qo252: 2, Qo268: 1, Qo314: 1,
  Qo355: 1, Qo468: 2, Qo473: 1, Qo528: 2, Qo529: 1, Qo531: 2, Qo555: 1,
  Qo559: 2, Qo576: 1, Qo578: 2, Qo696: 2, Qo761: 1, Qo801: 1, Qo820: 2,
  Qo837: 2, Qo864: 2, Qo895: 2, Qo902: 1,
};

// ---- 环境采集（雏形：Node 侧硬编码真实浏览器值，后续接指纹源）----
function collectSignals(env) {
  const now = Date.now();
  const d = new Date(now + 8 * 3600e3);
  const dateStr = d.toUTCString().replace('GMT', 'GMT+0800 (China Standard Time)');
  const brands = JSON.stringify([
    { brand: 'Chromium', version: env.chromeVersion },
    { brand: 'Not;A=Brand', version: '99.0.0.0' },
  ]);
  const brandsShort = JSON.stringify([
    { brand: 'Chromium', version: env.chromeVersion.split('.')[0] },
    { brand: 'Not;A=Brand', version: '99' },
  ]);
  return {
    // 已解码字段（含义见字段清单页）
    Qo002: env.platform,            // Linux x86_64
    Qo088: env.uaNoMozilla,         // UA 去 Mozilla/ 前缀
    Qo161: String(now),             // ms 时间戳
    Qo241: dateStr,                 // toUTCString 变体
    Qo245: env.timezone,            // Asia/Shanghai
    Qo252: brands,                  // userAgentData.brands 完整
    Qo268: env.language,            // en-US
    Qo295: 'landscape-primary',     // screen.orientation
    Qo314: brands,                  // brands（getHighEntropyValue?）
    Qo355: env.platform.split(' ')[0], // Linux
    Qo473: JSON.stringify([env.effectiveType, 0, 'null']), // connection
    Qo528: env.chromeVersion,       // 139.0.7258.5
    Qo529: 'false',
    Qo531: env.userAgent,           // 完整 UA
    Qo555: env.chromeVersion,
    Qo559: env.platform.split(' ')[0],
    Qo576: brandsShort,
    Qo578: env.arch,                // x86
    Qo696: dateStr,
    Qo768: env.href,                // location.href
    Qo801: env.userAgent,
    Qo813: 'chromium',
    Qo820: brandsShort,
    Qo837: env.language,
    Qo864: JSON.stringify([env.language]),
    Qo890: 's1:-90|s2:discrete|s3:0,1,1,0|s4:explicit|s5:2048,1024',
    Qo895: 'false',
    Qo902: env.platform,
    // 令牌/数值字段（原样上报，采集逻辑待 VM 反汇编核对）
    Qo001: env.token1, Qo012: '1', Qo015: 'true', Qo020: 'QD2', Qo041: 'WZ5#4HC#WZ5#WZ5#9SO#S6A',
    Qo057: '6IS#L4J#A3W', Qo064: 'c:0', Qo077: '0', Qo085: 'Z', Qo097: '2',
    Qo129: env.timing, Qo130: '24', Qo154: ',0', Qo160: env.token2, Qo165: '',
    Qo207: 'T7E&Q0Q&S6A', Qo212: env.token3, Qo225: 'BN5#0TJ', Qo230: env.proof,
    Qo258: '594350', Qo260: 'A3W', Qo288: 'L4J', Qo316: 'WZ5', Qo323: 'A3W',
    Qo337: '4HC#4HC', Qo354: '0#0', Qo384: '7LA', Qo409: '0TJ#9SO#4HC#BN5',
    Qo413: env.sha256, Qo456: '134', Qo458: 'rgb(0, 0, 0)|rgb(16, 16, 16)',
    Qo495: '0;0', Qo498: '9SO', Qo508: '3', Qo514: env.uuid1, Qo520: '9SO',
    Qo533: 'L4J', Qo538: '000000', Qo560: '35', Qo562: '1', Qo608: '14.43',
    Qo624: '1', Qo655: '0', Qo675: '0TJ', Qo676: 'A3W', Qo686: 'A3W', Qo690: 'A3W',
    Qo711: '4HC#4HC#4HC#4HC#4HC', Qo714: 'T7E#BN5#T7E#BN5#BN5#T7E', Qo716: '0',
    Qo729: null, Qo733: 'none#none', Qo734: 'K0E', Qo750: 'L4J', Qo780: '0',
    Qo781: null, Qo798: '000', Qo805: '0', Qo806: env.uuid2, Qo827: '0',
    Qo829: '0,0,0', Qo830: '49', Qo838: '7LA', Qo841: '800', Qo849: 'T7E',
    Qo853: 'BN5', Qo861: '24', Qo863: '80', Qo892: 'V2Y', Qo899: 'n',
  };
}

// ---- 组装明文对象 ----
function buildPlaintext(env) {
  const signals = {};
  const raw = collectSignals(env);
  for (const [k, v] of Object.entries(raw)) {
    signals[k] = v === null ? null : (SHIFT[k] ? encodeValue(String(v), SHIFT[k]) : String(v));
  }
  return {
    ver: env.ver,        // base64 样 token，来源待查（Qo160/Qo212 相关？）
    signals,
    perf: env.perf,      // 性能计时，实测 577
  };
}

// ---- 编码层（未验证）----
// wire 格式: {"body":"<密文>"}，密文 95 种可打印字符，含 " ' \，非 9xz 92 字符表
// TODO: 在真实浏览器断点 (anon)@394717 附近 hook 编码函数，还原密码层
function encodeWire(plaintextObj) {
  throw new Error('编码层未破解：待 hook (anon)@394717 前的编码调用点');
}

// ---- 自测 ----
if (require.main === module) {
  const env = {
    platform: 'Linux x86_64', arch: 'x86', language: 'en-US',
    timezone: 'Asia/Shanghai', href: 'http://127.0.0.1:8899/',
    userAgent: 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) HeadlessChrome/139.0.0.0 Safari/537.36',
    uaNoMozilla: '5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) HeadlessChrome/139.0.0.0 Safari/537.36',
    chromeVersion: '139.0.7258.5', effectiveType: '4g',
    ver: 'F82e9XccwaeT3eVkX2OCkQ==', perf: 577,
    token1: 'e215b759', token2: '5c39dedf', token3: 'b361d739',
    timing: '2138308608,17749997,13126529,0',
    sha256: '3111a306d942d8ef641e7ee71473c5505b13b3b03bb6308cb401c6f10654af0e',
    uuid1: 'a25763d1-44', uuid2: '3b49dad3-671',
    proof: 'cshF5cTrsy7bxmA3L6g2g1f3wFNVXQBMvi6biBkdI0A/G6RvN5HZ549DlYglQiycqAWw/1c4CXBrQRPKw6n54BVuj5D+ewSIdSf8PTXZgbI=',
  };
  const pt = buildPlaintext(env);
  // 回归：解码应还原明文
  const checks = [
    ['Qo002', decodeValue(pt.signals.Qo002, 2), 'Linux x86_64'],
    ['Qo531', decodeValue(pt.signals.Qo531, 2), env.userAgent],
    ['Qo245', decodeValue(pt.signals.Qo245, 1), 'Asia/Shanghai'],
    ['Qo578', decodeValue(pt.signals.Qo578, 2), 'x86'],
    ['Qo895', decodeValue(pt.signals.Qo895, 2), 'false'],
  ];
  let pass = 0;
  for (const [k, got, want] of checks) {
    const ok = got === want;
    if (ok) pass++;
    console.log(`${ok ? 'OK ' : 'FAIL'} ${k}: ${got}`);
  }
  console.log(`回归 ${pass}/${checks.length}`);
  console.log('明文对象样例:', JSON.stringify(pt).slice(0, 300), '...');
  console.log('wire 编码层: 未验证（encodeWire 待补）');
}
