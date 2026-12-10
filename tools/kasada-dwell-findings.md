> ⚠ **2026-12-10 11:55 更正**：本文所有 "`/tl` 回包 0B" 的表述**作废**（读数假象，CDP 实读到 506B JS，见 `kasada-verdict-v3.md` #13/§12）。"429 0B"（导航响应）保留但标注未用第二种方式复核。

# Kasada 驻留实验判决（realestate /buy，2026-12-09 深夜）

> ## 第一课 (给接手的人, 2026-12-10 batch25)
> **ips.js 是一个迷你 VM**: 探针代码不是源码里的 JS, 而是字符串表里存的**字节码**, 解码后用 `new Function` 现执行 (解释器在 `ips.js:5:116`, 解码器在 `ips.js:1:774186`)。所以: 源码里搜不到 `w1/w2/ldm2/ird` 这类字段名、字符串解码器 `D` 在全局作用域也够不着 —— 这两件怪事都是同一个原因。
> 排查手法: **Object.prototype 上挂 setter 陷阱** (对象字面量会绕过, 但赋值会命中), 能抓到"这个字段是谁写的"+ 调用栈, 即使写在闭包/字节码里也有效。抓 tm 就是靠这个 (run-w1.mjs)。


> ## ⚠ 前提修正 (2026-12-10 10:51, batch24) —— 先读这条再看下面的历史结论
> **tm 不是时钟派生, ddt3 才是。** 两个钟 (performance.now / Date.now) 同时被改成每次调用跳 10ms 后, ddt3 立刻跟着变 (79307→85471), **tm 一个数都没动**; 合成钟 (n/1024, 5698 次调用)、rAF 时间戳滞后 (LAG 3/8/16)、运行时堆扫描 (深度 4) 也全部阴性。
> 因此: **"行为墙 = tm 虚拟钟 > ldm2 位语义 > sbi/ofc" 这个排序与并列方式作废** —— tm 与 ddt3 来源不同, 不能并列成一个"时钟面"来修; 把 tm 当"虚拟钟喂不对值"这个框定本身可能就是错的。
> 后续 tm 攻坚按 batch24 的三步走 (反推同源字段 → CDP 断点 → 静态解字符串表), 不再从时钟方向入手。


## ⚠⚠ 判决位可达 ≠ 载荷被评估 (2026-12-10 10:57, batch28) —— 比 tm 那整件事更重要

**事实**: 10:45 与 10:47 两发判决发，脚本对 `/tl` 的请求体是**空字符串** (`aged-fire.mjs` 里 `body: ''`)。服务端在**没有收到任何传感器载荷**的情况下回了新 ct + `x-kpsdk-cr: true`（/tl 无条件 200，kasada-vm 线四发对照已证），随后带 cd 的 `GET /buy` 被判 **429 0B**。

**所以那两发证明的只有一件事**: ct + cd 齐备就能进入判决位，**判决对象是会话/传输层，不是载荷**。它们对"载荷质量"零信息。

**作废的推论**: 今天上午所有基于 0B 得出的"载荷质量不行 / 行为质量是唯一剩余变量"全部作废，**包括已转给用户的那句"唯一剩下的变量是载荷"**。要看载荷层面的东西，必须先把载荷真正提交上去。

**自查口径（给后来的人）**: 以后再有人拿 429 0B 说"载荷不行"，先问一句 **"你的载荷到底发出去了没有"** —— 检查 `/tl` 请求体是否非空、`tl-payload-r*-n*.bin` 落盘是否存在且 >0B。

**配套事实**: `run-dwell.mjs` 的 `/tl` 是**带真载荷**的（沙箱内传感器自己 POST，27.6KB 级），所以它是目前唯一能把载荷送进服务端的路径；`aged-fire.mjs` 的 `/tl` 恒为空 body，只配用来取 ct/st。

## batch28b CDP 路线判死 + tm 罐头值钉住 (2026-12-10 10:56)

- `node:inspector` 能 attach，202 个 `scriptParsed`，190 个匿名 eval 脚本全部落盘 (`/tmp/cdp-anon/`) —— **全是包装器/工厂/工具函数，不含探针逻辑**。
- tm 的赋值走迷你 VM 的 **SET 指令** (`<anonymous>:3:40` = `if(i in o.J){o.J[i]=r;return}`)，探针本身是解码后的**字节码函数，从不经 JS 求值**。
- **结论: "在探针代码上下断点"这条路不通。** 要吃透得先逆整个指令集，属项目级工作量，按上限规则不做。
- **替代达成**: Object.prototype 的 w1/w2 setter 陷阱在 tm 对象构造那一刻把 n/s/w1/w2 钉成 rb1 真值 → 离线 **73 同 / 48 异，tm 从 DIFF 列表消失**，其余字段一个没动。单变量、可证伪。
  - 坑: 在 w1 的 setter 里同时把 w2 定义成值属性，会让后续对 w2 的赋值命中实例属性而绕过原型 setter（第一版 tm 出来 w2=0）。修法: 给 w2 定义带 setter 的实例属性，setter 内吞掉输入写真值。

实验台：tools/kasada-dwell-harness.mjs（VM 沙箱 + impit 转发，jar 持久化，KSTEP=init/nav，KROUND，KALIVE_S，KSPEED 时钟+定时器一致加速）。

## 一、驻留期自发请求（传感器活跑 14.7 虚拟分钟 = 实跑 110s × 8x 一致加速）

| 请求 | 处理 | 说明 |
|---|---|---|
| POST reporting.cdndex.io/error（32-34KB 加密体） | 录下未转发 | **真浏览器同款**：真 HAR 每次挑战必发此上报（14:59:49 / 15:00:09 各一发），非沙箱破绽 |
| GET cloudflare.com/cdn-cgi/trace | 转发 200 | 出口泄露检查 |
| fetch "ftp:"（无目标） | 录下 | 协议探针，预期失败 |
| POST /tl（27,642-27,682B）| 转发 200 | **有且仅有一发** |

**判决 1：快速重复 /tl 假设在三个尺度全部排除** —— 55s（r1）/ 13.3 虚拟分钟（r9）/ 14.7 虚拟分钟+定时器加速（r10），传感器受理后从不自发重发 /tl。真 HAR 旁证：真浏览器也是一次挑战一发 /tl（/buy、/rent 两页各一发，间隔=两次导航），页内无重复。家长假设的"驻留期第二发 /tl"在传感器层面不存在；若真浏览器 10 分钟自过属实，重发只能由**页面级重载/新导航**触发，不是传感器定时器。

**判决 2：纯 cookie 探 /buy，/tl 受理后 T+2.5→T+20 分钟每分钟一次，全部 429 0B（判死响应）**。我方会话受理后 20 分钟内不放行。挑战页 HTML（673B）无任何 meta refresh / reload 定时器，驻留放行不是页面驱动。

## 二、排障沉淀（沙箱三枚坑，已修）

1. **impit 解码坑**：某次 ips.js build 字符串表含非 ASCII 字节，impit text() 按 latin1 解码 → 乱码 → SyntaxError。修法：arrayBuffer + 显式 UTF-8。症状是"同一份 harness 时好时坏"。
2. **KPSDK.now realm 坑**：把 KPSDK.now 绑到 node realm 的 performance.now（1x），context 内 Date/performance 8x → 传感器时钟交叉校验不一致，**静默拒发一切**（0 请求 0 interval 0 错误）。修法：bootstrap 内绑 context 自己的加速钟。教训：Kasada 有时钟一致性交叉校验，加速必须三钟（Date/performance/KPSDK.now）+定时器全一致。
3. 定时器不加速则长 setTimeout 永远等不到 —— setTimeout/setInterval 延迟已按 SP 除速加入 bootstrap。

## 三、头号残余嫌疑

沙箱内传感器有一处 `unhandledRejection: Cannot read properties of null (reading 'length')`（r9/r10 复现）。cdndex 上报体加密无法直读（codec 在 ips.js 内），无法判断真浏览器是否同样报此错。若真浏览器不报 → 我方 /tl 载荷带"环境异常"信号 → 服务器受理不放行，驻留永不翻绿。MISSING 清单候选：visualViewport / chrome / Notification / WebGLRenderingContext / Crypto(大写) / RTCPeerConnection / Worker / CompressionStream / PublicKeyCredential。

## 四、下一步可选路线

a) 修 null.length 沙箱缺口后重跑驻留（成本最低，先补 MISSING 清单 API）；
b) 真浏览器长驻留采集（10-15 分钟不导航，全 CDP），看放行瞬间的请求/响应 —— 需要真浏览器窗口；
c) 逆 cdndex 上报体编码（ips.js codec），直读传感器自评。

## 2026-12-10 00:33 a线突破：fatal null.length 定位+行为修复（dbg3/dbg4）

- nullRead 守卫升级：捕获函数编号 + JS 调用栈 + 空读时返回 undefined（真实 Chrome 该处非 null，返回 undef 比抛异常更接近真机语义）。**结果：unhandledRejection 从 1（fatal "Cannot read properties of null (reading 'length')"）降为 0，/tl 载荷正常产出（26994B）。**
- 全部 5 次 length 空读集中于生成函数 #10 = VM 读属性跳板 `a(n,e(n)[e(n)])`——null 是上游 op 压栈的，跳板无罪。
- 神秘数字对破译一半：374761435 与 374761393 同帧出现时旁边有字面 42（Δ42 即加 42），疑为 VM 内部计数/编码值，非源偏移。
- JS 栈显示跳板调用链全过 ips.js:5:116 的 w()（VM 蹦床），无法直接定位上游；下一步在守卫里 dump n 的自身键（VM PC/寄存器）追上游压栈者。
- MISSING 收敛到：Crypto(4)/GestureEvent(1)/shouldAutoSolveCaptcha(2)/safari(1)/happy-dom 内部件——Crypto 构造器和 GestureEvent 待补；safari 在 Chrome 下本就 undefined（正确不补）。
- 待办：①补 Crypto+GestureEvent stub；②n 键 dump 追 null 上游；③20 分钟驻留复核（修复后首轮）。

## 2026-12-10 00:35 灵光 A1-A8 收口报告的镜像校准（intel/lingguang-a1-a8-final-2026-12-10.md）

灵光全线打穿其目标（合成会话 200+23749B 与真会话逐字节一致），A8 纠偏是核心贡献：
**他们目标上真浏览器多出口对照显示会话标记全程不翻转——"提交后看翻转"验收标准本身失真，服务端 201 接受已是终态。**
与我们 Kasada 模型成镜像：同一"受理"动作，灵光目标=终态放行，Kasada realestate=非终态（驻留才翻绿），PX v9 bootbarn=do:null 遥测受理。
**规程吸收：任何厂商的验收判据必须先从真浏览器基线校准（多出口对照），禁止拿假设当判据。** 我们三条线的现行判据均有真浏览器基线支撑（Kasada: 原生~10min自过观测; PX: 真浏览器 do 字段与 cookie 下发形态; DD: t=fe/bv 双门实锤），继续保持。
另可借：灵光的"参考实现动态加载当前脚本、参数运行时提取自动跟随轮换"——我们 PX 字典的 build 跟随机制同思路（per-bundle 重 roll 已实锤）。

## 2026-12-10 00:50 灵光等价物吸收（intel/lingguang-webgl-worker-2026-12-10.jpg）

- WebGL getParameter 表（37445/37446/7936/7937/7938，未知返 0）——我们 glStub 早已同构实现，互证。
- Worker onerror 必须 setTimeout 0 异步抛（同步抛改变传感器错误处理路径）——已照此实现。
- MediaRecorder 裸桩已补（MISSING 尾项）。
- 联手实验约定：双方下一轮翻绿探测同步起跑（我们 happy-dom 底座 vs 它自建 VM），一边翻一边不翻=底座差异情报。
- 灵光状态对齐：fix17 传感器完整跑通 0 报错 /tl 200——与我们同关（受理后的翻绿判决）。

## 2026-12-10 00:47 复核轮重大机制澄清

- **驻留计时在服务端是真实钟**：KSPEED 加速只骗传感器内部钟，服务端翻绿计时吃真实驻留时长。
  verd1 复核（KSPEED=20 60 真实秒=20 模拟分）后 nav 探测 429 0B = "会话在候"非拒绝（0B vs 673B 挑战页：
  已交 /tl 的会话不再重发挑战页，空体=继续等）。正确协议：/tl 受理 → 真实 T+10min → nav 探测。
- ips.js 已轮换：811844B（原 803197B），/tl 载荷 27010B（原 26994B）。
- harness 当前直连沙箱 IP（impit 无 proxy）——IP 质量是未控变量，翻绿不翻先别怪传感器。

## 2026-12-10 01:04 真浏览器流程重读：dwell 不是干等，是反复导航

真 HAR（samples/kasada/real-browser-2026-12-09）25 条全量重读：
/buy 429(667B) → ips.js(804372B) → /tl 200 → 29s 后 /rent 429(669B) → 新 ips.js(830044B，逐请求生成!) → /tl#2 200。
**真实流程=每次导航都吃新挑战+跑新传感器+交新 /tl；驻留=会话随多次导航累积干净 /tl。**
我们"一发 /tl 后干等"的协议不模仿任何真实用户。且真浏览器二次导航拿到的是 669B 挑战体，我们 KSTEP=nav 拿到 429 0B——差异候选：IP（DC vs 住宅）/会话状态/请求头。
ips.js 逐请求生成（两次体积差 25KB）= 每次挑战都换脚本，传感器必须每轮跑新脚本（不能缓存复跑）。
下一轮设计：真实流程循环（nav→挑战→新 ips.js→/tl→间隔→再 nav）+ respool 住宅出口全程（KPROXY 已接入 harness，impit proxyUrl）。
出口验证：acct0 hostport 后随 exit=45.59.236.90 Charter San Diego 住宅（ipinfo 实查，score 100）；URnetwork exit 偶有漫游（目击 159.54.181.57 一闪），每轮起跑前先 curl ipify 记录实际 exit。

## 2026-12-10 01:22 wre 三方对照（d 线）
- wre v3.1.1 官方预编译 wred（无浏览器原生 V8 realm）打 realestate.com.au：/tl 20858B 11s 受理、传感器自检 0 标、客户端判 solved——但 clearance=null、回页 429（1041B 挑战体）。
- 三家独立实现（happy-dom VM / headless Chrome 库 / 原生 V8 realm）同一结局：**单发 /tl 受理 ≠ 放行**。严档放行另有门槛（驻留累积/IP/其他服务端信号），非传感器面问题。
- wre 不作并行解决线；其工具链（反混淆、VM 提升、profile 采集、TLS/H2 传输）为备选底座资产。
- 注意：wre 会话 /tl 后回页拿到 1041B 挑战体（非 0B）——会话状态差异未解释，候选：x-kpsdk-ct cookie 有无/UA/端点。

