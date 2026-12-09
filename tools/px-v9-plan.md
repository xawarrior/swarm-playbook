# px-cloud v9 格式还原评估与生成器计划（2026-12-09）

状态：**文献完成，两处关键声明已本地实测**。来源：github.com/JWally/dfp-redteam-human-px（2026-10-31 初评 + 2026-11-02 生产部署 + 2026-12-05 深度静态 RE）、github.com/sardanioss/unobpx（Go，MIT）。只写文档，未访问任何站点。

**一句话结论：v9 的类型化 JSON 格式从公开样本可以还原约七成——传输编码和经典代际完全相同（unobpx 直接解得动 bootbarn v9 的抓包，本轮实测），typed JSON 事件的字段名全部明文已知，但指纹 blob 里 ~189 个哈希信号名只有 ~75 个被映射、部分长 blob 内层编码没人解开过、v9 的 shuffle 密钥来源有变化。生成器走"模板法 + 公开工具改造"路线：MVP 约 20-40 小时，完整语义合成约 70-150 小时。**

## 本轮实测（不是转述）

1. **unobpx 解 bootbarn v9 抓包**：拿 dfp 仓库 `artifacts/px-posts.json` 里 bootbarn（PXJeSgWPZK）的真实 collector POST，跑 unobpx 的 `DecodeSensor(payload, uuid)`，**直接解出干净的 `[{"t":"HwFlBVpqYTI=","d":{"bRdXEyt6XiQ=":"https://www.bootbarn.com/...PX-Show..."` 前缀**。→ v9 的传输层编码（XOR 0x32 + base64 + UUID 密钥交织）与经典代际相同，公开解码器现货可用。
2. ~~交织密钥有变化~~ → **2026-12-09 21:29 验证：密钥派生没变**。v9 砍掉 sts POST 参数是因为客户端直接硬编码默认常量 "1604064986000"；用经典算法+该常量解 bootbarn v9 抓包，940 字节逐字节往返相等。当时的"200 字节后乱码"是测试时 payload 粘贴截断所致，非算法差异。详见 px-v9-shuffle-key.md。
3. **btoa 记录 = XOR 0x32 包的经典哈希格式**：dfp 的 `boundary.json`（JSON.stringify 边界抓的明文）里 `["btoa", ...]` 记录，内容 XOR 0x32 后就是 `[{"t":"HwFlBVpqYTI=...`——本轮用 python 验证。→ v9 批次里混装两类记录：明文 typed JSON + XOR 包装的经典哈希指纹批。
4. **dfp 字典实况**：`artifacts/pcx/dictionary.json` 自报 total=189、withMatches=75，每条带 bundle 偏移、调用点上下文、样本值（如 `Dh48VEh4PGQ=`=canvasfp、`BhY0XEB3NGs=`=unmaskedRenderer、`eWVLLz8FTRs=`=WebGL 扩展列表）。

## v9 数据格式的分层结构（还原现状）

```
L0 信封    POST /api/v2/collector
           form: payload, appId, tag, uuid, ft, seq, en, bi, pc, pxhd, rsc
           —— 与经典代际同形（dfp bootbarn 抓包实证）
L1 传输    payload = interleave(base64(XOR(0x32, json)), shuffleKey(uuid, ???))
           —— 算法相同（实测）；v9 无 sts 参数，密钥派生相同（默认 sts 常量，已解）
L2 批次    {"r": [ ["json", len, "<typed JSON>"] | ["btoa", "<content>"], ... ]}
           —— JSON.stringify 边界可读（dfp bb-px-boundary.mjs 方法）
L3a typed  明文 JSON 事件，字段全命名（见下）
L3b btoa   三种：控制记录 {"cc":{"ttl","val"},"rf","fp"} 明文；v1 UUID 明文；
           指纹 blob = XOR(0x32) 包的 [{t,d}]，~189 个 64-bit 哈希信号名
L4 响应    {"do":..., "ob": "<base64 XOR(tag-keyed) 命令流>"}（unobpx 可解）
           + dvp /v 加密 blob（未逆）+ ift /ns token（TLS 指纹化）+
           Server-Timing "vh" 条目回声（server→client 隐蔽通道）
```

### L3a typed JSON 事件（完全已知，4 类）

