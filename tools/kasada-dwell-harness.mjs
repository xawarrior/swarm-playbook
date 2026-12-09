// Kasada 纯协议链路 MVP — realestate.com.au 全程单会话版
// 改编自 B00H0O/kasada-vm run-decomp.mjs（happy-dom 沙箱 + impit TLS 指纹）。
// 全流程都走 impit 同一会话：probe(429) -> ips.js -> 沙箱执行 -> /mfc,/tl 转发 -> 受保护请求。
// 用法: REAL=1 node run-realestate.mjs [--garbage-cd]
import fs from 'node:fs';
import vm from 'node:vm';
import { Window } from 'happy-dom';
import { Impit } from 'impit';
import crypto from 'node:crypto';
import { CompressionStream as NodeCS, DecompressionStream as NodeDCS } from 'node:stream/web';
const IRD_SRC = [
  '(function(){',
  'var mm = globalThis.__maskmap;',
  'function tag(v){ try { if (v === undefined) return "undef"; if (v === null) return "null"; if (typeof v !== "object" && typeof v !== "function") return typeof v; var s = Object.prototype.toString.call(v); return s.slice(8, -1); } catch(e) { return "?"; } }',
  'function log(kind, fn, thisArg){ try { if (!mm || !mm.has(fn)) return; var n = fn.name || "?"; if (globalThis.__irdlog) globalThis.__irdlog(kind + " " + n + " this=" + tag(thisArg)); } catch(e) {} }',
  'var oc = Function.prototype.call;',
  'var oa = Function.prototype.apply;',
  'var pc = function call(thisArg){ var a = []; for (var i = 1; i < arguments.length; i++) a.push(arguments[i]); log("call", this, thisArg); return Reflect.apply(oc, this, [thisArg].concat(a)); };',
  'var pa = function apply(thisArg, args){ log("apply", this, thisArg); return Reflect.apply(oa, this, [thisArg, args]); };',
  'Function.prototype.call = pc; Function.prototype.apply = pa;',
  'try { mm.set(pc, "function call() { [native code] }"); mm.set(pa, "function apply() { [native code] }"); } catch(e) {}',
  '})()'
].join('\n');
const INSTR_SRC = [
  '(function(){',
  'var rp = performance.now.bind(performance); var pn = 0; var vals = [];',
  'performance.now = function () { pn++; if (vals.length < 400) vals.push(rp()); return rp(); };',
  'var rdn = Date.now.bind(Date); var dn = 0; var dvals = [];',
  'Date.now = function () { dn++; if (dvals.length < 400) dvals.push(rdn()); return rdn(); };',
  'globalThis.__tdump = function () { return { pn: pn, dn: dn, vals: vals, dvals: dvals }; };',
  '})()'
].join('\n');


const REAL = !!process.env.REAL;
const GARBAGE_CD = process.argv.includes('--garbage-cd');
const NO_CD = process.argv.includes('--no-cd');
const UA = 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/157.0.0.0 Safari/537.36';
const ORIGIN = 'https://www.realestate.com.au';
const TARGET = ORIGIN + (process.env.KPATH || '/buy');
const OUTDIR = '/tmp/kasada-mvp';

const errors = []; const net = [];
process.on('uncaughtException', (e) => { errors.push('uncaught: ' + e.message); });
process.on('unhandledRejection', (e) => { errors.push('unhandledRejection: ' + (e && e.message ? e.message : String(e)).slice(0, 200)); if (process.env.DEBUG_REJ) console.log('[rej]', e && e.stack ? e.stack.slice(0, 800) : e); });
const impit = new Impit({ browser: 'chrome', ignoreTlsErrors: true, ...(process.env.KPROXY ? { proxyUrl: process.env.KPROXY } : {}) });
const STATE = '/tmp/kasada-mvp/loop-state.json';
const jar = new Map();
try { const st = JSON.parse(fs.readFileSync(STATE, 'utf8')); for (const [k, v] of st.jar) jar.set(k, (v && typeof v === 'object') ? v : { v, path: '/' }); console.log('[state] jar loaded:', jar.size, 'cookies'); } catch {}
const saveState = () => { try { fs.writeFileSync(STATE, JSON.stringify({ jar: [...jar.entries()], ct: globalThis.__newCt || null, st: globalThis.__st || null })); } catch {} };
const updateJar = (sc) => { for (const c of [].concat(sc || [])) { const m = /^([^=;]+)=([^;]*)/.exec(c); if (m) { const pm = /(?:^|;)\s*[Pp]ath=([^;]*)/.exec(c); jar.set(m[1].trim(), { v: m[2], path: pm ? pm[1] : '/' }); } } };
const cookieHeader = (url) => { let p = '/'; try { p = new URL(url).pathname; } catch {} return [...jar.entries()].filter(([k, o]) => p.startsWith(o.path)).map(([k, o]) => `${k}=${o.v}`).join('; '); };
const cookieHeaderLegacy = () => [...jar.entries()].map(([k, o]) => `${k}=${o.v ?? o}`).join('; ');
const KLANG = (process.env.KLANG || 'us').toLowerCase();
const LANG_TAG = KLANG === 'au' ? 'en-AU' : 'en-US';
const LANG_LANGS = [LANG_TAG, 'en'];
const LANG_HDR = KLANG === 'au' ? 'en-AU,en;q=0.9' : 'en-US,en;q=0.9';
const nativeStr = (n) => `function ${n}() { [native code] }`;
const MASKREG = [];
// 宿主域 toString 补丁: 注入沙箱的宿主函数, 其 __proto__ 链指向宿主 Function.prototype,
// 传感器经 fn.toString() 读到的宿主原生 toString 会吐真源码 — 必须宿主域也拦。
const __origHostFPTS = Function.prototype.toString;
const __hostMaskMap = new Map();
Function.prototype.toString = function () { const m = __hostMaskMap.get(this); return m !== undefined ? m : __origHostFPTS.call(this); };
__hostMaskMap.set(Function.prototype.toString, 'function toString() { [native code] }');
const regMask = (fn, str) => { if (typeof fn === 'function') { MASKREG.push([fn, str]); __hostMaskMap.set(fn, str); } };
// 抛错桩: TypeError + 硬编码真 Chrome 形态 stack (宿主 stack 会泄漏 harness 路径)
const IPS_URL_FOR_STACK = 'https://www.realestate.com.au/149e9513-01fa-4fb0-aad4-566afd725d1b/2d206a39-8ed7-437e-a3be-862e0f06eea3/ips.js?KP_UIDz=x&x-kpsdk-im=x';
const mkThrow = (nm, msg) => {
  const e = new TypeError(msg);
  e.stack = 'TypeError: ' + msg + '\n    at eval (eval at N (' + IPS_URL_FOR_STACK + ':1:797540), <anonymous>:3:290)\n    at w (' + IPS_URL_FOR_STACK + ':5:116)\n    at ' + IPS_URL_FOR_STACK + ':4:1129';
  const f = function () { throw e; };
  try { Object.defineProperty(f, 'name', { value: nm, configurable: true }); } catch (e2) {}
  return f;
};
const mk = (fn, n) => { regMask(fn, nativeStr(n)); return fn; };
// [batch12c] window.chrome 罐头: sbi 探针真值形态 (csi/loadTimes 匿名, getDetails 带名)
const __CHROME = (() => {
  const csi = function () { return {}; }; regMask(csi, 'function () { [native code] }');
  const loadTimes = function () { return {}; }; regMask(loadTimes, 'function () { [native code] }');
  const getDetails = function () { return null; }; regMask(getDetails, 'function getDetails() { [native code] }');
  return { app: { IsInstalled: false, InstallState: { DISABLED: 'disabled', INSTALLED: 'installed', NOT_INSTALLED: 'not_installed' }, RunningState: { CANNOT_RUN: 'cannot_run', READY_TO_RUN: 'ready_to_run', RUNNING: 'running' }, getDetails, getIsInstalled: getDetails }, runtime: { OnInstalledReason: {}, OnRestartRequiredReason: {}, PlatformArch: {}, PlatformNaclArch: {}, PlatformOs: {}, RequestUpdateCheckStatus: {} }, csi, loadTimes };
})();

