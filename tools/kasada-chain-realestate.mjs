// Kasada 纯协议链路 MVP — realestate.com.au 全程单会话版
// 改编自 B00H0O/kasada-vm run-decomp.mjs（happy-dom 沙箱 + impit TLS 指纹）。
// 全流程都走 impit 同一会话：probe(429) -> ips.js -> 沙箱执行 -> /mfc,/tl 转发 -> 受保护请求。
// 用法: REAL=1 node run-realestate.mjs [--garbage-cd]
import fs from 'node:fs';
import vm from 'node:vm';
import { Window } from 'happy-dom';
import { Impit } from 'impit';
import crypto from 'node:crypto';

const REAL = !!process.env.REAL;
const GARBAGE_CD = process.argv.includes('--garbage-cd');
const NO_CD = process.argv.includes('--no-cd');
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/148.0.0.0 Safari/537.36';
const ORIGIN = 'https://www.realestate.com.au';
const TARGET = ORIGIN + '/buy';
const OUTDIR = '/tmp/kasada-mvp';

process.on('uncaughtException', (e) => { errors.push('uncaught: ' + e.message); });
process.on('unhandledRejection', (e) => { errors.push('unhandledRejection: ' + (e && e.message ? e.message : String(e)).slice(0, 200)); if (process.env.DEBUG_REJ) console.log('[rej]', e && e.stack ? e.stack.slice(0, 800) : e); });
const impit = new Impit({ browser: 'chrome', ignoreTlsErrors: true });
const jar = new Map();
const updateJar = (sc) => { for (const c of [].concat(sc || [])) { const m = /^([^=;]+)=([^;]*)/.exec(c); if (m) jar.set(m[1].trim(), m[2]); } };
const cookieHeader = () => [...jar.entries()].map(([k, v]) => `${k}=${v}`).join('; ');
const realReq = [];
async function forwardReal(method, absUrl, headers, body) {
  const h = { ...headers };
  h['user-agent'] = UA;
  if (jar.size) h['cookie'] = cookieHeader();
  let payload = body;
  if (body && typeof body !== 'string') { try { payload = Buffer.from(body.buffer || body); } catch { payload = Buffer.from(String(body), 'latin1'); } }
  else if (typeof body === 'string') payload = Buffer.from(body, 'latin1');
  const res = await impit.fetch(absUrl, { method, headers: h, body: method === 'GET' ? undefined : payload });
  const respHeaders = {}; try { res.headers.forEach((v, k) => { respHeaders[k.toLowerCase()] = v; }); } catch {}
  updateJar(respHeaders['set-cookie']);
  const text = await res.text();
  realReq.push({ method, url: absUrl, status: res.status, ct: respHeaders['x-kpsdk-ct'] || null, st: respHeaders['x-kpsdk-st'] || null, len: text.length, bodyHead: text.slice(0, 80) });
  console.log(`[REAL] ${method} ${absUrl.slice(-46)} -> ${res.status} (${text.length}B)${respHeaders['x-kpsdk-ct'] ? ' ct!' : ''}`);
  return { status: res.status, headers: respHeaders, text };
}

// ---------- 阶段 A: probe + 抓 ips.js（REAL 模式从站里现取，保证会话绑定一致） ----------
let ipsSrc, pageUrl;
if (REAL) {
  const probe = await forwardReal('GET', TARGET, { 'user-agent': UA, 'accept': 'text/html,application/xhtml+xml' });
  const m = /src="(\/[^"]*\/ips\.js[^"]*)"/.exec(probe.text.replace(/&amp;/g, '&'));
  if (!m) { console.error('!! probe 未回 ips.js 链接, status', probe.status); process.exit(2); }
  const ipsUrl = ORIGIN + m[1];
  pageUrl = ipsUrl;
  const ipsResp = await forwardReal('GET', ipsUrl, { 'user-agent': UA, 'referer': TARGET });
  ipsSrc = ipsResp.text;
  fs.writeFileSync(OUTDIR + '/ips-live.js', ipsSrc);
  console.log('[boot] ips.js fetched live:', ipsSrc.length, 'bytes');
  const basePath = ipsUrl.split('/ips.js')[0];
  const mfc = await forwardReal('GET', basePath + '/mfc', { 'user-agent': UA, 'referer': TARGET });
  globalThis.__mfcH = mfc.headers['x-kpsdk-h'] || null;
  globalThis.__mfcC = mfc.headers['x-kpsdk-c'] || null;
  console.log('[boot] /mfc ->', mfc.status, '| h:', globalThis.__mfcH, '| c:', globalThis.__mfcC ? 'present' : '(none)');
} else {
  ipsSrc = fs.readFileSync(OUTDIR + '/ips.js', 'utf8');
  pageUrl = 'https://www.realestate.com.au/149e9513-01fa-4fb0-aad4-566afd725d1b/2d206a39-8ed7-437e-a3be-862e0f06eea3/ips.js?KP_UIDz=offline&x-kpsdk-im=offline';
}