| 事件 | 大小 | 字段 |
|---|---|---|
| navigation | 913 B | commonDimensions.optState, connection.effectiveType/rtt, eventTimestamp, fullPageURL, metaEvents[], pageCategory, releaseDate, requestType, siteKey, userAgent, uuid, sessionTracking, navType, navigationIdentifier |
| visitor meta | 215 B | visitorTimestamp, numVisitorPageViews, numSessionPageViews, numSessions, visitorId, sessionId, bandwidth |
| behavior bundle | 3592 B | 上述全部 + domElementCount, formatVersion="3", entryMap{script/link/beacon/img 各 count+size}, isNavigationSupported, isPaintTimingSupported, isResourceTimingSupported, lastInteraction, maxScrollDepth, pagePrefetched, pageTitle, sequencing{numDelayedObjects/numBlocksSequenced/numImagesSequenced/numScriptsSequenced}, yOptimizations, visitor{...}, navigationTiming{全套} |
| 心跳/风险握手 | 328 B | {v:uuid, a:appId, l:page, i:77, d:ts, h:10000000, p:"hc_embedded"} |

版本标识：releaseDate `v9.0.4-2026-09-29T21:22Z`（客户端构建日期进遥测，天然的版本漂移探针）。

### L3b 指纹 blob（部分已知）

- ~189 个唯一哈希信号名（Bloomberg bundle，13 批抓包）；dfp 用调用点 ±200 字节上下文结构恢复 ~75 个语义（`scripts/pcx/build-dictionary.mjs`）。
- 自动化布尔值**明文** shipped：isSequentum, isSeleniumChromeDefault, isHeadlessChrome, isWebGLInconsistent, isAutomatedWithCDP, hasInconsistentChromeObject——等于官方给了检测清单。
- 内部探针 ID 以 `PX####` 子键原样出现（如 {"PX12737":5}，剪贴板事件 PX11699/PX11892）。
- 已映射语义的类别：canvas fp、WebGL vendor/renderer/扩展/着色器语言、音频指纹（OfflineAudioContext 振荡器）、屏幕/视窗、UA-CH 高熵值、插件/mimeTypes、语言、连接、电池、性能计时、鼠标/滚动/剪贴板行为计数、错误栈。

## 哪些已知、哪些未知

**已知（可直接用于生成器）**：信封参数语义（经典语义沿用 PerimeterX_RE + unobpx）；传输编解码（XOR 0x32 + b64 + 交织，unobpx 现货）；OB 响应解码（tag→XOR key 哈希 `(31e+c)%2147483647 → ((e%900)+100)%128`，命令按值形状识别，跨 tag 版本免疫）；4 类 typed JSON 全字段；~75/189 哈希信号语义；cookie 五件套（_pxhd/_pxvid/_px2/_px3/pxcts，+_pxde）；captcha 是 WASM oracle（别走端点求解路线）。

**未知（必须补逆或绕开）**：
1. ~~v9 的 shuffle 密钥派生~~——**已解（2026-12-09）**：默认 sts 常量，见 px-v9-shuffle-key.md。
2. ~114 个未映射哈希信号名（目标站 bundle 的字典要从头建，哈希名 per-bundle 全换）。
3. 部分长指纹 blob 的内层编码（dfp 明确放弃；XOR 窗口在前缀后乱码）。
4. dvp /v 设备验证加密 blob、ift /ns token 语义（PerimeterX_RE 坑 #21：/ns 是 TLS 指纹化的，node 取会暴露）。
5. Server-Timing "vh" nonce 回声的确切关系（客户端读 description 存进 vo，回声规则未公开）。
6. 服务端打分模型（结构性不可见，只能黑盒探）。
7. v9 是否还附带 auditor 字节码 VM 二级层（见 px-vm-assessment.md，未核实）。

## 生成器目标分档

**最小可行（MVP，replay 级）**：用真抓包当模板，构造合法 `r[]` 批次——4 类 typed JSON 事件按 schema 生成 + btoa 指纹 blob 套模板只覆盖 DYNAMIC 字段——经典编码器打包，信封参数正确，发 collector 得 200 且 OB 不下发挑战升级。本质是 PerimeterX_RE 模板法平移到 v9。

**完整目标（语义合成级）**：189 个信号全部从零生成且语义合法；跨事件一致性（CONSTANT 跨 EV 恒定 / MONOTONIC 跨 EV 递增，PerimeterX_RE 的隐藏根因 Bug #19 同款纪律）；canvas/WebGL/音频哈希与出口环境真实对应；Server-Timing 回声、/ns、dvp 全流程；cookie 五件套状态机自洽；干净出口下 10/10 不触发挑战。

