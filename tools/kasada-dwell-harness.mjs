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

const errors = []; const net = [];
process.on('uncaughtException', (e) => { errors.push('uncaught: ' + e.message); });
process.on('unhandledRejection', (e) => { errors.push('unhandledRejection: ' + (e && e.message ? e.message : String(e)).slice(0, 200)); if (process.env.DEBUG_REJ) console.log('[rej]', e && e.stack ? e.stack.slice(0, 800) : e); });
const impit = new Impit({ browser: 'chrome', ignoreTlsErrors: true });
const STATE = '/tmp/kasada-mvp/loop-state.json';
const jar = new Map();
try { const st = JSON.parse(fs.readFileSync(STATE, 'utf8')); for (const [k, v] of st.jar) jar.set(k, v); console.log('[state] jar loaded:', jar.size, 'cookies'); } catch {}
const saveState = () => { try { fs.writeFileSync(STATE, JSON.stringify({ jar: [...jar.entries()] })); } catch {} };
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
  updateJar(respHeaders['set-cookie']); saveState();
  let text;
  if (/ips\.js/.test(absUrl)) { const buf = Buffer.from(await res.arrayBuffer()); text = new TextDecoder('utf-8').decode(buf); }
  else { text = await res.text(); }
  realReq.push({ method, url: absUrl, status: res.status, ct: respHeaders['x-kpsdk-ct'] || null, st: respHeaders['x-kpsdk-st'] || null, len: text.length, bodyHead: text.slice(0, 80) });
  console.log(`[REAL] ${method} ${absUrl.slice(-46)} -> ${res.status} (${text.length}B)${respHeaders['x-kpsdk-ct'] ? ' ct!' : ''}`);
  return { status: res.status, headers: respHeaders, text };
}

async function runSandbox(ipsSrc, pageUrl) {
// ---------- 阶段 B: 沙箱 ----------
net.length = 0; errors.length = 0;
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
  if (/\/tl(\?|$)/.test(String(url)) && body) { try { globalThis.__tlN = (globalThis.__tlN || 0) + 1; fs.writeFileSync(OUTDIR + '/tl-payload-r' + (process.env.KROUND || 'x') + '-n' + globalThis.__tlN + '.bin', Buffer.from(typeof body === 'string' ? body : (body.buffer || body), typeof body === 'string' ? 'latin1' : undefined)); console.log('[net] /tl 载荷落盘 #' + globalThis.__tlN); } catch (e) { errors.push('save tl: ' + e.message); } }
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
  const tick = () => { try { typeof fn === 'function' && fn(); } catch (e) { errors.push('interval: ' + e.message); } setTimeout(tick, Math.max(3, (delay || 25) / (parseInt(process.env.KSPEED || '1', 10)))); };
  setTimeout(tick, Math.max(3, (delay || 25) / (parseInt(process.env.KSPEED || '1', 10))));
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
const SPEED = parseInt(process.env.KSPEED || '1', 10);
const fastSetTimeout = (fn, delay, ...a) => setTimeout(() => { try { typeof fn === 'function' ? fn(...a) : 0; } catch (e) { errors.push('timeout: ' + e.message); } }, Math.max(3, (delay || 0) / SPEED));
const fastClearTimeout = (id) => clearTimeout(id);
const overrides = { fetch: recordFetch, XMLHttpRequest: FakeXHR, setInterval: fakeSetInterval, setTimeout: fastSetTimeout, clearTimeout: fastClearTimeout, clearInterval: () => {}, addEventListener: addEventListenerShim, postMessage: postMessageShim, console: { log() {}, warn() {}, error() {}, info() {}, debug() {} } };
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
if (SPEED > 1) {
  vm.runInContext(`(function(){ const SP=${SPEED};
    const rn = Date.now.bind(Date); const rp = performance.now.bind(performance);
    const t0 = rn(), p0 = rp();
    Date.now = () => t0 + (rn() - t0) * SP;
  globalThis.__clockcheck = () => [Date.now(), performance.now()];
  KPSDK.now = performance.now.bind(performance);
  const __st = globalThis.setTimeout.bind(globalThis), __si = globalThis.setInterval.bind(globalThis);
  globalThis.setTimeout = (fn, d, ...a) => __st(fn, typeof d === 'number' ? d / SP : d, ...a);
  globalThis.setInterval = (fn, d, ...a) => __si(fn, typeof d === 'number' ? d / SP : d, ...a);
    performance.now = () => p0 + (rp() - p0) * SP;
  })()`, context, { filename: 'timeshift.js' });
  ctxTarget.KPSDK.now = performance.now.bind(performance);
  ctxTarget.KPSDK.start = ctxTarget.KPSDK.now();
  console.log('[timeshift] 时钟加速 x' + SPEED);
  if (process.env.KSTEP === 'debug') {
    const c1 = vm.runInContext('__clockcheck()', context);
    Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 300);
    const c2 = vm.runInContext('__clockcheck()', context);
    console.log('[clock] t0:', JSON.stringify(c1), 't+300ms:', JSON.stringify(c2));
  }
}