## 2026-12-10 02:06 REAL=1 大发现 + 钉 provider 突破
- **全部旧驻留轮次的 /tl 从未交付服务器**：mint 轮必须带 REAL=1，否则传感器 XHR 走 harness 假 200。verd1/res1-3/pin1-8 日志零 [REAL] POST。一切"驻留不翻绿"旧结论作废。
- pin9（02:03）首次真交付：POST /tl -> 200 + 新 ct。驻留实验真实起点。
- 钉 provider（kawaka9099-hash 逻辑，guest JWT 可用）：find-providers2 → auth-client connect_location_id.client_id。自钉 Tombigbee 192.228.52.190（住宅）18min+ 零漫游。池子 agent 钉死槽 acct3 GB Fibrenest / acct4 Frontier WV / acct5 Comcast Portland。
- ips.js 间歇 0B（~5min 振荡）→ harness 已加 4 次重试。
- 免费档 1 活跃代理/账号；钉死槽寿命=provider 在线时长（4-5h 会掉线重抽）。

## 2026-12-10 02:29 0B 重定性 + 链修复三连 + cdndex 自评捕获
- **429 0B 重定性**：全头档 curl 复刻真浏览器 /rent 请求仍 0B → 不是请求头问题；会话交付我们的 /tl 后全路径 0B；且 Tombigbee 出口连跑 6 会话 25 分钟后**全新会话也 0B（IP 被烧）**。结论：0B=会话或 IP 被判后的挑战压制，非"在候"。此前"在候"解读建立在从未交付 /tl 的假会话上，全部作废。
- 链修复三连：①mint 轮必须 REAL=1（/tl 才真交付）②impit headers.forEach 合并多个 set-cookie 丢 KP_UIDz-ssn → 改 getSetCookie() ③jar 加 path 作用域（后证伪：KP_UIDz-ssn Path=/，真浏览器 /rent 也带全套 cookie；真正差异在会话判定）。
- **cdndex 自评捕获**（c 线原料）：传感器在 /tl 前向 reporting.cdndex.io/error 发 35199B 错误报告=它自评我们沙箱有问题。JSON 包 base64，解出 26389B，96 符号熵 6.25，非单字节 XOR/移位/索引异或——需从 ips.js 逆编码器。样本：samples/kasada/cdndex-2026-12-10/。
- 已知具体沙箱破绽（FNFAIL 实锤）：Function 构造器钩被探测、navigator.plugins 不可继承构造（class Blah extends navigator.plugins 抛错）。
- 出口治理：钉 provider 槽 Tombigbee 25min 烧毁（节奏太密）；edge-1 网关挂（acct4/acct5 死）；acct3 GB Fibrenest 稳 6h+ 接盘成功（GB 地理风险因子未控）。纪律：1 出口 ≤3 会话/小时。

## 2026-12-10 02:51 — 传感器自评破绽清零 (offM)

离线反馈环 (KSTEP=debug + 缓存 ips.js, 7s/轮) 迭代 12 轮, cdndex 自评报告 121 字段扫描零泄漏:
- 统一 toString 掩码框架: registry + context bootstrap 补丁 + **宿主域同补丁** (关键: 注入函数的 __proto__ 链指向宿主 Function.prototype, 只补沙箱域会被 fn.toString() 原生链绕过; 传感器混用两域读取)
- eval 仪器反成破绽: 自义 eval 的源码被 cnf.evts 读取且掩码不生效 (两域均注冊仍漏, 读取路径未查明), 直接拆除仪器 = 根除泄漏。教训: 沙箱里每个注入物都是攻击面, 仪器优先用不可枚举+最小化, 过保即拆
- webdriver 原型 getter / Window 类链 / attachShadow / languages+language getter / mimeTypes+plugins toString / Notification+GestureEvent 桩 全翻 [native code]
- 仪器 __clockcheck/__dumpEval 摘除 (sfc 枚举 count=0)
- proxy has() 恒 true → p in t || p in overrides (原实现对任意探测都答"在", '_virtualConsole' in window 秒穿 happy-dom; MISSING 表显示传感器专探 happy-dom 内部属性名)
- TZ 伪装: TZ env 随出口, cil 字段翻 Central Standard Time
- 坑: happy-dom 的 __envKeys 填充 + TDZ 顺序坑两轮 (注册代码引用后定义标识符, catch{} 静默吞 → 全部注册失效无报错)

## 2026-12-10 02:59 — 实弹验证 + 仪器全拆 (fr2/fr3, acct4 Frontier WV)

实弹 (REAL=1, acct4 74.38.13.14):
- 全新会话探针 669B (非 0B) → acct4 IP 干净; ips.js 834889B; /tl 200 ct
- /tl 受理后同会话 GET /buy 与 /rent 均 0B (挑战压制) → 会话级被判
- **fr3 同出口再开全新会话: 又是 669B → IP 级未被判! 判决只落在会话上** → 出口不被 /tl 连累, 一个槽可多次试射 (节奏内), 经济学大好
- 与真浏览器基线差: 真浏览器 /tl#1 后换路径拿 669B 新挑战 (可续命), 我们 0B (直接压制) → 载荷质量仍差一截

仪器反噬三连拆 (全是自伤):
1. eval 钩子: cnf.evts 读取路径绕过双域掩码 (未查明), 拆除 = 根除
2. fnhook Function 重写: 吞掉 undefined 属性读取的 TypeError → 传感器 try/catch 探针收不到真浏览器该有的异常 = 致命语义差异; 108 次 toString nullRead 全是它压出来的。拆除后语义回原生, /tl 载荷 11698B→23722B (完整代码路径解锁)
3. __nullRead/__dumpFn/__logFnFail 一并拆

残余缺口 (下轮): 行为数据为零 (60s 驻留无鼠标/键盘/滚动事件 — 合成事件 isTrusted=false 未必更好, 待与灵光 headless 方案对照); performance.timing 桩+MimeTypeArray/PluginArray toStringTag 已补未验证; 传感器自身 bug 致 unhandledRejection (null.length, 真浏览器同样会发生, 无害)。

判据矩阵 (下次实弹解读): 探针 669B=IP 活; 0B=IP 判; /tl 后 GET 669B=会话可续 (真浏览器基线); 0B=会话判; 200=打穿。

## 2026-12-10 03:27 — 实弹传感器版本对照抓到活破绽 (fr4 + offQ)

- 把 fr4 实弹期间落盘的 cdndex 报告 (实时版本传感器) 与离线报告逐字段 diff: 22 字段差异, 大部分是环境/版本正常差, 但抓到两个真货:
- **ltk.g=["__maskdefs"] — 传感器的全局键枚举抓到了掩码框架的引导变量** (赋 undefined 但键还在). 修法: delete + 不可枚举兜底 → offQ 验证 ltk.g=[]
- **ltk.i 是传感器的固定探测名单** (PublicKeyCredential/speechSynthesis/clientInformation/Infinity/NaN/status/MediaSource/Crypto/GestureEvent/MediaRecorder) → 按名单补齐标准全局 (Infinity/NaN/undefined/clientInformation=navigator/status='' + PublicKeyCredential/MediaSource 桩 + speechSynthesis 桩)
- td 字段: performance.timing 桩被实弹版本正确读取 (deltas 合理)
- fr4 判读: 探针 669B (IP 活) → /tl 200 ct → nav /rent 仍 0B 会话判。timing/toStringTag 补丁不改变判决 → 缺口收窄到: 行为数据 / VM 语义残差 (hri/esd 字段的 undefined.length/bind 错误) / 载荷内容

## 2026-12-10 03:43 — 真浏览器基线对照 + 大批发修复 (offS)

**方法突破**: 真浏览器 HAR (/downloads/session-4e8ece51.har) 里有两份完整 cdndex 错误报告 (37979B/37919B) + 两份真 /tl 载荷 (20330B/20378B)。解码 = 真 Chrome 逐字段基线, 与我方报告逐字段 diff 精确指导修补, 告别盲猜。

已修 (offS 验证): location 全字段镜像 (loc)、navigator.vendor='Google Inc.' (snp/vum)、userAgentData 完整桩 (uad.g)、GestureEvent 桩拆除 (spc 反向破绽: 真 Chrome 没有它, 装了反成标记)、screen 1920x1080+inner/outer (sos/cdt/iod/fis)、chrome.app 方法抛 "Error in invocation" (crs)、chrome.runtime 事件对象补齐、Plugin/PluginArray 方法掩码 (npf)、canvas getContextAttributes、canPlayType→''、performance mark/measure 全接管 (uh 的 Node Immediate 循环引用泄漏)、**mkThrow: 抛错桩硬编码真 Chrome stack — 宿主 Error stack 会泄漏 file:///tmp/kasada-vm/run-dwell.mjs 进报告 (灭顶级, 实弹前拦下)**。

结构性发现:
- **布局墙**: happy-dom 无排版引擎 → ac/bfs/ccf/dp/ebb/mbb/fs2/rtf/vps/stc/ssc/ept 一整簇全空/全零 (真浏览器有真实计算样式/字体度量/bounding rect)。探针集固定可知, 可做罐头值定向应答; 否则需换有排版引擎的底座。
- **fif/wpp**: iframe contentWindow 键枚举 = happy-dom 类名表 (Node/Attr/ShadowRoot...) vs 真 Chrome 窗口属性表; window 键数 485 vs 1233。
- ifr 列 (uad.i/ifw): 传感器检查 iframe 内 navigator — happy-dom iframe 不受我们的 window 补丁覆盖。
- sbi 残差: 探针对非函数调 toString (具体目标未定位)。
- 真浏览器侧 ss=SwiftShader (headless 痕迹在它们那边), 我们 NVIDIA RTX 3060 反而更"正常"。
- ddt3 驻留时长 78.7s vs 真 72.3s 同量级 ✓; lsr 随机 id 形态一致 ✓。

## batch5 (2026-12-10 ~04:20 UTC+8, after fr7)

- fsc: sensor does `class extends Function.prototype.toString` — real Chrome native toString is non-constructible and the TypeError message carries its source. Fix: patched toString is now a method-shorthand (non-constructible) built via eval with a `/* [native code] */` comment in its source text so regex matchers pass; map still serves exact `function toString() { [native code] }` for explicit reads. Residual: error-message source shows `toString() { /* [native code] */ ...` (no `function` keyword, body visible) — V8 internal printer cannot be fully masked from JS.
- crs/ecp: mkThrow stacks now prefixed with `TypeError: ` line; function names set via defineProperty.
- nppm: postMessageShim throws DataCloneError for PluginArray/Plugin/MimeTypeArray/MimeType args.
- sab: removed SharedArrayBuffer from intrinsics list and shadowed on ctxTarget as own undefined — probe still reads w:1 (probe semantics not understood; not `typeof window.SharedArrayBuffer`).
- uh: performance.mark/measure/nativeTiming captures STILL show no entries and 'Immediate' recursion — the Immediate loop has another source besides performance API (could not fix in time; suspects: requestAnimationFrame or postMessage loop timing).
- Remaining live diffs vs baseline (53 same / 74 diff): layout cluster (ac,bfs,ccf,dp,ebb,mbb,fs2,rtf,stc,ssc,vps,ept — all zero, happy-dom has no layout engine), iframe surface (fif key enum = happy-dom class list, ifw all false, uad.i NA, wpp numKeys 485 vs 1233), zero behavior events (cpl,ddt2,tm), smc v:true, dpv "unexpected", npf npr2 raw source, tl2 TypeError, ofc/esd/hri undefined, eem/eem2 _evt empty, jdo DOM order, ird/ldm2 arrays, snp.h 8 vs 1, mnt.dt.
- Direction question for user/灵光: canned-value targeted answers vs switching layout base (layout cluster + iframe surface + behavior are three real walls).

## batch6 (2026-12-10 ~04:25 UTC+8) — 罐头值定向应答第一波 (parent-approved option A)

- Viewport mirrored to real-browser baseline machine: screen 1366x900, avail 1366x900, inner 1366x900, outer 1374x985, visualViewport 1366x900, dpr 1 (was 1920x1080 — mismatched all geometry probes).
- vps: documentElement.clientWidth/clientHeight canned to 1366/900 (happy-dom returns 0). MATCH.
- ept: HTMLElement.prototype enumerable keys rewritten to Chrome's exact 143-key list in baseline order (delete + re-define preserving original accessors where present; happy-dom-only enumerable extras flipped non-enumerable). MATCH.
- cdt: availHeight 1040 -> 900. MATCH.
- Offline diff vs baseline: 49 same / 72 diff (offX). New MATCH this round: vps, iod, sos, fis, ihs, ept, cdt.
- NOTE fr7 live run used TZ=America/Chicago over acct4 (Frontier WV = Eastern) — TZ/IP mismatch, possible verdict contributor. fr8 on acct3 (GB Fibrenest) must run with TZ=Europe/London.
- Next canned targets: ac (color table, site-CSS-dependent values known verbatim from baseline), bfs/fs2 (line-height "18px"), ccf (fixed test strings), rtf (two floats), stc, ssc, then dp/ebb/mbb geometry (call-order canned rects).

## batch6b (~04:27) — getComputedStyle 罐头默认值

- Wrapped hd.getComputedStyle in a Proxy: empty-string results fall back to canned defaults (line-height 18px, font-size 16px, color rgb(0,0,0) / A-tag rgb(0,0,238), background-color rgba(0,0,0,0), font-family "Times New Roman", etc). bfs flipped to MATCH; fs2 h-fields fixed (a/s sub-flags remain).
- ac/stc NOT flippable by universal defaults: baseline values are realestate.com.au stylesheet-dependent (link rgb(0,117,255), highlight rgb(255,255,0) etc) — happy-dom never loads site CSS. Requires call-sequence canned replay (instrument calls in debug, replay baseline values by sequence in live).
- Offline diff: 50 same / 71 diff.

## batch7 (~04:33) — dp 物理单位探针全绿 + 探针调用序列确认

- 探针调用序列采集器（KSTEP=debug only）：gcs/gbr/offset*/client*/createElement 全记录到 probe-calls-<round>.json。两轮离线跑序列逐字节一致 = 传感器完全确定论，call-sequence 罐头回放可行。
- dp 探针识破：15 个物理单位 div（1.03in/2.6162cm/74.16pt/1.01in/1.0078in/1.0104in/1.0521in/0.9948in/1.005-1.0054in/1in），Chrome 把 CSS 像素 floor 到 1/64px。罐头公式：q=floor(csspx*64)/64；gBCR 返回 q；offset* = round(q)；getComputedStyle = round(q*10000)/10000 去尾零 + 'px'（注意：cw 是 round 不是 floor——96.734375→"96.7344px"）。dp.p 全子键 MATCH（bw/bh/brl/bbt/ow/oh/cw/ch）。
- dp.r（dppx/dpi/dpcm 0.9999996423721313/95.99971771240234/37.98408508300781）= 疑似 matchMedia resolution 二分搜索，happy-dom matchMedia 恒假→0。待罐头（需先采集 matchMedia 查询序列）。
- ccf 4 个 testResults（"100075px","155556px","165464px","305134px"）= 4 个 container-type:inline-size div 的宽度读数（站点 CSS 相关）→ 待按调用序号回放。
- ebb/mbb（按钮 bounding rect 含 font）/rtf（两个浮点）/ac（15 槽颜色）待罐头；ac 探针=gcs 调用 #37-51（14 裸 DIV + 1 个 color:transparent），槽位顺序=调用顺序假设待验（需记录每次调用后读了哪些属性）。
- 教训：①cdndex bin 每轮两份（大=主报告，小=第二份），解码选【最新的大文件】；②KROUND 名复用会捡到几小时前的旧 bin（off2 虚惊一场=捡了 02:34 的旧文件，假回归）。③fr7 用 TZ=America/Chicago 打 acct4(WV,ET) 是 TZ/IP 不匹配；fr8 acct3(GB) 用 Europe/London。
- 离线 diff：50 same / 71 diff（无回归）。

