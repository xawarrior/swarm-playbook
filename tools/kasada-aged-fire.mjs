// 10:45 两发判决测试 (父 10:15/10:15:40 口径 v2)
// 判决位只在带 x-kpsdk-cd 的请求上。run-dwell.mjs 从不发 cd, 所以这里自己铸。
//
// 第一发 MODE=fresh (回答"能不能过", 无"cd 太旧"污染):
//   POST /tl (空 body) -> 拿当轮 ct + st -> 用这个新鲜 st 当 workTime 铸 cd -> 立刻一发 GET /buy
// 第二发 MODE=aged (只在第一发是 429 带体时打, 回答"老化 jar 有没有用"):
//   用 09:22 那份 jar 的 ct + st 铸 cd -> 一发 GET /buy
// 两发共用同一个 impit 实例和同一份 jar, 中途不重开会话。
//
// 用法:
//   REAL=1 KPROXY=... node aged-fire.mjs            # 跑第一发, 若结果=429带体 自动接着跑第二发
//   MODE=fresh|aged  单独指定        DRY=1 只打印计划不发请求
import fs from 'node:fs';
import crypto from 'node:crypto';
import { Impit } from 'impit';

const UA = 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/157.0.0.0 Safari/537.36';
const ORIGIN = 'https://www.realestate.com.au';
const TARGET = ORIGIN + '/buy';
const TL_URL = ORIGIN + '/149e9513-01fa-4fb0-aad4-566afd725d1b/2d206a39-8ed7-437e-a3be-862e0f06eea3/tl';
const JAR = process.env.JAR || '/tmp/kasada-mvp/loop-state.json';
const AGED = process.env.AGED_JAR || '/tmp/kasada-mvp/loop-state-fr21-warm-0923.json';
const MODE = process.env.MODE || 'fresh';
const REAL = !!process.env.REAL;
const DRY = !!process.env.DRY;
const OUT = '/tmp/kasada-mvp';
const stamp = () => new Date().toTimeString().slice(0, 5).replace(':', '');

// ---- 共用: PoW v2 (参数与 tools/kasada-chain-realestate.mjs stageC 逐字一致) ----
const SALTS = ['0f44a7cde3661c88ea0675ee045d307720919bc2a20d6b7d777aea1738f69a9', 'fbb3445895dd4642d59415abef2d919afe04796343077600555bd54e8a8d1c8d'];
const salt = process.env.KPSDK_SALT || SALTS[0];
const difficulty = 10.0, count = 2, CEILING = 10_000_000;
function mintCd(ct, st, tag) {
  const workTime = Number(st) || Date.now();
  const id = crypto.randomBytes(16).toString('hex');
  const seed = crypto.createHash('sha256').update(`tp-v2-input${ct.slice(0, 16)}, ${workTime}, ${id}, ${salt}`).digest();
  const t0 = Date.now();
  const answers = [];
  let current = seed;
  outer: for (let i = 0; i < count; i++) {
    for (let candidate = 0; candidate < CEILING; candidate++) {
      const h = crypto.createHash('sha256').update(`${candidate}, `).update(current).digest();
      let v = 0n;
      for (let k = 0; k < 13; k++) { const byte = h[k >> 1]; const nib = k % 2 === 0 ? byte >> 4 : byte & 15; v = v * 16n + BigInt(nib); }
      const score = 4503599627370496n / (v + 1n);
      if (Number(score) * count >= difficulty * 1) { answers.push(candidate); current = h; continue outer; }
    }
    console.log('[pow] ceiling hit'); break;
  }
  const duration = Date.now() - t0;
  const cd = JSON.stringify({ workTime, id, answers, duration: duration + Math.random(), d: difficulty, st: workTime, rst: workTime + 12 });
  console.log(`[pow:${tag}] ct[:16]=${ct.slice(0, 16)} workTime=${workTime} answers=${JSON.stringify(answers)} (${duration}ms) cd_len=${cd.length}`);
  return cd;
}
const tierOf = (status, len) =>
  status === 200 ? '200 过了'
  : status === 429 && len === 0 ? '429 0B 被判/没过'
  : status === 429 && len >= 600 && len <= 700 ? `429 带体 ${len}B 没到判决位(无有效 cd)`
  : `${status} 其他 ${len}B`;

