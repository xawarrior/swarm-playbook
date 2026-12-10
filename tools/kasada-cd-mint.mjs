#!/usr/bin/env node
// Kasada x-kpsdk-cd 铸币器（可运行版）
//
// 用法
//   铸一发：
//     node tools/kasada-cd-mint.mjs mint --ct '<x-kpsdk-ct>' --st <ms> --rst <ms> [--site www.otto.de]
//   自检（用真样本反算 answers）：
//     node tools/kasada-cd-mint.mjs verify samples/kasada/otto-2026-12-10/real-cd-samples-verified-5.json
//
// 输入从哪来
//   ct   = 上一次 /tl 响应头里的 x-kpsdk-ct（同一挑战窗口内不变）
//   st   = 挑战时间戳（/tl 的 x-kpsdk-st；也可以从任意一条真 cd 的 st 字段读）
//   rst  = 同一条真 cd 的 rst 字段（st/rst 是挑战级常量，同一窗口内所有请求共用）
//   盐   = 见 SITES；取法见 intel/kasada-u1-cd-accepted-otto-2026-12-10.md
//
// 输出
//   stdout 一行 cd JSON，键序固定：workTime,id,answers,duration,d,st,rst
//   直接放进 x-kpsdk-cd 头，不要 parse 再序列化（键序参与取值）
//
// 站点相关 vs 通用（换站只改 SITES 里那一行）
//   站点相关：salt（每站不同）、suffix（有的站在盐后面还跟一个固定串）、阈值/次数（未验是否跨站一致，默认 5 / 2）
//   通用：前像格式、链式哈希方式、候选起点、score 公式、d = rst - st、workTime = now - d
import crypto from 'node:crypto';
import fs from 'node:fs';

// ---- 站点常量表（换站只改这里）----
export const SITES = {
  'www.otto.de': {
    salt: '055007ce12cd3b6d38d12f5b766695d2ad5698751e6ac87ba65fceac2db1a4fa',
    suffix: null,          // otto 的前像到盐结束
    threshold: 5,          // score >= 5（等价 score*count >= 10）
    count: 2,
    sdk: 'j-1.2.1020',
    status: 'VERIFIED 2026-12-10：POST /order/addToBasket 201 + 购物车 1→2',
  },
  // 下面是"已观测但未验"的一条，只作示例，别当结论用：
  // 从 footlocker 页面 hook charCodeAt 抓到的前像形如
  //   tp-v2-input<ct16>, <workTime>, <id>, <salt>, hi-there!
  // 即盐后面还跟一个固定串。cd 是否被接受未测。
  // 'www.footlocker.com': { salt: 'd49a6b7bf59bb6f5ff2a17caae757f01bc7f5509551e2b34fa641922ca147525', suffix: 'hi-there!', threshold: 5, count: 2, sdk: 'unverified', status: 'OBSERVED-ONLY' },
};

const sha256hex = (s) => crypto.createHash('sha256').update(s).digest('hex');

export function preimage(ct, workTime, id, site) {
  const base = `tp-v2-input${ct.slice(0, 16)}, ${workTime}, ${id}, ${site.salt}`;
  return site.suffix ? `${base}, ${site.suffix}` : base;
}

export function mintAnswers(ct, workTime, id, site) {
  let cur = sha256hex(preimage(ct, workTime, id, site));
  const answers = [];
  for (let r = 0; r < site.count; r++) {
    let won = -1;
    for (let c = 1; c < 2_000_000; c++) {          // 候选从 1 起
      const h = sha256hex(`${c}, ${cur}`);          // 链式哈希喂的是上一轮的 hex 字符串
      const score = 2 ** 52 / (parseInt(h.slice(0, 13), 16) + 1);
      if (score >= site.threshold) { won = c; cur = h; break; }
    }
    if (won < 0) throw new Error('ceiling: no candidate found');
    answers.push(won);
  }
  return answers;
}

export function mintCd(ct, st, rst, site) {
  const d = rst - st;
  const workTime = Date.now() - d;
  const id = crypto.randomBytes(16).toString('hex');
  const t0 = Date.now();
  const answers = mintAnswers(ct, workTime, id, site);
  return JSON.stringify({ workTime, id, answers, duration: Date.now() - t0, d, st, rst });
}

// ---- CLI ----
const argv = process.argv.slice(2);
const cmd = argv[0];
const opt = (n, dflt) => { const i = argv.indexOf('--' + n); return i >= 0 ? argv[i + 1] : dflt; };

if (cmd === 'mint') {
  const siteKey = opt('site', 'www.otto.de');
  const site = { ...SITES[siteKey], threshold: Number(opt('threshold', SITES[siteKey]?.threshold ?? 5)), count: Number(opt('count', SITES[siteKey]?.count ?? 2)) };
  if (opt('salt')) site.salt = opt('salt');
  if (opt('suffix')) site.suffix = opt('suffix');
  const ct = opt('ct'), st = Number(opt('st')), rst = Number(opt('rst'));
  if (!ct || !st || !rst) { console.error('need --ct --st --rst'); process.exit(2); }
  console.log(mintCd(ct, st, rst, site));
} else if (cmd === 'verify') {
  const samples = JSON.parse(fs.readFileSync(argv[1], 'utf8'));
  let ok = 0;
  for (const s of samples) {
    const o = JSON.parse(s.cd);
    const site = s.salt ? { salt: s.salt, suffix: s.suffix ?? null, threshold: s.threshold ?? 5, count: s.count ?? 2 } : SITES['www.otto.de'];
    const got = mintAnswers(s.ct, o.workTime, o.id, site);
    const hit = JSON.stringify(got) === JSON.stringify(o.answers);
    if (hit) ok++;
    console.log(`${hit ? 'OK  ' : 'FAIL'} ct16=${s.ct.slice(0, 16)} want=${JSON.stringify(o.answers)} got=${JSON.stringify(got)}`);
  }
  console.log(`\n${ok}/${samples.length} samples reproduced`);
  process.exit(ok === samples.length ? 0 : 1);
} else {
  console.log('usage: node tools/kasada-cd-mint.mjs mint --ct <ct> --st <ms> --rst <ms> [--site www.otto.de]\n       node tools/kasada-cd-mint.mjs verify <samples.json>');
}
