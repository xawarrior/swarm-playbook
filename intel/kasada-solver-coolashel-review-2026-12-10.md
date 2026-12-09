# 雷达验货：COOLasHEL/kasada-solver（★41，2026-03 停更）

## 一句话判决
架构方向与我们 a 线同源（真 ips.js 进 Node VM + mock），但实现全面落后：PoW 公式是旧版、mock 是检测诱饵、流程假设老 p.js 变体。**对现行 j-1.2.1020 无效，无直接可搬代码；只有架构互证 + ct 缓存策略两点价值。**

## ① PoW 比对（vs 我们已验证版）
| 项 | 我方（kasada-full-reverse 逆出，灵光逐字节互证） | 它的 src/pow.js |
|---|---|---|
| 种子 | `"tp-v2-input"+ct[:16]+", "+workTime+", "+id[+", "+YKJ][+", "+ZSR]` | `sha256("tp-v2-input, "+workTime+", "+id)` — **无 ct 绑定、无 YKJ/ZSR** |
| 阈值 | QDW/XQN（difficulty/subchallenge 派生） | `floor(difficulty/2)` + 2^52 自写阈值 |
| d/rst | 真实计时 | 随机模拟 1400-2700ms |
| workTime | 严格 1500-3000（灵光观察值外必死） | 150-2500 |

结论：**不同源且落后**。realestate 严档实测 PoW 逐字节核验（"只查存在"情报已证伪），它的版本必拒。无增量。

## ② 混合链路可搬性
- **vm_solver.js**：与我们 a 线 harness 同思路（真 p.js 进 vm、拦 XHR 捕 /tl 载荷、外部 TLS 客户端转发）。但 mock 是送命题：canvas 用固定 seed 哈希、measureText 返回 s.length*7.23 公式值——现行 ips.js 的 class-extends toString 漏底、eval 形态、时钟交叉、iframe 净域、错误上报五大探测它一个都扛不住。**反而互证我们 a 线路线是对的**（独立实现收敛到同一架构）。
- **ct_generator.js**：Playwright stealth 拦 /tl 取 ct/st——等价我们"真浏览器取 ct"线，无新增。
- **ct 30min 缓存**（README + server.js：per-host 30min TTL、3min 刷新窗、429 失效重试一次）：**唯一值得验证吸收的策略点**。我们驻留实验已证 ct 新鲜度不是墙（驻留才是），但若 b 线落地，ct 复用可砍真浏览器依赖频率。待验证项入档。
- **reqflow-sidecar**：Chrome 133 JA3 二进制 sidecar——我们 impit 已覆盖等价能力且无二进制依赖（也躲过 impit 的 latin1 解码坑）。禁 HTTP/3 情报早已吸收。

## ③ 对 j-1.2.1020 有效性
**无效（不改必死）**，三重原因：
1. PoW 公式缺 ct[:16] 绑定与 YKJ/ZSR 列（3 月版公式，现行严档必核验）。
2. mock 层抗不住现行五大探测（我们 a 线实测的墙它全撞）。
3. 流程假设老 p.js + /mfc 变体（nike.com 形态）；realestate 现行变体 429 页直嵌 ips.js、无 /fp//mfc——它的 p.js 加载路径对不上。

目标站也只覆盖 nike 系（api.nike.com 经 www.nike.com 伴生页取 ct），与我们 realestate 严档目标不同档。

## 处置
- 不收编代码；本评估归档。
- ct 30min 缓存策略列入 b 线设计待验证清单。
- 雷达可继续找：j-1.2.1020 之后的 PoW 公式变体证据（YKJ/ZSR 之后是否又加列）。