// ---- 载入 jar ----
const load = (p) => { const s = JSON.parse(fs.readFileSync(p, 'utf8')); return { ct: s.ct || '', st: s.st || null, jar: new Map((s.jar || []).map(([k, v]) => [k, v && typeof v === 'object' ? v.v : v])) }; };
const cur = load(JAR);
const agedSrc = fs.existsSync(AGED) ? load(AGED) : null;
console.log(`[input] jar=${JAR} ct_len=${cur.ct.length} st=${cur.st} cookies=${[...cur.jar.keys()].join(',')}`);
if (agedSrc) console.log(`[input] aged=${AGED} ct_len=${agedSrc.ct.length} st=${agedSrc.st}`);
if (cur.jar.has('KFC')) console.log('[input] ADVISORY=KFC_PRESENT');
if (DRY) {
  console.log('[dry] MODE=' + MODE + ' 计划: ' + (MODE === 'fresh'
    ? 'POST /tl(空 body) -> 取新 ct/st -> 铸 cd(workTime=新 st) -> GET /buy'
    : '用 aged jar 的 ct/st 铸 cd -> GET /buy'));
  if (MODE === 'fresh' && cur.ct) console.log('[dry] 试铸(用当前 jar 的 ct/st):'); mintCd(cur.ct, cur.st, 'dry');
  if (MODE === 'aged' && agedSrc) mintCd(agedSrc.ct, agedSrc.st, 'dry-aged');
  process.exit(0);
}
if (!REAL) { console.error('!! 需要 REAL=1'); process.exit(6); }

const impit = new Impit({ browser: 'chrome', ignoreTlsErrors: true, ...(process.env.KPROXY ? { proxyUrl: process.env.KPROXY } : {}) });
const cookieHeader = (jar) => [...jar.entries()].map(([k, v]) => `${k}=${v}`).join('; ');
const absorb = (jar, res) => {
  let list = [];
  try { list = typeof res.headers.getSetCookie === 'function' ? res.headers.getSetCookie() : [].concat(res.headers.get('set-cookie') || []); } catch {}
  if (list && list.length) console.log('[jar] set-cookie: ' + list.map((c) => String(c).split('=')[0]).join(','));
  for (const c of [].concat(list || [])) { const m = /^([^=;]+)=([^;]*)/.exec(String(c)); if (m) jar.set(m[1].trim(), m[2]); }
};

async function fire(ct, st, tag) {
  const cd = mintCd(ct, st, tag);
  const hdrs = {
    'accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
    'accept-language': process.env.KLANG === 'au' ? 'en-AU,en;q=0.9' : 'en-US,en;q=0.9',
    'user-agent': UA, 'referer': TARGET,
    'x-kpsdk-ct': ct, 'x-kpsdk-cd': cd,
    'cookie': cookieHeader(cur.jar),
  };
  const t = stamp();
  console.log(`[fire:${tag}] GET ${TARGET} 带 ct(len=${ct.length}) + cd`);
  const res = await impit.fetch(TARGET, { method: 'GET', headers: hdrs });
  const body = await res.text();
  absorb(cur.jar, res);
  const f = `${OUT}/aged-fire-${tag}-${t}.html`;
  fs.writeFileSync(f, body);
  const tier = tierOf(res.status, body.length);
  console.log(`[verdict:${tag}] status=${res.status} body=${body.length}B -> ${tier}`);
  console.log(`[verdict:${tag}] resp ct=${(res.headers.get('x-kpsdk-ct') || 'none').slice(0, 16)} cr=${res.headers.get('x-kpsdk-cr') || 'none'} body=${f}`);
  return { status: res.status, len: body.length, tier };
}

if (MODE === 'fresh') {
  // ---- 第一发: 先 /tl 拿新鲜 ct+st ----
  console.log('[tl] POST ' + TL_URL.slice(-40) + ' (空 body, 只为拿当轮 ct/st)');
  const tl = await impit.fetch(TL_URL, {
    method: 'POST',
    headers: {
      'accept': '*/*', 'content-type': 'text/plain;charset=UTF-8', 'origin': ORIGIN,
      'referer': TARGET, 'user-agent': UA, 'cookie': cookieHeader(cur.jar),
    },
    body: '',
  });
  const tlBody = await tl.text();
  absorb(cur.jar, tl);
  const newCt = tl.headers.get('x-kpsdk-ct') || '';
  const newSt = tl.headers.get('x-kpsdk-st') || '';
  console.log(`[tl] status=${tl.status} body=${tlBody.length}B newCt_len=${newCt.length} newSt=${newSt} cr=${tl.headers.get('x-kpsdk-cr') || 'none'}`);
  if (!newCt) { console.error('!! /tl 没给 ct, 第一发无法铸 cd, 退出'); process.exit(7); }
  const r1 = await fire(newCt, newSt || Date.now(), 'fresh');
  if (r1.status === 429 && r1.len >= 600 && r1.len <= 700 && agedSrc && agedSrc.ct) {
    console.log('[chain] 第一发是 429 带体 -> 接着打第二发(老化 jar 的 ct/st, 同一 jar 不重开会话)');
    const r2 = await fire(agedSrc.ct, agedSrc.st, 'aged');
    console.log('[chain] 汇总: fresh=' + r1.tier + ' | aged=' + r2.tier);
  } else {
    console.log('[chain] 第一发不是 429 带体, 按口径不打第二发 (结果: ' + r1.tier + ')');
  }
} else {
  if (!agedSrc || !agedSrc.ct) { console.error('!! 没有 aged jar 或其中无 ct'); process.exit(5); }
  await fire(agedSrc.ct, agedSrc.st, 'aged');
}
