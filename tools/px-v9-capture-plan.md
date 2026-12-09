# px-cloud v9 采集计划（2026-12-09）

状态：**方法论摘录 + 本地化改造方案**。来源：github.com/waterbili/PerimeterX_RE 的 `skill/AI_re/`（方法论文档）+ `skill/cdp/`（抓包工具），对照 dfp-redteam-human-px 的 v9 抓包实物。只写文档，未访问任何站点。

**一句话结论：PerimeterX_RE 的 6 批采集流程（真 Chrome + CDP、SDK 锁版、每批独立浏览器上下文、批间限速）整套方法可直接搬到 v9，但采集清单要扩——v9 多了 typed JSON 层，必须加 JSON.stringify 边界 hook 和 Server-Timing 响应头采集，样本量从 6 批提到 8-10 批。用现有美国固定出口做采集配置可行：本地代理转发 + Chrome --proxy-server + 铸前铸后 ipify 校验同一出口。改造+跑站合计每站约 4-8 小时，主要风险是 CDP 本身被 v9 客户端检测（它明文上报 isAutomatedWithCDP）和出口 IP 降权。**

## 一、6 批采集流程逐步拆解（PerimeterX_RE master-workflow Stage 0-3.5）

| 步骤 | 做什么 | 工具/权限 |
|---|---|---|
| Stage 0 初探（15min） | 真 Chrome 以 `--remote-debugging-port=9222 --disable-blink-features=AutomationControlled` 启动（关键：不是 headless，无 webdriver 痕迹），CDP 连上，导航到目标，监听 20s 网络流量，grep `px-cloud.net|/api/v2/collector|sensor.<host>` 确认是 PX | 本机 Chrome 二进制、localhost CDP websocket、文件写权限。无站点账号 |
| Stage 1 下 SDK + 识版本（10min） | 从流量里提 SDK URL，curl 下载 main.min.js/init.js，sha256 锁版；5 点魔数探测（1732584193 / 909522486 / F@bt 等）确认是 PX SDK；从 POST body 提 APP_ID / TAG / FT | curl、sha256sum、grep |
| Stage 2 锁 SDK（5min） | SDK 存 `stample/<site>/source/`，写 SDK_INFO.md（SHA、URL、时间、三常量）；**Chrome Local Overrides 指向本地目录**，之后所有批次强制用同一 SDK 文件 | DevTools Overrides（或等效的 CDP Fetch.intercept） |
| Stage 3 抓 6 批（15-30min） | 每批用 `Target.createBrowserContext` 开**独立浏览器上下文**（真隔离 profile，避免"清 cookie 再访"的可疑模式），冷访问目标页，存 request_N.txt / response_N.json / meta.json（**meta 必含 sdk_sha256**）；批间 sleep 15s 防 IP throttle | CDP Target/Network 域、文件写入 |
| Stage 3 校验 | 6 批 meta.json 的 sdk_sha256 必须只有一行——否则锁版失败，重抓 | jq |
| Stage 3.5 判档（5min） | 数 collector POST 数（宽档 2 / 严档 3+）、看 collector 路径（三方 px-cloud.net vs 一方反代）、查 EV3 cookie 回传、查 state.hid——决定后续验证强度和适用坑清单 | jq/grep |

每批产出结构：`samples/N/{request_1..3.txt, response_1..3.json, meta.json}`。

## 二、套用到 v9：采集清单要加什么

v9 与经典代际的差异（见 px-v9-plan.md）决定了采集清单的增量。**经典清单全部保留**，新增：

| 新增采集项 | 为什么 | 怎么采 |
|---|---|---|
| **JSON.stringify 边界明文**（`{"r":[...]}` 批次） | v9 的 typed JSON 事件只在编码前可读；线上全是 XOR 包装 | CDP `Page.addScriptToEvaluateOnNewDocument` 注入 hook（dfp 的 bb-px-boundary.mjs 方法），落盘每次 stringify 的 PX 批次 |
| **Server-Timing 响应头** | v9 客户端读 `vh` 条目的 description 做回声（server→client nonce 通道），不采就少了生成器的输入 | CDP Network.responseReceived 抓 responseHeaders，按批关联 |
| **dvp /v + ift /ns + ri /index.js 的请求响应** | v9 主机栈比经典多（11 主机），设备验证和风险注入是评分链的一部分 | 同网络监听，全量落盘 |
| **collector 响应全文**（含 ob/do） | OB 命令流是 cookie 状态机输入 | 已有，确认响应 body 落盘（经典流程只要求 response_N.json，保持） |
| **cookie 五件套快照**（_pxhd/_pxvid/_px2/_px3/pxcts/_pxde） | v9 状态机跨 cookie，生成器要复现组合 | 每批结束 `Network.getAllCookies` |
| **releaseDate 字段** | 客户端版本号（v9.0.4-2026-09-29 格式），版本漂移探针 | 从边界明文里提，写进 meta.json |
| **行为变体批次** | behavior bundle 里的 maxScrollDepth/lastInteraction/entryMap 随交互变化 | 8-10 批中 2-3 批加 CDP 鼠标/滚动（Input.dispatchMouseEvent），其余纯冷访问 |

