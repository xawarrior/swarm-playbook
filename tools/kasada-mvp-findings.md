# Kasada 纯协议链路 MVP 战报（2026-12-09 22:18 +08，VM道）

目标：按 disasm 九步链手工实现 mfc→fp→ips.js→/tl 全流程（不走 iframe），打穿 realestate.com.au 的 429 二段。

##  verdict：/tl 打穿（200 + 新 ct + 载荷 00 02 头），最终受保护请求仍 429。卡在最后一道闸。

## 一、realestate 变体与 disasm 通用文档的差异（实测）

| 文档流程 | realestate 实测 |
|---|---|
| 429 页加载 p.js，/fp iframe 导航发 postMessage 交 im | **429 页（673B）直嵌 ips.js 完整链接**，KP_UIDz + x-kpsdk-im 都在 HTML 里，不需要 /fp 环节 |
| /mfc 挑战进行中 200 下发 h/fc | /mfc 在任何时点都 **304 空响应**（挑战窗口内也 304），h 拿不到 |
| 传感器端点要 x-kpsdk-v 版本参数 | 此部署无版本参数 |
| /tl 接受回 `{"reload":true}` | /tl 回 **200 空体** + 新 ct（与文档形状不同，语义待解） |
| 冷 429 = 挑战页 | 冷 429 = 673B 挑战页；**/tl 之后的 429 = 0 字节裸 429**（状态确实推进了，服务器对会话换了应答） |

## 二、链路实现（tools/kasada-chain-realestate.mjs）

改编自 B00H0O/kasada-vm 的 run-decomp.mjs（happy-dom 沙箱 + impit TLS 指纹 + XHR/fetch 拦截转发）。全链单会话：probe(429) → 现取 ips.js（~800KB，每次请求内容都不同，实锤 per-request VM）→ Node vm 沙箱执行 → 传感器自发请求全部按原路转发（含 cloudflare trace，cdndex 错误遥测不转发）→ /tl 真实提交 → stage C 受保护请求。

依赖：`npm i happy-dom impit`；跑法：`REAL=1 node kasada-chain-realestate.mjs [--no-cd|--garbage-cd]`，salt 用 KPSDK_SALT 环境变量换。

**传感器在沙箱里直接跑通了**（原始混淆 ips.js，无需反混淆）：自发 4 个请求（cdndex 错误上报 / cloudflare trace / 'ftp:' 协议探测 / POST /tl 25KB）。/tl 请求体原始字节以 `00 02` 开头，与 disasm 文档的载荷签名一致——沙箱产出的载荷形状正确。/tl 请求头自动带齐 ct + im + dt（脚本内嵌，无需手工拼）。

## 三、0★ 情报验证：POI 只查存在不验真 —— **证伪**

形式合法但内容胡编的 cd（字段齐全、类型正确、answers 瞎填）→ 429。与真 PoW 的 429 完全同形（0B 裸 429）。Kasada 对 cd 至少做形式以上的检查；presence-only 不成立。

## 四、stage C 四种变体全记录（每次全新会话，单变体 ~6 请求）

| # | 变体 | 结果 |
|---|---|---|
| 1 | 胡编 cd | 429 0B |
| 2 | 真 PoW，salt=fbb34458…（answers 上下文常量） | 429 0B |
| 3 | 无 cd 纯新 ct 重载 | 429 0B |
| 4 | 真 PoW，salt=0f44a7cd…（mfc 上下文常量） | 429 0B |

PoW 实现按灵光已验证公式（tp-v2-input + ct[:16] + workTime + id + salt，链式 sha256，2^52/(前13nibble+1) ≥ d/count），workTime=st、duration 浮点、字段序保原样。

## 五、卡点判定（两道独立嫌疑，今晚未能分离）

1. **盐不对**：两个脚本内置常量都不过。对照 disasm"按站加盐（domain 错=形状对但站点拒，不报错）"和 kasada-vm 的 WIP 注记（"seed 混了一个从不上线的值"），真盐大概率**按会话烘焙在当次 ips.js/p.js 的 VM 里**，不是裸常量——需要从当次脚本里 lift 出来（这正是攻坚道 wre manifest 线的具体目标：wre vm lift ips.js，定位 PoW 区+盐派生）。
2. **载荷不自洽**：沙箱环境缺 chrome 对象、真 WebGL、Notification、Worker、visualViewport 等（传感器探了这些，缺失会写进 25KB 载荷）。disasm 原话："载荷和带它的请求必须讲同一个故事，错误客户端拿着正确载荷照样拦"。即使盐对了，沙箱指纹也可能独立触发 429。

另有一个未消除的 unhandledRejection（null.length，VM eval 内部，无法定位），不能排除载荷缺字段。

## 六、今晚推进了什

- 晚间灵光卡点（凭证链全通但 429 二段 iframe 环境跑不完）→ 现在：**二段挑战本身已纯协议打穿**（无 iframe、无浏览器，/tl 200 + 会话状态推进），剩下的是最后一道闸的两个嫌疑（盐 / 指纹自洽）。
- 工具落 repo，重抓样本落 repo（samples/kasada/2026-12-09/，含 /tl 载荷头 256B 样本）。
- 下次现场成本：改一个变体 = 一次新会话 ≈ 6 请求 ≈ 35 秒。

## 七、建议下一步（给合成会）

1. 攻坚道 wre manifest 的目标具体化：对当次 ips.js 做 vm lift，找 PoW 盐派生逻辑（大概率从脚本内嵌材料+domain 现算）。
2. 沙箱指纹硬化清单已有（MISSING 清单在战报日志），或改走真 Chrome CDP 收割 ct+cd 的桥路线。
3. 分离两个嫌疑的最便宜实验：真浏览器录一份真实 /tl 载荷 + 真实 cd（住宅桥 MITM 已有此能力），与我们沙箱载荷 diff——若我们载荷被判死是因为指纹，diff 直接指认字段。