// ---------- 阶段 B: 沙箱 ----------
const net = [], errors = [];
const nowMs = Date.now();
const hd = new Window({ url: TARGET, settings: { disableJavaScriptEvaluation: true } });
try {
  Object.defineProperty(hd.navigator, 'userAgent', { value: UA, configurable: true });
  Object.defineProperty(hd.navigator, 'platform', { value: 'Win32', configurable: true });
  Object.defineProperty(hd.navigator, 'hardwareConcurrency', { value: 8, configurable: true });
  Object.defineProperty(hd.navigator, 'languages', { value: ['en-US', 'en'], configurable: true });
  Object.defineProperty(hd.navigator, 'deviceMemory', { value: 8, configurable: true });
} catch {}
const glStub = new Proxy({}, { get: (t, p) => {
  if (p === 'getParameter') return (x) => ({ 37445: 'Google Inc. (NVIDIA)', 37446: 'ANGLE (NVIDIA GeForce RTX 3060)', 7936: 'WebKit', 7937: 'WebKit WebGL', 7938: 'WebGL 1.0' }[x] ?? 0);
  if (p === 'getExtension') return () => ({ UNMASKED_VENDOR_WEBGL: 37445, UNMASKED_RENDERER_WEBGL: 37446 });
  if (p === 'getSupportedExtensions') return () => ['WEBGL_debug_renderer_info', 'OES_texture_float'];
  if (p === 'getShaderPrecisionFormat') return () => ({ rangeMin: 127, rangeMax: 127, precision: 23 });
  return typeof p === 'string' ? () => 0 : 0;
}});
let canvasEl;
const ctx2d = new Proxy({}, { get: (t, p) => (typeof p === 'string' && /fillText|fillRect|arc|beginPath|stroke|fill|moveTo|lineTo|rect|save|restore|translate|rotate|scale|setTransform|clearRect|putImageData|drawImage|getImageData|measureText|createLinearGradient|addColorStop|closePath|bezierCurveTo|quadraticCurveTo|isPointInPath/.test(p)) ? () => ({ width: 0, data: new Uint8Array(0), addColorStop() {} }) : (p === 'canvas' ? canvasEl : 0) });
function makeCanvas() {
  return { width: 300, height: 150, getContext: (k) => (/webgl/i.test(k) ? glStub : ctx2d), toDataURL: () => 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAASwAAAABCAYAAAB' + 'A'.repeat(40), getBoundingClientRect: () => ({ x: 0, y: 0, width: 300, height: 150 }), style: {} };
}
canvasEl = makeCanvas();

function recordNet(via, method, url, headers, body) {
  if (/\/tl(\?|$)/.test(String(url)) && body) { try { fs.writeFileSync(OUTDIR + '/tl-payload.bin', Buffer.from(typeof body === 'string' ? body : (body.buffer || body), typeof body === 'string' ? 'latin1' : undefined)); } catch (e) { errors.push('save tl: ' + e.message); } }
  const entry = { t: Date.now() - nowMs, via, method, url: String(url), headers, bodyLen: body == null ? null : (typeof body === 'string' ? body.length : body.byteLength ?? null) };
  if (/cdndex/.test(String(url)) && body) { try { fs.writeFileSync(OUTDIR + '/error-report-' + net.length + '.txt', typeof body === 'string' ? body : Buffer.from(body.buffer || body).toString('latin1')); } catch {} }
  net.push(entry);
  console.log(`[net] >>> ${via} ${method} ${String(url).slice(0, 90)} bodyLen=${entry.bodyLen}`);
}
const TL_FAKE = { 'x-kpsdk-ct': 'SANDBOXCT' + 'x'.repeat(160), 'x-kpsdk-st': String(nowMs), 'x-kpsdk-r': '1-AA', 'content-type': 'application/json' };
function respHeadersFor(url) {
  const u = String(url);
  if (/\/mfc/.test(u)) return { ...TL_FAKE, 'x-kpsdk-h': '01AAAA', 'x-kpsdk-fc': 'eyJmZWF0dXJlRmxhZ3MiOnt9fQ==' };
  return TL_FAKE;
}
const TRACE_BODY = 'fl=abc123\nh=cloudflare.com\nip=203.0.113.10\nts=' + (nowMs/1000) + '\nvisit_scheme=https\nuag=' + UA + '\ncolo=SYD\nsliver=none\nhttp=http/2\nloc=AU\ntls=TLSv1.3\nsni=plaintext\nwarp=off\ngateway=off\nrbi=off\nkex=X25519\n';
const isSensorUrl = (u) => /^https?:|^\/149e9513|\/149e9513/.test(String(u)) && !/cdndex/.test(String(u));
const absUrl = (u) => (String(u).startsWith('http') ? String(u) : ORIGIN + String(u));

const recordFetch = (input, init = {}) => {
  const url = typeof input === 'string' ? input : input?.url || String(input);
  const method = (init.method || 'GET').toUpperCase();
  recordNet('fetch', method, url, init.headers, init.body);
  if (REAL && isSensorUrl(url)) {
    return forwardReal(method, absUrl(url), init.headers || {}, init.body)
      .then((r) => new hd.Response(r.text, { status: r.status, headers: r.headers }))
      .catch((e) => { errors.push('fwd fetch: ' + e.message); return new hd.Response('', { status: 0 }); });
  }
  if (/cdn-cgi\/trace/.test(String(url))) return Promise.resolve(new hd.Response(TRACE_BODY, { status: 200, headers: { 'content-type': 'text/plain' } }));
  if (String(url) === 'ftp:' || String(url).startsWith('ftp:')) return Promise.resolve(new hd.Response('', { status: 200 }));
  return Promise.resolve(new hd.Response('{"reload":false}', { status: 200, headers: respHeadersFor(url) }));
};
class FakeXHR {
  constructor() { this._h = {}; this.readyState = 0; this.status = 0; this.responseText = '{"reload":false}'; this.response = this.responseText; }
  open(m, u) { this._m = m; this._u = u; this.readyState = 1; }
  setRequestHeader(k, v) { this._h[k] = v; }
  getResponseHeader(name) { const rh = this._realH || respHeadersFor(this._u || ''); return rh[String(name).toLowerCase()] ?? null; }
  getAllResponseHeaders() { const rh = this._realH || respHeadersFor(this._u || ''); return Object.entries(rh).map(([k, v]) => `${k}: ${v}`).join('\r\n'); }
  _finish() { this.readyState = 4; for (const cb of ['onreadystatechange', 'onload', 'onloadend']) { try { this[cb] && this[cb](); } catch (e) { errors.push(`xhr.${cb}: ${e.message}`); } } }
  send(body) {
    recordNet('xhr', this._m, this._u, this._h, body);
    if (REAL && isSensorUrl(this._u)) {
      forwardReal(this._m, absUrl(this._u), this._h, body).then((r) => {
        this.status = r.status; this._realH = r.headers; this.responseText = r.text; this.response = r.text;
        // 捕获 /tl 回的新 ct/st
        if (/\/tl(\?|$)/.test(String(this._u)) && r.headers['x-kpsdk-ct']) { globalThis.__newCt = r.headers['x-kpsdk-ct']; globalThis.__st = r.headers['x-kpsdk-st']; }
        this._finish();
      }).catch((e) => { errors.push('fwd xhr: ' + e.message); this.status = 0; this._finish(); });
      return;
    }
    if (/cdn-cgi\/trace/.test(String(this._u))) { this.responseText = TRACE_BODY; this.response = TRACE_BODY; }
    this.status = 200; this._finish();
  }
  addEventListener(ev, fn) { if (ev === 'load') this.onload = fn; if (ev === 'readystatechange') this.onreadystatechange = fn; if (ev === 'loadend') this.onloadend = fn; }
  removeEventListener() {} abort() {} overrideMimeType() {}
}
const sendBeacon = (url, data) => { recordNet('beacon', 'POST', url, {}, data); return true; };

const ctxTarget = hd.window;
ctxTarget.fetch = recordFetch; ctxTarget.XMLHttpRequest = FakeXHR;
if (ctxTarget.navigator) { try { ctxTarget.navigator.sendBeacon = sendBeacon; } catch {} }
for (const name of ['Proxy','Reflect','WeakMap','WeakSet','WeakRef','Symbol','BigInt','Promise','Map','Set','ArrayBuffer','SharedArrayBuffer','DataView','Atomics','Int8Array','Uint8Array','Uint8ClampedArray','Int16Array','Uint16Array','Int32Array','Uint32Array','Float32Array','Float64Array','BigInt64Array','BigUint64Array','Intl','RegExp','Date','Error','Function','globalThis','TextEncoder','TextDecoder','crypto'])
  if (ctxTarget[name] === undefined && globalThis[name] !== undefined) { try { ctxTarget[name] = globalThis[name]; } catch {} }
const nativeStr = (n) => `function ${n}() { [native code] }`;
const mk = (fn, n) => { try { fn.toString = () => nativeStr(n); } catch {} return fn; };
mk(recordFetch, 'fetch'); mk(FakeXHR, 'XMLHttpRequest'); mk(sendBeacon, 'sendBeacon');

const origCreate = hd.document.createElement.bind(hd.document);
hd.document.createElement = (tag, ...r) => (String(tag).toLowerCase() === 'canvas' ? makeCanvas() : origCreate(tag, ...r));
try { const s = origCreate('script'); s.src = pageUrl; hd.document.head.appendChild(s); Object.defineProperty(hd.document, 'currentScript', { get: () => s, configurable: true }); } catch {}

// KPSDK 预置（429 页内联脚本干的活）
ctxTarget.KPSDK = {};
ctxTarget.KPSDK.now = (typeof performance !== 'undefined' && performance.now) ? performance.now.bind(performance) : Date.now.bind(Date);
ctxTarget.KPSDK.start = ctxTarget.KPSDK.now();

const BIND = new Set(['setTimeout','clearTimeout','setInterval','clearInterval','addEventListener','removeEventListener','dispatchEvent','queueMicrotask','atob','btoa','postMessage','requestAnimationFrame','cancelAnimationFrame','getComputedStyle','matchMedia']);
let intervalCount = 0;
const fakeSetInterval = (fn, delay) => {
  intervalCount++;
  let n = 0;
  const tick = () => { if (n++ >= 60) return; try { typeof fn === 'function' && fn(); } catch (e) { errors.push('interval: ' + e.message); } setTimeout(tick, Math.max(25, delay || 25)); };
  setTimeout(tick, Math.max(25, delay || 25));
  return intervalCount;
};
const messageListeners = [];
function addEventListenerShim(type, fn) {
  if (type === 'message') { messageListeners.push(fn); return; }
  try { hd.window.addEventListener(type, fn); } catch {}
}
function postMessageShim(data, origin) {
  setTimeout(() => {
    const ev = { data, origin: origin || '*', source: proxyObj, ports: [], type: 'message' };
    try { if (typeof ctxTarget.onmessage === 'function') ctxTarget.onmessage(ev); } catch (e) { errors.push('onmessage: ' + e.message); }
    for (const l of messageListeners) { try { l(ev); } catch (e) { errors.push('msgListener: ' + e.message); } }
  }, 0);
}
const overrides = { fetch: recordFetch, XMLHttpRequest: FakeXHR, setInterval: fakeSetInterval, clearInterval: () => {}, addEventListener: addEventListenerShim, postMessage: postMessageShim, console: { log() {}, warn() {}, error() {}, info() {}, debug() {} } };
let proxyObj;
const missing = new Map();
const bump = (m, k) => m.set(k, (m.get(k) || 0) + 1);
const handler = {
  get(t, p) {
    if (p in overrides) return overrides[p];
    if (p === 'window' || p === 'self' || p === 'globalThis' || p === 'top' || p === 'parent' || p === 'frames') return proxyObj;
    if (p in t) { const v = t[p]; return (typeof v === 'function' && BIND.has(p)) ? v.bind(t) : v; }
    if (typeof p === 'string') bump(missing, p);
    return undefined;
  },
  set(t, p, v) { t[p] = v; return true; },
  has() { return true; },
  defineProperty(t, p, d) { return Reflect.defineProperty(t, p, d); },
};
proxyObj = new Proxy(ctxTarget, handler);
const context = vm.createContext(proxyObj);

console.log('[boot] loading ips.js (' + ipsSrc.length + ' bytes) into sandbox...');
let ranOk = true;
try {
  vm.runInContext(ipsSrc, context, { filename: 'ips.js', timeout: 30000 });
} catch (e) {
  ranOk = false;
  errors.push(`${e?.name}: ${String(e?.message).slice(0, 300)}`);
}
await new Promise((r) => setTimeout(r, REAL ? 30000 : 5000));

console.log('\n========== RUN ==========');
console.log('top-level ok:', ranOk, '| intervals:', intervalCount, '| msg listeners:', messageListeners.length);
console.log('NETWORK:', net.length);
for (const n of net) console.log('  ', n.via, n.method, n.url.slice(0, 100), 'bodyLen=' + n.bodyLen);
fs.writeFileSync(OUTDIR + '/chain-net.json', JSON.stringify(net.map((n) => ({ ...n, body: undefined })), null, 2));
console.log('ERRORS:', errors.length); for (const e of errors.slice(0, 12)) console.log('  -', e);
console.log('MISSING:', [...missing.entries()].sort((a, b) => b[1] - a[1]).slice(0, 20).map(([k, v]) => `${k}(${v})`).join(', '));

// ---------- 阶段 C: /tl 之后打受保护请求 ----------
if (REAL) {
  const newCt = globalThis.__newCt || (realReq.find((r) => r.ct) || {}).ct;
  const st = globalThis.__st || nowMs;
  const hHdr = (realReq.find((r) => /\/mfc/.test(r.url)) || {});
  console.log('\n[stageC] newCt:', newCt ? newCt.slice(0, 30) + '...' : '(none)', '| st:', st);
  if (newCt) {
    // cd: 形式合法但内容胡编（0★ 情报验证）或真 PoW
    let cd;
    if (GARBAGE_CD) {
      cd = JSON.stringify({ workTime: 2500, id: crypto.randomBytes(16).toString('hex'), answers: [2, 11], duration: 1234, d: 0, st: Number(st) || nowMs, rst: 0 });
      console.log('[stageC] 用胡编 cd 验证 0★ 情报');
    } else {
      // 真 PoW v2: seed = sha256("tp-v2-input" + ct[:16] + ", " + workTime + ", " + id + ", " + salt)
      const SALTS = ['0f44a7cde3661c88ea0675ee045d307720919bc2a20d6b7d777aea1738f69a9', 'fbb3445895dd4642d59415abef2d919afe04796343077600555bd54e8a8d1c8d'];
      const salt = process.env.KPSDK_SALT || SALTS[0];
      const difficulty = 10.0, count = 2, CEILING = 10_000_000;
      const workTime = Number(st) || Date.now();
      const id = crypto.randomBytes(16).toString('hex');
      const seed = crypto.createHash('sha256').update(`tp-v2-input${newCt.slice(0, 16)}, ${workTime}, ${id}, ${salt}`).digest();
      const t0 = Date.now();
      const answers = [];
      let current = seed;
      outer: for (let i = 0; i < count; i++) {
        for (let candidate = 0; candidate < CEILING; candidate++) {
          const h = crypto.createHash('sha256').update(`${candidate}, `).update(current).digest();
          let v = 0n; for (let k = 0; k < 13; k++) { const byte = h[k >> 1]; const nib = k % 2 === 0 ? byte >> 4 : byte & 15; v = v * 16n + BigInt(nib); }
          const score = 4503599627370496n / (v + 1n);
          if (Number(score) * count >= difficulty * 1) { answers.push(candidate); current = h; continue outer; }
        }
        console.log('[pow] ceiling hit'); break;
      }
      const duration = Date.now() - t0;
      cd = JSON.stringify({ workTime, id, answers, duration: duration + Math.random(), d: difficulty, st: Number(st) || nowMs, rst: Number(st) + 12 || nowMs });
      console.log('[stageC] 真 PoW 铸出 answers=' + JSON.stringify(answers) + ' (' + duration + 'ms), salt=' + salt.slice(0, 8));
    }
    const hdrs = { 'accept': 'text/html,application/xhtml+xml', 'accept-language': 'en-GB', 'x-kpsdk-ct': newCt };
    if (globalThis.__mfcH) hdrs['x-kpsdk-h'] = globalThis.__mfcH;
    if (!NO_CD) hdrs['x-kpsdk-cd'] = cd;
    hdrs['user-agent'] = UA; hdrs['referer'] = TARGET;
    if (NO_CD) console.log('[stageC] 无 cd 纯 ct 重载');
    const finalResp = await forwardReal('GET', TARGET, hdrs);
    console.log('\n[verdict] 受保护请求 ->', finalResp.status, '(' + finalResp.text.length + 'B)');
    console.log(finalResp.status === 200 && finalResp.text.length > 2000 ? '[PASS] 打穿' : '[FAIL] 仍被拦: ' + finalResp.text.slice(0, 120).replace(/\s+/g, ' '));
    fs.writeFileSync(OUTDIR + '/protected-resp.html', finalResp.text);
  }
  fs.writeFileSync(OUTDIR + '/chain-real.json', JSON.stringify(realReq, null, 2));
  if (errors.length) { console.log('[stageC] errors:'); for (const e of errors.slice(-5)) console.log('  -', e); }
}
console.log('================================');
