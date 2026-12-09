// Kasada cd 盐派生爆破器：拿真浏览器采到的真实 cd 样本，离线验证/爆破 PoW 公式。
// 输入：samples/kasada/real-cd-samples.json（数组，每项 {cd: "<原始header串>", ct, r?, fc?, domain}）
// 用法：node tools/kasada-cd-verify.mjs [samples路径]
// 原理：真实样本的 answers 是服务器认可的铸币结果；若某组 (盐, 前像公式, 链式参数) 能从零重算出完全相同的
//       answers，公式即实锤。全离线，零请求。覆盖：灵光已验证公式 + kasada-vm cd-verify2 的排序表 + 盐候选派生。
import crypto from 'node:crypto';
import fs from 'node:fs';

const SAMPLE_PATH = process.argv[2] || new URL('../samples/kasada/real-cd-samples.json', import.meta.url).pathname;
const samples = JSON.parse(fs.readFileSync(SAMPLE_PATH, 'utf8')).map((s) => ({
  ...s, cdObj: JSON.parse(s.cd),
}));
const C1 = '0f44a7cde3661c88ea0675ee045d307720919bc2a20d6b7d777aea1738f69a9';
const C2 = 'fbb3445895dd4642d59415abef2d919afe04796343077600555bd54e8a8d1c8d';

const sha256hex = (s, enc = 'utf8') => crypto.createHash('sha256').update(s, enc).digest('hex');
const sha256raw = (s) => crypto.createHash('sha256').update(s).digest();

// ---- 盐候选 ----
function saltCandidates(s) {
  const doms = [...new Set([s.domain, s.domain?.replace(/^www\./, '')].filter(Boolean))];
  const out = new Map();
  out.set('C1', C1); out.set('C2', C2);
  out.set('C1:bytes', Buffer.from(C1, 'hex')); out.set('C2:bytes', Buffer.from(C2, 'hex'));
  for (const d of doms) {
    out.set(`sha256(${d})`, sha256hex(d));
    out.set(`sha256(C1+${d})`, sha256hex(C1 + d)); out.set(`sha256(${d}+C1)`, sha256hex(d + C1));
    out.set(`sha256(C2+${d})`, sha256hex(C2 + d)); out.set(`sha256(${d}+C2)`, sha256hex(d + C2));
    out.set(`C1+${d}`, C1 + d); out.set(`${d}+C1`, d + C1);
    out.set(`C2+${d}`, C2 + d); out.set(`${d}+C2`, d + C2);
  }
  if (s.ct) { out.set('ct[:16]', s.ct.slice(0, 16)); out.set('ct[:32]', s.ct.slice(0, 32)); }
  if (s.r) out.set('r', s.r);
  return [...out.entries()];
}

// ---- 难度评分 ----
const diffOf = (hex) => 0x10000000000000 / (parseInt(hex.slice(0, 13), 16) + 1);

// ---- 铸币 ----
let lastNonce = 0;
function mint2(preimage, { rounds, threshold, chainEnc, nonceStart, floor }) {
  let baseHex = sha256hex(preimage);
  const answers = [];
  for (let i = 0; i < rounds; i++) {
    let won = null;
    for (let n = nonceStart; n < nonceStart + 200000; n++) {
      let hex;
      if (chainEnc === 'hex') hex = sha256hex(`${n}, ${baseHex}`);
      else hex = crypto.createHash('sha256').update(`${n}, `).update(Buffer.from(baseHex, 'hex')).digest('hex');
      const score = diffOf(hex);
      if ((floor ? Math.floor(score) : score) >= threshold) { won = hex; lastNonce = n; break; }
    }
    if (won == null) return null;
    answers.push(lastNonce);
    baseHex = won;
  }
  return answers;
}

const SEPS = [', ', ',', ' ', '|', ''];
const fieldVal = (s, f) => ({
  st: String(s.cdObj.st), rst: String(s.cdObj.rst), workTime: String(s.cdObj.workTime),
  id: s.cdObj.id, ct: s.ct || '', ct16: (s.ct || '').slice(0, 16), fc: s.fc || '',
  r: s.r || '', domain: s.domain || '', d: String(s.cdObj.d),
}[f] ?? '');

// 前像公式表：灵光公式（ct16+workTime+id+salt）+ kasada-vm 排序 + 含盐变体
const PREIMAGES = [
  { name: '灵光: tp-v2-input+ct16,workTime,id,salt', build: (s, salt) => `tp-v2-input${fieldVal(s, 'ct16')}, ${fieldVal(s, 'workTime')}, ${fieldVal(s, 'id')}, ${salt}` },
  { name: 'tp-v2-input+ct16,st,id,salt', build: (s, salt) => `tp-v2-input${fieldVal(s, 'ct16')}, ${fieldVal(s, 'st')}, ${fieldVal(s, 'id')}, ${salt}` },
  { name: 'tp-v2-input+salt,workTime,id,ct16', build: (s, salt) => `tp-v2-input${salt}, ${fieldVal(s, 'workTime')}, ${fieldVal(s, 'id')}, ${fieldVal(s, 'ct16')}` },
];
for (const sep of SEPS) {
  for (const ord of [['st', 'id'], ['workTime', 'id'], ['st', 'ct16', 'id'], ['ct16', 'workTime', 'id'], ['st', 'ct', 'fc', 'domain', 'id']]) {
    PREIMAGES.push({ name: `kvm[${ord}]sep${JSON.stringify(sep)}+salt`, build: (s, salt) => ['tp-v2-input', ...ord.map((f) => fieldVal(s, f)), salt].join(sep) });
    PREIMAGES.push({ name: `kvm[${ord}]sep${JSON.stringify(sep)}`, build: (s) => ['tp-v2-input', ...ord.map((f) => fieldVal(s, f))].join(sep) });
  }
}

// 组合 × 全部样本：只认全样本命中（单样本 answers 太小会假阳性）
const comboHits = new Map();
let tested = 0;
for (const s of samples) {
  const want = JSON.stringify(s.cdObj.answers);
  const rounds = s.cdObj.answers.length;
  const thresholds = [...new Set([s.cdObj.d / rounds, s.cdObj.d, 5, 4, 6])];
  for (const [saltName, salt] of saltCandidates(s))
    for (const pre of PREIMAGES)
      for (const threshold of thresholds)
        for (const chainEnc of ['hex', 'raw'])
          for (const nonceStart of [0, 1])
            for (const floor of [true, false]) {
              const key = `${saltName} | ${pre.name} | T=${threshold} ${chainEnc} nonce@${nonceStart} floor=${floor}`;
              if (s === samples[0]) comboHits.set(key, 0);
              tested++;
              let preimage;
              try { preimage = pre.build(s, salt); } catch { continue; }
              const got = mint2(preimage, { rounds, threshold, chainEnc, nonceStart, floor });
              if (got && JSON.stringify(got) === want) comboHits.set(key, (comboHits.get(key) || 0) + 1);
            }
}
console.log(`tested ${tested} combo-evaluations against ${samples.length} sample(s).`);
const full = [...comboHits.entries()].filter(([, n]) => n === samples.length);
if (full.length) {
  console.log(`[OK] ${full.length} 组公式全样本实锤:`);
  for (const [k] of full) console.log('  ' + k);
} else {
  const best = [...comboHits.entries()].sort((a, b) => b[1] - a[1])[0];
  console.log(`[FAIL] 无全样本匹配。最佳 ${best ? best[1] + '/' + samples.length + ': ' + best[0] : 'none'}`);
  console.log('结论指向：真盐不在候选里（按会话烘焙在当次脚本 VM 里）→ 走 wre vm lift 路线');
}