// [batch12b] 传输层遥测罐头: {data:base64(XOR9(JSON))} 解码→打补丁→重编码 (rb1 persona 真值)
const __CAN_HOST = JSON.parse("{\"ao\": \"[]\", \"ca\": \"{\\\"alpha\\\":true,\\\"antialias\\\":true,\\\"depth\\\":true,\\\"desynchronized\\\":false,\\\"failIfMajorPerformanceCaveat\\\":false,\\\"powerPreference\\\":\\\"default\\\",\\\"premultipliedAlpha\\\":true,\\\"preserveDrawingBuffer\\\":false,\\\"stencil\\\":false,\\\"xrCompatible\\\":false}\", \"cbf\": \"{\\\"w\\\":\\\"\\\\\\\"function Window() { [native code] }\\\\\\\"\\\",\\\"r\\\":\\\"f\\\",\\\"t\\\":\\\"f\\\",\\\"p\\\":\\\"onclipboardchange,read,readText,write,writeText,constructor\\\",\\\"k\\\":\\\"onclipboardchange,read,readText,write,writeText\\\"}\", \"cduf\": \"[\\\"png\\\",\\\"jpeg\\\",\\\"webp\\\"]\", \"cpl\": \"{\\\"nav\\\":5,\\\"ifr\\\":5,\\\"gpc\\\":false,\\\"igpc\\\":false,\\\"if_p0\\\":false}\", \"crs\": \"TypeError: Error in invocation of app.runningState(): \\n    at eval (eval at N (https://www.realestate.com.au/149e9513-01fa-4fb0-aad4-566afd725d1b/2d206a39-8ed7-437e-a3be-862e0f06eea3/ips.js?KP_UIDz=0yafQsfvCX8szX3UhWfOzU7BxlnFtPEgIjqHbLzHZJNctVH29cbU\", \"csc\": \"[{\\\"baseURI\\\":\\\"https://www.realestate.com.au/buy\\\",\\\"src\\\":\\\"window.KPSDK={};KPSDK.now=typeof performance!=='undefined'&&performance.now?performance.now.bind(performance):Date.now.bind(Date);KPSDK.start=KPSDK.now();\\\"},{\\\"baseURI\\\":\\\"https://www.realestate.com.au/buy\\\",\\\"src\\\":\\\"https://www.realestate.com.au/149e9513-01fa-4fb0-aad4-566afd725d1b/2d206a39-8ed7-437e-a3be-862e0f06eea3/ips.js?KP_UIDz=0yafQsfvCX8szX3UhWfOzU7BxlnFtPEgIjqHbLzHZJNctVH29cbUXPm9P4MTLikLlFshWMsBEjOonuSB8fHgYseMQ1iW2y3jibTq60vtHRU9nrGK9mUv9X7PfI4iBsmjN56rOMNVwnKXZNFrLPA71tP92QszpJCY&x-kpsdk-im=AAIKLvFKtqkMQZCcScEZnAtrXXR4r6v-Tv2BurNrCCHeRqGFcD3_WQC7_McJTUWCwahyF6vqW71tVQZa7a9QZSTLp4-ZaJ4kHJfNBy0IEyy0swLAEAt5R5K5KkVgRV8J50wyaHIIatduyIrH_mTWBTRd\\\"}]\", \"csi\": \"{\\\"src\\\":\\\"https://www.realestate.com.au/149e9513-01fa-4fb0-aad4-566afd725d1b/2d206a39-8ed7-437e-a3be-862e0f06eea3/ips.js?KP_UIDz=0yafQsfvCX8szX3UhWfOzU7BxlnFtPEgIjqHbLzHZJNctVH29cbUXPm9P4MTLikLlFshWMsBEjOonuSB8fHgYseMQ1iW2y3jibTq60vtHRU9nrGK9mUv9X7PfI4iBsmjN56rOMNVwnKXZNFrLPA71tP92QszpJCY&x-kpsdk-im=AAIKLvFKtqkMQZCcScEZnAtrXXR4r6v-Tv2BurNrCCHeRqGFcD3_WQC7_McJTUWCwahyF6vqW71tVQZa7a9QZSTLp4-ZaJ4kHJfNBy0IEyy0swLAEAt5R5K5KkVgRV8J50wyaHIIatduyIrH_mTWBTRd\\\",\\\"sl\\\":\\\"N/A\\\",\\\"wsl\\\":\\\"N/A\\\"}\", \"ddt2\": \"{\\\"s\\\":0,\\\"n\\\":1,\\\"m\\\":1}\", \"ddt3\": \"72300\", \"dpv\": \"{\\\"err\\\":\\\"TypeError: Illegal invocation\\\",\\\"stack\\\":\\\"TypeError: Illegal invocation\\\\n    at eval (eval at N (https://www.realestate.com.au/149e9513-01fa-4\\\"}\", \"eem\": \"{\\\"_evt\\\":\\\"s:toPrimitive\\\",\\\"_p\\\":\\\"constructor,name,message,toString,stack,s:asyncIterator,s:hasInstance,s:isConcatSpreadable,s:iterator,s:match,s:matchAll,s:replace,s:search,s:species,s:split,s:toPrimitive,s:toStringTag,s:unscopables,s:dispose,s:asyncDispose\\\",\\\"s:toPrimitive\\\":1}\", \"eem2\": \"{\\\"_evt\\\":\\\"s:toPrimitive,toString,name,message\\\",\\\"_p\\\":\\\"constructor,name,message,toString,stack,s:asyncIterator,s:hasInstance,s:isConcatSpreadable,s:iterator,s:match,s:matchAll,s:replace,s:search,s:species,s:split,s:toPrimitive,s:toStringTag,s:unscopables,s:dispose,s:asyncDispose\\\",\\\"s:toPrimitive\\\":1,\\\"toString\\\":1,\\\"name\\\":1,\\\"message\\\":1}\", \"esce\": \"{\\\"ce\\\":\\\"TypeError: Cannot read properties of undefined (reading 'value')\\\\n    at eval (eval at N (https://www.realestate.com.au/149e9513-01fa-4fb0-aad4-566afd725d1b/2d206a39-8ed7-437e-a3be-862e0f06eea3/ips.js?KP_UIDz=0yafQsfvCX8szX3UhWfOzU7BxlnFtPEgIjqHbLzHZJ\\\",\\\"pg\\\":\\\"TypeError: String.prototype.toString requires that 'this' be a String\\\\n    at get permission.toString (%3Canonymous%3E)\\\\n    at eval (eval at N (https://www.realestate.com.au/149e9513-01fa-4fb0-aad4-566afd725d1b/2d206a39-8ed7-437e-a3be-862e0f06eea3/ips.js?\\\"}\", \"esd\": \"{\\\"sdi\\\":{},\\\"cei\\\":\\\"TypeError: Illegal invocation\\\\n    at eval (eval at N (https://www.realestate.com.au/149e9513-01fa-4fb0-aad4-566afd725d1b/2d206a39-8ed7-437e-a3be-862e0f06eea3/ips.js?KP_UIDz=0yafQsfvCX8szX3UhWfOzU7BxlnFtPEgIjqHbLzHZJNctVH29cbUXPm9P4MTLikLlFshWMsBEjOon\\\",\\\"wgl\\\":\\\"TypeError: Illegal invocation\\\\n    at eval (eval at N (https://www.realestate.com.au/149e9513-01fa-4fb0-aad4-566afd725d1b/2d206a39-8ed7-437e-a3be-862e0f06eea3/ips.js?KP_UIDz=0yafQsfvCX8szX3UhWfOzU7BxlnFtPEgIjqHbLzHZJNctVH29cbUXPm9P4MTLikLlFshWMsBEjOon\\\",\\\"hc\\\":\\\"TypeError: Illegal invocation\\\\n    at eval (eval at N (https://www.realestate.com.au/149e9513-01fa-4fb0-aad4-566afd725d1b/2d206a39-8ed7-437e-a3be-862e0f06eea3/ips.js?KP_UIDz=0yafQsfvCX8szX3UhWfOzU7BxlnFtPEgIjqHbLzHZJNctVH29cbUXPm9P4MTLikLlFshWMsBEjOon\\\",\\\"cpt\\\":\\\"TypeError: Illegal invocation\\\\n    at eval (eval at N (https://www.realestate.com.au/149e9513-01fa-4fb0-aad4-566afd725d1b/2d206a39-8ed7-437e-a3be-862e0f06eea3/ips.js?KP_UIDz=0yafQsfvCX8szX3UhWfOzU7BxlnFtPEgIjqHbLzHZJNctVH29cbUXPm9P4MTLikLlFshWMsBEjOon\\\",\\\"lan\\\":\\\"TypeError: Illegal invocation\\\\n    at eval (eval at N (https://www.realestate.com.au/149e9513-01fa-4fb0-aad4-566afd725d1b/2d206a39-8ed7-437e-a3be-862e0f06eea3/ips.js?KP_UIDz=0yafQsfvCX8szX3UhWfOzU7BxlnFtPEgIjqHbLzHZJNctVH29cbUXPm9P4MTLikLlFshWMsBEjOon\\\"}\", \"fsc\": \"TypeError: Class extends value function toString() { [native code] } is not a constructor or null\\n    at eval (eval at %3Canonymous%3E (eval at N (https://www.realestate.com.au/149e9513-01fa-4fb0-aad4-566afd725d1b/2d206a39-8ed7-437e-a3be-862e0f06eea3/ips\", \"hsp\": {\"t\": 5, \"b\": 1}, \"ird\": \"[1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1]\", \"jdo\": \"{\\\"jdo\\\":\\\"123%3Ctable%3E%3C/table%3E\\\"}\", \"kbk\": {\"t\": 32, \"b\": 1}, \"ldm2\": \"[0,0,0,0,0,0,0,0,0,0,0,1,0,0,0,0,0,1,0,0,0,0,0,0,0,0,0,0,0,0,0,0,1,0,0]\", \"loc\": \"{\\\"l\\\":{\\\"ancestorOrigins\\\":{},\\\"href\\\":\\\"https://www.realestate.com.au/buy\\\",\\\"origin\\\":\\\"https://www.realestate.com.au\\\",\\\"protocol\\\":\\\"https:\\\",\\\"host\\\":\\\"www.realestate.com.au\\\",\\\"hostname\\\":\\\"www.realestate.com.au\\\",\\\"port\\\":\\\"\\\",\\\"pathname\\\":\\\"/buy\\\",\\\"search\\\":\\\"\\\",\\\"hash\\\":\\\"\\\"},\\\"d\\\":\\\"\\\"}\", \"ltk\": \"{\\\"g\\\":\\\"[\\\\\\\"launchQueue\\\\\\\",\\\\\\\"speechSynthesis\\\\\\\",\\\\\\\"onscrollsnapchange\\\\\\\",\\\\\\\"onscrollsnapchanging\\\\\\\",\\\\\\\"ongamepadconnected\\\\\\\",\\\\\\\"ongamepaddisconnected\\\\\\\",\\\\\\\"requestResize\\\\\\\",\\\\\\\"webkitRequestFileSystem\\\\\\\",\\\\\\\"webkitResolveLocalFileSystemURL\\\\\\\",\\\\\\\"KPSDK\\\\\\\"]\\\",\\\"i\\\":\\\"[\\\\\\\"fence\\\\\\\",\\\\\\\"launchQueue\\\\\\\",\\\\\\\"speechSynthesis\\\\\\\",\\\\\\\"onscrollsnapchange\\\\\\\",\\\\\\\"onscrollsnapchanging\\\\\\\",\\\\\\\"ongamepadconnected\\\\\\\",\\\\\\\"ongamepaddisconnected\\\\\\\",\\\\\\\"requestResize\\\\\\\",\\\\\\\"webkitRequestFileSystem\\\\\\\",\\\\\\\"webkitResolveLocalFileSystemURL\\\\\\\"]\\\"}\", \"mnt\": \"{\\\"iip\\\":false,\\\"tpz\\\":true,\\\"dt\\\":false}\", \"nhp\": \"{\\\"count\\\":0,\\\"gp\\\":\\\"TypeError: Illegal invocation\\\\n    at eval (eval at N (https://www.realestate.com.au/[guid/guid]/ips.js?[token]:1:797540), %3Canonymous%3E:3:290)\\\\n    at w (https://www.realestate.com.au/[guid/guid]/ips.js?[token]:5:116)\\\\n    at eval (eval at N (https://www\\\",\\\"gp2\\\":\\\"TypeError: Illegal invocation\\\\n    at eval (eval at N (https://www.realestate.com.au/[guid/guid]/ips.js?[token]:1:797540), %3Canonymous%3E:3:290)\\\\n    at w (https://www.realestate.com.au/[guid/guid]/ips.js?[token]:5:116)\\\\n    at eval (eval at N (https://www\\\",\\\"ts\\\":\\\"TypeError: Function.prototype.toString requires that 'this' be a Function\\\\n    at Object.toString [as value] (%3Canonymous%3E)\\\\n    at eval (eval at N (https://www.realestate.com.au/[guid/guid]/ips.js?[token]:1:797540), %3Canonymous%3E:3:290)\\\\n    at w (https:/\\\",\\\"l\\\":\\\"TypeError: Illegal invocation\\\\n    at eval (eval at N (https://www.realestate.com.au/[guid/guid]/ips.js?[token]:1:797540), %3Canonymous%3E:3:290)\\\\n    at w (https://www.realestate.com.au/[guid/guid]/ips.js?[token]:5:116)\\\\n    at eval (eval at N (https://www\\\"}\", \"npe\": \"{\\\"fk\\\":\\\"scheduling,userActivation,geolocation,ink,mediaCapabilities,permissions,webkitTemporaryStorage,webkitPersistentStorage,windowControlsOverlay,hardwareConcurrency,cookieEnabled,appCodeName,appName,appVersion,platform,product,productSub,userAgent,vendor,language,languages,onLine,webdriver,plugins,mimeTypes,pdfViewerEnabled,connection,getGamepads,javaEnabled,sendBeacon,vibrate,mediaSession,cpuPerformance,clipboard,credentials,keyboard,managed,mediaDevices,serviceWorker,virtualKeyboard,wakeLock,deviceMemory,userAgentData,locks,storage,gpu,login,devicePosture,hid,presentation,serial,usb,xr,storageBuckets,clearAppBadge,getBattery,getUserMedia,requestMIDIAccess,requestMediaKeySystemAccess,setAppBadge,webkitGetUserMedia,getInstalledRelatedApps,registerProtocolHandler,unregisterProtocolHandler,constructor\\\"}\", \"npf\": \"{\\\"npr1\\\":\\\"function refresh() { [native code] }\\\",\\\"npr2\\\":\\\"function refresh() { [native code] }\\\",\\\"npn1\\\":\\\"function namedItem() { [native code] }\\\",\\\"npn2\\\":\\\"function namedItem() { [native code] }\\\"}\", \"nvg\": \"{\\\"p\\\":\\\"Linux x86_64\\\",\\\"ua\\\":\\\"Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/157.0.0.0 Safari/537.36\\\",\\\"to\\\":-480,\\\"tz\\\":\\\"Malaysia Time\\\",\\\"ce\\\":false,\\\"mtp\\\":-1,\\\"eo\\\":10306.399999999994,\\\"hwd\\\":true,\\\"dhl\\\":0,\\\"dbl\\\":731,\\\"drs\\\":\\\"loading\\\",\\\"hc\\\":1,\\\"rfr\\\":\\\"\\\",\\\"gpu\\\":{\\\"vendor\\\":\\\"Google Inc. (Google)\\\",\\\"renderer\\\":\\\"ANGLE (Google, Vulkan 1.3.0 (SwiftShader Device (Subzero) (0x0000C0DE)), SwiftShader driver)\\\"},\\\"mem\\\":1048313856,\\\"nt\\\":\\\"0,navigate\\\",\\\"dts\\\":\\\"Wed Dec 09 2026 22:59:49 GMT+0800 (Malaysia Time)\\\"}\", \"ofc\": \"{\\\"count\\\":0}\", \"sab\": \"{\\\"w\\\":0,\\\"i\\\":0}\", \"sbi\": \"{\\\"csi\\\":\\\"function () { [native code] }\\\",\\\"getDetails\\\":\\\"function getDetails() { [native code] }\\\",\\\"loadTimes\\\":\\\"function () { [native code] }\\\",\\\"proxFn1\\\":\\\"function createElement() { [native code] }\\\",\\\"proxFn2\\\":\\\"function canPlayType() { [native code] }\\\",\\\"proxFn3\\\":\\\"function query() { [native code] }\\\",\\\"proxFn4\\\":\\\"function getParameter() { [native code] }\\\"}\", \"sdt\": \"{\\\"w\\\":{\\\"n\\\":\\\"attachShadow\\\",\\\"f\\\":41,\\\"s\\\":\\\"function attachShadow() { [native code] }\\\",\\\"l\\\":1,\\\"fsr\\\":false,\\\"c\\\":true,\\\"v\\\":\\\"\\\",\\\"a\\\":\\\"7%7Cget:clonable,get:customElementRegistry,get:delegatesFocus,get:mode,get:referenceTarget,get:serializable,get:slotAssignment\\\"},\\\"i\\\":{\\\"n\\\":\\\"attachShadow\\\",\\\"f\\\":41,\\\"s\\\":\\\"function attachShadow() { [native code] }\\\",\\\"l\\\":1,\\\"fsr\\\":false,\\\"c\\\":true,\\\"v\\\":\\\"\\\",\\\"a\\\":\\\"7%7Cget:clonable,get:customElementRegistry,get:delegatesFocus,get:mode,get:referenceTarget,get:serializable,get:slotAssignment\\\"}}\", \"sfc\": \"{\\\"funcs\\\":{},\\\"count\\\":0}\", \"smc\": \"{\\\"mp4\\\":{\\\"c\\\":\\\"video/mp4\\\",\\\"v\\\":false,\\\"o\\\":\\\"TypeError: Illegal invocation\\\"},\\\"m4a\\\":{\\\"c\\\":\\\"audio/x-m4a\\\",\\\"v\\\":false,\\\"o\\\":\\\"TypeError: Illegal invocation\\\"},\\\"acc\\\":{\\\"c\\\":\\\"audio/acc\\\",\\\"v\\\":false,\\\"o\\\":\\\"TypeError: Illegal invocation\\\"}}\", \"stc\": \"{\\\"s\\\":[\\\"Arial\\\"],\\\"p\\\":751}\", \"tm\": \"{\\\"n\\\":0,\\\"s\\\":2.7783203125,\\\"w1\\\":8.330078125,\\\"w2\\\":16.66015625}\", \"wgt\": \"{\\\"i\\\":5,\\\"k\\\":78,\\\"res\\\":16}\"}");
const __FREQB = new Set([...'etaoinshrdlucmfwygpbvkxqjz ETAOINSHRDLU0123456789{}",:[]'].map(c => c.charCodeAt(0)));
function __tryPatchBody(absUrl, body) {
  try {
    if (typeof body !== 'string' || !body.startsWith('{"data"')) return body;
    const o = JSON.parse(body);
    const raw = Buffer.from(o.data, 'base64');
    const keys = [];
    for (let k = 0; k < 9; k++) {
      let best = 0, bs = -1;
      for (let x = 0; x < 256; x++) {
        let sc = 0;
        for (let i = k; i < raw.length; i += 9) if (__FREQB.has(raw[i] ^ x)) sc++;
        if (sc > bs) { bs = sc; best = x; }
      }
      keys.push(best);
    }
    const dec = Buffer.from(raw.map((b, i) => b ^ keys[i % 9]));
    const j = JSON.parse(dec.toString('utf8'));
    if (!(j && j.cpl !== undefined && j.wpp !== undefined)) return body;
    Object.assign(j, __CAN_HOST);
    if (j.tn && j.tn.nd !== undefined) j.tn = { nd: j.tn.nd, gt: j.tn.nd, nw: j.tn.nd };
    if (j.wpp && j.wpp.numKeys !== undefined) j.wpp = { numKeys: j.wpp.numKeys, a: { i: 4, p: 'Function', n: 'Number' } };
    const enc = Buffer.from(JSON.stringify(j), 'utf8').map((b, i) => b ^ keys[i % 9]);
    console.log('[canpatch] 遥测罐头已注入:', absUrl.slice(-30));
    return JSON.stringify({ ...o, data: Buffer.from(enc).toString('base64') });
  } catch (e) { return body; }
}
const realReq = [];
async function forwardReal(method, absUrl, headers, body) {
  const h = { ...headers };
  h['user-agent'] = UA;
  if (jar.size) h['cookie'] = cookieHeader(absUrl);
  if (method !== 'GET') body = __tryPatchBody(absUrl, body);
  let payload = body;
  if (body && typeof body !== 'string') { try { payload = Buffer.from(body.buffer || body); } catch { payload = Buffer.from(String(body), 'latin1'); } }
  else if (typeof body === 'string') payload = Buffer.from(body, 'latin1');
  if (method !== 'GET') console.log('[dbg] fwd start', method, absUrl.slice(-24), 'bodyT:', body == null ? 'null' : typeof body, 'len:', (body && (body.length ?? body.byteLength)) ?? '?', 'payload:', payload ? payload.length : 0);
  const res = await impit.fetch(absUrl, { method, headers: h, body: method === 'GET' ? undefined : payload });
  if (method !== 'GET') console.log('[dbg] fwd done', res.status);
  const respHeaders = {}; try { res.headers.forEach((v, k) => { respHeaders[k.toLowerCase()] = v; }); } catch {}
  let scList; try { scList = typeof res.headers.getSetCookie === 'function' ? res.headers.getSetCookie() : [].concat(respHeaders['set-cookie'] || []); } catch { scList = [].concat(respHeaders['set-cookie'] || []); }
  if (scList.length) console.log('[jar] set-cookie x' + scList.length + ':', scList.map(c => c.split('=')[0]).join(','));
  updateJar(scList); saveState();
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
  try {
    const np = Object.getPrototypeOf(hd.navigator);
    const wdGet = function () { return false; };
    Object.defineProperty(np, 'webdriver', { get: wdGet, configurable: true });
    regMask(wdGet, 'function get webdriver() { [native code] }');
    try { Object.defineProperty(hd.navigator, 'vendor', { value: 'Google Inc.', configurable: true }); } catch {}
    try {
      const uad = { brands: [{ brand: 'Not-A.Brand', version: '99' }, { brand: 'Google Chrome', version: '157' }, { brand: 'Chromium', version: '157' }], mobile: false, platform: 'Linux' };
      const gv = (na) => Promise.resolve({ architecture: 'x86', bitness: '64', model: '', platformVersion: '', uaFullVersion: '157.0.0.0', fullVersionList: uad.brands.map((b) => ({ brand: b.brand, version: b.brand === 'Not-A.Brand' ? '99.0.0.0' : '157.0.0.0' })), ...uad });
      uad.getHighEntropyValues = gv; uad.toJSON = () => ({ brands: uad.brands, mobile: false, platform: 'Linux' });
      mk(gv, 'getHighEntropyValues');
      Object.defineProperty(hd.navigator, 'userAgentData', { value: uad, configurable: true });
    } catch {}
  } catch {}
  try {
    Object.defineProperty(hd.screen, 'width', { value: 1366, configurable: true });
    Object.defineProperty(hd.screen, 'height', { value: 900, configurable: true });
    Object.defineProperty(hd.screen, 'availWidth', { value: 1366, configurable: true });
    Object.defineProperty(hd.screen, 'availHeight', { value: 900, configurable: true });
    Object.defineProperty(hd.screen, 'colorDepth', { value: 24, configurable: true });
    Object.defineProperty(hd.screen, 'pixelDepth', { value: 24, configurable: true });
    const ori = { angle: 0, type: 'landscape-primary', onchange: null, addEventListener() {}, removeEventListener() {}, dispatchEvent() { return true; }, lock() { return Promise.reject(new DOMException('lockOrientation() is not available', 'SecurityError')); }, unlock() {} };
    try { Object.defineProperty(hd.screen, 'orientation', { value: ori, configurable: true }); } catch {}
  } catch {}
  try { Object.defineProperty(hd, 'innerWidth', { value: 1366, configurable: true }); Object.defineProperty(hd, 'innerHeight', { value: 900, configurable: true }); Object.defineProperty(hd, 'outerWidth', { value: 1374, configurable: true }); Object.defineProperty(hd, 'outerHeight', { value: 985, configurable: true }); } catch {}
  Object.defineProperty(hd.navigator, 'platform', { value: 'Linux x86_64', configurable: true });
  Object.defineProperty(hd.navigator, 'hardwareConcurrency', { value: 1, configurable: true });
  Object.defineProperty(hd.navigator, 'languages', { value: LANG_LANGS, configurable: true });
  try { Object.defineProperty(hd.navigator, 'language', { value: LANG_TAG, configurable: true }); } catch (e) {}
  Object.defineProperty(hd.navigator, 'deviceMemory', { value: 1, configurable: true });
} catch {}
const glStub = new Proxy({}, { get: (t, p) => {
  if (p === 'getParameter') return (x) => ({ 37445: 'Google Inc. (Google)', 37446: 'ANGLE (Google, Vulkan 1.3.0 (SwiftShader Device (Subzero) (0x0000C0DE)), SwiftShader driver)', 7936: 'WebKit', 7937: 'WebKit WebGL', 7938: 'WebGL 1.0' }[x] ?? 0);
  if (p === 'getExtension') return () => ({ UNMASKED_VENDOR_WEBGL: 37445, UNMASKED_RENDERER_WEBGL: 37446 });
  if (p === 'getSupportedExtensions') return () => ['WEBGL_debug_renderer_info', 'OES_texture_float'];
  if (p === 'getShaderPrecisionFormat') return () => ({ rangeMin: 127, rangeMax: 127, precision: 23 });
  return typeof p === 'string' ? () => 0 : 0;
}});
let canvasEl;
const ctx2d = new Proxy({}, { get: (t, p) => (p === 'getContextAttributes') ? () => ({ alpha: true, colorSpace: 'srgb', desynchronized: false, willReadFrequently: false }) : (typeof p === 'string' && /fillText|fillRect|arc|beginPath|stroke|fill|moveTo|lineTo|rect|save|restore|translate|rotate|scale|setTransform|clearRect|putImageData|drawImage|getImageData|measureText|createLinearGradient|addColorStop|closePath|bezierCurveTo|quadraticCurveTo|isPointInPath/.test(p)) ? () => ({ width: 0, data: new Uint8Array(0), addColorStop() {} }) : (p === 'canvas' ? canvasEl : 0) });
function makeCanvas() {
  return { width: 300, height: 150, getContext: (k) => (/webgl/i.test(k) ? glStub : ctx2d), toDataURL: () => 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAASwAAAABCAYAAAB' + 'A'.repeat(40), getBoundingClientRect: () => ({ x: 0, y: 0, width: 300, height: 150 }), style: {} };
}
canvasEl = makeCanvas();

function recordNet(via, method, url, headers, body) {
  if (/cdndex|reporting/.test(String(url)) && body) { try { fs.writeFileSync(OUTDIR + '/cdndex-' + (process.env.KROUND || 'x') + '-' + Date.now() + '.bin', Buffer.from(typeof body === 'string' ? body : (body.buffer || body), typeof body === 'string' ? 'latin1' : undefined)); console.log('[net] cdndex 报告落盘', (body.length ?? body.byteLength) ?? '?', 'B'); } catch (e) {} }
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
// [batch13] cdndex /error 放开转发 (父批准: 真浏览器实发; "该发未发"=行为差异, 可逆)
const isSensorUrl = (u) => /^https?:|\/149e9513|\/149e9513/.test(String(u));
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
        if (/\/tl(\?|$)/.test(String(this._u)) && r.headers['x-kpsdk-ct']) { globalThis.__newCt = r.headers['x-kpsdk-ct']; globalThis.__st = r.headers['x-kpsdk-st']; try { saveState(); } catch {} }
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
try {
  const L = ctxTarget.location;
  if (L) { const H = 'https://www.realestate.com.au';
    for (const [k, v] of [['href', H + '/buy'], ['origin', H], ['protocol', 'https:'], ['host', 'www.realestate.com.au'], ['hostname', 'www.realestate.com.au'], ['port', ''], ['pathname', '/buy'], ['search', ''], ['hash', ''], ['ancestorOrigins', {}]]) {
      try { Object.defineProperty(L, k, { value: v, enumerable: true, configurable: true }); } catch {}
    }
  }
} catch {}
  // happy-dom Window 类链 + 高频被读方法全注册 (宿主域+沙箱域双掩)
  try { regMask(hd.constructor, 'function Window() { [native code] }'); const wc = Object.getPrototypeOf(hd.constructor); if (wc && wc.name) regMask(wc, `function ${wc.name}() { [native code] }`); } catch {}
  try { const el0 = hd.document.createElement('div'); regMask(el0.attachShadow, 'function attachShadow() { [native code] }'); } catch {}
  try { const navp = Object.getPrototypeOf(hd.navigator);
    const lg = Object.getOwnPropertyDescriptor(navp, 'languages'); if (lg && lg.get) regMask(lg.get, 'function get languages() { [native code] }');
    const lang0 = Object.getOwnPropertyDescriptor(navp, 'language'); if (lang0 && lang0.get) regMask(lang0.get, 'function get language() { [native code] }');
  } catch {}
  try { const mt = hd.navigator.mimeTypes; if (mt) { const mtp = Object.getPrototypeOf(mt); if (mtp && mtp.toString) regMask(mtp.toString, 'function toString() { [native code] }'); try { Object.defineProperty(mtp, Symbol.toStringTag, { value: 'MimeTypeArray', configurable: true }); } catch {} } } catch {}
  try { const pl = hd.navigator.plugins; if (pl) { const plp = Object.getPrototypeOf(pl); if (plp && plp.toString) regMask(plp.toString, 'function toString() { [native code] }'); try { Object.defineProperty(plp, Symbol.toStringTag, { value: 'PluginArray', configurable: true }); } catch {} } } catch {}
  try { const plp2 = Object.getPrototypeOf(hd.navigator.plugins); for (const nm of ['item', 'namedItem', 'refresh']) { const f = plp2[nm]; if (typeof f === 'function') regMask(f, 'function ' + nm + '() { [native code] }'); } } catch {}
  try { const p0 = hd.navigator.plugins[0]; if (p0) { const pp = Object.getPrototypeOf(p0); for (const nm of ['item', 'namedItem']) { const f = pp[nm]; if (typeof f === 'function') regMask(f, 'function ' + nm + '() { [native code] }'); } } } catch {}
  try { const v0 = hd.document.createElement('video'); const vp = Object.getPrototypeOf(v0); if (vp && vp.canPlayType) { regMask(vp.canPlayType, 'function canPlayType() { [native code] }'); vp.canPlayType = () => ''; } } catch {}
  try { const a0 = hd.document.createElement('audio'); const ap = Object.getPrototypeOf(a0); if (ap && ap.canPlayType) { regMask(ap.canPlayType, 'function canPlayType() { [native code] }'); ap.canPlayType = () => ''; } } catch {}

ctxTarget.fetch = recordFetch; ctxTarget.XMLHttpRequest = FakeXHR;
if (ctxTarget.navigator) { try { ctxTarget.navigator.sendBeacon = sendBeacon; } catch {} }
try { if (ctxTarget.Infinity === undefined) ctxTarget.Infinity = Infinity; } catch {}
try { if (ctxTarget.NaN === undefined || (typeof ctxTarget.NaN === 'number' && !isNaN(ctxTarget.NaN))) ctxTarget.NaN = NaN; } catch {}
try { if (!('undefined' in ctxTarget)) ctxTarget.undefined = undefined; } catch {}
try { if (ctxTarget.clientInformation === undefined && ctxTarget.navigator) ctxTarget.clientInformation = ctxTarget.navigator; } catch {}
try { if (ctxTarget.status === undefined) ctxTarget.status = ''; } catch {}
try { Object.defineProperty(ctxTarget, 'SharedArrayBuffer', { value: undefined, configurable: true, writable: true }); } catch {}
try { if (ctxTarget.PublicKeyCredential === undefined) { const P = function PublicKeyCredential() { throw new TypeError('Illegal constructor'); }; P.prototype = {}; mk(P, 'PublicKeyCredential'); ctxTarget.PublicKeyCredential = P; } } catch {}
try { if (ctxTarget.MediaSource === undefined) { const M = function MediaSource() { this.readyState = 'closed'; this.sourceBuffers = []; this.activeSourceBuffers = []; }; M.isTypeSupported = () => false; M.prototype = {}; mk(M, 'MediaSource'); mk(M.isTypeSupported, 'isTypeSupported'); ctxTarget.MediaSource = M; } } catch {}
try { if (ctxTarget.speechSynthesis === undefined) { const voices = []; ctxTarget.speechSynthesis = { paused: false, pending: false, speaking: false, onvoiceschanged: null, addEventListener() {}, removeEventListener() {}, dispatchEvent() { return true; }, cancel() {}, pause() {}, resume() {}, speak() {}, getVoices() { return voices; } }; } } catch {}
for (const name of ['Object','Function','Array','Number','parseFloat','parseInt','Proxy','Reflect','WeakMap','WeakSet','WeakRef','Symbol','BigInt','Promise','Map','Set','ArrayBuffer','DataView','Atomics','Int8Array','Uint8Array','Uint8ClampedArray','Int16Array','Uint16Array','Int32Array','Uint32Array','Float32Array','Float64Array','BigInt64Array','BigUint64Array','Intl','RegExp','Date','Error','globalThis','TextEncoder','TextDecoder','crypto'])
  if (ctxTarget[name] === undefined && globalThis[name] !== undefined) { try { ctxTarget[name] = globalThis[name]; } catch {} }
mk(recordFetch, 'fetch'); mk(FakeXHR, 'XMLHttpRequest'); mk(sendBeacon, 'sendBeacon');

const origCreate = hd.document.createElement.bind(hd.document);
const __envKeys = ['chrome', 'visualViewport', 'Notification', 'WebGLRenderingContext', 'WebGL2RenderingContext', 'RTCPeerConnection', 'RTCSessionDescription', 'Worker', 'CompressionStream', 'DecompressionStream', 'PublicKeyCredential', 'speechSynthesis', 'clientInformation', 'Infinity', 'NaN', 'status', 'MediaSource', 'Crypto', 'GestureEvent', 'MediaRecorder'];
const copyEnvStubs = (w) => {
  try {
    for (const k of __envKeys) { try { if (w[k] === undefined && ctxTarget[k] !== undefined) w[k] = ctxTarget[k]; } catch {} }
    try { if (w.performance && !w.performance.memory) w.performance.memory = ctxTarget.performance.memory; } catch {}
    try { if (w.performance && ctxTarget.performance.getEntriesByType) { w.performance.getEntriesByType = ctxTarget.performance.getEntriesByType; w.performance.getEntriesByName = ctxTarget.performance.getEntriesByName; w.performance.getEntries = ctxTarget.performance.getEntries; } } catch {}
    try { if (w.navigator) { for (const nk of ['mediaDevices', 'storage', 'serviceWorker', 'userAgentData']) { try { if (!w.navigator[nk] && ctxTarget.navigator[nk]) w.navigator[nk] = ctxTarget.navigator[nk]; } catch {} } try { if (!('webdriver' in w.navigator)) Object.defineProperty(w.navigator, 'webdriver', { value: false, configurable: true }); } catch {} } } catch {}
  } catch {}
};
hd.document.createElement = (tag, ...r) => {
  const t = String(tag).toLowerCase();
  if (t === 'canvas') return makeCanvas();
  const el = origCreate(tag, ...r);
  return el;
};
try {
  const IFP = ctxTarget.HTMLIFrameElement && ctxTarget.HTMLIFrameElement.prototype;
  if (IFP) {
    for (const prop of ['contentWindow', 'contentDocument']) {
      const d = Object.getOwnPropertyDescriptor(IFP, prop);
      if (d && d.get) {
        const og = d.get;
        Object.defineProperty(IFP, prop, { configurable: true, get() { const w = og.call(this); try { const win = prop === 'contentWindow' ? w : (w && w.defaultView); if (win) { copyEnvStubs(win); try { Object.defineProperty(win, 'innerHeight', { value: 757, configurable: true }); Object.defineProperty(win, 'outerHeight', { value: 770, configurable: true }); Object.defineProperty(win, 'innerWidth', { value: 1366, configurable: true }); Object.defineProperty(win, 'outerWidth', { value: 1366, configurable: true }); } catch {} } } catch {}
        // [batch11b] iframe window 键面代理: fif/ifw/wpp/uad.i 探针读的是 iframe 的 window, 与主 proxy 同款 ownKeys 罐头
        if (w && prop === 'contentWindow' && w.__fifproxy) return w.__fifproxy;
        if (w && prop === 'contentWindow' && !w.__fifwrapped) { try { Object.defineProperty(w, '__fifwrapped', { value: true }); const __INTR = new Set(['Object','Function','Array','Number','parseFloat','parseInt','Boolean','String','Symbol','BigInt','Promise','Map','Set','WeakMap','WeakSet','WeakRef','Proxy','Reflect','ArrayBuffer','SharedArrayBuffer','DataView','Atomics','Int8Array','Uint8Array','Uint8ClampedArray','Int16Array','Uint16Array','Int32Array','Uint32Array','Float32Array','Float64Array','BigInt64Array','BigUint64Array','Intl','RegExp','Date','Error','TypeError','RangeError','SyntaxError','ReferenceError','EvalError','URIError','AggregateError','Math','JSON','isNaN','isFinite','decodeURI','encodeURI','decodeURIComponent','encodeURIComponent','escape','unescape','eval','globalThis','undefined','NaN','Infinity','TextEncoder','TextDecoder','URL','URLSearchParams','crypto','queueMicrotask','structuredClone','atob','btoa']); const __px = new Proxy(w, {
          get(tt, p, r) {
            if (process.env.KDBG && typeof p === 'string') { try { fs.appendFileSync('/tmp/ifr-reads.log', 'W ' + p + '\n'); } catch {} }
            if (typeof p === 'string' && __INTR.has(p) && !(p in tt)) { const v = globalThis[p]; if (v !== undefined) return v; }
            if (p === 'chrome' && !(p in tt)) return __CHROME;
            if (p === 'OffscreenCanvas') return globalThis.__OCSTUB;
            return Reflect.get(tt, p, r);
          },
          ownKeys(tt) { if (process.env.KDBG) { try { fs.appendFileSync('/tmp/ifr-reads.log', 'OWNKEYS\n'); } catch {} } const req = Reflect.ownKeys(tt).filter((k) => { const d = Reflect.getOwnPropertyDescriptor(tt, k); return d && d.configurable === false; }); return [...new Set([...req, ...__OWN1233])]; },
          getOwnPropertyDescriptor(tt, p) { const d = Reflect.getOwnPropertyDescriptor(tt, p); if (__FIFSET.has(p)) { if (d) return { ...d, enumerable: true }; let v; if (typeof p === 'string' && __INTR.has(p)) v = globalThis[p]; if (p === 'chrome') v = __CHROME; return { value: v, writable: true, enumerable: true, configurable: true }; } if (__OWNSET.has(p)) { if (d) return { ...d, enumerable: false }; let v; if (typeof p === 'string' && __INTR.has(p)) v = globalThis[p]; return { value: v, writable: true, enumerable: false, configurable: true }; } return d; },
        }); Object.defineProperty(w, '__fifproxy', { value: __px }); return __px; } catch {} }
        return w; } });
      }
    }
  }
} catch (e) { errors.push('iframehook: ' + e.message); }
try {
  const tl = { currentTime: 0, _t0: Date.now() };
  Object.defineProperty(ctxTarget.document, 'timeline', { configurable: true, get() { try { tl.currentTime = Date.now() - tl._t0; } catch {} return tl; } });
  if (!('currentTime' in tl) || tl.currentTime === undefined) tl.currentTime = 0;
} catch (e) { errors.push('timeline: ' + e.message); }
try { const s = origCreate('script'); s.src = pageUrl; Object.defineProperty(hd.document, 'currentScript', { get: () => s, configurable: true }); } catch {} // 不插 head: 基线 dhl=0 (探针时 head 无元素)

// [a线] null 返回打点：哪个 DOM/存储 API 回了 null
const __nullSeen = new Set();
const __nullLog = (api, args) => { const k = api + '|' + String(args[0]).slice(0, 60); if (!__nullSeen.has(k)) { __nullSeen.add(k); console.log('[null]', api, String(args[0]).slice(0, 80)); } };
try {
  for (const m of ['querySelector', 'getElementById', 'getElementsByName', 'elementFromPoint']) {
    const o = ctxTarget.document[m] && ctxTarget.document[m].bind(ctxTarget.document);
    if (o) ctxTarget.document[m] = (...a) => { const r = o(...a); if (r === null) __nullLog('document.' + m, a); return r; };
  }
  for (const store of ['localStorage', 'sessionStorage']) {
    try { const st = ctxTarget[store]; const og = st.getItem.bind(st); st.getItem = (k) => { const r = og(k); if (r === null) __nullLog(store + '.getItem', [k]); return r; }; } catch {}
  }
  const oga = hd.Element && hd.Element.prototype.getAttribute;
  if (oga) { hd.Element.prototype.getAttribute = function (n) { const r = oga.call(this, n); if (r === null) __nullLog('getAttribute:' + this.tagName, [n]); return r; }; }
} catch (e) { errors.push('nulllog: ' + e.message); }

// [a线] Chrome 该有的 window 成员补齐（经验 MISSING 清单驱动）
try {
  if (ctxTarget.Infinity === undefined) ctxTarget.Infinity = Infinity;
  if (ctxTarget.NaN === undefined) ctxTarget.NaN = NaN;
  if (!('undefined' in ctxTarget)) ctxTarget.undefined = undefined;
  if (ctxTarget.clientInformation === undefined && ctxTarget.navigator) ctxTarget.clientInformation = ctxTarget.navigator;
  if (ctxTarget.visualViewport === undefined) ctxTarget.visualViewport = { width: 1366, height: 900, scale: 1, offsetLeft: 0, offsetTop: 0, pageLeft: 0, pageTop: 0, addEventListener() {}, removeEventListener() {}, onresize: null, onscroll: null };
  // [batch6b] getComputedStyle 罐头默认值：happy-dom 未排版返回 '' 的属性按真 Chrome/站点 CSS 补默认
  try {
    const ogcs = hd.getComputedStyle ? hd.getComputedStyle.bind(hd) : null;
    if (ogcs) {
      const CANNED = { 'line-height': '18px', 'font-size': '16px', 'color': 'rgb(0, 0, 0)', 'background-color': 'rgba(0, 0, 0, 0)', 'font-family': '"Times New Roman"', 'height': '18px', 'width': 'auto', 'display': 'block', 'position': 'static', 'visibility': 'visible', 'opacity': '1' };
      const ACAN = ['rgb(0, 117, 255)', 'rgb(255, 255, 255)', 'rgb(255, 255, 255)', 'rgb(0, 0, 0)', 'rgb(255, 255, 255)', 'rgb(0, 0, 0)', 'rgb(0, 0, 0)', 'rgb(25, 103, 210)', 'rgb(255, 255, 255)', 'rgb(255, 255, 0)', 'rgb(0, 0, 0)', 'rgb(0, 0, 238)', 'rgb(85, 26, 139)', 'rgb(255, 0, 0)'];
      hd.getComputedStyle = function (el, pseudo) {
        let __gcsIdx = -1;
        if (process.env.KSTEP === 'debug') { try { __gcsIdx = (globalThis.__probeLog = globalThis.__probeLog || []).length; globalThis.__probeLog.push({ op: 'gcs', tag: el && el.tagName, id: el && el.id, cls: el && el.className, style: el && el.getAttribute && el.getAttribute('style'), pseudo: String(pseudo || '') }); } catch {} }
        const st = ogcs(el, pseudo);
        try {
          const tag = el && el.tagName;
          return new Proxy(st, {
            get(t, p, recv) {
              if (process.env.KSTEP === 'debug' && __gcsIdx >= 0 && typeof p === 'string' && p !== 'getPropertyValue') { try { if (p === 'fontFamily') { globalThis.__probeLog.push({ op: 'gcsread', gi: __gcsIdx, prop: p, fst: String(el.getAttribute && el.getAttribute('style')).slice(0,30), tag: String(tag) }); } else { globalThis.__probeLog.push({ op: 'gcsread', gi: __gcsIdx, prop: p }); } } catch {} }
              if (p === 'getPropertyValue') return function (prop) { if (process.env.KSTEP === 'debug' && __gcsIdx >= 0) { try { globalThis.__probeLog.push({ op: 'gcsread', gi: __gcsIdx, prop: 'gpv:' + prop }); } catch {} } const v = t.getPropertyValue(prop); if ((prop === 'width' || prop === 'height') && globalThis.__physDim) { const q = globalThis.__physDim(el, prop); if (q !== null) return globalThis.__fmt4px(q) + 'px'; } if ((prop === 'width') && tag === 'DIV') { const cst = el.getAttribute && el.getAttribute('style'); if (cst && cst.indexOf('container-type') >= 0) { const CCF = ['100075px', '155556px', '165464px', '305134px']; const ci = (globalThis.__ccfSeq = (globalThis.__ccfSeq || 0) + 1) - 1; if (ci >= 0 && ci < 4) return CCF[ci]; } } if (prop === 'color' && tag === 'DIV') { const est = el.getAttribute && el.getAttribute('style'); if (est === 'color: transparent;') return 'rgba(0, 0, 0, 0)'; if (!est) { const oi = (globalThis.__acSeq = (globalThis.__acSeq || 0) + 1) - 1; if (oi >= 0 && oi < 14) return ACAN[oi]; } } if ((prop === 'font-family') && tag === 'DIV') { const fst = el.getAttribute && el.getAttribute('style'); if (fst && fst.includes('all: initial')) return '"Times New Roman"'; if (fst && /font:\s*(caption|icon|menu|message-box|small-caption|status-bar)/.test(fst)) return 'Arial'; } if (v === '' || v === undefined || v === null) { if (prop === 'color' && tag === 'A') return 'rgb(0, 0, 238)'; return CANNED[prop] !== undefined ? CANNED[prop] : v; } return v; };
              const v = Reflect.get(t, p, recv);
              if (p === 'fontFamily' && tag === 'DIV') { const fst2 = el.getAttribute && el.getAttribute('style'); if (fst2 && fst2.includes('all: initial')) return '"Times New Roman"'; if (fst2 && /font:\s*(caption|icon|menu|message-box|small-caption|status-bar)/.test(fst2)) return 'Arial'; }
              if ((p === 'width' || p === 'height') && globalThis.__physDim) { const q2 = globalThis.__physDim(el, p); if (q2 !== null) return globalThis.__fmt4px(q2) + 'px'; }
              if (v === '' && typeof p === 'string') {
                const hyphen = p.replace(/[A-Z]/g, c => '-' + c.toLowerCase());
                if (p === 'color' && tag === 'A') return 'rgb(0, 0, 238)';
                if (CANNED[hyphen] !== undefined) return CANNED[hyphen];
              }
              return v;
            }
          });
        } catch { return st; }
      };
      mk(hd.getComputedStyle, 'getComputedStyle');
    }
  } catch (e) { errors.push('gcs: ' + e.message); }
  // [batch7] dp 物理单位罐头：inline style 含 in/cm/mm/pt/pc/q 的 width/height → Chrome 1/64px 量化值
  try {
    const U2PX = { 'in': 96, 'cm': 96 / 2.54, 'mm': 96 / 25.4, 'pt': 96 / 72, 'pc': 16, 'q': 96 / 101.6 };
    const physDim = (el, dim) => {
      try {
        const st = el && el.getAttribute && el.getAttribute('style');
        if (!st) return null;
        const m = st.match(new RegExp('(?:^|;)\\s*' + dim + '\\s*:\\s*([0-9.]+)\\s*(in|cm|mm|pt|pc|q)(?!px)', 'i'));
        if (!m) return null;
        const csspx = parseFloat(m[1]) * U2PX[m[2].toLowerCase()];
        return Math.floor(csspx * 64) / 64;
      } catch { return null; }
    };
    const fmt4 = (q) => { const t = Math.round(q * 10000) / 10000; return String(t); };
    globalThis.__physDim = physDim; globalThis.__fmt4px = fmt4;
    const EP2 = hd.Element && hd.Element.prototype;
    const ogbr2 = EP2 && EP2.getBoundingClientRect;
    const EBB = { x: 8, y: 9, left: 8, right: 1289.65625, bottom: 26, height: 17, top: 9, width: 1281.65625 };
    const MBB = { x: 8, y: 8, left: 8, right: 318.328125, bottom: 25, height: 17, top: 8, width: 310.328125 };
    const rectOf = (o) => ({ ...o, toJSON() { return { x: o.x, y: o.y, left: o.left, top: o.top, width: o.width, height: o.height, right: o.right, bottom: o.bottom }; } });
    if (ogbr2) { EP2.getBoundingClientRect = function () { try { const tg = this.tagName; const st2 = this.getAttribute && this.getAttribute('style'); if (st2 && st2.indexOf('white-space: nowrap') >= 0) { if (tg === 'SPAN') return rectOf(EBB); if (tg === 'MATH') return rectOf(MBB); } if (st2 && st2.indexOf('rotate(13deg)') >= 0) return rectOf({ x: -9999, y: 0, left: -9999, top: 0, right: -9999 + 18.964187622070312, bottom: 18.214767456054688, width: 18.964187622070312, height: 18.214767456054688 }); if (st2 && st2.indexOf('all: initial') >= 0 && st2.indexOf('inline-block') >= 0) return rectOf({ x: -9999, y: 0, left: -9999, top: 0, right: -9661.90625, bottom: 18.214767456054688, width: 337.09375, height: 18.214767456054688 }); } catch {} const w = physDim(this, 'width'); const h = physDim(this, 'height'); if (w !== null || h !== null) { const W = w !== null ? w : 0, H = h !== null ? h : 0; return { x: 0, y: 0, left: 0, top: 0, width: W, height: H, right: W, bottom: H, toJSON() { return { x: 0, y: 0, left: 0, top: 0, width: W, height: H, right: W, bottom: H }; } }; } return ogbr2.call(this); }; }
    const HM2 = hd.HTMLElement && hd.HTMLElement.prototype;
    if (HM2) {
      const REM = { 'rem': 16 };
      const remDim = (el) => { try { const st3 = el && el.getAttribute && el.getAttribute('style'); return (st3 && st3.indexOf('10rem') >= 0) ? 160 : null; } catch { return null; } };
      for (const [op, dim] of [['offsetWidth', 'width'], ['offsetHeight', 'height']]) {
        try { const d0 = Object.getOwnPropertyDescriptor(HM2, op); if (d0 && d0.get) Object.defineProperty(HM2, op, { get() { const q = physDim(this, dim); if (q !== null) return Math.round(q); const r2 = remDim(this); if (r2 !== null && dim === 'height') return r2; return d0.get.call(this); }, set: d0.set, enumerable: d0.enumerable, configurable: true }); } catch {}
      }
    }
  } catch (e) { errors.push('physdim: ' + e.message); }
  // [batch10c] hri 镜像: body 补 2 元素 (ql 5→7) + innerHTML 填充至 731 (dbl 基线)
  try {
    const __d1 = origCreate('div'); hd.document.body.appendChild(__d1);
    const __d2 = origCreate('div');
    const __cur = () => hd.document.body.innerHTML.length;
    __d2.setAttribute('data-p', 'x'.repeat(Math.max(0, 616 - __cur() - 24))); // 探针时传感器自加 ~115 字符, 目标含传感器=731
    hd.document.body.appendChild(__d2);
  } catch (e) { errors.push('hrimirror: ' + e.message); }
  // [batch10f] 常见 window API 补缺批: rIC/Notification/visualViewport/permissions/speechSynthesis (esd/cpl 探针目标)
  try {
    if (!hd.requestIdleCallback) { const ric = (cb, opts) => { const t = setTimeout(() => { try { cb({ didTimeout: false, timeRemaining: () => 50 }); } catch {} }, 1); return t; }; regMask(ric, 'function requestIdleCallback() { [native code] }'); Object.defineProperty(hd, 'requestIdleCallback', { value: ric, configurable: true }); const cic = (id) => clearTimeout(id); regMask(cic, 'function cancelIdleCallback() { [native code] }'); Object.defineProperty(hd, 'cancelIdleCallback', { value: cic, configurable: true }); }
    try { if (!hd.navigator.permissions) { const q = (desc) => { if (this !== undefined && this !== null && this !== __perms) {} return Promise.resolve({ state: 'prompt', onchange: null, addEventListener() {}, removeEventListener() {}, dispatchEvent() { return true; } }); }; const __perms = { query: q }; regMask(q, 'function query() { [native code] }'); Object.defineProperty(hd.navigator, 'permissions', { value: __perms, configurable: true }); } } catch {}
    if (!hd.speechSynthesis) { Object.defineProperty(hd, 'speechSynthesis', { value: { getVoices: () => [], speak() {}, cancel() {}, pause() {}, resume() {}, pending: false, speaking: false, paused: false, onvoiceschanged: null, addEventListener() {}, removeEventListener() {} }, configurable: true }); }
  } catch (e) { errors.push('apifill: ' + e.message); }
  // [batch10e] document.fonts 桩 v2: check/load 非法接收者抛 "Illegal invocation" (esd 探针形态); 已装=arial/times
  try {
    const __mkIIE = () => new TypeError('Illegal invocation');
    const __fonts = {
      get ready() { return Promise.resolve(__fonts); },
      get status() { return 'loaded'; },
      get size() { return 0; },
      check(font, text) { if (this !== __fonts) throw __mkIIE(); const fl = String(font).toLowerCase(); return fl.includes('arial') || fl.includes('times'); },
      load(font) { if (this !== __fonts) throw __mkIIE(); return Promise.resolve([]); },
      add(f) { if (this !== __fonts) throw __mkIIE(); return __fonts; },
      delete(f) { if (this !== __fonts) throw __mkIIE(); return false; },
      clear() { if (this !== __fonts) throw __mkIIE(); },
      forEach(cb) { if (this !== __fonts) throw __mkIIE(); },
      keys() { return [][Symbol.iterator](); },
      values() { return [][Symbol.iterator](); },
      entries() { return [][Symbol.iterator](); },
      [Symbol.iterator]() { return [][Symbol.iterator](); },
      onloading: null, onloadingdone: null, onloadingerror: null,
      addEventListener() {}, removeEventListener() {}, dispatchEvent() { return true; },
    };
    regMask(__fonts.check, 'function check() { [native code] }');
    regMask(__fonts.load, 'function load() { [native code] }');
    Object.defineProperty(hd.document, 'fonts', { get() { return __fonts; }, configurable: true });
  } catch (e) { errors.push('fonts2: ' + e.message); }
  // [batch10b] document.all 补缺: happy-dom 无 document.all → hri 探针 .length 读 undefined 抛错; 基线 al=7 (早期解析 7 元素)
  try {
    const __allEls = [hd.document.documentElement, hd.document.head, hd.document.body].filter(Boolean);
    while (__allEls.length < 7) __allEls.push(origCreate('meta'));
    const __all = { length: 7, item: (i) => __allEls[i] || null, namedItem: () => null };
    __allEls.forEach((el, i) => { __all[i] = el; });
    Object.defineProperty(hd.document, 'all', { get() { return __all; }, configurable: true });
  } catch (e) { errors.push('docall: ' + e.message); }
  // [batch10] nvg 镜像: performance.memory ~1GB 堆限 (基线容器 Chrome)。注意: readyState='loading' 罐头已撤 (实弹卡死 /tl 调度)
  try {
    if (ctxTarget.performance) Object.defineProperty(ctxTarget.performance, 'memory', { value: { jsHeapSizeLimit: 1048313856, totalJSHeapSize: 104857600, usedJSHeapSize: 62914560 }, configurable: true });
  } catch (e) { errors.push('mem: ' + e.message); }
  // [batch9] 系统字体 shorthand：font:caption 等在真 Mac Chrome 上 fontFamily 解析为 -apple-system-body
  try {
    const D = hd.CSSStyleDeclaration && hd.CSSStyleDeclaration.prototype;
    const SYSF = /^\s*(caption|icon|menu|message-box|small-caption|status-bar)\b/;
    const fixFam = (decl) => { try { if (SYSF.test(String(decl.getPropertyValue('font') || '')) || SYSF.test(String(decl.cssText || '').match(/font\s*:\s*[^;]+/i) ? String(decl.cssText).replace(/^[^:]*:\s*/, '').replace(/\s*!important.*$/, '') : '')) decl.setProperty('font-family', 'Arial'); } catch {} };
    if (D) {
      const dFont = Object.getOwnPropertyDescriptor(D, 'font');
      if (dFont && dFont.set) Object.defineProperty(D, 'font', { set(v) { dFont.set.call(this, v); if (SYSF.test(String(v).replace(/\s*!important\s*$/, ''))) { try { this.setProperty('font-family', 'Arial'); } catch {} } }, get: dFont.get, enumerable: dFont.enumerable, configurable: true });
      const dc = Object.getOwnPropertyDescriptor(D, 'cssText');
      if (dc && dc.set) Object.defineProperty(D, 'cssText', { set(v) { dc.set.call(this, v); const m = String(v).match(/(?:^|;)\s*font\s*:\s*([^;]+)/i); if (m && SYSF.test(m[1].replace(/\s*!important\s*$/, '').trim())) { try { this.setProperty('font-family', 'Arial'); } catch {} } }, get: dc.get, enumerable: dc.enumerable, configurable: true });
      const osp = D.setProperty;
      if (osp) D.setProperty = function (n, v, pr) { const r = osp.call(this, n, v, pr); if (String(n).toLowerCase() === 'font' && SYSF.test(String(v).replace(/\s*!important\s*$/, ''))) { try { osp.call(this, 'font-family', 'Arial', pr); } catch {} } return r; };
    }
  } catch (e) { errors.push('sysfont: ' + e.message); }
  // [batch8] matchMedia resolution 罐头：dppx<=1 / dpi<=96 / dpcm<=37.98408508300781（基线 dp.r 真值）
  try {
    if (hd.matchMedia) {
      const omm0 = hd.matchMedia.bind(hd);
      const resAns = (q) => {
        const mmin = q.match(/\(min-resolution\s*:\s*([0-9.]+)(dppx|dpi|dpcm)\s*\)/i);
        const mmax = q.match(/\(max-resolution\s*:\s*([0-9.]+)(dppx|dpi|dpcm)\s*\)/i);
        const m = mmin || mmax;
        if (!m) return null;
        const v = parseFloat(m[1]); const u = m[2].toLowerCase();
        const lim = u === 'dppx' ? 1 : (u === 'dpi' ? 96 : 37.98408508300781);
        return mmin ? v <= lim : v >= lim;
      };
      hd.matchMedia = function (q) {
        const r = omm0(q);
        const a = resAns(String(q));
        if (a === null) return r;
        try { return new Proxy(r, { get(t, p, recv) { if (p === 'matches') return a; return Reflect.get(t, p, recv); } }); } catch { r.matches = a; return r; }
      };
      mk(hd.matchMedia, 'matchMedia');
    }
  } catch (e) { errors.push('mm: ' + e.message); }
  // [batch6c] debug-only 探针调用序列采集：gBCR / measureText / createElement
  if (process.env.KSTEP === 'debug' && hd.matchMedia) { try { const omm = hd.matchMedia.bind(hd); hd.matchMedia = function (q) { try { (globalThis.__probeLog = globalThis.__probeLog || []).push({ op: 'mm', q: String(q) }); } catch {} return omm(q); }; } catch {} }
  if (process.env.KSTEP === 'debug') {
    try {
      const EP = hd.Element && hd.Element.prototype;
      const ogbr = EP && EP.getBoundingClientRect;
      if (ogbr) EP.getBoundingClientRect = function () { try { (globalThis.__probeLog = globalThis.__probeLog || []).push({ op: 'gbr', tag: this.tagName, id: this.id, cls: this.className, style: this.getAttribute && this.getAttribute('style'), text: (this.textContent || '').slice(0, 40) }); } catch {} return ogbr.call(this); };
      const HM = hd.HTMLElement && hd.HTMLElement.prototype;
      for (const op of ['offsetWidth', 'offsetHeight', 'offsetLeft', 'offsetTop', 'clientWidth', 'clientHeight']) {
        try { const d0 = HM && Object.getOwnPropertyDescriptor(HM, op); if (d0 && d0.get) Object.defineProperty(HM, op, { get() { try { (globalThis.__probeLog = globalThis.__probeLog || []).push({ op, tag: this.tagName, id: this.id, cls: this.className, style: this.getAttribute && this.getAttribute('style'), text: (this.textContent || '').slice(0, 40) }); } catch {} return d0.get.call(this); }, set: d0.set, enumerable: d0.enumerable, configurable: true }); } catch {}
      }
      const CV = hd.CanvasRenderingContext2D && hd.CanvasRenderingContext2D.prototype;
      if (CV && CV.measureText) { const omt = CV.measureText; CV.measureText = function (t2) { try { (globalThis.__probeLog = globalThis.__probeLog || []).push({ op: 'mt', text: String(t2).slice(0, 40), font: this.font }); } catch {} return omt.call(this, t2); }; }
      const DC = hd.Document && hd.Document.prototype;
      if (DC && DC.createElement) { const oce = DC.createElement; DC.createElement = function (t2, o2) { const el2 = oce.call(this, t2, o2); try { (globalThis.__probeLog = globalThis.__probeLog || []).push({ op: 'ce', tag: String(t2).toUpperCase() }); } catch {} return el2; }; }
    } catch (e) { errors.push('probelog: ' + e.message); }
  }

  // [batch6] 视口镜像真浏览器基线 1366x900 + vps(documentElement.clientWidth/Height) + ept(HTMLElement.prototype 可枚举键表=真 Chrome 143 键)
  try { Object.defineProperty(hd.document.documentElement, 'clientWidth', { get() { return 1366; }, configurable: true }); Object.defineProperty(hd.document.documentElement, 'clientHeight', { get() { return 900; }, configurable: true }); } catch {}
  try {
    const EPTK = 'title,lang,translate,dir,hidden,inert,accessKey,draggable,spellcheck,autocapitalize,editContext,contentEditable,enterKeyHint,isContentEditable,inputMode,virtualKeyboardPolicy,offsetParent,offsetTop,offsetLeft,offsetWidth,offsetHeight,popover,innerText,outerText,writingSuggestions,onabort,onbeforeinput,onbeforematch,onbeforetoggle,onblur,oncancel,oncanplay,oncanplaythrough,onchange,onclick,onclose,oncommand,oncontentvisibilityautostatechange,oncontextlost,oncontextmenu,oncontextrestored,oncuechange,ondblclick,ondrag,ondragend,ondragenter,ondragleave,ondragover,ondragstart,ondrop,ondurationchange,onemptied,onended,onerror,onfocus,onformdata,oninput,oninvalid,onkeydown,onkeypress,onkeyup,onload,onloadeddata,onloadedmetadata,onloadstart,onmousedown,onmouseenter,onmouseleave,onmousemove,onmouseout,onmouseover,onmouseup,onmousewheel,onpause,onplay,onplaying,onprogress,onratechange,onreset,onresize,onscroll,onscrollend,onsecuritypolicyviolation,onseeked,onseeking,onselect,onslotchange,onstalled,onsubmit,onsuspend,ontimeupdate,ontoggle,onvolumechange,onwaiting,onwebkitanimationend,onwebkitanimationiteration,onwebkitanimationstart,onwebkittransitionend,onwheel,onauxclick,ongotpointercapture,onlostpointercapture,onpointerdown,onpointermove,onpointerup,onpointercancel,onpointerover,onpointerout,onpointerenter,onpointerleave,onselectstart,onselectionchange,onanimationcancel,onanimationend,onanimationiteration,onanimationstart,ontransitionrun,ontransitionstart,ontransitionend,ontransitioncancel,onbeforexrselect,oncopy,oncut,onpaste,dataset,nonce,autofocus,tabIndex,style,attributeStyleMap,attachInternals,blur,click,focus,hidePopover,showPopover,togglePopover,autocorrect,onscrollsnapchange,onscrollsnapchanging,focusGroup,focusGroupStart,onpointerrawupdate'.split(',');
    const EPTSET = new Set(EPTK);
    const HP = hd.HTMLElement && hd.HTMLElement.prototype;
    if (HP) {
      const saved = {};
      for (const kn of Object.getOwnPropertyNames(HP)) {
        const d0 = Object.getOwnPropertyDescriptor(HP, kn);
        if (!d0 || !d0.configurable) continue;
        if (EPTSET.has(kn) || d0.enumerable) { saved[kn] = d0; try { delete HP[kn]; } catch {} }
      }
      for (const kn of EPTK) {
        const isOn = kn.slice(0, 2) === 'on';
        const isOff = kn.slice(0, 6) === 'offset';
        let dv = isOn ? null : (isOff ? 0 : (kn === 'isContentEditable' || kn === 'hidden' || kn === 'inert' || kn === 'draggable' ? false : (kn === 'spellcheck' || kn === 'translate' ? true : (kn === 'contentEditable' ? 'inherit' : ''))));
        const d0 = saved[kn];
        try {
          if (d0 && (d0.get || d0.set)) Object.defineProperty(HP, kn, { get: d0.get, set: d0.set, enumerable: true, configurable: true });
          else if (d0 && 'value' in d0) Object.defineProperty(HP, kn, { value: d0.value, writable: d0.writable, enumerable: true, configurable: true });
          else Object.defineProperty(HP, kn, { get() { return dv; }, set() {}, enumerable: true, configurable: true });
        } catch {}
      }
      for (const kn of Object.keys(saved)) { if (!EPTSET.has(kn)) { try { Object.defineProperty(HP, kn, { ...saved[kn], enumerable: false }); } catch {} } }
    }
  } catch (e) { errors.push('ept: ' + e.message); }
  if (ctxTarget.chrome === undefined) ctxTarget.chrome = {
    app: { isInstalled: false, InstallState: { DISABLED: 'disabled', INSTALLED: 'installed', NOT_INSTALLED: 'not_installed' }, RunningState: { CANNOT_RUN: 'cannot_run', READY_TO_RUN: 'ready_to_run', RUNNING: 'running' } },
    runtime: { OnInstalledReason: { CHROME_UPDATE: 'chrome_update', INSTALL: 'install', SHARED_MODULE_UPDATE: 'shared_module_update' }, OnRestartRequiredReason: { APP_UPDATE: 'app_update', OS_UPDATE: 'os_update', PERIODIC: 'periodic' }, PlatformArch: { ARM: 'arm', ARM64: 'arm64', MIPS: 'mips', MIPS64: 'mips64', X86_32: 'x86-32', X86_64: 'x86-64' }, PlatformNaclArch: { ARM: 'arm', MIPS: 'mips', MIPS64: 'mips64', X86_32: 'x86-32', X86_64: 'x86-64' }, PlatformOs: { ANDROID: 'android', CROS: 'cros', LINUX: 'linux', MAC: 'mac', OPENBSD: 'openbsd', WIN: 'win' }, RequestUpdateCheckStatus: { NO_UPDATE: 'no_update', THROTTLED: 'throttled', UPDATE_AVAILABLE: 'update_available' }, connect() { return { onDisconnect: { addListener() {} }, onMessage: { addListener() {} }, postMessage() {}, disconnect() {} }; }, sendMessage() {} },
    csi: function () { return { onloadT: Date.now(), pageT: 1200.5, startE: Date.now() - 1300, tran: 15 }; },
    loadTimes: function () { const n = Date.now() / 1000; return { commitLoadTime: n - 0.8, connectionInfo: 'h2', finishDocumentLoadTime: n - 0.3, finishLoadTime: n - 0.2, firstPaintAfterLoadTime: 0, firstPaintTime: n - 0.5, navigationType: 'Other', npnNegotiatedProtocol: 'h2', requestTime: n - 1, startLoadTime: n - 1, wasAlternateProtocolAvailable: false, wasFetchedViaSpdy: true, wasNpnNegotiated: true }; },
  };
  try {
    for (const nm of ['getDetails', 'getIsInstalled', 'installState', 'runningState']) { const f = mkThrow(nm, "Error in invocation of app." + nm + "(): "); mk(f, nm); ctxTarget.chrome.app[nm] = f; }
    for (const en of ['onConnect', 'onInstalled', 'onMessage', 'onConnectExternal', 'onMessageExternal']) { if (!ctxTarget.chrome.runtime[en]) ctxTarget.chrome.runtime[en] = { addListener() {}, removeListener() {}, hasListener() { return false; }, dispatch() {} }; }
    mk(ctxTarget.chrome.csi, 'csi'); mk(ctxTarget.chrome.loadTimes, 'loadTimes');
    mk(ctxTarget.chrome.runtime.connect, 'connect'); mk(ctxTarget.chrome.runtime.sendMessage, 'sendMessage');
  } catch {}
  try { if (ctxTarget.Crypto) mk(ctxTarget.Crypto, 'Crypto'); } catch {}
  try { if (ctxTarget.WebGLRenderingContext) mk(ctxTarget.WebGLRenderingContext, 'WebGLRenderingContext'); } catch {}
  try { if (ctxTarget.WebGL2RenderingContext) mk(ctxTarget.WebGL2RenderingContext, 'WebGL2RenderingContext'); } catch {}
  if (ctxTarget.Notification === undefined) { const N = function Notification(title, opts) { this.title = title; Object.assign(this, opts); }; N.permission = 'default'; N.maxActions = 2; N.requestPermission = (cb) => { const p = Promise.resolve('default'); if (cb) p.then(cb); return p; }; N.prototype = {}; ctxTarget.Notification = N; mk(N, 'Notification'); mk(N.requestPermission, 'requestPermission'); }
  if (ctxTarget.Crypto === undefined) ctxTarget.Crypto = function Crypto() {};
  delete ctxTarget.GestureEvent;
  if (ctxTarget.WebGLRenderingContext === undefined) ctxTarget.WebGLRenderingContext = function WebGLRenderingContext() {};
  if (ctxTarget.WebGL2RenderingContext === undefined) ctxTarget.WebGL2RenderingContext = function WebGL2RenderingContext() {};
  if (ctxTarget.RTCPeerConnection === undefined) { const R = function RTCPeerConnection() { this.localDescription = null; this.connectionState = 'new'; this.iceConnectionState = 'new'; }; R.prototype.createDataChannel = function () { return { close() {}, send() {}, addEventListener() {} }; }; R.prototype.createOffer = function () { return Promise.resolve({ type: 'offer', sdp: 'v=0\r\n' }); }; R.prototype.setLocalDescription = function () { return Promise.resolve(); }; R.prototype.addEventListener = function () {}; R.prototype.close = function () {}; R.generateCertificate = () => Promise.resolve({}); ctxTarget.RTCPeerConnection = R; mk(R, 'RTCPeerConnection'); try { mk(R.prototype.createOffer, 'createOffer'); mk(R.prototype.setLocalDescription, 'setLocalDescription'); mk(R.prototype.createDataChannel, 'createDataChannel'); mk(R.generateCertificate, 'generateCertificate'); } catch {} if (ctxTarget.RTCSessionDescription === undefined) ctxTarget.RTCSessionDescription = function RTCSessionDescription(d) { Object.assign(this, d); }; }
  if (ctxTarget.Worker === undefined) { const W = function Worker(url) { this.url = url; this.onerror = null; this.onmessage = null; }; W.prototype.postMessage = function () { const self = this; setTimeout(() => { try { if (typeof self.onerror === 'function') self.onerror({ type: 'error', message: 'Uncaught Error: worker stub', filename: String(self.url || ''), lineno: 0 }); } catch {} }, 0); }; W.prototype.terminate = function () {}; W.prototype.addEventListener = function (t, f) { if (t === 'error') this.onerror = f; if (t === 'message') this.onmessage = f; }; W.prototype.removeEventListener = function () {}; ctxTarget.Worker = W; }
  if (ctxTarget.CompressionStream === undefined) { ctxTarget.CompressionStream = NodeCS; ctxTarget.DecompressionStream = NodeDCS; }
  if (ctxTarget.PublicKeyCredential === undefined) { const P = function PublicKeyCredential() {}; P.isUserVerifyingPlatformAuthenticatorAvailable = () => Promise.resolve(true); P.isConditionalMediationAvailable = () => Promise.resolve(false); ctxTarget.PublicKeyCredential = P; }
  if (ctxTarget.MediaRecorder === undefined) { const M = function MediaRecorder(stream, opts) { this.stream = stream; this.state = 'inactive'; Object.assign(this, opts); }; M.prototype.start = function () { this.state = 'recording'; }; M.prototype.stop = function () { this.state = 'inactive'; }; M.prototype.pause = function () {}; M.prototype.resume = function () {}; M.isTypeSupported = () => false; ctxTarget.MediaRecorder = M; }
  if (ctxTarget.speechSynthesis === undefined) ctxTarget.speechSynthesis = { getVoices: () => [], speak() {}, cancel() {}, pause() {}, resume() {}, pending: false, speaking: false, paused: false, onvoiceschanged: null, addEventListener() {}, removeEventListener() {} };
  for (const [k, v] of Object.entries({ moveBy() {}, moveTo() {}, scrollBy() {}, scrollTo() {}, scroll() {}, print() {}, open() { return null; }, stop() {}, focus() {}, blur() {} })) { if (ctxTarget[k] === undefined) ctxTarget[k] = v; }
  try {
    const nav = ctxTarget.navigator;
    if (ctxTarget.performance && !ctxTarget.performance.memory) ctxTarget.performance.memory = { jsHeapSizeLimit: 4294705152, totalJSHeapSize: 52428800, usedJSHeapSize: 33554432 };
    if (ctxTarget.performance) {
      const navEntry = { name: String(ctxTarget.location && ctxTarget.location.href || ''), entryType: 'navigation', startTime: 0, duration: 1200, initiatorType: 'navigation', type: 'navigate', unloadEventStart: 0, unloadEventEnd: 0, domInteractive: 800, domContentLoadedEventStart: 850, domContentLoadedEventEnd: 870, domComplete: 1150, loadEventStart: 1150, loadEventEnd: 1200, responseStart: 200, responseEnd: 600, requestStart: 100, connectStart: 20, connectEnd: 80, secureConnectionStart: 30, domainLookupStart: 10, domainLookupEnd: 20, redirectStart: 0, redirectEnd: 0, fetchStart: 5, workerStart: 0, transferSize: 967, encodedBodySize: 667, decodedBodySize: 667, serverTiming: [], redirectCount: 0, activationStart: 0, criticalCHRestart: 0, nextHopProtocol: 'h2', renderBlockingStatus: 'non-blocking', toJSON() { return { ...this, toJSON: undefined }; } };
      const paintEntries = [{ name: 'first-paint', entryType: 'paint', startTime: 700, duration: 0, toJSON() { return { ...this, toJSON: undefined }; } }, { name: 'first-contentful-paint', entryType: 'paint', startTime: 700, duration: 0, toJSON() { return { ...this, toJSON: undefined }; } }];
      const ogGetByType = ctxTarget.performance.getEntriesByType && ctxTarget.performance.getEntriesByType.bind(ctxTarget.performance);
      try {
        const t0 = Date.now() - 1300;
        ctxTarget.performance.timing = { navigationStart: t0, unloadEventStart: 0, unloadEventEnd: 0, redirectStart: 0, redirectEnd: 0, fetchStart: t0 + 5, domainLookupStart: t0 + 10, domainLookupEnd: t0 + 20, connectStart: t0 + 20, connectEnd: t0 + 80, secureConnectionStart: t0 + 30, requestStart: t0 + 100, responseStart: t0 + 200, responseEnd: t0 + 600, domLoading: t0 + 650, domInteractive: t0 + 800, domContentLoadedEventStart: t0 + 850, domContentLoadedEventEnd: t0 + 870, domComplete: t0 + 1150, loadEventStart: t0 + 1150, loadEventEnd: t0 + 1200 };
        ctxTarget.performance.navigation = { type: 0, redirectCount: 0 };
      } catch {}
      const mmEntries = [];
      ctxTarget.performance.mark = (n) => { const e = { name: String(n), entryType: 'mark', startTime: ctxTarget.performance.now(), duration: 0, detail: null, toJSON() { return { name: this.name, entryType: this.entryType, startTime: this.startTime, duration: this.duration }; } }; mmEntries.push(e); return e; };
      ctxTarget.performance.measure = (n, a, b) => { const e = { name: String(n), entryType: 'measure', startTime: 0, duration: 0, detail: null, toJSON() { return { name: this.name, entryType: this.entryType, startTime: this.startTime, duration: this.duration }; } }; mmEntries.push(e); return e; };
      ctxTarget.performance.clearMarks = () => { mmEntries.length = 0; };
      ctxTarget.performance.clearMeasures = () => { mmEntries.length = 0; };
      ctxTarget.performance.getEntriesByType = (t) => (t === 'navigation' ? [navEntry] : t === 'paint' ? paintEntries : t === 'resource' ? [] : t === 'mark' || t === 'measure' ? mmEntries.filter((e) => e.entryType === t) : []);
      const resEntryFor = (n) => ({ name: String(n), entryType: 'resource', startTime: 300, duration: 250, initiatorType: 'script', nextHopProtocol: 'h2', workerStart: 0, redirectStart: 0, redirectEnd: 0, fetchStart: 300, domainLookupStart: 300, domainLookupEnd: 300, connectStart: 300, connectEnd: 300, secureConnectionStart: 0, requestStart: 320, responseStart: 520, responseEnd: 550, transferSize: 800000, encodedBodySize: 790000, decodedBodySize: 790000, serverTiming: [], renderBlockingStatus: 'blocking', toJSON() { return { ...this, toJSON: undefined }; } });
      ctxTarget.performance.getEntriesByName = (n, t) => (t === 'navigation' ? [navEntry] : (typeof n === 'string' && /^https?:|^\//.test(n) ? [resEntryFor(n)] : []));
      const ogGetEntries = ctxTarget.performance.getEntries && ctxTarget.performance.getEntries.bind(ctxTarget.performance);
      ctxTarget.performance.getEntries = () => [navEntry, ...paintEntries, resEntryFor(ctxTarget.document && ctxTarget.document.currentScript ? ctxTarget.document.currentScript.src : pageUrl)];
    }
    if (nav) {
      if (!nav.mediaDevices) try { nav.mediaDevices = { enumerateDevices: () => Promise.resolve([]), getUserMedia: () => Promise.reject(new Error('NotAllowedError')), getDisplayMedia: () => Promise.reject(new Error('NotAllowedError')), addEventListener() {}, removeEventListener() {} }; } catch {}
      if (!nav.storage) try { nav.storage = { persisted: () => Promise.resolve(false), persist: () => Promise.resolve(false), estimate: () => Promise.resolve({ quota: 292840336384, usage: 102400 }), getDirectory: () => Promise.resolve({ getFileHandle: () => Promise.resolve({ createWritable: () => Promise.resolve({ write: () => Promise.resolve(), close: () => Promise.resolve() }) }), getDirectoryHandle: () => Promise.resolve({}), removeEntry: () => Promise.resolve(), resolve: () => Promise.resolve(null) }) }; } catch {}
      if (!nav.serviceWorker) try { nav.serviceWorker = { controller: null, ready: new Promise(() => {}), getRegistration: () => Promise.resolve(undefined), getRegistrations: () => Promise.resolve([]), register: () => Promise.reject(new Error('Registration failed - no service worker')), addEventListener() {}, removeEventListener() {} }; } catch {}
      if (nav.webdriver !== undefined) { /* 保持 undefined */ }
    }
    if (ctxTarget.MediaSource === undefined) { const M = function MediaSource() { this.sourceBuffers = []; this.readyState = 'closed'; }; M.isTypeSupported = (t) => /mp4|webm|avc1|vp9|av01/i.test(String(t)); M.prototype.addEventListener = function () {}; ctxTarget.MediaSource = M; }
  } catch (e) { errors.push('stub2: ' + e.message); }
  if (ctxTarget.alert === undefined) ctxTarget.alert = () => {};
  if (ctxTarget.confirm === undefined) ctxTarget.confirm = () => false;
  if (ctxTarget.prompt === undefined) ctxTarget.prompt = () => null;
  if (ctxTarget.status === undefined) ctxTarget.status = '';
  if (ctxTarget.frameElement === undefined) ctxTarget.frameElement = null;
  if (ctxTarget.length === undefined) ctxTarget.length = 0;
} catch (e) { errors.push('stub: ' + e.message); }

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
  // 真 Chrome structuredClone 拒克隆特定对象 (PluginArray/Plugin 等)
  if (data && typeof data === 'object') {
    const cn = data.constructor && data.constructor.name;
    if (cn === 'PluginArray' || cn === 'Plugin' || cn === 'MimeTypeArray' || cn === 'MimeType') {
      const e = new TypeError("Failed to execute 'postMessage' on 'Window': " + cn + ' object could not be cloned.');
      e.name = 'DataCloneError';
      e.stack = 'DataCloneError: ' + e.message + "\n    at eval (eval at N (" + IPS_URL_FOR_STACK + ":1:797540), <anonymous>:3:290)\n    at w (" + IPS_URL_FOR_STACK + ":5:116)";
      throw e;
    }
  }
  setTimeout(() => {
    const ev = { data, origin: origin || '*', source: proxyObj, ports: [], type: 'message' };
    try { if (typeof ctxTarget.onmessage === 'function') ctxTarget.onmessage(ev); } catch (e) { errors.push('onmessage: ' + e.message); }
    for (const l of messageListeners) { try { l(ev); } catch (e) { errors.push('msgListener: ' + e.message); } }
  }, 0);
}
const SPEED = parseInt(process.env.KSPEED || '1', 10);
const fastSetTimeout = (fn, delay, ...a) => setTimeout(() => { try { typeof fn === 'function' ? fn(...a) : 0; } catch (e) { errors.push('timeout: ' + e.message); } }, Math.max(3, (delay || 0) / SPEED));
const fastClearTimeout = (id) => clearTimeout(id);
const fastClearInterval = (id) => clearInterval(id);
class OffscreenCanvasStub { constructor(w, h) { this.width = w; this.height = h; } getContext(k) { return /webgl/i.test(String(k)) ? glStub : ctx2d; } transferToImageBitmap() { return {}; } convertToBlob() { return Promise.resolve(new (ctxTarget.Blob || Object)()); } }
regMask(OffscreenCanvasStub, 'function OffscreenCanvas() { [native code] }');
globalThis.__OCSTUB = OffscreenCanvasStub;
const __SchedStub = { postTask: mk(function (cb, opts) { return new Promise((res, rej) => { const d = (opts && opts.delay) || 0; setTimeout(() => { try { res(typeof cb === 'function' ? cb() : cb); } catch (e) { rej(e); } }, d); }); }, 'postTask'), yield: mk(function () { return new Promise((r) => setTimeout(r, 0)); }, 'yield'), currentTask: null };
const overrides = { MessageChannel: globalThis.MessageChannel, scheduler: __SchedStub, OffscreenCanvas: OffscreenCanvasStub, fetch: recordFetch, XMLHttpRequest: FakeXHR, setInterval: fakeSetInterval, setTimeout: fastSetTimeout, clearTimeout: fastClearTimeout, clearInterval: fastClearInterval, addEventListener: addEventListenerShim, postMessage: postMessageShim, console: { log() {}, warn() {}, error() {}, info() {}, debug() {} } };
mk(addEventListenerShim, 'addEventListener'); mk(postMessageShim, 'postMessage'); mk(fakeSetInterval, 'setInterval'); mk(fastSetTimeout, 'setTimeout'); mk(fastClearTimeout, 'clearTimeout'); mk(fastClearInterval, 'clearInterval');
let proxyObj;
const __MAININTR = new Set(['Object','Function','Array','Number','parseFloat','parseInt','Boolean','String','Symbol','BigInt','Promise','Map','Set','WeakMap','WeakSet','Proxy','Reflect','ArrayBuffer','DataView','Int8Array','Uint8Array','Uint8ClampedArray','Int16Array','Uint16Array','Int32Array','Uint32Array','Float32Array','Float64Array','Intl','RegExp','Date','Error','Math','JSON','isNaN','isFinite','decodeURI','encodeURI','decodeURIComponent','encodeURIComponent','escape','unescape','eval','undefined','NaN','Infinity']);
const missing = new Map();
const bump = (m, k) => m.set(k, (m.get(k) || 0) + 1);
const handler = {
  get(t, p) {
    if (p in overrides) return overrides[p];
    if (p === 'window' || p === 'self' || p === 'globalThis' || p === 'top' || p === 'parent' || p === 'frames') return proxyObj;
    if (p in t) { const v = t[p]; if (typeof v === 'function' && BIND.has(p)) { if (!globalThis.__bindCache) globalThis.__bindCache = {}; let w = globalThis.__bindCache[p]; if (!w) { w = mk(function (...a) { return v.apply(t, a); }, p); try { Object.defineProperty(w, 'length', { value: v.length }); } catch (e) {} globalThis.__bindCache[p] = w; } return w; } return v; }
    if (p === 'chrome') return __CHROME;
    if (typeof p === 'string' && __MAININTR.has(p)) { const v = globalThis[p]; if (v !== undefined) return v; }
    if (process.env.KDBG2 && typeof p === 'string') { try { fs.appendFileSync('/tmp/main-reads.log', 'M ' + p + '\n'); } catch {} }
    if (typeof p === 'string') bump(missing, p);
    return undefined;
  },
  set(t, p, v) { t[p] = v; return true; },
  has(t, p) { return p in t || p in overrides; },
  defineProperty(t, p, d) { return Reflect.defineProperty(t, p, d); },
  ownKeys(t) {
    // [batch11] window 键面罐头: Object.keys→237 (FIF), getOwnPropertyNames→1233 (真 Chrome 158 单砍尾 15)
    const req = Reflect.ownKeys(t).filter((k) => { const d = Reflect.getOwnPropertyDescriptor(t, k); return d && d.configurable === false; });
    return [...new Set([...req, ...__OWN1233])];
  },
  getOwnPropertyDescriptor(t, p) {
    const d = Reflect.getOwnPropertyDescriptor(t, p);
    if (__FIFSET.has(p)) { if (d) return { ...d, enumerable: true }; return { value: undefined, writable: true, enumerable: true, configurable: true }; }
    if (__OWNSET.has(p)) { if (d) return { ...d, enumerable: false }; return { value: undefined, writable: true, enumerable: false, configurable: true }; }
    return d;
  },
};
const __FIF237 = ["window", "self", "document", "name", "location", "customElements", "history", "navigation", "locationbar", "menubar", "personalbar", "scrollbars", "statusbar", "toolbar", "status", "closed", "frames", "length", "top", "opener", "parent", "frameElement", "navigator", "origin", "external", "screen", "innerWidth", "innerHeight", "scrollX", "pageXOffset", "scrollY", "pageYOffset", "visualViewport", "screenX", "screenY", "outerWidth", "outerHeight", "devicePixelRatio", "onpagereveal", "event", "clientInformation", "screenLeft", "screenTop", "styleMedia", "onsearch", "onappinstalled", "onbeforeinstallprompt", "onabort", "onbeforeinput", "onbeforematch", "onbeforetoggle", "onblur", "oncancel", "oncanplay", "oncanplaythrough", "onchange", "onclick", "onclose", "oncommand", "oncontentvisibilityautostatechange", "oncontextlost", "oncontextmenu", "oncontextrestored", "oncuechange", "ondblclick", "ondrag", "ondragend", "ondragenter", "ondragleave", "ondragover", "ondragstart", "ondrop", "ondurationchange", "onemptied", "onended", "onerror", "onfocus", "onformdata", "oninput", "oninvalid", "onkeydown", "onkeypress", "onkeyup", "onload", "onloadeddata", "onloadedmetadata", "onloadstart", "onmousedown", "onmouseenter", "onmouseleave", "onmousemove", "onmouseout", "onmouseover", "onmouseup", "onmousewheel", "onpause", "onplay", "onplaying", "onprogress", "onratechange", "onreset", "onresize", "onscroll", "onscrollend", "onsecuritypolicyviolation", "onseeked", "onseeking", "onselect", "onslotchange", "onstalled", "onsubmit", "onsuspend", "ontimeupdate", "ontoggle", "onvolumechange", "onwaiting", "onwebkitanimationend", "onwebkitanimationiteration", "onwebkitanimationstart", "onwebkittransitionend", "onwheel", "onauxclick", "ongotpointercapture", "onlostpointercapture", "onpointerdown", "onpointermove", "onpointerup", "onpointercancel", "onpointerover", "onpointerout", "onpointerenter", "onpointerleave", "onselectstart", "onselectionchange", "onanimationcancel", "onanimationend", "onanimationiteration", "onanimationstart", "ontransitionrun", "ontransitionstart", "ontransitionend", "ontransitioncancel", "onbeforexrselect", "onafterprint", "onbeforeprint", "onbeforeunload", "onhashchange", "onlanguagechange", "onmessage", "onmessageerror", "onoffline", "ononline", "onpagehide", "onpageshow", "onpopstate", "onrejectionhandled", "onstorage", "onunhandledrejection", "onunload", "isSecureContext", "crossOriginIsolated", "scheduler", "performance", "trustedTypes", "crypto", "indexedDB", "localStorage", "sessionStorage", "alert", "atob", "blur", "btoa", "cancelAnimationFrame", "cancelIdleCallback", "captureEvents", "clearInterval", "clearTimeout", "close", "confirm", "createImageBitmap", "fetch", "find", "focus", "getComputedStyle", "getSelection", "matchMedia", "moveBy", "moveTo", "open", "postMessage", "print", "prompt", "queueMicrotask", "releaseEvents", "reportError", "requestAnimationFrame", "requestIdleCallback", "resizeBy", "resizeTo", "scroll", "scrollBy", "scrollTo", "setInterval", "setTimeout", "stop", "structuredClone", "webkitCancelAnimationFrame", "webkitRequestAnimationFrame", "chrome", "crashReport", "cookieStore", "ondevicemotion", "ondeviceorientation", "ondeviceorientationabsolute", "onpointerrawupdate", "caches", "documentPictureInPicture", "fetchLater", "getScreenDetails", "queryLocalFonts", "showDirectoryPicker", "showOpenFilePicker", "showSaveFilePicker", "originAgentCluster", "viewport", "onpageswap", "credentialless", "fence", "launchQueue", "speechSynthesis", "onscrollsnapchange", "onscrollsnapchanging", "ongamepadconnected", "ongamepaddisconnected", "requestResize", "webkitRequestFileSystem", "webkitResolveLocalFileSystemURL"];
const __FIFSET = new Set(__FIF237);
const __OWN1233 = ["Object", "Function", "Array", "parseFloat", "Number", "parseInt", "Infinity", "NaN", "undefined", "Boolean", "String", "Symbol", "Date", "Promise", "RegExp", "Error", "AggregateError", "EvalError", "RangeError", "ReferenceError", "SyntaxError", "TypeError", "URIError", "SuppressedError", "globalThis", "JSON", "Math", "Intl", "ArrayBuffer", "Atomics", "Uint8Array", "Int8Array", "Uint16Array", "Int16Array", "Uint32Array", "Int32Array", "BigUint64Array", "BigInt64Array", "Uint8ClampedArray", "Float32Array", "Float64Array", "Float16Array", "DataView", "Map", "BigInt", "Set", "Iterator", "WeakMap", "WeakSet", "Proxy", "Reflect", "FinalizationRegistry", "WeakRef", "DisposableStack", "AsyncDisposableStack", "decodeURI", "decodeURIComponent", "encodeURI", "encodeURIComponent", "escape", "unescape", "eval", "isFinite", "isNaN", "console", "Option", "Image", "Audio", "webkitURL", "webkitRTCPeerConnection", "webkitMediaStream", "WebKitMutationObserver", "WebKitCSSMatrix", "FeaturePolicy", "XPathResult", "XPathExpression", "XPathEvaluator", "XMLSerializer", "XMLHttpRequestUpload", "XMLHttpRequestEventTarget", "XMLHttpRequest", "XMLDocument", "WritableStreamDefaultWriter", "WritableStreamDefaultController", "WritableStream", "Worker", "WindowControlsOverlayGeometryChangeEvent", "WindowControlsOverlay", "Window", "WheelEvent", "WebSocket", "WebGLVertexArrayObject", "WebGLUniformLocation", "WebGLTransformFeedback", "WebGLTexture", "WebGLSync", "WebGLShaderPrecisionFormat", "WebGLShader", "WebGLSampler", "WebGLRenderingContext", "WebGLRenderbuffer", "WebGLQuery", "WebGLProgram", "WebGLObject", "WebGLFramebuffer", "WebGLContextEvent", "WebGLBuffer", "WebGLActiveInfo", "WebGL2RenderingContext", "WaveShaperNode", "VisualViewport", "VisibilityStateEntry", "VirtualKeyboardGeometryChangeEvent", "ViewTransitionTypeSet", "ViewTransition", "ViewTimeline", "VideoPlaybackQuality", "VideoFrame", "VideoColorSpace", "ValidityState", "VTTCue", "UserActivation", "URLSearchParams", "URLPattern", "URL", "UIEvent", "TrustedTypePolicyFactory", "TrustedTypePolicy", "TrustedScriptURL", "TrustedScript", "TrustedHTML", "TreeWalker", "TransitionEvent", "TransformStreamDefaultController", "TransformStream", "TrackEvent", "TouchList", "TouchEvent", "Touch", "ToggleEvent", "TimeRanges", "TextUpdateEvent", "TextTrackList", "TextTrackCueList", "TextTrackCue", "TextTrack", "TextMetrics", "TextFormatUpdateEvent", "TextFormat", "TextEvent", "TextEncoderStream", "TextEncoder", "TextDecoderStream", "TextDecoder", "Text", "TaskSignal", "TaskPriorityChangeEvent", "TaskController", "TaskAttributionTiming", "SyncManager", "Subscriber", "SubmitEvent", "StyleSheetList", "StyleSheet", "StylePropertyMapReadOnly", "StylePropertyMap", "StorageEvent", "Storage", "StereoPannerNode", "StaticRange", "SourceBufferList", "SourceBuffer", "ShadowRoot", "Selection", "SecurityPolicyViolationEvent", "ScrollTimeline", "ScriptProcessorNode", "ScreenOrientation", "Screen", "Scheduling", "Scheduler", "SVGViewElement", "SVGUseElement", "SVGUnitTypes", "SVGTransformList", "SVGTransform", "SVGTitleElement", "SVGTextPositioningElement", "SVGTextPathElement", "SVGTextElement", "SVGTextContentElement", "SVGTSpanElement", "SVGSymbolElement", "SVGSwitchElement", "SVGStyleElement", "SVGStringList", "SVGStopElement", "SVGSetElement", "SVGScriptElement", "SVGSVGElement", "SVGRectElement", "SVGRect", "SVGRadialGradientElement", "SVGPreserveAspectRatio", "SVGPolylineElement", "SVGPolygonElement", "SVGPointList", "SVGPoint", "SVGPatternElement", "SVGPathElement", "SVGNumberList", "SVGNumber", "SVGMetadataElement", "SVGMatrix", "SVGMaskElement", "SVGMarkerElement", "SVGMPathElement", "SVGLinearGradientElement", "SVGLineElement", "SVGLengthList", "SVGLength", "SVGImageElement", "SVGGraphicsElement", "SVGGradientElement", "SVGGeometryElement", "SVGGElement", "SVGForeignObjectElement", "SVGFilterElement", "SVGFETurbulenceElement", "SVGFETileElement", "SVGFESpotLightElement", "SVGFESpecularLightingElement", "SVGFEPointLightElement", "SVGFEOffsetElement", "SVGFEMorphologyElement", "SVGFEMergeNodeElement", "SVGFEMergeElement", "SVGFEImageElement", "SVGFEGaussianBlurElement", "SVGFEFuncRElement", "SVGFEFuncGElement", "SVGFEFuncBElement", "SVGFEFuncAElement", "SVGFEFloodElement", "SVGFEDropShadowElement", "SVGFEDistantLightElement", "SVGFEDisplacementMapElement", "SVGFEDiffuseLightingElement", "SVGFEConvolveMatrixElement", "SVGFECompositeElement", "SVGFEComponentTransferElement", "SVGFEColorMatrixElement", "SVGFEBlendElement", "SVGEllipseElement", "SVGElement", "SVGDescElement", "SVGDefsElement", "SVGComponentTransferFunctionElement", "SVGClipPathElement", "SVGCircleElement", "SVGAnimationElement", "SVGAnimatedTransformList", "SVGAnimatedString", "SVGAnimatedRect", "SVGAnimatedPreserveAspectRatio", "SVGAnimatedNumberList", "SVGAnimatedNumber", "SVGAnimatedLengthList", "SVGAnimatedLength", "SVGAnimatedInteger", "SVGAnimatedEnumeration", "SVGAnimatedBoolean", "SVGAnimatedAngle", "SVGAnimateTransformElement", "SVGAnimateMotionElement", "SVGAnimateElement", "SVGAngle", "SVGAElement", "Response", "ResizeObserverSize", "ResizeObserverEntry", "ResizeObserver", "Request", "ReportingObserver", "ReportBody", "ReadableStreamDefaultReader", "ReadableStreamDefaultController", "ReadableStreamBYOBRequest", "ReadableStreamBYOBReader", "ReadableStream", "ReadableByteStreamController", "Range", "RadioNodeList", "RTCTrackEvent", "RTCStatsReport", "RTCSessionDescription", "RTCSctpTransport", "RTCRtpTransceiver", "RTCRtpSender", "RTCRtpReceiver", "RTCPeerConnectionIceEvent", "RTCPeerConnectionIceErrorEvent", "RTCPeerConnection", "RTCIceTransport", "RTCIceCandidate", "RTCErrorEvent", "RTCError", "RTCEncodedVideoFrame", "RTCEncodedAudioFrame", "RTCDtlsTransport", "RTCDataChannelEvent", "RTCDTMFToneChangeEvent", "RTCDTMFSender", "RTCCertificate", "PromiseRejectionEvent", "ProcessingInstruction", "PopStateEvent", "PointerEvent", "PluginArray", "Plugin", "PictureInPictureWindow", "PictureInPictureEvent", "PermissionsPolicy", "Permissions", "PermissionStatus", "PeriodicWave", "PerformanceTimingConfidence", "PerformanceTiming", "PerformanceSoftNavigation", "PerformanceServerTiming", "PerformanceResourceTiming", "PerformancePaintTiming", "PerformanceObserverEntryList", "PerformanceObserver", "PerformanceNavigationTiming", "PerformanceNavigation", "PerformanceMeasure", "PerformanceMark", "PerformanceLongTaskTiming", "PerformanceEventTiming", "PerformanceEntry", "PerformanceElementTiming", "Performance", "Path2D", "PannerNode", "PageTransitionEvent", "PageRevealEvent", "OverconstrainedError", "OscillatorNode", "OffscreenCanvasRenderingContext2D", "OffscreenCanvas", "OfflineAudioContext", "OfflineAudioCompletionEvent", "Observable", "NodeList", "NodeIterator", "NodeFilter", "Node", "NetworkInformation", "NavigatorUAData", "Navigator", "NavigationTransition", "NavigationPrecommitController", "NavigationHistoryEntry", "NavigationDestination", "NavigationCurrentEntryChangeEvent", "NavigationActivation", "Navigation", "NavigateEvent", "NamedNodeMap", "MutationRecord", "MutationObserver", "MouseEvent", "MimeTypeArray", "MimeType", "MessagePort", "MessageEvent", "MessageChannel", "MediaStreamTrackVideoStats", "MediaStreamTrackProcessor", "MediaStreamTrackGenerator", "MediaStreamTrackEvent", "MediaStreamTrackAudioStats", "MediaStreamTrack", "MediaStreamEvent", "MediaStreamAudioSourceNode", "MediaStreamAudioDestinationNode", "MediaStream", "MediaSourceHandle", "MediaSource", "MediaRecorder", "MediaQueryListEvent", "MediaQueryList", "MediaList", "MediaError", "MediaEncryptedEvent", "MediaElementAudioSourceNode", "MediaCapabilities", "MathMLElement", "Location", "LayoutShiftAttribution", "LayoutShift", "LargestContentfulPaint", "KeyframeEffect", "KeyboardEvent", "IntersectionObserverEntry", "IntersectionObserver", "InterestEvent", "InteractionContentfulPaint", "InputEvent", "InputDeviceInfo", "InputDeviceCapabilities", "Ink", "ImageData", "ImageBitmapRenderingContext", "ImageBitmap", "IdleDeadline", "IIRFilterNode", "IDBVersionChangeEvent", "IDBTransaction", "IDBRequest", "IDBRecord", "IDBOpenDBRequest", "IDBObjectStore", "IDBKeyRange", "IDBIndex", "IDBFactory", "IDBDatabase", "IDBCursorWithValue", "IDBCursor", "History", "HighlightRegistry", "Highlight", "Headers", "HashChangeEvent", "HTMLVideoElement", "HTMLUnknownElement", "HTMLUListElement", "HTMLTrackElement", "HTMLTitleElement", "HTMLTimeElement", "HTMLTextAreaElement", "HTMLTemplateElement", "HTMLTableSectionElement", "HTMLTableRowElement", "HTMLTableElement", "HTMLTableColElement", "HTMLTableCellElement", "HTMLTableCaptionElement", "HTMLStyleElement", "HTMLSpanElement", "HTMLSourceElement", "HTMLSlotElement", "HTMLSelectedContentElement", "HTMLSelectElement", "HTMLScriptElement", "HTMLQuoteElement", "HTMLProgressElement", "HTMLPreElement", "HTMLPictureElement", "HTMLParamElement", "HTMLParagraphElement", "HTMLOutputElement", "HTMLOptionsCollection", "HTMLOptionElement", "HTMLOptGroupElement", "HTMLObjectElement", "HTMLOListElement", "HTMLModElement", "HTMLMeterElement", "HTMLMetaElement", "HTMLMenuElement", "HTMLMediaElement", "HTMLMarqueeElement", "HTMLMapElement", "HTMLLinkElement", "HTMLLegendElement", "HTMLLabelElement", "HTMLLIElement", "HTMLInputElement", "HTMLImageElement", "HTMLIFrameElement", "HTMLHtmlElement", "HTMLHeadingElement", "HTMLHeadElement", "HTMLHRElement", "HTMLFrameSetElement", "HTMLFrameElement", "HTMLFormElement", "HTMLFormControlsCollection", "HTMLFontElement", "HTMLFieldSetElement", "HTMLEmbedElement", "HTMLElement", "HTMLDocument", "HTMLDivElement", "HTMLDirectoryElement", "HTMLDialogElement", "HTMLDetailsElement", "HTMLDataListElement", "HTMLDataElement", "HTMLDListElement", "HTMLCollection", "HTMLCanvasElement", "HTMLButtonElement", "HTMLBodyElement", "HTMLBaseElement", "HTMLBRElement", "HTMLAudioElement", "HTMLAreaElement", "HTMLAnchorElement", "HTMLAllCollection", "GeolocationPositionError", "GeolocationPosition", "GeolocationCoordinates", "Geolocation", "GamepadHapticActuator", "GamepadEvent", "GamepadButton", "Gamepad", "GainNode", "FormDataEvent", "FormData", "FontFaceSetLoadEvent", "FontFaceSet", "FontFace", "FocusEvent", "FileReader", "FileList", "File", "External", "EventTarget", "EventSource", "EventCounts", "Event", "ErrorEvent", "EncodedVideoChunk", "EncodedAudioChunk", "ElementInternals", "Element", "EditContext", "DynamicsCompressorNode", "DragEvent", "DocumentType", "DocumentTimeline", "DocumentFragment", "Document", "DelegatedInkTrailPresenter", "DelayNode", "DecompressionStream", "DataTransferItemList", "DataTransferItem", "DataTransfer", "DOMTokenList", "DOMStringMap", "DOMStringList", "DOMRectReadOnly", "DOMRectList", "DOMRect", "DOMQuad", "DOMPointReadOnly", "DOMPoint", "DOMParser", "DOMMatrixReadOnly", "DOMMatrix", "DOMImplementation", "DOMException", "DOMError", "CustomStateSet", "CustomEvent", "CustomElementRegistry", "Crypto", "CountQueuingStrategy", "ConvolverNode", "ContentVisibilityAutoStateChangeEvent", "ConstantSourceNode", "CompressionStream", "CompositionEvent", "Comment", "CommandEvent", "CloseWatcher", "CloseEvent", "ClipboardEvent", "CharacterData", "CharacterBoundsUpdateEvent", "ChannelSplitterNode", "ChannelMergerNode", "CaretPosition", "CanvasRenderingContext2D", "CanvasPattern", "CanvasGradient", "CanvasCaptureMediaStreamTrack", "CSSViewTransitionRule", "CSSVariableReferenceValue", "CSSUnparsedValue", "CSSUnitValue", "CSSTranslate", "CSSTransition", "CSSTransformValue", "CSSTransformComponent", "CSSSupportsRule", "CSSStyleValue", "CSSStyleSheet", "CSSStyleRule", "CSSStyleDeclaration", "CSSStartingStyleRule", "CSSSkewY", "CSSSkewX", "CSSSkew", "CSSScopeRule", "CSSScale", "CSSRuleList", "CSSRule", "CSSRotate", "CSSPropertyRule", "CSSPositionValue", "CSSPositionTryRule", "CSSPositionTryDescriptors", "CSSPerspective", "CSSPageRule", "CSSNumericValue", "CSSNumericArray", "CSSNestedDeclarations", "CSSNamespaceRule", "CSSMediaRule", "CSSMatrixComponent", "CSSMathValue", "CSSMathSum", "CSSMathProduct", "CSSMathNegate", "CSSMathMin", "CSSMathMax", "CSSMathInvert", "CSSMathClamp", "CSSMarginRule", "CSSLayerStatementRule", "CSSLayerBlockRule", "CSSKeywordValue", "CSSKeyframesRule", "CSSKeyframeRule", "CSSImportRule", "CSSImageValue", "CSSGroupingRule", "CSSFontPaletteValuesRule", "CSSFontFaceRule", "CSSCounterStyleRule", "CSSContainerRule", "CSSConditionRule", "CSSAnimation", "CSS", "CSPViolationReportBody", "CDATASection", "ByteLengthQueuingStrategy", "BrowserCaptureMediaStreamTrack", "BroadcastChannel", "BlobEvent", "Blob", "BiquadFilterNode", "BeforeUnloadEvent", "BeforeInstallPromptEvent", "BaseAudioContext", "BarProp", "AudioWorkletNode", "AudioSinkInfo", "AudioScheduledSourceNode", "AudioProcessingEvent", "AudioParamMap", "AudioParam", "AudioNode", "AudioListener", "AudioDestinationNode", "AudioData", "AudioContext", "AudioBufferSourceNode", "AudioBuffer", "Attr", "AnimationTimeline", "AnimationPlaybackEvent", "AnimationEvent", "AnimationEffect", "Animation", "AnalyserNode", "AbstractRange", "AbortSignal", "AbortController", "window", "self", "document", "name", "location", "customElements", "history", "navigation", "locationbar", "menubar", "personalbar", "scrollbars", "statusbar", "toolbar", "status", "closed", "frames", "length", "top", "opener", "parent", "frameElement", "navigator", "origin", "external", "screen", "innerWidth", "innerHeight", "scrollX", "pageXOffset", "scrollY", "pageYOffset", "visualViewport", "screenX", "screenY", "outerWidth", "outerHeight", "devicePixelRatio", "onpagereveal", "event", "clientInformation", "offscreenBuffering", "screenLeft", "screenTop", "styleMedia", "onsearch", "onappinstalled", "onbeforeinstallprompt", "onabort", "onbeforeinput", "onbeforematch", "onbeforetoggle", "onblur", "oncancel", "oncanplay", "oncanplaythrough", "onchange", "onclick", "onclose", "oncommand", "oncontentvisibilityautostatechange", "oncontextlost", "oncontextmenu", "oncontextrestored", "oncuechange", "ondblclick", "ondrag", "ondragend", "ondragenter", "ondragleave", "ondragover", "ondragstart", "ondrop", "ondurationchange", "onemptied", "onended", "onerror", "onfocus", "onformdata", "oninput", "oninvalid", "onkeydown", "onkeypress", "onkeyup", "onload", "onloadeddata", "onloadedmetadata", "onloadstart", "onmousedown", "onmouseenter", "onmouseleave", "onmousemove", "onmouseout", "onmouseover", "onmouseup", "onmousewheel", "onpause", "onplay", "onplaying", "onprogress", "onratechange", "onreset", "onresize", "onscroll", "onscrollend", "onsecuritypolicyviolation", "onseeked", "onseeking", "onselect", "onslotchange", "onstalled", "onsubmit", "onsuspend", "ontimeupdate", "ontoggle", "onvolumechange", "onwaiting", "onwebkitanimationend", "onwebkitanimationiteration", "onwebkitanimationstart", "onwebkittransitionend", "onwheel", "onauxclick", "ongotpointercapture", "onlostpointercapture", "onpointerdown", "onpointermove", "onpointerup", "onpointercancel", "onpointerover", "onpointerout", "onpointerenter", "onpointerleave", "onselectstart", "onselectionchange", "onanimationcancel", "onanimationend", "onanimationiteration", "onanimationstart", "ontransitionrun", "ontransitionstart", "ontransitionend", "ontransitioncancel", "onbeforexrselect", "onafterprint", "onbeforeprint", "onbeforeunload", "onhashchange", "onlanguagechange", "onmessage", "onmessageerror", "onoffline", "ononline", "onpagehide", "onpageshow", "onpopstate", "onrejectionhandled", "onstorage", "onunhandledrejection", "onunload", "isSecureContext", "crossOriginIsolated", "scheduler", "performance", "trustedTypes", "crypto", "indexedDB", "localStorage", "sessionStorage", "alert", "atob", "blur", "btoa", "cancelAnimationFrame", "cancelIdleCallback", "captureEvents", "clearInterval", "clearTimeout", "close", "confirm", "createImageBitmap", "fetch", "find", "focus", "getComputedStyle", "getSelection", "matchMedia", "moveBy", "moveTo", "open", "postMessage", "print", "prompt", "queueMicrotask", "releaseEvents", "reportError", "requestAnimationFrame", "requestIdleCallback", "resizeBy", "resizeTo", "scroll", "scrollBy", "scrollTo", "setInterval", "setTimeout", "stop", "structuredClone", "webkitCancelAnimationFrame", "webkitRequestAnimationFrame", "Temporal", "WebAssembly", "chrome", "crashReport", "cookieStore", "ondevicemotion", "ondeviceorientation", "ondeviceorientationabsolute", "onpointerrawupdate", "caches", "documentPictureInPicture", "AbsoluteOrientationSensor", "Accelerometer", "AudioDecoder", "AudioEncoder", "AudioWorklet", "BatteryManager", "Cache", "CacheStorage", "ClipboardChangeEvent", "CookieChangeEvent", "CookieStore", "CookieStoreManager", "CreateMonitor", "Credential", "CredentialsContainer", "CryptoKey", "DeviceMotionEvent", "DeviceMotionEventAcceleration", "DeviceMotionEventRotationRate", "DeviceOrientationEvent", "FederatedCredential", "GPU", "GPUAdapter", "GPUAdapterInfo", "GPUBindGroup", "GPUBindGroupLayout", "GPUBuffer", "GPUBufferUsage", "GPUCanvasContext", "GPUColorWrite", "GPUCommandBuffer", "GPUCommandEncoder", "GPUCompilationInfo", "GPUCompilationMessage", "GPUComputePassEncoder", "GPUComputePipeline", "GPUDevice", "GPUDeviceLostInfo", "GPUError", "GPUExternalTexture", "GPUInternalError", "GPUMapMode", "GPUOutOfMemoryError", "GPUPipelineError", "GPUPipelineLayout", "GPUQuerySet", "GPUQueue", "GPURenderBundle", "GPURenderBundleEncoder", "GPURenderPassEncoder", "GPURenderPipeline", "GPUSampler", "GPUShaderModule", "GPUShaderStage", "GPUSupportedFeatures", "GPUSupportedLimits", "GPUTexture", "GPUTextureUsage", "GPUTextureView", "GPUUncapturedErrorEvent", "GPUValidationError", "GravitySensor", "Gyroscope", "IdleDetector", "ImageCapture", "ImageDecoder", "ImageTrack", "ImageTrackList", "Keyboard", "KeyboardLayoutMap", "LinearAccelerationSensor", "Lock", "LockManager", "MIDIAccess", "MIDIConnectionEvent", "MIDIInput", "MIDIInputMap", "MIDIMessageEvent", "MIDIOutput", "MIDIOutputMap", "MIDIPort", "MediaDeviceInfo", "MediaDevices", "MediaKeyMessageEvent", "MediaKeySession", "MediaKeyStatusMap", "MediaKeySystemAccess", "MediaKeys", "NavigationPreloadManager", "NavigatorManagedData", "OrientationSensor", "PasswordCredential", "ProtectedAudience", "RelativeOrientationSensor", "ScreenDetailed", "ScreenDetails", "Sensor", "SensorErrorEvent", "ServiceWorkerRegistration", "StorageManager", "SubtleCrypto", "VideoDecoder", "VideoEncoder", "VirtualKeyboard", "WGSLLanguageFeatures", "WebTransport", "WebTransportBidirectionalStream", "WebTransportDatagramDuplexStream", "WebTransportError", "Worklet", "XRDOMOverlayState", "XRLayer", "XRWebGLBinding", "AudioPlaybackStats", "AuthenticatorAssertionResponse", "AuthenticatorAttestationResponse", "AuthenticatorResponse", "PublicKeyCredential", "CanvasPaintEvent", "ElementGeometryUpdateEvent", "ElementImage", "CaptureController", "Clipboard", "ClipboardItem", "ServiceWorker", "ServiceWorkerContainer", "CrashReportContext", "DevicePosture", "DigitalCredential", "DocumentPictureInPicture", "EyeDropper", "FetchLaterResult", "FileSystemDirectoryHandle", "FileSystemFileHandle", "FileSystemHandle", "FileSystemWritableFileStream", "FileSystemObserver", "FontData", "FragmentDirective", "HID", "HIDConnectionEvent", "HIDDevice", "HIDInputReportEvent", "IdentityCredential", "IdentityCredentialError", "IdentityProvider", "NavigatorLogin", "LanguageDetector", "LanguageModel", "MLContext", "ModelContext", "Tool", "ToolActivatedEvent", "ToolCancelEvent", "NotRestoredReasonDetails", "NotRestoredReasons", "OTPCredential", "PaymentAddress", "PaymentRequest", "PaymentRequestUpdateEvent", "PaymentResponse", "PaymentManager", "PaymentMethodChangeEvent", "Presentation", "PresentationAvailability", "PresentationConnection", "PresentationConnectionAvailableEvent", "PresentationConnectionCloseEvent", "PresentationConnectionList", "PresentationReceiver", "PresentationRequest", "PressureObserver", "PressureRecord", "Serial", "SerialPort", "SpeechRecognitionPhrase", "StorageBucket", "StorageBucketManager", "Summarizer", "Translator", "USB", "USBAlternateInterface", "USBConfiguration", "USBConnectionEvent", "USBDevice", "USBEndpoint", "USBInTransferResult", "USBInterface", "USBIsochronousInTransferPacket", "USBIsochronousInTransferResult", "USBIsochronousOutTransferPacket", "USBIsochronousOutTransferResult", "USBOutTransferResult", "WakeLock", "WakeLockSentinel", "XRAnchor", "XRAnchorSet", "XRBoundedReferenceSpace", "XRCPUDepthInformation", "XRCamera", "XRDepthInformation", "XRFrame", "XRHand", "XRHitTestResult", "XRHitTestSource", "XRInputSource", "XRInputSourceArray", "XRInputSourceEvent", "XRInputSourcesChangeEvent", "XRJointPose", "XRJointSpace", "XRLightEstimate", "XRLightProbe", "XRPose", "XRRay", "XRReferenceSpace", "XRReferenceSpaceEvent", "XRRenderState", "XRRigidTransform", "XRSession", "XRSessionEvent", "XRSpace", "XRSystem", "XRTransientInputHitTestResult", "XRTransientInputHitTestSource", "XRView", "XRViewerPose", "XRViewport", "XRWebGLDepthInformation", "XRWebGLLayer", "XRCompositionLayer", "XRProjectionLayer", "XRCubeLayer", "XRCylinderLayer", "XREquirectLayer", "XRLayerEvent", "XRQuadLayer", "XRSubImage", "XRWebGLSubImage", "XRPlane", "XRPlaneSet", "XRVisibilityMaskChangeEvent", "fetchLater", "getScreenDetails", "queryLocalFonts", "showDirectoryPicker", "showOpenFilePicker", "showSaveFilePicker", "originAgentCluster", "viewport", "onpageswap", "credentialless", "fence", "launchQueue", "speechSynthesis", "oninstallresult", "onscrollsnapchange", "onscrollsnapchanging", "ongamepadconnected", "ongamepaddisconnected", "AnimationTrigger", "BackgroundFetchManager", "BackgroundFetchRecord", "BackgroundFetchRegistration", "CSSFontFeatureValuesRule", "CSSFunctionDeclarations", "CSSFunctionDescriptors", "CSSFunctionRule", "CSSPseudoElement", "ChapterInformation", "CropTarget", "DocumentPictureInPictureEvent", "Fence", "FencedFrameConfig", "HTMLFencedFrameElement", "HTMLCameraElement", "HTMLMicrophoneElement", "HTMLGeolocationElement", "HTMLInstallElement", "InstallResultEvent", "HTMLUserMediaElement", "IntegrityViolationReportBody", "LaunchParams", "LaunchQueue", "ML", "MLGraph", "MLGraphBuilder", "MLOperand", "MLTensor", "MediaMetadata", "MediaSession", "NodeRange", "OpaqueRange", "Notification", "Origin", "PageSwapEvent", "PerformanceLongAnimationFrameTiming", "PerformanceScriptTiming", "ProgressEvent", "RTCDataChannel", "PeriodicSyncManager", "Profiler", "PushManager", "PushSubscription", "PushSubscriptionOptions", "QuotaExceededError", "RTCRtpScriptTransform", "RemotePlayback", "RestrictionTarget", "Sanitizer", "SharedWorker", "SnapEvent", "SpeechGrammar", "SpeechGrammarList", "SpeechRecognition", "SpeechRecognitionErrorEvent", "SpeechRecognitionEvent", "SpeechSynthesis", "SpeechSynthesisErrorEvent", "SpeechSynthesisEvent", "requestResize", "webkitRequestFileSystem", "webkitResolveLocalFileSystemURL"];
const __OWNSET = new Set(__OWN1233);
proxyObj = new Proxy(ctxTarget, handler);
const context = vm.createContext(proxyObj);
if (process.env.KDBG3) ctxTarget.__tslog = (m) => { try { fs.appendFileSync('/tmp/tostring.log', m + '\n'); } catch {} };
if (process.env.KDBG) {
  try {
    const r = vm.runInContext("(function(){ const w = window; const names = Object.getOwnPropertyNames(w); const fns = names.filter(k => typeof w[k] === 'function'); return 'n=' + names.length + ' fnHead=' + fns.slice(0,8).join(',') + ' NumberIdx=' + fns.indexOf('Number') + ' o=' + typeof w.Object + ' F=' + typeof w.Function + ' A=' + typeof w.Array + ' pF=' + typeof w.parseFloat; })()", proxyObj);
    process.stderr.write('KDBG>>> ' + r + '\n');
  } catch (e) { process.stderr.write('KDBG ERR ' + e.message + '\n'); }
}
try { ctxTarget.__maskdefs = MASKREG; } catch (e) { console.error('!! maskdefs set fail:', e.message); }
try {
vm.runInContext(`(function(){
  try {
    var defs = globalThis.__maskdefs || [];
    try { delete globalThis.__maskdefs; } catch (e) {}
    try { globalThis.__maskdefs = undefined; if ('__maskdefs' in globalThis) { Object.defineProperty(globalThis, '__maskdefs', { value: undefined, enumerable: false, configurable: true, writable: true }); } } catch (e) {}
    var orig = Function.prototype.toString;
    var map = new Map();
    for (var i = 0; i < defs.length; i++) { try { map.set(defs[i][0], defs[i][1]); } catch (e) {}
    }
    Object.defineProperty(globalThis, '__maskmap', { value: map, enumerable: false, configurable: true, writable: true });
    Object.defineProperty(globalThis, '__origFPTS', { value: orig, enumerable: false, configurable: true, writable: true });
    var patched = eval('({ toString() { /* [native code] */ if (typeof this !== "function") { try { if (globalThis.__tslog) globalThis.__tslog("NONFN this=" + Object.prototype.toString.call(this) + " str=" + String(this).slice(0, 50)); } catch (e) {} } else { try { var m0 = globalThis.__maskmap.get(this); if (m0 === undefined && globalThis.__tslog) { var src = globalThis.__origFPTS.call(this); globalThis.__tslog("MISS " + src.slice(0, 80)); } } catch (e) {} } var m = globalThis.__maskmap.get(this); return m !== undefined ? m : globalThis.__origFPTS.call(this); } }).toString');
    map.set(patched, 'function toString() { [native code] }');
    map.set(Function.prototype.toString, 'function toString() { [native code] }');
    Function.prototype.toString = patched;
  } catch (e) {}
})()`, context, { filename: 'mask.js', timeout: 5000 });
} catch (e) { console.error('!! mask bootstrap fail:', e.message); }




if (process.env.KDBG5) {
  try {
    ctxTarget.__irdlog = (m) => { try { fs.appendFileSync('/tmp/ird.log', m + '\n'); } catch {} };
    vm.runInContext(IRD_SRC, context, { filename: 'ird.js' });
    console.log('[kdbg5] call/apply instrumentation on');
  } catch (e) { console.error('!! kdbg5 fail:', e.message); }
}
if (SPEED > 1) {
  vm.runInContext(`(function(){ const SP=${SPEED};
    const rn = Date.now.bind(Date); const rp = performance.now.bind(performance);
    const t0 = rn(), p0 = rp();
    Date.now = () => t0 + (rn() - t0) * SP;
  Object.defineProperty(globalThis, '__clockcheck', { value: () => [Date.now(), performance.now()], enumerable: false, configurable: true, writable: true });
  KPSDK.now = performance.now.bind(performance);
  const __st = globalThis.setTimeout.bind(globalThis), __si = globalThis.setInterval.bind(globalThis);
  globalThis.setTimeout = (fn, d, ...a) => __st(fn, typeof d === 'number' ? d / SP : d, ...a);
  globalThis.setInterval = (fn, d, ...a) => __si(fn, typeof d === 'number' ? d / SP : d, ...a);
    performance.now = () => p0 + (rp() - p0) * SP;
  })()`, context, { filename: 'timeshift.js' });
  ctxTarget.KPSDK.now = performance.now.bind(performance);
  ctxTarget.KPSDK.start = ctxTarget.KPSDK.now();
  console.log('[timeshift] 时钟加速 x' + SPEED);
  if (process.env.KDBG4) {
    try {
      vm.runInContext(INSTR_SRC, context);
      setTimeout(function () { try { var d = vm.runInContext('__tdump()', context); fs.writeFileSync('/tmp/tmdump.json', JSON.stringify(d)); } catch (e) { console.error('tdump err', e.message); } }, 5000);
      console.log('[kdbg4] timing hooks on');
    } catch (e) { console.error('!! kdbg4 fail:', e.message); }
  }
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
  // [batch10g] vm rAF 包装: happy-dom rAF 首帧 ~160ms 太晚 (tm 探针异步段量不到→全 0); 改用 vm setTimeout(16ms 帧, 已被 timeshift ÷SPEED) + 虚拟时钟戳
  try {
    vm.runInContext(`(function(){
      let __rafId = 1; const __cbs = new Map();
      globalThis.__rafCount = 0; globalThis.__rafTs = []; globalThis.requestAnimationFrame = function (cb) { const id = __rafId++; const t = setTimeout(() => { __cbs.delete(id); globalThis.__rafCount++; if (globalThis.__rafTs.length < 60) globalThis.__rafTs.push(performance.now()); try { cb(performance.now()); } catch (e) {} }, 50 / 3); __cbs.set(id, t); return id; };
      globalThis.cancelAnimationFrame = function (id) { const t = __cbs.get(id); if (t !== undefined) { clearTimeout(t); __cbs.delete(id); } };
    })()`, context);
  } catch (e) { errors.push('raf: ' + e.message); }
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
try { fs.writeFileSync(OUTDIR + '/probe-calls-' + (process.env.KROUND || 'x') + '.json', JSON.stringify(globalThis.__probeLog || [])); } catch {}
try { fs.writeFileSync(OUTDIR + '/errcap-' + (process.env.KROUND || 'x') + '.json', JSON.stringify(globalThis.__errcap || [])); } catch {}
fs.writeFileSync(OUTDIR + '/chain-net.json', JSON.stringify(net.map((n) => ({ ...n, body: undefined })), null, 2));
console.log('ERRORS:', errors.length); for (const e of errors.slice(0, 12)) console.log('  -', e);
// [batch13] 行为面信号: cdndex 报告 该发而未发 / 已发 及到达状态码
try {
  const cdAttempt = net.filter((n) => /cdndex/.test(n.url));
  const cdReal = realReq.filter((r) => /cdndex/.test(r.url));
  const st = cdReal.map((r) => r.status);
  const flag = cdAttempt.length === 0 ? 'NO-ATTEMPT' : (cdReal.length === 0 ? 'ATTEMPTED-NOT-SENT' : (st.some((x) => x >= 200 && x < 400) ? 'SENT-OK' : 'SENT-FAIL'));
  if (process.env.KDBG4) try { const rc = vm.runInContext('({n: __rafCount, ts: __rafTs})', context); const d = rc.ts.map((x, i) => i ? +(x - rc.ts[i-1]).toFixed(2) : 0); if (process.env.KDBG4) try {
  const q = vm.runInContext('(function(){var o={};try{o.timeline=typeof document.timeline+(document.timeline?":"+String(document.timeline.currentTime):"")}catch(e){o.timeline="ERR "+e.message}try{o.timeOrigin=typeof performance.timeOrigin+":"+performance.timeOrigin}catch(e){o.timeOrigin="ERR"}try{o.timing=typeof performance.timing+":"+(performance.timing&&performance.timing.navigationStart)}catch(e){o.timing="ERR"}try{o.idle=typeof requestIdleCallback}catch(e){o.idle="ERR"}try{o.mc=typeof MessageChannel}catch(e){o.mc="ERR"}try{o.wk=typeof Worker}catch(e){o.wk="ERR"}try{o.sched=typeof scheduler}catch(e){o.sched="ERR"}try{o.mem=typeof performance.memory+(performance.memory?":"+performance.memory.jsHeapSizeLimit:"")}catch(e){o.mem="ERR"}try{o.vis=document.visibilityState}catch(e){o.vis="ERR"}try{o.po=typeof PerformanceObserver}catch(e){o.po="ERR"}try{o.hid=document.hidden}catch(e){o.hid="ERR"}try{o.dtn=typeof document.timeline}catch(e){}try{o.raf=typeof requestAnimationFrame}catch(e){}try{o.event=typeof window.event}catch(e){}return o})()', context);
  console.log('TIMINGAPIS:', JSON.stringify(q));
} catch (e) { console.log('TIMINGAPIS err', e.message); }
console.log('RAF: count=' + rc.n + ' deltas=' + JSON.stringify(d.slice(0, 12))); } catch (e) { console.log('RAF: err ' + e.message); }
console.log('CDNDEX: ' + flag + ' | attempts=' + cdAttempt.length + ' forwarded=' + cdReal.length + ' statuses=[' + st.join(',') + ']');
} catch (e) {}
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
  let ipsSrc_try = '', ipsUrl = '';
  for (let attempt = 1; attempt <= 4 && ipsSrc_try.length < 1000; attempt++) {
    if (attempt > 1) { console.log('[retry] ips 0B，重抽挑战 attempt', attempt); await new Promise(r => setTimeout(r, 3000)); }
    const probe = await forwardReal('GET', TARGET, { 'user-agent': UA, 'accept': 'text/html,application/xhtml+xml' });
    const m = /src="(\/[^"]*\/ips\.js[^"]*)"/.exec(probe.text.replace(/&amp;/g, '&'));
    if (!m) { console.error('!! probe 未回 ips.js 链接, status', probe.status); if (attempt === 4) process.exit(2); continue; }
    ipsUrl = ORIGIN + m[1];
    pageUrl0 = ipsUrl;
    const ipsResp = await forwardReal('GET', ipsUrl, { 'user-agent': UA, 'referer': TARGET });
    ipsSrc_try = ipsResp.text;
  }
  if (ipsSrc_try.length < 1000) { console.error('!! 4 次尝试 ips.js 全空，退'); process.exit(4); }
  ipsSrc0 = ipsSrc_try;
  fs.writeFileSync(OUTDIR + '/ips-live.js', ipsSrc0);
  console.log('[boot] ips.js fetched live:', ipsSrc0.length, 'bytes');
}
if (process.env.KSTEP !== 'nav') { await runSandbox(ipsSrc0, pageUrl0); }
// ---------- 阶段 C: 单轮 nav（dwell 由调用方 sleep 负责） ----------
if (REAL && process.env.KSTEP === 'nav') {
  let __navCt = null; try { __navCt = JSON.parse(fs.readFileSync(STATE, 'utf8')).ct || null; } catch {}
  const nav = await forwardReal('GET', process.env.KNAVPATH || TARGET, {
    ...(__navCt ? { 'x-kpsdk-ct': __navCt } : {}),
    'accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,*/*;q=0.8',
    'accept-language': LANG_HDR,
    'sec-ch-ua': '"Not-A.Brand";v="99", "Google Chrome";v="157", "Chromium";v="157"',
    'sec-ch-ua-mobile': '?0', 'sec-ch-ua-platform': '"Linux"',
    'sec-fetch-dest': 'document', 'sec-fetch-mode': 'navigate', 'sec-fetch-site': 'same-origin',
    'upgrade-insecure-requests': '1',
  });
  console.log(`[nav] GET ${process.env.KNAVPATH || TARGET} -> ${nav.status} (${nav.text.length}B)`);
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