## batch8 (~04:38) — ac 序列罐头 + matchMedia 诚实应答 = dp 全字段 MATCH

- ac 罐头：15 槽颜色 = 探针 gcs 调用 #37-51 对裸 DIV 的 getPropertyValue('color') 序列读数（每元素只读 color 一个属性，站点 CSS 决定真值，无法推导只能回放）。按"裸 DIV 无 style"签名计数回放基线 14 值 + color:transparent → rgba(0,0,0,0)。MATCH，零回归。
- matchMedia resolution 探针 = 501 次二分搜索（min-resolution: Xdppx 从 5 开始半分）。诚实应答（X<=1/X<=96/X<=37.98408508300781）让传感器自己的算法收敛到基线固定点：dppx/dpi/dpcm 三位全精确命中 = 传感器算法与 Chrome 内部求值在真值下自洽，诚实应答即回放。dp 全字段 MATCH。
- 布局墙簇已绿：vps/ept/cdt/bfs/dp/ac（6/12）。余：ebb/mbb（按钮 rect）、rtf（2 浮点）、ccf（4 container div 宽度）、fs2 残（a/s 标志）、stc、ssc。
- 离线：52 same / 69 diff（fr7 基线 53/74；但翻绿字段全是布局墙硬骨头）。
- 解码器注意：频率法 crack 偶发整体偏一个常数（off6 偏 0x18）——json.loads 失败时对全文 XOR 0..255 重试即可；bins 选每轮最新的大文件。

## batch9 预案（待施工，fr8 之后）— ebb/mbb/rtf/stc/ssc/ccf/fs2 残

- ebb/mbb 假设：ebb=emoji SPAN（white-space:nowrap，75+ emoji，gbr 调用 #66）bounding rect → 罐头 {x:8,y:9,left:8,right:1289.65625,bottom:26,height:17,top:9,width:1281.65625}；mbb=MATH 元素（#69，math 符号）→ {x:8,y:8,left:8,right:318.32825,bottom:25,height:17,top:8,width:310.328125}。font 字段已被 font-family 罐头盖住（"Times New Roman" ✓）。按 tag+nowrap+text 特征签名定向罐头 gBCR。
- rtf=[18.964187622070312,18.214767456054688] 两个浮点高度，源未定（候选：emoji/math 的另一个读数、或 rotate DIV #72 的变换 rect）——ebb/mbb 罐头后重 diff 再定。
- 其他已识破的探针（等罐头或真值）：INPUT all:revert font-size:100px ×10（#374-393，input 默认宽度随字体缩放）；INPUT all:revert ×15（#403-431）；DIV height:10rem（#293,#397，rem 换算）；SPAN emoji/MATH/DIV IYKYKeK rotate(13deg)（#66/69/72，字体度量+变换）；DIV all:initial MMMMMMMMMMWWWWWWWWWWiiiiiiiiii（#358，字宽比例探针）；BODY clientWidth×2（#370-373=vps 已绿）。
- stc {"s":["Arial"],"p":751} / ssc {"v":{"ss":50},"total":50} / ccf（4 container div 宽度 "100075px" 等）/ fs2 残（a:160,s:1 标志位）：未识破，下轮采集器加字段对应分析。

## batch9 战果 (off14-off25, 2026-12-10 早班)
- **fs2 全字段 MATCH** (57同/64异): ①x.fam 真源 = 探针对 3 个 `all: initial` div 读 computed fontFamily, happy-dom 把 all:initial 的 font-family 解成 `-apple-system-body` (Mac 值); 罐头 = 读 `all: initial` 元素的 fontFamily/font-family 一律回 `"Times New Roman"` (带引号, 与基线逐字节一致), ap=false 随之翻绿。②系统字体 shorthand (caption/icon/menu/message-box/small-caption/status-bar) → `Arial` (stc.s=["Arial"] ✓)。③document.fonts 桩实验证明与 ap 无关且有害, 已全撤。
- ebb/mbb/ccf/rtf/10rem 罐头翻绿 (emoji SPAN/MATH rect, container div 宽度序列, rotate(13deg) 1rem div [18.964187622070312,18.214767456054688])。
- **基线机 = Windows Chrome 1366x900 dpr1** (fam="Times New Roman", ap=false, stc.s=["Arial"]) — 罐头方向锚, 勿罐 Mac 值。
- kd.py 规则: 每轮 2 个 bin, 只取 >4KB 的主报告 (639B 小文件会 DECODE FAIL)。
- **ssc 未解** ({"v":{},"total":0} vs 基线 {"v":{"ss":50},"total":50}): 探针在记录前抛错。已排除: document.styleSheets 数组桩、50 个 <style> 元素 (无害但无效, 暂留)、StyleSheetList.item() 实例补丁。happy-dom 每次访问 styleSheets 返回新 Array 且无 .item(); 包 Document 原型 getter 会全盘崩 (4/117), 勿用。方向: 需定位探针抛错真点 (可能 CSSStyleSheet.replace 异步 / adoptNode / 跨 document 路径)。
- **stc.p 未解** (404 vs 751): 确定性值 (多轮恒 404), 排除时延假设; 与 styleSheets 数量无关 (0 sheet 时也 404)。语义未知。
- 残余 64 DIFF 主面: iframe 面 (fif/ifw/uad/wpp) + 行为零事件 (cpl/ddt2/tm) + ssc/stc.p + 长尾杂项。

## fr11-fr13 实弹 (2026-12-10 05:53-06:00, acct3 GB 185.241.226.196)
- fr11: batch9 全量实弹, 解码 vs 基线 57同/64异 = 离线 off25 逐键一致 (fs2 MATCH 实弹成立), 离线预言机再次验证。
- fr13: 完整链 429(674B 挑战)→ips 200(786KB)→/tl 200 ct!(受理)→nav **429 0B 会话判** — 字段层 57 同未改变会话判决; 判决藏在剩余 64 异里 (两堵未动的墙: iframe 面 fif/ifw/uad/wpp + 行为零事件 cpl/ddt2/tm, 及 ssc/stc.p)。
- harness 修复: saveState 现持久化 /tl 响应 ct (此前 KSTEP=nav 不带 ct 头, 429 无效判决); nav 分支自动从 loop-state.json 读 ct 补 x-kpsdk-ct 头。
- 节奏: acct3 本小时 3 会话用完 (fr11/12/13), 下窗 ~06:53; acct4 自 fr10(04:59) 后空闲可用。

## batch10 大丰收 (off26-off35, 57→70同/51异, 2026-12-10 06:00-06:09)
- **人设整体切换 = Linux Chrome 157 + SwiftShader**: 基线真浏览器 = 容器化 Linux Chrome 157 (GPU="ANGLE (Google, Vulkan 1.3.0 (SwiftShader Device (Subzero) (0x0000C0DE)), SwiftShader driver)", hc=1, 堆限 1048313856≈1GB, 马来西亚时区 — 疑似用户自己的云浏览器)。一批翻绿 11 字段: UA/uad/navigator.platform/hc/deviceMemory/WebGL getParameter/performance.memory 全镜像。
- **document.readyState='loading'** (基线探针在页面 loading 期跑) — drs 翻绿。
- **hri 全字段 MATCH**: document.all 补缺 (happy-dom 完全没有 → 探针 al=document.all.length 抛错; 罐头 length=7); eb/db/tf=performance navEntry 尺寸 (667/667/967); ql=7 (body 补 2 元素); il/ol=documentElement inner/outerHTML.length (探针时 body innerHTML 必须=731 **含传感器自加 ~115 字符** → 预设 616); dhl=0 (harness 的 script 元素不再插 head)。
- nvg.dbl=731 ✓ (body innerHTML 长度, 与 hri.il 同源); nvg 残差仅 eo/dts (时间戳类, 结构性不可罐头, 无害)。
- **fif/wpp 两次进攻失败**: 宿主 Object.keys 罐头无效 (探针在 vm 域跑, intrinsics 不同); vm 域 Object.keys 罐头也无效且误伤 1 字段 (69) — 探针枚举路径不是 Object.keys(window) (可能 for-in/Reflect.ownKeys/自建 walker)。fif=237 键 Object.keys 序; wpp.numKeys=1233=getOwnPropertyNames 数 (真 1233 名单需从真 Chrome 157 抓 — 可云浏览器)。已全撤。
- **离线 TZ 注意**: 离线环必须 TZ=Asia/Kuala_Lumpur (对齐基线马来西亚时区), 否则 tz 锁字段 (to/tz/dts/tzt/tn) 全红干扰判断; 实弹仍按出口 TZ (那些字段实弹故意 DIFF)。
- 残余 51 DIFF 主面: iframe 面 (fif/ifw/uad.i/wpp), 行为零事件 (cpl/ddt2/tm/ddt3/wgt), 异常串 (esd "Illegal invocation" 形态), ssc/stc.p, 长尾。

## batch10e/10f 收尾 (off36-off40, 稳在 70同/51异)
- document.fonts 桩 v2: check/load 非法接收者抛 "Illegal invocation" (Chrome 原生语义), INSTALLED=arial/times; fs2 无回归。esd 并非 fonts 探针。
- API 补缺批: requestIdleCallback/cancelIdleCallback + visualViewport(1366x757) + navigator.permissions.query→{state:'prompt'} + speechSynthesis.getVoices()=[]。Notification 勿桩: ctxTarget 已有掩码实现 (nps 探针读 toString), 我撞掉过一次已撤。
- **esd 定位失败记录**: "reading 'bind'" 是引擎抛的 TypeError, 不经过 vm 的 TypeError 构造器 → Error 子类化捕获=0 且误伤 1 字段, 已撤。下轮思路: vm 里 Proxy 包 globalThis 记录 undefined 属性读, 或逐 API 二分。
- **tm 线索**: timeshift 已把 setTimeout/interval 延迟 ÷SPEED 且时钟 ×SPEED (虚拟增量守恒), tm 全 0 说明探针的回调从未触发 (疑 rAF 在 vm 里不存在/不触发) — 下轮先查 vm 的 requestAnimationFrame 来源。
- errcap/probe-calls 采集器保留 (debug-only, 对引擎抛错无效但对显式 new Error 有用)。

## 实弹回归事故 (fr14-fr16, 2026-12-10 06:13-06:15): batch10 的 readyState='loading' 罐头卡死 /tl
- fr14/15/16 (acct4): 传感器跑完 cdndex 报告但不发 /tl, intervals: 0, 8.5s 提前退出。fr13 (batch10 前) 正常。
- 根因定位: readyState 罐头 ('loading' 恒值及延迟放行版都试了) 阻断传感器的 /tl 调度门 (实弹路径有门; 离线 debug URL 绕过此门所以离线一直能发 /tl — **离线不能验证 /tl 调度, 实弹门只可实弹验证**)。已全撤, 接受 drs=interactive 子字段 DIFF (nvg 本就因 eo/dts 时间戳 DIFF)。
- 教训: 凡"挂住传感器调度"型罐头 (readyState/visualViewport/事件就绪态) 高危及 /tl; visualViewport 桩曾致 intervals 1→0 (已撤); 字段罐头优先选"纯值镜像"型。
- acct4 本小时 3 会话 (fr14/15/16) 用于排障; acct3 窗 ~06:53 起。

## batch10g: vm rAF 包装 (未验证, 待 fr17 实弹)
- tm 全 0 假设: happy-dom rAF 首帧 ~160ms 太晚, 探针异步段量不到 → 包装 vm rAF = setTimeout(50/3ms, timeshift 自动 ÷SPEED) + 虚拟时钟戳。离线 tm 仍全 0 (探针机制不是 rAF 或读的不是这路径) — 包装本身无害 (70/51 不变), 保留待实弹观察; 若 fr17 的 /tl 调度受影响则回退。
- tm/ddt2 机制未识破: s/w1/w2 (2.778/8.33/16.66) 像多种定时器 delta, 我们的回调链在探针测量窗口内可能根本没跑 (传感器同步段就结束了?)。待查: 探针是否用 MessageChannel/queueMicrotask 计时。


## batch11 (off44-off51): 键面定向应答 — fif EXACT, wpp.numKeys EXACT
- 云浏览器 config-a 真值采集 (Chrome 158): window keys 241 / ownNames 1248。rb1 基线 237 键 = config-a 241 - 4 (oninstallresult/B/P/p), 前 230 键同序。
- __OWN1233 名单 = config-a ownNames[:1225] ∪ FIF237 补缺 = 1228, +5 不可配置必需键 = 1233。
- wpp.numKeys=1233 EXACT: iframe contentWindow 包同款 ownKeys 代理 (__fifproxy 缓存返回)。
- fif MATCH (237 键全同序): 修尾差 3 键 (requestResize/webkitRequestFileSystem/webkitResolveLocalFileSystemURL 曾被砍尾误删) + getOwnPropertyDescriptor 陷阱对 FIFSET 合成 enumerable:true。
- 重要机制发现: vm 内 Object.getOwnPropertyNames(this) 走 V8 contextify 内建安装序, 绕过 ownKeys 陷阱; 探针须通过 window 引用读才走陷阱。
- wpp.a.i=2 vs 基线 4 未解: 推测探针=函数过滤名单中 Number 的索引; iframe (happy-dom) 缺 Object/parseFloat 内建, 宿主内建 fallback 未生效。下轮: iframe 代理 get 陷阱加枚举读日志, 抓探针实际访问序列。
- ifw: i_ciw/i_nwd/i_cwwd 全 false vs 基线 3 true — iframe window 特性检测未过, 特性名待查。
- uad.i="NA" vs 基线对象 — iframe navigator.userAgentData 缺失。
- off 计数: off44=69, off46=70, off47=70, off50=71, off51=70。

## batch11b (off52-off55): uad.i 修复 + wpp.a/ifw 仪器化勘察
- uad.i MATCH: copyEnvStubs 给 iframe navigator 补 userAgentData (直拷主 navigator 对象)。
- 仪器化 (KDBG=1 记 iframe 代理全部 get/ownKeys): 探针枚举用 getOwnPropertyDescriptor 读值 (value 取自描述符), 不走 get — 已改 desc 陷阱给宿主内建函数值; wpp.a.i 仍 2, 说明探针看的对象/域未识破, 挂起待下一轮主代理仪器化。
- ifw: 探针从不读 webdriver; 读 window.chrome (iframe 已罐头 {app,runtime,csi,loadTimes}), i_ciw 仍 false — 假设: 检测在主 window 或更深属性。主代理 get 也加了 chrome 罐头 + 内建 fallback, 未翻动。挂起。
- off55 = 70同/51异 (uad 翻绿 +1, 其他微扰)。