**样本量建议：8-10 批**（经典方法 6 批）。原因：v9 批次里 json 记录和 btoa 记录是两个字段族，STATIC/DYNAMIC 三分类要分别做，6 批对两族都偏薄；另外留 2-3 批行为变体。每站对目标请求预算 ≤15（沿用本 repo 既定纪律），采集批次本身每批约 2-4 个 PX 相关请求，8-10 批会超——**超预算部分打到 PX 自家 CDN**（client.px-cloud.net 下载 SDK 不算目标请求），collector POST 才是敏感计数，8-10 批 ≈ 16-30 个 collector POST，需要把批间间隔拉到 15-30s 并分散到两个时间段，或接受略超预算（记录决策）。

## 三、浏览器 + 网络组合

**浏览器侧（ PerimeterX_RE cdp skill 原样 + dfp 增量）：**
- 真 Chrome（非 headless——v9 内嵌 WebGL shader 探针专抓 SwiftShader 软渲染，headless 必中），`--remote-debugging-port=9222`，`--disable-blink-features=AutomationControlled`，固定 user-data-dir。
- 每批独立 browser context（隔离 cookie/storage）。
- 注入面：JSON.stringify hook + 网络监听 + 响应头采集 + cookie 快照。全部经 CDP，不碰页面注入式扩展（扩展本身就是 v9 的检测项，stack-trace 正则里专门查 chrome-extension）。
- 交互批次用 CDP Input 域模拟鼠标移动/滚动，不用合成 JS 事件（合成事件没有 pressure/isTrusted）。

**网络侧（美国固定出口配置方案）：**
```
Chrome --proxy-server=http://127.0.0.1:18128
        ↓
本地转发器（如需给上游加认证头，在此注入 Proxy-Authorization）
        ↓
美国固定出口（现有资源）
```
- 每批采集**前、后各打一次 ipify**（经同一代理），A=B 才有效——这是本 repo px-solver-notes 里反复验过的纪律（同出口是会话绑定 cookie 的前提）。
- SDK 下载（client.px-cloud.net）可直连，不占目标站预算；collector 方向的请求必须走美国出口。
- 时序：批间 15-30s 随机化（别用固定 sleep，脚本化心跳本身就是信号）；两站之间 ≥30s。
- 后续若用 curl_cffi 重放验证：注意 TLS 指纹版本对齐（curl_cffi 上限 chrome142/152，真 Chrome 可能 159+），这是已知的未验证项，不是采集阶段的问题，但 meta.json 里要录下采集时的真实 UA/Chrome 版本供后面对齐。

## 四、工作量与风险

**工作量（每站）：**

| 项 | 估算 |
|---|---|
| 采集脚本改造（经典 capture 脚本 + 边界 hook + 响应头/cookie 采集 + context 隔离） | 2-4h（一次性，第二站起复用） |
| 单站采集执行（8-10 批 + 校验 + 判档） | 1-2h |
| 解码与三分类（unobpx 解传输 + r[] 记录切分 + json/btoa 两族字段分类） | 2-4h |
| **首站合计** | **5-10h**；后续每站 3-6h |

**风险与对策：**

1. **CDP 被检测（中风险）**：v9 明文上报 `isAutomatedWithCDP`，还有跨 realm 探针（sandbox iframe + MessagePort、blob Worker）查 postMessage 补丁。CDP attach 本身不改 JS 环境、比 Playwright 干净，但不保证零痕迹。对策：采集脚本绝不 Runtime.evaluate 业务页面上下文除 hook 注入外的多余调用；若采到的批次里 isAutomatedWithCDP=true，这批只用于格式研究不用于行为基线。
2. **出口 IP 降权（中风险，已实证）**：本 repo 前轮实测 solve/浏览器访问会让同 IP 短暂 403（15-31s 窗口）。对策：批间 15-30s 起，遇 403 停手等 2 分钟；固定出口若被降权是全局性的，采集窗口要挑目标站低敏时段。
3. **SDK 中途轮换（低风险）**：Overrides 锁版 + 每批 sha256 校验兜底；releaseDate 进 meta 做第二道校验。
4. **出口性质（注意项）**：美国固定出口若是机房段，采集本身不受影响（抓的是客户端行为），但采到的"干净通过"基线偏乐观——住宅出口下服务端打分可能不同。meta.json 里录出口 IP 和 Scamalytics 类信誉分，供生成器阶段对照。
5. **ToS/合规**：研究用途、严格请求预算、不触发 captcha 不绕拦截，保持本轮"只读"纪律。

## 五、与格式还原道的衔接

本计划产出的 `samples/` + 边界明文 + SDK 锁版文件，就是 px-v9-plan.md 阶段 0/2/3 的全部输入：schema 清点（阶段 2）吃边界明文，字典建设（阶段 3）吃锁版 SDK，MVP 模板（阶段 4）吃 decoded 批次。采集道完成后格式道的 20-40h MVP 估算才生效。