console.log('[boot] loading ips.js (' + ipsSrc.length + ' bytes) into sandbox...');
let ranOk = true; net.length = 0; errors.length = 0;
try {
  vm.runInContext(ipsSrc, context, { filename: 'ips.js', timeout: 30000 });
} catch (e) {
  ranOk = false;
  errors.push(`${e?.name}: ${String(e?.message).slice(0, 300)}`);
  console.log('[load-error]', e && e.stack ? e.stack.slice(0, 600) : e);
}
const ALIVE_MS = parseInt(process.env.KALIVE_S || '55', 10) * 1000;
console.log('[dwell] 传感器活跑 ' + (ALIVE_MS/1000) + 's（不导航、全转发、全记录）...');
await new Promise((r) => setTimeout(r, REAL ? ALIVE_MS : 5000));

console.log('\n========== RUN ==========');
console.log('top-level ok:', ranOk, '| intervals:', intervalCount, '| msg listeners:', messageListeners.length);
console.log('NETWORK:', net.length);
for (const n of net) console.log('  ', n.via, n.method, n.url.slice(0, 100), 'bodyLen=' + n.bodyLen);
fs.writeFileSync(OUTDIR + '/chain-net.json', JSON.stringify(net.map((n) => ({ ...n, body: undefined })), null, 2));
console.log('ERRORS:', errors.length); for (const e of errors.slice(0, 12)) console.log('  -', e);
console.log('MISSING:', [...missing.entries()].sort((a, b) => b[1] - a[1]).slice(0, 20).map(([k, v]) => `${k}(${v})`).join(', '));


  return { netCount: net.length, errCount: errors.length };
}

// ---------- 首轮 ----------
let ipsSrc0, pageUrl0;
if (process.env.KSTEP === 'debug') {
  ipsSrc0 = fs.readFileSync('/tmp/kasada-mvp/ips-live.js', 'utf8');
  pageUrl0 = 'https://www.realestate.com.au/149e9513-01fa-4fb0-aad4-566afd725d1b/2d206a39-8ed7-437e-a3be-862e0f06eea3/ips.js?KP_UIDz=debug&x-kpsdk-im=debug';
  await runSandbox(ipsSrc0, pageUrl0);
  process.exit(0);
}
if (process.env.KSTEP !== 'nav') {
  const probe = await forwardReal('GET', TARGET, { 'user-agent': UA, 'accept': 'text/html,application/xhtml+xml' });
  const m = /src="(\/[^"]*\/ips\.js[^"]*)"/.exec(probe.text.replace(/&amp;/g, '&'));
  if (!m) { console.error('!! probe 未回 ips.js 链接, status', probe.status); process.exit(2); }
  const ipsUrl = ORIGIN + m[1];
  pageUrl0 = ipsUrl;
  const ipsResp = await forwardReal('GET', ipsUrl, { 'user-agent': UA, 'referer': TARGET });
  ipsSrc0 = ipsResp.text;
  fs.writeFileSync(OUTDIR + '/ips-live.js', ipsSrc0);
  console.log('[boot] ips.js fetched live:', ipsSrc0.length, 'bytes');
}
if (process.env.KSTEP !== 'nav') { await runSandbox(ipsSrc0, pageUrl0); }
// ---------- 阶段 C: 单轮 nav（dwell 由调用方 sleep 负责） ----------
if (REAL && process.env.KSTEP === 'nav') {
  const nav = await forwardReal('GET', TARGET, {
    'accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,*/*;q=0.8',
    'accept-language': 'en-US,en;q=0.9',
    'sec-ch-ua': '"Not_A Brand";v="8", "Chromium";v="148", "Google Chrome";v="148"',
    'sec-ch-ua-mobile': '?0', 'sec-ch-ua-platform': '"Windows"',
    'sec-fetch-dest': 'document', 'sec-fetch-mode': 'navigate', 'sec-fetch-site': 'same-origin',
    'upgrade-insecure-requests': '1',
  });
  console.log(`[nav] GET /buy -> ${nav.status} (${nav.text.length}B)`);
  if (nav.status === 200 && nav.text.length > 2000) {
    console.log('[PASS] 打穿！受保护页 200');
    fs.writeFileSync(OUTDIR + '/passed-page.html', nav.text);
    process.exit(0);
  }
  const m = /src="(\/[^"]*\/ips\.js[^"]*)"/.exec(nav.text.replace(/&amp;/g, '&'));
  if (!m) { console.log('[nav] 429 页无 ips.js 链接，停:', nav.text.slice(0, 120)); process.exit(3); }
  const ipsUrl = ORIGIN + m[1];
  const ipsResp = await forwardReal('GET', ipsUrl, { 'referer': TARGET });
  console.log('[nav] 新 ips.js', ipsResp.status, ipsResp.text.length, 'B，跑沙箱');
  await runSandbox(ipsResp.text, ipsUrl);
  console.log('[nav] 本轮沙箱+/tl 完毕');
}
console.log('================================');