## fr18 实弹 (acct4 US Frontier WV, TZ=America/New_York): 键面全绿仍会话判 — 判决=行为墙
- 流: 挑战→ips→/tl POST 200 ct! 受理 (jar x5: Country,reauid,KFC,KP_UIDz-ssn,KP_UIDz)→intervals:1→nav GET /buy → 429 0B 会话判。
- 与 fr17 判决相同。fif/uad/ownKeys 键面罐头全到位后判决未动 → 会话判不靠静态指纹, 指向行为墙 (cpl 事件/tm 定时器 delta/ddt2/wgt WebGL 扩展数 k=78 vs 21/ddt3 驻留 72300 vs 40665)。
- 主代理 miss 路径仪器化已加 (KDBG2 → /tmp/main-reads.log), 下轮抓 ifw/wpp.a 真实读取对象。

## 验收标准校准 (rb1 HAR 全量时序分析, 响应灵光 Akamai 纠偏)
真浏览器 (rb1) 在 realestate 的真实状态码序列:
1. 14:58:32 GET /buy → 184817B 真页面 (暖会话直出 200 级)
2. 14:59:38 GET /buy → 429 667B 挑战体 + x-kpsdk-ct (冷导航重挑战)
3. 14:59:47 ips.js 804KB → 200; 14:59:51 POST /tl → 200
4. **15:00:07 GET /rent → 429 669B 挑战体** (过 /tl 后换页仍被重挑战!) → ips+/tl 再来一轮
结论 (判读矩阵 v2):
- /tl 200 ct = 受理, 非放行 (不变)
- 干净会话换页导航 = 429 **带 667B 挑战体 + ct 头** (Kasada 按页重挑战, 真浏览器也如此) — 这是我们的通过信号
- 429 **0B 无 ct** = 会话判 (挑战被压制) — 真浏览器全程未见
- 导航 200 = 暖会话直出
- 纠偏: 我们曾隐含期待 "nav 200 = 过"; 正确目标 = nav 429 带挑战体 (或暖 200)。灵光式失真不适用于 0B 判读, 但适用于成功定义。

## batch12 (off56-off63): 灵光 121 字段真值消化 + 传输层侦察 + sfc 修复
**灵光真值三方对照结论** (file-a8814a6c.json, 排除其 cnf 仪器字段):
- 双方真浏览器一致的纯值字段 ~20 个 (ddt2={s:0,n:1,m:1}/cpl={nav:5,ifr:5}/ird 全1/sfc 空/ofc count:0/smc Illegal invocation/eem 系/dpv/nhp/mnt.dt=false/sab w:0/jdo/esd=Illegal invocation 栈/tm={n:0,s:2.778,w1:8.33,w2:16.66}) — 零事件确认不致命。
- 机器特异冲突字段: wgt (rb1={i:5,k:78,res:16} vs 灵光抛 null getExtension), ca, stc.p (751 vs 679), hsp/kbk/td/ldm2 — 按 rb1 persona (SwiftShader 容器) 为准。
- wpp.numKeys 版本浮动 (rb1=1233 vs 灵光=1194), 但 a.i=4 双方一致 → a.i 才是稳信号。
- ifw: 灵光全 false = 我们现状, rb1 的 3 true 反而是离群 → ifw 已达真值, 从攻坚清单划掉。

**传输层罐头侦察 (放弃)**:
- cdndex 报告 = JSON{data:base64(XOR9(JSON))}, 键 "omgtopkek" (频率法可推), 完全可逆 — 但 isSensorUrl 排除 cdndex, 报告从不实发 (rb1 真浏览器实发过! 是否该转发待议)。
- /tl 载荷 (判决相关) 是不透明二进制 (\x00\x02 头, 非 XOR-JSON), 暂不可逆。
- 传感器从不用 JSON.stringify 组报告 (钩子零命中, >20 键对象零调用) — 序列化罐头路死, 回到环境罐头。
- 已留 __tryPatchBody (forwardReal 内, 惰性不触发)。

**落地修复**:
- sfc MATCH: BIND 集改走 mk() 带名包装 ("function requestAnimationFrame() { [native code] }"), 匿名 native 形态消除 (sfc 就是抓这个)。
- window.chrome 罐头升级 __CHROME: sbi 真值形态 (csi/loadTimes 匿名, app.getDetails 带名, InstallState/RunningState 枚举)。
- OffscreenCanvas 桩 (主 overrides + iframe 代理), ofc 仍未翻 — 探针读取路径待查。
- 仪器: KDBG3 = vm toString 调用日志 (/tmp/tostring.log)。NONFN 调用 (Number/Navigator/EventTarget/Object/Array) 是传感器反篡改探针的预期形态 (真 Chrome 也抛), 不是缺陷。
- 挂起: tm 时钟架构改造 (timeshift 实钟xSP → tm 探针全 0; 需虚拟钟平滑推进), sbi/ofc 探针目标定位, ldm2/ird 位语义, fsc 引擎错误消息内嵌源码不可罐。
- 离线: 72同/49异。

## batch13 (off64-off72): cdndex 转发放开 + tm/ldm2 阴性结果集
**cdndex /error 转发已放开** (父批准): isSensorUrl 去掉 cdndex 排除; 新增行为面信号行 `CDNDEX: SENT-OK|SENT-FAIL|ATTEMPTED-NOT-SENT|NO-ATTEMPT | attempts=N forwarded=M statuses=[...]`。离线 (REAL=0) 显示 ATTEMPTED-NOT-SENT (传感器确实尝试发 2 次), 实弹将验证到达状态码。回滚点: 恢复 isSensorUrl 的 `&& !/cdndex/`。
**tm 归零排查 (全部阴性, 排除法记录)**:
- 非 timeshift 假象: KSPEED=1 (真实时钟) 下 tm 仍全 0。
- 非 rAF: 我们 rAF 包装确有回调 (8s 内 10-11 次, 虚拟 delta 40-70ms), tm 不动。
- 非 document.timeline / MessageChannel / scheduler.postTask: 三者我们原本全缺 (undefined), 补桩后 tm 仍全 0。
- tm 真值形态: {n:0, s:2.7783203125, w1:8.330078125, w2:16.66015625} — 三值均为 k/1024 (2845/8530/17060), 比值 ~1:3:6, 疑似 1024 样本均值 (即 1000/360, 1000/120, 1000/60 ms)。我方全 0 说明采样路径整段未执行, 而非测得 0。
- 结论: tm 探针依赖某个我们仍缺的测量面 (候选: PerformanceObserver 条目 / performance.getEntriesByType 资源条目 / event.timeStamp 流 / worker 时钟)。下一轮用 PerformanceObserver + getEntries 罐头试。
**ddt3 = 真实驻留时长**: KSPEED=1 下 79307 vs 真值 72300 (接近); KSPEED=20 下 16009 — 时间压缩会污染 ddt3, 离线对 ddt3 必须 KSPEED=1。
**ldm2/ird 定位进展**: 在 vm 内包 Function.prototype.call/apply 记录 (KDBG5) — 传感器 17/35 探针**不走 call/apply**, 只对 toString 有 110 次调用 (反篡改探针: number/Number/Object/Array/EventTarget 非函数接收者)。所以 ird (真值全 1, 我们 6/17) 与 ldm2 (真值 3 个 1, 我们 27 个) 是**未绑定/异接收者直接调用**型探针 — 修法应是把桩函数改成"接收者不对就抛 Illegal invocation"的非箭头函数, 而非包 call/apply。
**环境补桩 (保留)**: MessageChannel (Node 原生), scheduler (postTask/yield), document.timeline (currentTime 随 Date 推进) — 真 Chrome 都有, 我们原本缺。
离线基线: 72同/49异。

## 判读矩阵 v3 增补: 出口共享混杂因子 (父 07:40 转灵光交叉情报)
- 灵光池 4 出口打 realestate: 3 个吃挑战并正常返回 ips.js, 1 个 (US Orange) 无响应 — 它判"发挑战即软封"。
- 我方 acct5 (67.170.169.154 Comcast OR) 更脏一档: 发挑战但 ips.js 返 200 空包 (灵光是"无响应")。属同一族但不同档位, 记录档位差。
- **共享槽检测**: 192.228.52.190 (Tombigbee) 同时在灵光池与我们池? — 已核对我方 conf: acct3=185.241.226.196 (GB Fibrenest) / acct4=74.38.13.14 (US Frontier WV) / acct5=67.170.169.154 (Comcast OR), **均非共享槽**, fr19 用 acct4 不在共享清单。
- 判读规则 (v3): 出口被另一支队伍同时使用 = 混杂因子。判决恶化时先查该出口是否在共享清单, 再归因我方节奏/行为。fr19 若 cdndex=SENT-OK 而判决不动, 因 acct4 非共享槽, 可直接排除撞车解释, 指向行为墙或该出口本身对 realestate 脏。
- 出口 IP 信誉权重再升一档: URnetwork 这批对 realestate 普遍半脏 (4 出 3 半脏 + 1 脏)。

## 判读矩阵 v4: 出口质量四档 + 挑战体大小基准 + 槽位存活核验
**挑战体大小基准** (灵光 5 出口实测 662-665B + ips.js 全部返回): 我们历史记录 667/669/670/673/674B 都落在同一带 → **属正常**。明显偏离 (0B / <600B / >700B) 才是异常信号。0B 仍是会话判。
**出口质量四档 (连续谱, 由差到好)**:
1. 连不上 (灵光对 Wikipedia 全部 000 超时)
2. 无响应 (灵光 1 个 US Orange 出口对 realestate 无响应)
3. 200 空包 (我们 acct5 67.170.169.154: 发得出挑战, ips.js 返 200 但 0 内容)
4. 挑战 + ips.js 正常返回 (acct3/acct4, 灵光 3 个出口)
判读时按档记, 不笼统说"软封"。
**槽位存活核验 (fr19 前, 07:43)**: 直连 ipify 经代理实测 — acct4 = 74.38.13.14 ✓ (与 conf 一致), acct3 = 185.241.226.196 ✓。两个槽未换血。命令: curl --proxy "http://HOSTPORT" --proxy-user "AUTH" https://api.ipify.org。
**注意**: URnetwork provider 在线窗口可能短于估计 (灵光池两轮间 4 出口全下线) → 每轮实弹前先跑这条 ipify 核验, 再打 realestate。

## batch14 失败记录 (避免重走)
- 在 overrides 出口包 recvWrap: 传感器对 setTimeout/clearTimeout 有 62/37 次未绑定调用 (真 Chrome 允许), 但包一层后整轮报告崩 (无 bin)。**不要把 overrides 的函数包一层。**
- 在 glStub/ctx2d 上套 recvProxy (诊断层): 报告直接崩 (4同/117异, 字段全 None) — 传感器对 canvas/gl 桩有**对象身份/属性直读**依赖, 多一层 Proxy 就破。**桩对象不要套二层 Proxy。**
- 结论: ird/ldm2 的接收者严格化只能改**桩函数本体** (定义处写成普通函数并检查 this), 不能在代理层加包装。
- 已回滚到 repo 版 (f530b0e), 离线 72同/49异 复核通过。

## 判读矩阵 v5: 地理一致性维度 (用户提出, 待对照)
**新增一维**: 出口国家 vs 目标站国家是否一致。realestate.com.au = AU 站; 我们历史全部 fr 实弹都是 US/GB 出口 (不一致), **这一维从来没有对照组**。
**当前形态**: 时区随出口 (fr10 起 America/New_York 配 WV), 这是"跟 IP 一致", 不是"跟站点一致"。若地理一致性是真因子, 正确形态 = AU 时区 + AU 出口 + en-AU。
**已有一个弱反证 (不是干净对照)**: rb1 云浏览器基线 (马来西亚时区, 云 IP) 拿到过 184KB 真页面 (14:58:32), 之后才吃 429 挑战并正常过 /tl — 说明"时区≠站点国家"本身不必然被判。但 rb1 的出口 IP 地理位置未知, 所以不能当干净对照。
**纪律**: 不改当前节奏, fr19 照原计划 (acct4 US) 打; 等池子抽到 AU 出口再做地理一致性对照 (父会通知)。
**若成立的含义**: 会同时解释"载荷修到 72/121 一致仍被判" — 判决可能有一部分不在载荷里。

## 矩阵 v5 扩展: 出口类型维度 (父 07:47 转云浏览器实测)
**出口类型 = 住宅 / 商业 / 机房, 与地理一致性并列记。**
- 云浏览器 config-a = 德州 Austin Grande Communications 家用宽频 (AS7459, hosting=false proxy=false); config-b = 吉隆坡 TT DOTCOM 住宅线。
- 实测 (父转): totalwine.com (PX 目标) 从 config-a / config-h 真浏览器打开 → **PX 连挑战都不弹, 直接进店**; 同一站从 AWS Oregon 机房真 Chrome 157 → 立刻 Press & Hold, 三次脚本长按 11-13s 全失败。
- 对 Kasada 线的含义: 出口类型是分水岭。我们 72/121 载荷一致仍被判, 出口维解释力上调。
- 对 realestate 的现成对照: **rb1 本身就是云浏览器 + 住宅出口 + 真 Chrome 的一次实弹** (拿到 184KB 真页面, 429 带 662-674B 挑战体, /tl 200, 之后换页再挑战) — 即"住宅 + 真浏览器"能拿到挑战并正常走完, 而我们合成会话在同站拿 0B 判。这条把"出口/真浏览器"与"载荷"分开了: 载荷修到 72/121 不解决问题, 出口+真浏览器一次就过。
- bootbarn (PX): fire #2 路线应重估 — 云浏览器真浏览器 + 住宅出口可能直接可用, 合成路径降为备选。

## batch15: KLANG (语言环境) 支持 + AU 对照组就绪
- 新增 KLANG 环境变量: `KLANG=au` → navigator.language/languages = en-AU, Accept-Language = "en-AU,en;q=0.9"; 默认 en-US。供 fr20 地理一致性"三件套"用 (AU 出口 + Australia/Melbourne 时区 + en-AU)。
- 验证: KLANG=au TZ=Australia/Melbourne 离线跑 nvg 显示 tz="Australian Eastern Daylight Time" to=-660; 离线 67同/54异 (vs 马来西亚基线 72/49, 差异集中在 TZ 耦合字段 sas/nvg/tzt/cil/dfp/lsr/tn/stc/mrs/ddt3/tm — 符合预期, 实弹 TZ 应随出口)。
- 槽位存活核验 (07:47 实测 ipify): acct4 = 74.38.13.14 (US Frontier WV) ✓ / acct3 = 116.91.213.251 (AU Starlink Melbourne) ✓ / acct0 = 123.50.143.176 (AU Swoop Canberra) ✓。acct4 仍在旧 conf (respool-pinned-slots-4ea281a1.conf), acct3/acct0 在新 conf (respool-au-db026b55.conf) — 注意 acct3 编号在新旧 conf 里指向不同国家, 取 URL 必须按文件取。
- 实弹计划: fr19 = acct4 US (TZ=America/New_York, KLANG 默认) → fr20 = acct3 AU (TZ=Australia/Melbourne, KLANG=au)。判据: 429 带体 (659-674B) vs 429 0B; 判决一致则地理假设降权回行为墙, fr20 翻绿则结构性发现。