## 阶段划分与工作量

| 阶段 | 内容 | 估算 |
|---|---|---|
| 0 侦察 | 确认目标 v9 部署形态 + 抓现行客户端（依赖采集道，见 px-v9-capture-plan.md） | 1-2h |
| 1 传输收尾 | ~~逆出 v9 shuffle 密钥派生~~（已解，0h 剩余）；按 capture-plan 做真实采集验证 | 2-6h → ≈0 |
| 2 schema 清点 | 从 6-10 批抓包枚举 r[] 记录类型和事件类型，建字段清单 | 4-8h |
| 3 字典建设 | 对目标站 bundle 跑 build-dictionary 式结构恢复，189 哈希名映射率推到 80%+ | 8-20h |
| 4 MVP 生成器 | 模板法：STATIC 照抄模板，DYNAMIC（timestamp/UUID/会话计数）算法生成 | 8-16h |
| 5 验证回路 | 解码闭环 + 逐字段 diff + 跨事件一致性（PerimeterX_RE 三件套工具改造） | 4-8h |
| 6 完整语义 | HMAC 字段公式还原、指纹哈希真实化、时序一致性、/ns+dvp+Server-Timing | 24-60h |
| **MVP 合计** | 阶段 0-5 | **~20-40h** |
| **完整合计** | 阶段 0-6 | **~70-150h** |

## 验证方式（三层，由便宜到贵）

1. **离线闭环**：生成 payload → unobpx 解码 → 与生成输入逐字节相等。分钟级，抓全部格式错误。
2. **离线对真**：生成的 r[] 与同站真抓批次逐字段 diff（STATIC 必等 / DYNAMIC 对 shape 和合法取值区间）+ 跨事件一致性规则（先从严抓包提规则再自检）。PerimeterX_RE 的 `diff_ev_field_by_field.py` / `cross_event_consistency.py` 思路直接改造。
3. **在线实战**：发 collector 看 200 + OB 不下挑战 + cookie 下发；再拿 cookie 打 PX-gated 业务端点；最后 4-way 信任矩阵（真浏览器/curl × 真/合成 cookie）定位墙在哪层。每站 ≤15 请求、间隔 ≥10-15s。

## 路线建议

**推荐：基于现有公开工具改造为主，自研补缺。** 理由：

- 传输层已被 unobpx 和 dfp 双重解决（本轮实测复用成功），从零研究等于重花别人花过的钱。
- dfp 给了三件现成武器：boundary hook 抓包法（codec 无关，抗未来编码升级）、build-dictionary 结构恢复（189 名的映射自动化）、pcx 解码脚本。
- PerimeterX_RE 给了模板法方法论 + 9 个算法模块 + diff/一致性验证工具链，虽然面向经典 `[{t,d}]`，但 btoa blob 正是 `{t,d}` 格式，工具链改造量小。
- "灵光主攻"若指另起炉灶自研：只在公开工具链被证伪的缺口上值得（shuffle 密钥、内层 blob、dvp），全量自研估 150h+ 且重复劳动多，不推荐。

## 格式迭代速度与代差风险

- **传输编码**：PerimeterX_RE 记录算法 3 年未变；v9 换了密钥派生但没换算法本体。风险低，但有一次突变前科（v8→v9 加 typed JSON 层）。
- **代际节奏**：Bloomberg 抓包（2026-05-24）还是纯经典 `[{t,d}]`；bootbarn（2026-09-29 构建）已是 v9 混合批次。**一代约 4 个月**。客户端 releaseDate 字段是免费的漂移探针，抓包时必录。
- **per-bundle 漂移**：189 个哈希名、字符串表、tag 都是每个 bundle 重roll 的——SDK 一更新字典作废。dfp 的 build-dictionary 把重建成本压到小时级，这是对冲主手段。
- **per-tag 漂移**：OB XOR key 随 tag 版本轮换，unobpx 的按值形状识别天然免疫。
- **结构性结论**：schema 漂移（typed JSON 字段）靠 boundary hook 抓包跟踪，成本小时级；编码漂移靠 unobpx 式离线分析，成本天级；真正贵的是 189 信号语义重建，周级——所以生成器架构上要把"字典"做成可插拔数据文件，不要硬编进代码。