## 矩阵 v6: profile 热度维度 + fr21 预案 (父 07:55 转 PX 线实测)
**PX 线证据**: 云浏览器 config-a/config-h (9 小时前访问过 totalwine = 热 profile) → PX 连挑战都不弹直接进店; 本地真 Chrome 157 + Rainproxy 干净住宅出口 (Verizon/T-Mobile/Sonic 三个) 全部冷 profile → 全部弹 Press & Hold, 13-16 秒长按三次全失败。**结论: 干净住宅 IP 不够, 热 profile 才是关键。**
**对 Kasada 的映射**: rb1 = 云浏览器 + 真 Chrome (热 profile) → 全程没被判过 0B; 我们合成会话 = 每轮冷启动清 jar → /tl 后 0B。出口类型维度扩展为 **profile 热度** (是否有该站历史 cookie/localStorage/IndexedDB)。
**关键机械事实 (决定实验设计)**:
- 我们的 harness **已经**持久化 jar + ct 到 /tmp/kasada-mvp/loop-state.json, 且 nav 阶段会从 state 读 ct 并作为 `x-kpsdk-ct` 发出 (run-dwell.mjs:50, 844)。
- 所以 fr18 其实是"会话内热"测试: /tl 200 受理 → ct 存下 → nav 带 ct → **仍 429 0B**。**简单 /tl 预热不足以解决**, 未被测过的是"跨小时的老化 profile"+"localStorage/IndexedDB 残留"。
**fr21 实验设计 (待打, 需出口预算)**:
1. 预热步 (同出口, 不清 jar): 冷 nav → 429 带体 (正常挑战) → 跑 dwell 过 /tl (拿 ct + KP_UIDz 系 cookie) → nav 带 ct → 记录状态码。
2. 老化步: 保留 loop-state.json, 隔 60-120 分钟再用同一出口 + 同一 jar 打 nav, 记录 0B vs 带体。
3. 补面步: 若仍有 0B, 换路径 (/rent 而非 /buy) 看是否重下挑战体 — rb1 真浏览器换页是拿带体 429, 不是 0B。
4. 预算: 1 出口 ≤3 会话/小时, 一次预热序列 (cold nav + dwell + nav) 就用掉 3 个 → 老化步必须换到下一个小时窗口。
**"清 jar" 铁律修订 (两条分开)**:
- 被判会话的毒 cookie (症状: 首发即 0B) → 必须清 (fr8/fr9 教训成立)。
- 健康预热积累的 cookie (症状: 带体 429 / 200 真页面) → 必须留, 且要跨小时留。
判据仍是唯一标准: 429 带体 (659-674B) vs 429 0B。

## fr20 实弹 (AU 三件套一致, acct3 Starlink Melbourne): 429 0B — 地理假设降权
- 形态: acct3 = 116.91.213.251 (Starlink Melbourne 真家宽) + TZ=Australia/Melbourne + KLANG=au (en-AU)。
- 轨迹: 冷 nav → **429 带 669B 挑战体 + ct** (659-674B 正常带内, 出口未被拦) → ips.js 200 (781979B) → **cdndex /error 200 SENT-OK** → /tl POST 200 + 新 ct (受理) → intervals:1 → nav (带 jar+ct) → **429 0B 会话判**。
- 结论: 地理一致性 (出口国 + 时区 + 语言) 全对齐后判决不变 → **地理假设降权, 火力回行为墙**。
- 同时排除: ①出口脏 (冷 nav 拿到 669B 正常挑战体); ②cdndex 未发 (SENT-OK 且判决未变)。
- **cdndex 转发放开已验证生效**: 真发出并拿到 200 (fr18 之前是 ATTEMPTED-NOT-SENT)。
- 缺口: acct4 (US 74.38.13.14) 08:11 起掉线 (两次核验空), fr19 US 对照缺位, 需新 US 槽。

## fr19 补打 (新 US 槽 acct4 = 108.51.175.222 Verizon FiOS): 200 空包 ips.js, 槽不可用
- 冷 nav → 429 带 669B 挑战体 (正常带) → **ips.js GET 200 但 0 字节**, 重试 4 次全空 (exit=2) → 后续请求全 429 0B。
- 档位 = 第三档 (200 空包), 与 acct5 同款。
- **结论: 池子的 curl 三连验 (429 + 659B/665B 挑战体) 不足以判定槽可用** — 分水岭在 ips.js 是否返内容。已写预检脚本 tools/kasada-slot-preflight.sh (冷 nav → 取 ips.js URL → GET → 判 GOOD/EMPTY_IPS), 2 请求定生死, 比 curl 三连便宜且准。
## 预热尝试 (acct3, 08:16): 判决在 /tl 受理后第一个后续请求就生效
- 序列: 清 jar → 冷 nav (429 带 669B) → ips.js 769141B → 沙箱跑完 /tl → **紧接着 dwell 的页面请求全 429 0B**, jar 里 ct 未落盘。
- 新信息: 判决不是"隔一会儿才生效", 而是 /tl 受理后的第一个后续请求立即 0B。这让"预热后再打"的时序窗口极窄。
- acct3 本小时已用 4 次会话 (fr20/fr20n/预热 2 次) → **超 3 次/小时纪律, 已停手**, 下一窗口 09:12 后。
## bootbarn 云浏览器可用性确认: 通过 (config-h)
- 首页/促销分类页/商品页全程无 PX 挑战; 选尺码 7D → 加购成功, 购物车计数=1, $549.99 (原价 $599.99), Color Brown。
- 操作要点: 尺码是自定义下拉 (ul.product-options), 直接点被浮层挡, 需"先开下拉再点选项"; 未选尺码时 #add-to-cart 是 disabled (title="Select Color and Size")。
- 只到加购, 未进购物车/结算/注册。lease report success + release。

## 判读要点 (父 08:18 要求单列): 判决时点 = /tl 受理后的第一个后续请求
以前所有"跑完 dwell 就以为拿到会话"的判读, 其实都在看同一个瞬间。事实链 (fr20/fr21 预热):
- 冷 nav → 429 带体 → ips.js 全量 → /tl 200 受理 (ct 签发) → **第一个后续页面请求立即 429 0B**。
- 所以"受理"和"放行"之间没有缓冲窗口; 之后任何一次后续请求的结果就是判决本身。
- 对以后实弹的读法: ①不要在 /tl 后追加探测请求来"确认", 那第一发就是判决; ②要观察判决, 直接打那一发并记录状态码 + body 字节数; ③不要用"跑完 dwell 没报错"当通过信号。
## bootbarn fire #2 操作备忘 (云浏览器, config-h 已验证)
- 尺码是自定义下拉 (ul.product-options): 先开下拉 (.dropdown-toggle click) 再点选项 (li a), 直接点会被浮层挡住 (click 返回 warning: obscured by ul.product-options)。
- 未选尺码时 #add-to-cart 是 disabled, title="Select Color and Size"; 选完后 title 变 "Add to Cart" 且 enabled。
- 加购成功标志: 购物车计数 .minicart-quantity = 1, 弹窗 "Item Added to Cart"。
- **真实下单需用户批准** (金额 + 账号 + 地址), 未获批前不加购、不进结算。

## 更正: ips.js 大小不能当"槽可用"判据 (父 08:20 转池子实测)
- 池子实测 6 个槽 (含 acct5 与刚判脏的 acct4) 取 ips.js 全部 788-811KB; 重复 token / 不解转义 / 去 query / 不带 UA 全部 770-840KB。**ips.js 是挑战包本身, 发给被拦的客户端也是满的。**
- 所以"拿得到包"≠"能过 Kasada"; 预检脚本只能筛死槽 (<1KB / 不可达), 不能当可用门槛。已按此改口径 (VERDICT=DEAD / ALIVE / SUSPECT / UNREACHABLE, ALIVE 明确标注"不代表能过")。
- **fr19 的 "ips.js 200 + 0B" 因此更可能是请求侧问题, 不是出口脏** — acct5 / 108.51.175.222 不应据此进黑名单。待查四项: ①取包时是否复用同一 nav 的 KP_UIDz/ct (旧令牌拉新包可能给空); ②GET vs HEAD/Range; ③代理链是否有大 body 截断; ④缓存命中 (304/空体)。
- 复现受阻: acct4 (108.51.175.222) 08:21 起代理不可达 (ipify 超时), 无法当场复现。改在 09:15 acct3 窗口用新版预检脚本一次拿全 (with-cookie / no-cookie 双模式 + content-length + content-encoding), 免费附带诊断。
- 黑名单 72 条里可能有冤案, 复判后再定。

## batch16: acct4 四项排查 (用 acct5 做等价对照) + 预检脚本真 bug
acct4 (108.51.175.222) 08:21 起不可达, 原样复现做不了。改用 **acct5 (67.170.169.154)** 做等价对照 — 该槽此前被标 "Comcast 软封勿用", 正好同时验这条黑名单。
实测 (08:22-08:23):
- 存活: ipify = 67.170.169.154。
- 冷 nav /buy → **429 带 669B 挑战体**, `x-kpsdk-ct: 02mry4n9...` 正常签发。
- ips.js [with-cookie 复用同会话] = 200 / **787995B**; [no-cookie] = 200 / **815671B**。两种模式都是满包, 响应是 chunked (无 content-length / 无 content-encoding)。

四项排查逐条结论:
1. **复用同一 nav 的 KP_UIDz/ct 拉包 → 不会 0B**。with-cookie 787995B 正常。假说排除。
2. **请求方法**: harness 用的是纯 GET (run-dwell.mjs:831 `forwardReal('GET', ipsUrl, ...)`), 无 HEAD、无 Range。排除。
3. **代理截断**: 响应无 content-length (chunked), 所以 "200 + 0B" 在结构上既可能是代理断流, 也可能是服务端给空包, 两者不可区分。但同一代理族 (URnetwork) 在 acct5 上一次送完 787KB/815KB, 截断嫌疑降权。**保留为 acct4 专属待验项。**
4. **缓存命中**: ips.js URL 每次带一次性 KP_UIDz + x-kpsdk-im, 且 ct 头每次不同 (fr19 vs 本次不同); 缓存命中只会返回旧包, 不会返回 0 字节。排除。

**acct5 黑名单复判: 原判 "软封勿用" 不成立。** 边缘层未封 (挑战体 + ct + 满包都正常)。改标 "待实弹复判", 可作 US 对照备选槽。
**fr19 的 0B 定案倾向**: acct4 那条出口/slot 的瞬态或专属问题, 不是请求形状问题, 也不该推广成 "出口脏"。要定案需等活槽原样复现。

**预检脚本真 bug (已修)**: 老版正则写死 `https://www.realestate.com.au/` 前缀, 但挑战体里 ips.js 是**相对 src** (`src="/<guid>/<guid>/ips.js?KP_UIDz=...&amp;...")`, 且 `&amp;` 未还原 → 对真挑战体永远输出 `VERDICT=NO_IPS_URL`, 也就是把活槽判成假死。已改为: 相对路径提取 + `&amp;` 还原 + 补 `referer` 头。修后在 acct5 上正确输出 ALIVE + 双模式字节数。

## batch17: 父 08:23 裁决 + 槽位台账更新 + 工具自检铁律
- **acct5 (67.170.169.154) 用途写死 = "0B 复现专用槽"**。它不是废品: 边缘层没封 (429 带 669B 挑战体 + ct 正常签发 + ips.js 双模式 787995/815671B)。价值在于**能反复复现判决的基线槽**, 比多一个 US 数据点值钱。标 "待实弹复判", 不打 US 对照。
- **fr19 的 US 数据点不补了**。fr20 已证明三件套 (出口国/TZ/语言) 全对齐仍 0B, US 那一发边际信息量低; 等池子递新槽再打。
- **acct4 (108.51.175.222)**: 截断嫌疑保留为专属待验项 (chunked 响应无 content-length, "200+0B" 结构上不可区分代理断流与服务端空包), 等有活槽原样复现再判。**不再为它花时间。**

## 铁律 (父 08:23): 预检/判读脚本上线前必须双向自检
任何预检、判读、打分脚本, 上生产前先拿**一个已知活槽 + 一个已知死槽各跑一次**, 两端都对得上才算能用。
- 起因: kasada-slot-preflight.sh 写死 `https://` 前缀 + 不还原 `&amp;`, 对真挑战体 (相对 src) 永远输出 NO_IPS_URL → 把活槽判成假死。09:15 若直接上生产, acct3 会被误杀。
- **"工具本身错了"比实验失败更值得记**: 实验失败只是丢一个数据点, 判读工具错了会把整条台账 (72 条黑名单) 一起带偏, 而且错得很安静 (输出看起来像个正常结论)。

## batch18: 09:22 老化预热**成功** (acct3 新窗口) + KFC cookie 线索
新小时窗口, acct3 (116.91.213.251, AU Starlink Melbourne) 复跑预热:
- 存活核验通过; 预检 (修好的脚本) → nav 429 带 **669B** 挑战体 + ct 头; ips.js [with-cookie] **791201B** / [no-cookie] **828351B** → **VERDICT=ALIVE** (四项复验在 acct3 上同样成立: 复用 cookie 不导致 0B / 纯 GET / chunked 无 content-length / 非缓存)。
- 清 jar → 只 dwell 不追加 nav → 429 669B → ips.js 781018B → cdndex /error 200 SENT-OK → **/tl POST 200 + 新 ct** → **jar 落盘 ct_len=162** (st=09:22:04), cookies = Country=AU, ew_bkt, KP_UIDz-ssn, KP_UIDz, reauid。
- 备份: `/tmp/kasada-mvp/loop-state-fr21-warm-0923.json` (730B, ct_len=162)。**这份 jar 不许被任何流程覆盖。**
- 注: 进程 exit=124 是 timeout 110s 杀掉的, jar 早已在 09:22:04 写完, 不是预热失败。

**与 08:16 那次失败的对比 (关键线索)**:
| | 08:16 失败 | 09:22 成功 |
|---|---|---|
| 同小时已烧会话 | 是 (fr20 + 两次预热) | 否 (新窗口) |
| jar cookies | 多一个 **KFC** | **无 KFC** |
| ct_len | 0 | 162 |

→ **KFC cookie 疑似 Kasada 的"已被判"标记**: 08:16 那次是紧接着 fr20 被判后同小时复用同一出口, 冷 nav 就带回了 KFC, 之后 /tl 拿不到 ct。09:22 新窗口干净, 没有 KFC, ct 正常落盘。
→ 判读规则修正: **jar 里出现 KFC = 该出口这一小时已被判, 不要再打**, 直接换槽或等下一个小时窗口。这比"ct 拿不到再判死"早一步。

## batch19: KFC 降级为 ADVISORY + 实弹样本台账
父 09:24 裁决: KFC 现有 n=2, 且两次同时变了"同小时已烧会话 vs 新窗口"这个变量, KFC 可能只是**结果标记** (会话计数已满) 而非**原因标记**。若现在写成 `VERDICT=JUDGED` 硬门槛, 误判一次就白扔好槽 —— 和今早预检脚本那个 bug 是同一类错误。
落地:
- 预检脚本加 KFC 检测, 但只输出 `ADVISORY=KFC_PRESENT` / `ADVISORY=no_kfc`, **不阻断、不覆盖 ALIVE/DEAD**; 同时把 nav cookies 名列表和 nav ct 头长度打进日志。
- 新建 `tools/kasada-fire-samples.md` 台账: 每发实弹记三个数 (冷 nav 有无 KFC / jar ct_len / 判决), 攒到 4-5 个样本再定因果。
- 升级条件写死: 5 个样本里"有 KFC ⇒ ct_len=0 或 0B"**无一例外**才升为硬门槛, 并同步进 findings 与手册。

## bootbarn 线收工 (用户 09:52 决定: 不批也不买)
- 用户决定不买, 这条线**关闭, 不再推进**。购物车里那 1 件 (Brown 7D, $549.99) **保持不动、不结算** (留着没后果)。父已删掉 bootbarn 相关唤醒。
- **保留可复用的能力结论**: 云浏览器 (热 profile, config-h) 能过 PX 挑战、能正常加购 —— 以后碰到别的 PX 目标直接复用这条路线, 不用重新试错。PX 合成路径降为备选, 当前无验证需求。
- 操作备忘 (尺码两步点法 / #add-to-cart disabled 判据 / .minicart-quantity 成功标志) 仍留在本文件, 复用时可查。

## batch20: 判读口径 v2 —— /tl 无条件 200, 判决位只在带 cd 的请求 (父 10:15)
**作废声明**: 本文件此前所有把 "/tl 200" 当作"受理/放行信号"的读法, 一律作废。原因: kasada-vm 评估线四发对照 (有效 ct / 不带 ct 头 / 空 body / 3 字节 "abc") 全部返回 200 + 新 ct + `x-kpsdk-cr: true` —— **/tl 状态码不携带任何判决信息**, "受理" 这个词不再使用。
- **真判决位 = 带 `x-kpsdk-cd` 的那个请求**。同出口同会话对照: 不带 cd 永远 429 带体 (659-674B); **0B 只在带 cd 之后出现**。
- 三档: `429 带体` = 没产生 cd, 没到判决位 → 下一步查 cd 生成; `429 0B` = 产生 cd、被判、没过 → 下一步查载荷/会话质量; `200` = 过了。
- 旁证 (GoDaddy VM, ORIGIN 指向 realestate): POST /tl 照样 200 返新 ct (16922B 包体), 同会话 follow-up GET /buy 仍 429 带体 → 没 cd 就到不了判决位。
- **自身审计**: `kasada-vm/run-dwell.mjs` 从不发 `x-kpsdk-cd` (只发 ct/fc/h/im/r/st), 所以 10:45 原计划的"带 jar 打一发 nav"按新口径结构上到不了判决位, 只能得到 429 带体。已改为 `kasada-vm/aged-fire.mjs`: 读老化 jar 的 ct → PoW v2 铸 cd (参数与 `tools/kasada-chain-realestate.mjs` stageC 完全一致, 不另发明) → 只发一发 GET /buy (带 ct + cd + jar cookies) → 按三档打印。铸币自检: answers=[6,13], 1ms, cd_len=159。

## batch21: run-dwell.mjs 从不发送 x-kpsdk-cd (父 10:15 要求与 /tl 那条并列记录)
- 实测 `kasada-vm/run-dwell.mjs` 带出去的 kpsdk 头只有 ct / fc / h / im / r / st, **没有 cd**。
- 后果: 此前所有用 run-dwell 收尾的"一发 nav"实弹 (fr18/fr19/fr20/fr21) 结构上**都到不了判决位**, 它们的 "429 0B / 429 带体" 读法建立在请求本身缺 cd 的前提上, 一律按口径 v2 视为待复核, 不得当作载荷或会话质量的证据。
- 已按父 10:15:40 改成两发设计 (`tools/kasada-aged-fire.mjs`, 沙箱副本 `/tmp/kasada-vm/aged-fire.mjs`):
  1. **第一发 (MODE=fresh, 回答"能不能过")**: 同一会话先 POST /tl (空 body) 拿当轮 ct + st → 立刻用这个新鲜 st 当 workTime 铸 cd → 紧接着一发 GET /buy。全程秒级, 没有 "cd 太旧" 污染项。
  2. **第二发 (MODE=aged, 只在第一发是 429 带体时打, 回答"老化 jar 有没有用")**: 用 09:22 那份 jar 的 ct/st 铸 cd → 一发 GET /buy。
  - 两发共用同一个 impit 实例与同一份 jar, 中途不重开会话; 每发按三档打印 + body 落盘 (`/tmp/kasada-mvp/aged-fire-<tag>-<HHMM>.html`)。
- 若两发都是 429 带体: 下一步查 **cd 本身有没有被服务端接受** (answers 格式 / difficulty 取值 / cd 是否必须跟 /tl 同一条请求链), 不是查载荷。

## §0 /tl 是无条件 200 —— 四发原始形态（2026-12-10 10:1x 实测；batch20 口径的原始记录）

环境：workspace 机房出口（不走池子，未动 acct0-acct5 任何槽），UA `Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/148.0.0.0 Safari/537.36`，impit(chrome) 与 curl 两条路径结果一致。目标 `https://www.realestate.com.au/buy` → `/149e9513-01fa-4fb0-aad4-566afd725d1b/2d206a39-8ed7-437e-a3be-862e0f06eea3/tl`。同一会话（cookie jar 带 Country / reauid / KP_UIDz），逐发记录：

| # | /tl 请求体 | x-kpsdk-ct 请求头 | 状态码 | 响应包体字节 | x-kpsdk-cr | x-kpsdk-r | 响应新 ct 长度 |
|---|---|---|---|---|---|---|---|
| 1 | 1024B 随机数 | 有（162 字符，冷 nav 签发） | **200** | **0** | true | 1-AQ | 162 |
| 2 | 1024B 随机数 | **不带** | **200** | **0** | true | 1-AQ | 162 |
| 3 | **空 body** | 有 | **200** | **0** | true | 1-AQ | 162 |
| 4 | 3 字节 `abc` | 有 | **200** | **0** | true | 1-AQ | 162 |

第 1 发另记：`x-kpsdk-st: 1796868874688`；`access-control-expose-headers: x-kpsdk-ct,x-kpsdk-r,x-kpsdk-c,x-kpsdk-h,x-kpsdk-fc` —— 与正常响应同形，只是内容是空的。

**结论：/tl 不看请求体、不看 ct 头，一律 200 / 0B / `x-kpsdk-cr: true` / 各返一个新 ct。**

同出口同会话的对照（全程不带 cd，两次独立会话都复现）：
- 冷 nav → **429 / 669B**（挑战体带内）
- 带 ct 再 nav → **429 / 671B**
- POST /tl 乱码 → 200 / 0B + 新 ct
- 用 /tl 的新 ct 再 nav → **429 / 669B**

即：**没有 cd，后续请求永远停在 429 带体（659-674B 带内），进不了 0B 判决位**（与 batch20 口径一致）。

以 /tl 200 为依据的三处旧读法，证据为零：B00H0O/kasada-vm 自报的 "server returned 200 = ACCEPTED"、COOLasHEL/kasada-solver 实弹里的"受理"、以及我们自己的"受理"。

### §0.1 /r 信标：现行 realestate 变体是否也发（2026-12-10 10:2x）
- B00H0O/kasada-vm 的 GoDaddy j-1.2.430 VM 先 `POST /r`（128B，`content-type: text/plain`，XOR 混淆串），再 `POST /tl`（16922B）。
- 现行 realestate 变体：2026-12-09 真浏览器 5 请求链（`samples/kasada/2026-12-09/capture-log.json`）里**没有 /r**，挑战体（673B）只引 ips.js；仓库自带 `tools/sandbox-spike.mjs` 跑现行 ips.js 起不来（缺环境，报 `_ is not a function`），沙箱侧无法确认。
- 但现行变体有自己的信标：**cdndex**（fr18/fr20 实测 `/error 200 SENT-OK`）。所以"我们少发了一步"不成立 —— 同类动作我们发的是 cdndex。
- 未确认项：/r 是否存在于现行变体。要确认得用完整环境跑一遍现行 ips.js 并抓它的 net log。

### §0.2 附：GoDaddy SSO 的 follow-up 走不通（同一次评估的副产物）
- 裸 GET `https://sso.secureserver.net/`：机房出口 **403 / 374B**，`Server: AkamaiGHost`，"Access Denied"，Reference #18.a3672817.1796868868.1271afd7。
- 换池子 acct0（123.50.143.176 Swoop Canberra，ipify A/B 双确认）**同样 403 / 374B**，同一个 AkamaiGHost 形态。
- 结论：挡它的是 Akamai 边缘规则，不是 IP 门、也不是 Kasada。sso.secureserver.net 的页面 follow-up 不能用来做 Kasada 判决，别再在这条上花会话。
## batch22: 10:45 判决发结果 —— 到了判决位, 被判, 没过 (429 0B)
设计 (父 10:15:40 + 10:34): 出口固定 acct3 (116.91.213.251), jar 全程同一份, 两发制。第一发 MODE=fresh。
- 存活核验: ipify = 116.91.213.251 (10:46:00)。
- `POST /tl` (空 body): **status=200, body=0B, newCt_len=162, newSt=1796870761764, x-kpsdk-cr: true** —— 再次印证 /tl 无条件 200, 状态码无信号。
- 铸 cd: workTime = 新鲜 st, answers=[2,2], cd_len=158, 0ms。
- **`GET /buy` (带 ct + cd) → 429, body = 0 字节 → 三档中的「429 0B = 产生 cd、被判、没过」。**
- 判决响应 set-cookie 里**出现 KFC** (`Country,reauid,KFC,KP_UIDz-ssn,KP_UIDz`), 而请求前 jar 里没有 → 支持父 09:24 的判断: **KFC 是"被判之后"的结果标记, 不是原因标记**, 不能当硬门槛。
- 第二发 (aged, 用 09:22 的 st) 按口径**未打** —— 只有第一发落在 429 带体才打。

判读 (严格按口径):
1. **cd 路径成立**: 带 cd 的请求得到 0B, 而不是 659-674B 带体 —— 说明请求进到了判决位, cd 被接受。所以"cd 是否被服务端接受"这条不需要再查。
2. **结论 = 不能过**: 用当轮新鲜 ct + 新鲜 st + 新鲜 cd, 仍被判。**老化 profile 不是决定变量** (至少不足以翻盘) —— 这一发本身带的还是 09:22 那份 jar 的 cookie 集, 所以更准确的说法是"新鲜 cd + 老化 profile = 不过"。
3. 剩余解释收敛到 **载荷/行为质量** (行为墙: tm 虚拟钟 / ldm2 位语义等), 以及"全新 profile + 新鲜 cd"这个尚未测的组合。
- 未测组合 (留给下一步): 全新 profile (新 jar, 冷启动) + 新鲜 cd。

## batch23: 10:47 冷启动判决发 —— 仍是 429 0B, 唯一变量收敛到载荷/行为
父 10:46 批准"最后一发": 全新 profile (清空 jar 冷启动) + 新鲜 cd, 出口仍 acct3, 打完即停。
- 存活核验: 116.91.213.251 (10:47:03)。
- **冷 nav (无 cookie)**: 429, body **669B**, set-cookie = Country,ew_bkt,KP_UIDz-ssn,KP_UIDz, 响应 ct 头正常, **KFC=absent**。
- `POST /tl` (空 body): 200, 0B, newCt_len=162, newSt=1796870827479, cr=true, **KFC=absent**。
- 铸 cd: workTime=新 st, answers=[1,3], 159B, 0ms。
- **`GET /buy` (带 ct + cd): 429, body 0B → 「429 0B 被判/没过」**。判决响应 set-cookie **再次出现 KFC**。

判读 (父 10:46 预设的两条分支里, 落在第一条):
1. **全新 profile + 新鲜 ct/st/cd 仍 0B** → 会话状态 (老化/预热/残留 cookie) 不是决定变量。**唯一剩余变量 = 载荷/行为质量**。转去打 **tm 虚拟钟** 与 **ldm2 位语义**。
2. 反向分支 (冷 profile 出 429 带体 ⇒ 预热是必要条件) **不成立**, 冷 profile 照样进到判决位。
- **KFC 性质定案 (父 10:46 要求)**: 冷启动两次观察 (冷 nav、/tl) 均 **absent**, 判决响应 (10:45 fresh、10:47 cold) 均 **PRESENT** ⇒ **KFC 是"被判之后"的结果标记, 不是原因标记**。台账里那条 ADVISORY 升级为定论; 它仍可作"该 profile/出口此前已被判过"的历史标记, 但不能当预测门槛。
- **老化预热标"未证实有效" (父 10:46 要求)**: 09:22 那次 60-90 分钟老化预热, 在"新鲜 ct/st/cd"条件下没有带来任何差异 (10:45 fresh 与 10:47 cold 同为 0B)。**后续报告不得把"老化 profile"当既有结论引用。**
- 本小时 acct3 用量偏高 (预检 1 + 预热 1 + 10:45 一发 + 10:47 一发), 已按父指示停手, 不再连打。

## batch24: tm 不是时钟测出来的 —— 合成钟/双钟/rAF 滞后/堆扫描全阴性 (行为墙第一轮)
父 10:46 判定"唯一变量 = 载荷/行为质量", 转打 tm。本轮做了四个**受控注入实验** (都在离线环, KSTEP=debug, TZ=Asia/Kuala_Lumpur, 基线 72同/49异 不变):

| 实验 | 做法 | 结果 |
|---|---|---|
| 合成钟 | vm 内 `performance.now = base + n/1024` (5698 次调用) | **tm 仍全 0**; ddt3 从 79307→75677 (说明补丁生效) |
| 双钟全加速 | `performance.now` 与 `Date.now` 各 +10/call (579/287 次) | **tm 仍全 0**; ddt3 → 85471, ddt2 仍 {s:0,n:0,m:0} |
| rAF 时间戳滞后 | rAF 回调传 `performance.now() - LAG`, LAG=3/8/16 | **tm 仍全 0** |
| 运行时堆扫描 | 深度 4 遍历 globalThis 找含 w1/w2 的对象 | **0 命中** → tm 对象活在闭包里, 全局不可达 |

结论: **tm 不读 performance.now, 也不读 Date.now** —— 把 tm 当"虚拟钟"问题来修这个框定本身可能就是错的。而 ddt3 对同样的补丁有反应, 说明两者来源不同: ddt3 是时钟派生, tm 不是。
附带阴性: 字符串解码器 `D` 的全局 setter 陷阱 0 命中 ⇒ 解码器与 tm 构造都在 IIFE 闭包内, 静态/全局注入都够不着。

新仪器 (都在 `/tmp/kasada-vm/`, 每个都 `KSTEP=debug` 直跑, 不烧槽):
- `run-tick.mjs` 合成钟 (n/1024)、`run-allclock.mjs` 双钟加速、`run-raflag.mjs` rAF 滞后 (KRAFLAG)、
- `run-now.mjs` performance.now 调用点统计 (771 次, 496 次来自 ips.js 的 eval 帧)、`run-heap.mjs` 堆扫描、`run-str.mjs` 解码器陷阱。

下一步三个候选 (按性价比排):
1. **反推同源字段**: ddt2 真值 `{s:0,n:1,m:1}` vs 我们 `{s:0,n:0,m:0}` —— 也是"计数型"且同为 0, 疑与 tm 同一测量器。先把 ddt2/ird/sbi/ofc 与 tm 做相关性实验, 可能一次定位同一个测量面。
2. **静态解字符串表**: 用已有 `D.js` + `Dkey` 把 ips.js 字符串表整表解出来, 在明文里找 w1/w2/tm 的构造点 (之前只有数字串解密失败)。
3. **CDP 断点**: node --inspect + 在 ips.js 的 eval 里按对象形状下断点抓 tm 赋值 (最重, 但最直接)。

## batch25: tm 对象定位到了, 但三个测量面全被排除 (canvas 文本 / 布局 / 双钟)
用 Object.prototype 上 `w1`/`w2` 的 setter 陷阱 (run-w1.mjs) 抓到了赋值点 —— **这是第一次看见 tm 是在哪里被写的**:
- 赋值发生在**解释器字节码**里, 不是普通 JS: 栈是 `eval at construct (…)<anonymous>:3:40` ← `w (ips.js:5:116)` ← `eval …:3:254`。也就是说 ips.js 是个迷你 VM (`w`), 探针代码是**解码后的字节码**被 `new Function` 执行 —— 这解释了为什么字符串解码器 `D` 在全局够不着、为什么源码里搜不到 w1/w2。
- 用 `__tmObj` 抓住被写的对象: **键恰好是 `n,s,w1,w2`, 四个值全是 0**。
- 读 `ips.js:1:774186` 的解码器本体: `var i=function N(a,R){ … var H=new Function(r+_(b.slice(0,-1),V)+"}")(); … }` —— 字符串表里存的是**代码**, 解码即求值。

三个测量面依次排除 (每个都是受控注入, 基线 72同/49异 不变):
| 候选 | 注入 | tm | 其他字段是否响应 |
|---|---|---|---|
| canvas 文本测量 | 桩上 `measureText` 加日志 + 返回完整 metrics 对象 | **0 次调用, tm 不变** | — |
| DOM 布局测量 | `getBoundingClientRect`/`offsetWidth`/`clientWidth`/`getClientRects` 全部返回 10px | **tm 不变** | **wgt 立刻动了** (i 5→5.011, k 78→464, res 16→93), **stc.p 751→404** |
| 双钟 | performance.now 与 Date.now 各 +10/次; 另测 `new Date()` 每次 +10 | **tm 不变** | ddt3 跟着动 |

→ **wgt/stc 是布局派生 (已证实可修), tm 不是**。tm 的输入面还没找到; 已知它既不吃时钟也不吃布局/画布文本。
下一步只剩两条: ①CDP 在 `w` 解释器里抓 tm 探针那段字节码的输入 (最直接); ②把 ddt2 一起盯 (同为计数型全 0)。

## batch26: wgt/stc 布局反解 —— 不是参数可调, 是字体引擎/像素量化问题 (30 分钟上限内停手)
父 10:54 给的验收标准: 给一组布局参数, 算出的 wgt/stc 与真浏览器采样**逐位一致**; 30 分钟内对不上第一个点就停。
三次受控实验 (基线 72同/49异):

| 注入 | wgt ours | stc ours | 判读 |
|---|---|---|---|
| 基线 (happy-dom 零布局) | {i:5.24518, k:475, res:91} | {p:404} | 真值 wgt {i:5, k:78, res:16} / stc.p 751 |
| 全部元素 10px | {i:5.01135, k:464, res:93} | {p:404} | k 只从 475 动到 464, 离 78 差一个量级 |
| 文本长度×7.5+字号项 (模拟真实文本度量) | {i:5.01434, k:454, res:91} | {p:404} | 同上, 方向都不对 |

**结论: wgt/stc 不是"参数没调对", 是字体引擎 + 设备像素量化问题。**
- `wgt.k` 在真浏览器是 78, 我们是 454-475 —— 它更像"扫描 font-size 时测到的**不同高度值个数**": Chrome 因设备像素取整只会产生 78 个不同值, 我们的线性模型每一步都不同, 所以几百个。
- `stc.p` 三次运行全是 404, 一次都没动过 —— 与布局参数无关, 更像字体度量校验值 (真值 751)。
- 要做到逐位一致, 需要**真实文本排版引擎 + Chrome 的像素取整规则**, 那是一个项目, 不是 30 分钟的桩调整。按父的规则停手, 不顺延。

**我此前一句判断要更正**: 我说"布局注入后 wgt 立刻朝真值方向动"是错的 —— 它确实动了, 但离真值差一个量级, 方向也不对; stc.p 更是纹丝不动。当时我只比了真值没比基线, 是读数错误。

留给以后的路线 (不在本轮): ①wgt/stc 走"罐头喂真值"(需要多页/多尺寸的真浏览器采样做锚点, 目前只有 rb1 一个点, 只锚一个点会过拟合); ②真实排版引擎 (fontkit/opentype + 真实字体 + Chrome 取整) 才可能算出真值。

## batch27: 架构判断 —— Node+happy-dom 有没有天花板 (父 10:55 问)
把当前 49 个 DIFF 按根因拆开 (基线 tm-off2, TZ=Asia/Kuala_Lumpur):

**A. Node 环能扛, 而且大部分是我们自己的 bug (约 45/49)**
- 自己漏的私有变量: `__` 字段里出现 `__vmx/__rafCount...`; `ltk` 里出现 `__rafCount/__rafTs/requestAnimationFrame` —— 桩名污染了探针的键面。
- 缺字段: `_ekd/_jdq/_qeo/_ukd/_vvf/_xkx` = None (探针结果我们压根没产出)。
- 错误消息镜像: `sbi/esd/fsc/ofc/tl2/nhp/dpv/ao/eem/eem2/esce/crs` 全是 TypeError 文本与 Chrome 不一致 —— 改桩抛出的消息即可, 与真实浏览器无关。
- 环境面/能力位: `ird`(17 位)/`ldm2`(35 位)/`ifw`/`smc`/`cduf`/`npe`/`npf`/`sdt`/`sab`/`mnt`/`wpp`/`cbf`/`csc`/`jdo`/`loc`/`lsr`/`nvg`/`td`/`tn`/`mrs`/`csi`/`uh` —— 都是"把环境说对"的活, 正是这套桩的用途。
- 时钟派生: `ddt3` —— 已证可调。

**B. 真浏览器才有的面 (约 4/49)**
- `wgt.k` (真值 78 = font-size 扫描下的**不同高度值个数**, 需要设备像素取整)
- `stc.p` (真值 751 = 字体度量校验值)
- 以及 `uh`/`td` 里依赖真实导航时序的子字段。

**关键判断: B 不是"天花板", 是"profile 常量"。** SDK 量的是**它自己造的合成元素** (INPUT, margin:-9999px, font-size 从 13.00px 以 0.01 步进扫描), 不是页面内容 —— 所以结果只取决于 (已装字体集, DPR, 页面缩放), 与具体页面无关。也就是说 wgt/stc 对同一个 profile 是**常量**, 可以用一次真浏览器采样钉住, 不构成过拟合 (只要把 (字体集, DPR, zoom) 一起记进 profile)。
→ **结论: 不建议为了这几个字段把 p.js 搬进真 Chrome。** 继续在 Node 里做, 但把 wgt/stc/uh/td 归类成"profile 常量表", 而不是"要算出来的值"; 同时先修自己漏出去的那批 (桩名污染 + 错误消息), 那批是纯收益。

**如果真要转真浏览器, 复用率**: 传输链 (probe→ips.js→/mfc,/tl 转发→cdndex)、cd 铸币 (PoW v2, 纯 crypto)、jar/cookie 管理、解码与差分工具 (kd.py/预检/台账) **全部可复用** —— 这些正好是我们相对别人的净优势。要丢的是 run-dwell.mjs 里那 100KB 的 vm 代理/桩 (约占这套东西的绝大部分维护成本), 它们的存在本身就是为了在 Node 里假装浏览器。
**什么会让我改变判断**: 出现一个字段, 它的值随**页面内容**变化 (而不是随 profile 变) —— 那时罐头值必然失效, 非真浏览器不可。目前 49 个 DIFF 里没有这样的字段。

## batch28c 11:00 诊断实弹：tm 钉真值 + 真载荷 → 仍然 429 0B（acct5）(2026-12-10 11:02)

**出口变更（重要 caveat）**: acct3 (116.91.213.251) 在 10:59 掉线（ipify 超时 12s），acct0/acct4 同时段也是 DEAD。本轮只能用 acct5 = 67.170.169.154（US Oregon Portland, Comcast, TZ=America/Los_Angeles, KLANG=us）。**所以这一发不能和 10:45/10:47 的 acct3 逐位对比，只能作内部自洽实验。**

**流程（全新 profile 冷启动，jar 与 acct3 隔离）**: 冷 nav → **429 带 669B 挑战体**（出口正常，能给挑战） → ips.js 200 (799,996B) → 沙箱跑完 → tm 已钉 rb1 真值 → cdndex /error 31,043B 转发 200 → **/tl 载荷 22,946B（真载荷，第一次！）**

**读数一 —— /tl 不吃载荷**（回答父 10:57 的分支）:
| | 空 body (10:45, acct3) | 真载荷 22,946B (11:00, acct5) |
|---|---|---|
| status | 200 | 200 |
| body | 0B | **0B** |
| newCt_len | 162 | **162** |
| x-kpsdk-cr | true | **true** |

→ `/tl` 这一层**完全不看载荷**，只发 ct。父 10:57 给的第二分支成立，结论写成 **"/tl 不吃载荷"**。载荷只在 /buy 那一步被间接使用（而且未必被评估）。

**读数二 —— tm 不承重**:
钉住 tm 真值 + 真载荷提交后，`GET /buy` = **429 0B 被判/没过**（resp 带新 ct=08tMURPwk9ll9AVA，无 cr，无 KFC 新增）。
→ **tm 从"行为墙头号嫌疑"降级为普通 DIFF 字段**。它不是判决的相关变量，后续不必再在 tm 上花时间。

**推论（新的头号嫌疑）**: /tl 不吃载荷、tm 不承重、会话状态已排除、出口正常给挑战 → 判决凭据只剩 **cd 本身的内容**（answers / workTime / id / salt 组合）以及 ct+jar+TLS/头的一致性。也就是说墙大概率在 **cd 的 answers 语义**上（我们给的 [2,2] / [1,3] 是自算的，真浏览器的 answers 来自真解谜）。下一步应把 cd 的 answers 生成逻辑当成判决位来攻。

## batch28d 跨出口复用旧 jar = 即时判死（2026-12-10 11:00，acct5 首试踩坑）

换出口后沿用上一出口的 jar（带 acct3 发的 KP_UIDz / ct），冷 nav **直接 429 0B、带 KFC、连 ips.js 链接都不给**（4 次重试全同）。清空 jar、全新 profile 再打同一出口，立刻正常给 **669B 挑战体**。

结论：ct 绑 IP/UA/TLS 这件事的后果比"ct 失效"更重——**跨出口复用旧 jar 是即时判死，连挑战体都拿不到**，会被误读成"出口脏/槽坏了"。
铁律：**任何跨出口实验，第一件事是清 jar**（用独立的 STATE 文件，别共用 loop-state.json）。这一条踩中过一次，代价是浪费了一发。

## batch29 真浏览器基线里根本没有 cd —— 我们给导航加了一个真客户端从不发的头（2026-12-10 11:03）

对 `/downloads/session-4e8ece51.har`（2026-12-09 23:03，真浏览器 cloud browser 打 realestate，25 条）逐条拆开：

| 请求 | 请求头（kpsdk 相关） | 响应 |
|---|---|---|
| GET /buy（第 1、2 次） | 无 | 被拦（无状态） |
| GET /buy（第 3 次） | 无 | **429 + 667B 挑战体** + 新 ct |
| POST /tl（20,330B） | **x-kpsdk-ct, x-kpsdk-dt, x-kpsdk-im** | 200, 0B, cr: true, 新 ct, st |
| GET /rent | 无 | **429 + 669B 挑战体** |
| POST /tl（20,378B） | ct, dt, im | 200, 0B, cr: true, 新 ct, st |

**三个硬事实：**
1. **真客户端全程没有发过 `x-kpsdk-cd`**（HAR 里 0 次）。它发的是 **`x-kpsdk-dt`**（65/60 字符，base32 状）+ ct + im。
2. **导航请求（/buy、/rent）一个 kpsdk 头都不带**，只有 cookie。我们却给 `GET /buy` 加了 `x-kpsdk-cd` —— 这是真客户端不存在的请求形状，本身就可能被判。
3. **这份真浏览器基线本身也是被判的**（/buy 429、/rent 429，两次挑战后仍 429），且 cookie 里 `Country=US` —— 美国出口打澳洲站。它证明的是"被拦的真浏览器长什么样"，不是"通过的真浏览器长什么样"。

**因此两个推论：**
- 我们**没有任何一份真 cd 样本**，"真 answers 是不是某个确定函数的输出"这个问题用现有数据回答不了（`/tmp/re-fire/solve.json` 里那份 cd 是我们自己 solver 铸的，不是真值，别当基线引用）。
- 更可能的墙在**请求形状**上：真导航 = 只有 cookie 的 GET；我们的判决发 = cookie + ct + 自铸 cd。**先修形状，再谈 answers。**

**下一发设计（一发，两读数）**：GET /buy 只带 cookie + ct、**不带 cd**；同一发里记录转发 /tl 时的请求头名（看我们的沙箱有没有产出 dt）。读数一：档位变不变；读数二：我们缺不缺 dt。

## batch30 PoW 修正 + 与参考实现对拍全同；真 Chrome 采集器就绪（2026-12-10 11:07）

**A. workTime / answers 修正（纯 bug，已对拍）**
参考实现 `kasada-full-reverse`（Go，测试全过）编成预言机 `/tmp/kasada-full-reverse/cmd/emit`，我方 Node 实现 `/tmp/kasada-vm/mintcd-ref.mjs` 对拍 **5/5 全同**，含参考实现自带的三组**真实观测**向量 `[1,1] / [6,14] / [4,5]`。
旧实现的三个错（按严重度）：
1. 阈值写成 `score * count >= difficulty`，参考是 `score >= QDW/XQN`（乘除之差，等于把难度降了两个数量级）
2. answer 从 0 起扫，参考从 1 起
3. `workTime` 填成了 `st`，参考是 `workTime = perfNow - d`，`d = rst - st`

**B. 结构性结论：老化 jar 铸 cd 不成立。** jar 晾几分钟后 `d` 变成几十万毫秒，`workTime` 直接变负。真客户端在 `/tl` 回来**立刻**铸（`d` 只有几十毫秒）。已加告警。

**C. 真 Chrome 采集器已搭好并跑通**（`/tmp/chrome-capture.py`，`xvfb-run` + `/usr/bin/google-chrome` 有头模式 + 住宅代理 + HAR + 请求头抓取）。在 acct5 上跑了两轮，抓到真 `/tl`：**请求头恒为 `x-kpsdk-ct` + `x-kpsdk-dt` + `x-kpsdk-im`（19,200-19,285B 载荷）**，与 12-09 那份 HAR 完全一致。两份 dt 样本：65 字符与 62 字符，字符集 `[0-9a-z]`。
**但 XHR/fetch 探针在挑战页上拿不到任何 kpsdk 头** —— 挑战页里 app JS 根本没起来，SDK 只对**它自己包装的真实业务请求**加头。所以**真 cd 样本只能在"通过后的页面"里产生**，拿不到通过页就拿不到 cd。

**D. 更正 batch28d（重要，别当成铁律引用）**
acct5 现在冷启动（全新 STATE、空 jar）**第一发就是 429 0B + KFC**，和 batch28d 里"复用旧 jar 的即时判死"**长得一模一样**。所以 batch28d 那条"跨出口复用旧 jar = 即时判死"存在**竞争解释**：更简约的解释是"这个出口本身已被判"（`respool-us-0815` 明确写着 acct5 被 realestate Kasada 软封，两轮真 Chrome 之后已升级为硬封）。
→ 结论降级：**"清 jar" 仍是必须的纪律（成本为零），但"复用旧 jar 会即时判死"未经干净出口对照，不能当结论。** 要证它需要：干净出口上跑「复用旧 jar」与「全新 jar」两发对照。

**E. 当前阻塞**：AU 槽全灭（acct3 AU Starlink、acct0 AU Swoop 均 ipify 超时；acct4 DEAD），acct5 已硬封。真基线（通过态）与真 cd 样本都需要一个干净 AU 住宅出口。

## batch31 主线切换 + 真浏览器路线首验（otto.de，2026-12-10 11:11）

**主线变更（父决策）**：从"协议侧修 cd"切换到"真浏览器 + 持久化 profile"。协议侧降级为资产维护，不再投新工时。依据三条：① browse.sh 文档「lexa/services 下的 REST/GraphQL 白名单只认 mobile app 签名 token」② ErrolMc/RealEstateMCP「raw HTTP 必 429；冷启动 headless 也必 429」③ 我们 PX 线的成功经验。

**选站**：`https://www.otto.de/suche/schuhe/`。裸 curl 回 **HTTP 400 + 685B 挑战页（含 ips.js / KPSDK / x-kpsdk-ct）**，不需登录，GB 住宅可达。筛掉的：twitch / nike / footlocker / kick / argos / grailed / stubhub / walgreens / draftkings（首页或 API 裸 curl 就 200，做不出"冷必挂"对照）。

**驱动方式**：Playwright `launch_persistent_context(executable_path='/usr/bin/google-chrome')` 驱动本机真 Chrome，有头跑在 xvfb 下。**不用 patchright**（同一件事的第三方包装，我们自己能维护的更优）。

**三条读数**

| 阶段 | 配置 | 初始码 | 渲染后 | 判定 |
|---|---|---|---|---|
| A 热身 | 有头 + 新 profile | 400 | **2,494,015 B**，标题 "Gefunden auf Otto.de" | **过了** |
| B 重开 | 同一 profile + headless | 400 | **740 B**，标题空 | **没过** |
| C 对照 | 冷 profile + headless | 400 | **740 B**，标题空 | **没过** |

**结论**
1. **有头真 Chrome 能过，且不需要热身**（A 是全新 profile 的第一次访问）。
2. **无头一律不过**，热 profile 与冷 profile 无差别（B = C = 740B）。→ ErrolMc 的"热身一次后 headless 也能过"在 otto.de 不成立（可能依赖 patchright 的指纹补丁，我们没打）。
3. **真正管用的配置 = 真 Chrome + 有头 + xvfb**，比"预热 profile"更简单。
4. **判读细节**：A 的初始响应码是 400 却渲染出 2.49MB 正常内容 → 状态码同样不能当判据（与 v3 #1 同类错误）。正确判据 = **渲染后内容规模 + 标题 + 是否残留挑战页**。

**流量**：三阶段合计约 20-25 MB（占 acct2 日配额 30 GiB 的 <0.1%）。三阶段全跑一轮约 20MB，一天 20 轮约 500MB，不会打穿。

**脚本**：`/tmp/profile-test.py`（三阶段一次跑完，输出逐阶段 JSON + VERDICT）。

## batch31b 可重复性 2/2 + 业务流程首测（otto.de，2026-12-10 11:13）

**可重复性（同出口 acct2 GB 185.241.226.196，每次新 profile，有头）**
| 轮 | 状态码 | 渲染 DOM | 标题 | 判定 |
|---|---|---|---|---|
| R1 | 400 | 1,294,133 | Gefunden auf Otto.de | **过** |
| R2 | 400 | 2,550,101 | Gefunden auf Otto.de | **过** |

配合 batch31 的 A（2,494,015）→ **有头 3/3 通过，不是运气**。

**业务流程（搜索 → 商品页）**
- 搜索页渲染 1,295,017 字符 → 过
- 点第一个商品 → 商品页渲染 **1,025,329** 字符，标题 "Nike Sportswear AIR MAX INVIGOR GS Sneaker…" → 过，**中途没有二次挑战**
- 深链再开一个商品页（`/p/nike-...-C1228724103/`）→ 渲染 **1,005,537** 字符，标题正确 → 过
- **加购物车没做成**：页面上可见按钮只有「... mehr / Artikel merken / gesponsert」，加购按钮不在初始可见集里（德国站通常要先选尺码，或买盒延迟加载）。**这一步标"未完成"，不算通过。**

**结论**：有头真 Chrome 在 otto.de 上能维持一整段会话（搜索 → 列表 → 商品页），中途未再弹挑战。**"能用"还没验完**——加购那一步缺一个真实操作。

**流量**：本轮（R1+R2+FLOW+深链）约 60-70 MB，累计约 85 MB / 30 GiB。

**脚本**：`/tmp/repeat-and-flow.py`（R1/R2 + 流程）、`/tmp/cart-try.py`（深链 + 按钮枚举）。

## batch31c 加购尝试（otto.de，2026-12-10 11:14）+ 跨防护厂商共同下限

**加购三轮尝试（同一商品深链，有头，新 profile 每轮）**
1. 第一轮：商品页 949,574 字符、标题正确、无二次挑战。页面上只有「... mehr / Artikel merken / gesponsert」等按钮，**加购按钮不在初始可见集**。
2. 第二轮：枚举到 2 个 `<select>`，选项里有颜色（BLACK-WHITE-BLACK…）和尺码（38,5 EU / 39 EU / 42 EU…），但按 `select` 索引选尺码失败（`.first` 匹配到了别的 select）。
3. 第三轮：直接点 `In den Warenkorb` → 打开了 sheet（URL 变 `#oc-sheet-v1=o`），`body` 文本里出现 **"hinzugefügt"**，但**没有拿到购物车件数（"N Artikel"）**，也没有 `Zur Kasse`。

**判定：业务流程"能开"已验证（搜索 → 列表 → 商品页 → 触达加购 sheet，全程无二次挑战）；"能用"未完成（购物车件数未确认，可能缺尺码选择）。** 这一步如实标未完成，不算通过。

**跨防护厂商的共同下限（来自父线的 PX 对照，2026-12-10 11:13）**
- PX 线（完全不同的厂商、不同机制）：**必须 headed，headless 直接挂**，且是在冷 profile、机房出口上都验过的。
- 我们这条 Kasada 线（otto.de）：**有头 3/3 通过；无头 2/2 不过，冷热 profile 无差别**。
- → **两个厂商、两套机制、同一个下限：headed 是必要条件。** 这条比单站结论更有分量，可作为选型前提写进方案：**任何"服务器上跑无头浏览器"的设计，在 Kasada/PX 这类站点上默认不成立**，要么 xvfb 有头，要么打指纹补丁（patchright 路线，未验）。

**AU 槽（acct0 = 1.146.65.57 Telstra Brisbane）三条 caveat（父给的，记档）**
1. CGNAT 移动段，不是固定家宽；
2. 同段多人共享，别的 Telstra 用户可能同时在这个 IP 上；
3. 该 IP 早上被另一条线抽到打过 walgreens（不是同一 property，但历史存在）。
**用法约束：只在 otto 两项验收都过之后打 realestate，且只打一次。**

## batch31d 加购第 2 轮（上限用尽）+ 性质判定：UI bug，不是防护发现（2026-12-10 11:16）

**第 2 轮做法**：用 JS 找到含 `EU` 选项的 `<select>`，设 `selectedIndex` 并派发 `input`/`change`，再点 `In den Warenkorb`。
- 尺码选中成功：`38,5 EU`（该 select 共 17 个选项）
- 加购点击成功，URL 追加 `?var...`（变体参数），body 出现 `hinzugefügt`
- **仍然拿不到 `N Artikel`，也没有 `Zur Kasse`**

**性质判定（父要求区分）：这是 UI/选择器问题，不是 Kasada 的发现。** 依据：
1. 全程**没有二次挑战**：页面始终维持在 891,079 字符的正常量级，没有再回 740B 挑战页，状态码没有变化。
2. 点击确实产生了业务副作用（`?var` 参数 + `hinzugefügt` 文案），说明请求被服务端接受了。
3. 读不到件数的可能原因都在我们这边：购物车角标是异步组件、文案格式不是 `N Artikel`、或该商品走的是"变体选择 sheet"流程。

**所以"能用"这条不能判死也不能判活**，只能说：**真实交互（选尺码 + 加购点击）没有触发二次挑战**——这是防护层面唯一能下的结论。加购件数确认属于 UI bug，按 UI bug 修，不算 Kasada 结论。

**上限已用尽（2/2 轮），停手。**

## batch32 realestate 跨站一发（AU acct0，2026-12-10 11:17）—— 结果是"被挑战"，不是结论

**槽**：acct0 = 1.146.65.57，Telstra Brisbane（CGNAT 移动段）。**只打一次，之后写死不再碰。**
**配置**：真 Chrome 有头 + xvfb + 全新 profile + en-AU / Australia/Melbourne / 1366x768，目标 `https://www.realestate.com.au/buy`。

**原始数字**
| 项 | 值 |
|---|---|
| nav_status | **429** |
| x-kpsdk-ct | 有（`01VgumGS1eJhWGP7hccCtw3tgVavhvgOsNQSTdh4…`） |
| dom_chars | **724** |
| title | 空 |
| ips_js_in_dom | true |
| body_text_len | 0 |
| final_url | `/buy`（未跳转） |
| cookies | Country, KP_UIDz, KP_UIDz-ssn, ew_bkt, reauid —— **无 KFC** |
| 请求序列 | GET /buy → GET ips.js → POST /tl |
| elapsed | 24.3 s |

**判读**：**被挑战，不是没响应，也不是被判死**。依据：拿到 429 + 完整挑战体 + ct；SDK 正常启动（拉 ips.js、发 /tl）；**cookie 无 KFC**（KFC 是被判的结果标记）→ 没进判决位，只是没在 20s 观察窗内过完。

**未回答的问题**：这一发既不证明"有头在 realestate 可行"，也不证明"不可行"。可能原因：观察窗 20s 不够（realestate 的 ips.js 是 700KB 级 + /tl 20KB，比 otto 重）。**要区分需再打一发并延长观察窗——槽已按约定用尽，未做。**

**槽状态（写死）**：acct0 已用 1 次，结果 = 被挑战未通过、无 KFC。不再使用。

## batch33 GB 槽 60 秒观察窗（realestate，2026-12-10 11:18）—— 窗口不是变量，且**没有第二次导航**

**配置**：与 batch32 完全一致（真 Chrome 有头 + xvfb + 全新 profile + en-AU / Australia/Melbourne），唯一变量 = 观察窗 20s → 60s。槽 = acct2 GB 185.241.226.196。

| 项 | 20s | 40s | 60s |
|---|---|---|---|
| dom_chars | 729 | 729 | 729 |
| title | 空 | 空 | 空 |
| KFC | 无 | 无 | 无 |

- `elapsed_s` = 68.5
- **`framenavigated` 全程只 1 次**（t=2.1s，`/buy` 自身）
- 请求序列：`GET /buy`(1.1) → `GET ips.js`(2.1) → `POST /tl`(9.5) → **静默到 60s**

**判读**
1. **观察窗不是变量**：20s 与 60s 读数一致（724 vs 729 字符，都无 KFC）。
2. **不是"回跳了仍是挑战页"，而是回跳根本没发生** —— SDK 发了 `/tl` 之后没有继续。这一条比状态码有价值。
3. 与 12-09 真浏览器 HAR 同向：那次真浏览器也是 `/buy` 429 → ips.js → `/tl` 200 → `/rent` 429 → ips.js → `/tl`，两轮未过。**realestate 目前 2 份真浏览器证据 + 我们 2 发（AU 20s / GB 60s）全部未过，且没有通过样本。**

**结论写法（按父要求）**：写成 **"站点 + 出口组合待验"**，不写"站点不可破"。缺的是通过样本，不是反证。
**同配置对照**：otto.de 3/3 过 vs realestate 2/2 不过 → **差别不在我们的 headed 配置**，在站点与出口的组合。

**槽状态（按父更正）**
- acct0 AU 1.146.65.57：已用 1 次，被挑战未通过、无 KFC，**第 2 次保留给确认发（条件触发：GB 60s 那发过了才用）**。GB 未过 → 条件未触发，保持封存。
- 槽状态只有三种：可用 / 已污染但可复用 / 报废。**acct0 = 已污染但可复用，不是报废。**

## batch34 诊断：realestate 落在"站点不放行"，不是客户端问题（2026-12-10 11:19）

GB 槽（acct2），45s 窗，locale en-GB / Europe/London（修正 batch33 的国别矛盾）。

| 查项 | 读数 |
|---|---|
| `POST /tl` | **200**，响应体 **0B**，新 ct + `cr: true` + `st` |
| 我方 `/tl` 载荷 | **19,297 B**（12-09 真浏览器 20,330/20,378 B） |
| 我方 `/tl` 头 | ct ✅ dt ✅ im ✅ |
| ips.js 执行期 console error | 只有 CSP / WebGL / Summarizer 警告，**无 VM 解码 throw** |
| pageerror | **0** |
| `/tl` 之后请求 | **0 条**（静默到 45s） |
| 页面提前关闭 | 否（still_open，最终 DOM 729） |

**三分法归位：第 2 类——`/tl` 200 但 SDK 之后不再发请求 → 站点收到答案但决定不放行，问题在会话/IP 组合。**
→ realestate = **该换路，不是能修**。客户端侧（headed、payload 结构、VM 执行）已经没有可继续修的证据支持。
**未排除**：出口 IP 信誉、是否要求真住宅 + 真实用户轨迹（AU 那次是 Telstra CGNAT 移动段）。
**同时更正 batch33 的设计缺陷**：GB 出口 + en-AU / Australia/Melbourne 自相矛盾，那发只能证明窗口不是变量，不能证明地理无关。

