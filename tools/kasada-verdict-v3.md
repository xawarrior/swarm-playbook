# Kasada 判读口径 v3（2026-12-10 11:10）

> ## 定稿（2026-12-10 12:05）
>
> **本文件已定稿，不再更新。** 用户决定主线收尾、全部实弹停止（"技术都留着，等有用到才把技术拿去用"）。
> 本文是 Kasada 判读口径的**唯一权威版本**；结案与"给没跟过这条线的人看的读法说明书"见 `kasada-closing-2026-12-10.md`。
> 定稿时补入的实测：§16（U4b patchright 自带 chromium、U7 `dt` 不承重）。U1 的 cd 结案见 §15。

> 这份文件替代此前散落在 `kasada-dwell-findings.md` 十几个 batch 里的判读规则。
> 读法：**旧口径 → 为什么错 → 新口径 → 证据在哪**。凡是被"作废"的，不要再在新报告里引用，除非你是在讨论它的作废过程本身。

## 0. 一句话现状

协议侧（Node 沙箱 + 自铸 ct/cd）**从来没有过一个通过样本**；今天之前所有"判决发"的读法，有一半建立在被推翻的前提上。当前唯一被两条独立证据支持的硬结论是：**cd 只挂在非 GET/HEAD 的受保护请求上**，所以我们那套 `GET /buy + 自铸 cd` 的判决形状本身就不成立。

## 1. 判读口径对照表

| # | 旧口径（作废） | 为什么错 | 新口径 | 证据 |
|---|---|---|---|---|
| 1 | `/tl` 返回 200 = 服务端"受理"了我们的载荷 | `/tl` 是**无条件 200**：有效 ct、不带 ct 头、空 body、3 字节 `"abc"` 四发对照全部 200，全部返新 ct + `x-kpsdk-cr: true` | `/tl` 状态码**不是信号**。它只负责发 ct，不表达任何判断 | findings 判读口径 v2 节；commit `5267a04`/`f686fbb` |
| 2 | 429 0B = 载荷质量不行 | 10:45 / 10:47 两发判决发的 `/tl` **请求体是空字符串**（`aged-fire.mjs` 里 `body: ''`），服务端根本没收到载荷；11:00 真载荷 22,946B 与空 body 的回包**逐项相同**（200 / 0B / ct162 / cr:true） | **判决位可达 ≠ 载荷被评估**；进一步：**`/tl` 不吃载荷**。载荷只在 `/buy` 那一步被间接使用（且未必被评估） | commit `10c375c`、`eb22a2d`；`/tmp/tmpin-fire-1101.log` |
| 3 | "载荷被受理" | 见 #1 #2，"受理"没有对应的可观测事实 | **"受理"这个词从判读词汇里删除** | 同上 |
| 4 | tm 是行为墙头号嫌疑 | 把 tm 钉成 rb1 真值（`Object.prototype` w1/w2 setter）+ 真载荷提交，`GET /buy` 仍 429 0B | **tm 不承重**。它是普通 DIFF 字段，不是判决相关变量。⚠ 条件：该实验在 **acct5（已被 realestate 软封的 US Comcast 出口）** 上做的，结论只在该出口成立，干净出口上需复测 | commit `10c375c`、`eb22a2d`；`/tmp/tm-pin2-decoded.json`、`/tmp/tmpin-verdict-1101.log` |
| 5 | 判决发 = `GET /buy` + 自铸 `x-kpsdk-cd` | 参考实现 `vm/headers.go` 的 `BuildCD` 首行 `if !in.CryptoEnabled \|\| !methodNeedsWork(in.Method) { return "", false, nil }`，`methodNeedsWork` = `s != "GET" && s != "HEAD"`；12-09 真浏览器 HAR 里 cd 出现 **0 次**，真 `/tl` 只带 `ct/dt/im`，导航请求一个 kpsdk 头都不带 | **cd 只挂非 GET/HEAD**。判决发必须是**受保护的非 GET 请求**；GET 导航的判决信号是 cookie（KFC/KP_UIDz）+ 状态码 | `/tmp/kasada-full-reverse/vm/headers.go`；`/downloads/session-4e8ece51.har` 第 14/24 条；commit `6b9bb0b` |
| 6 | `workTime` = `st` 时间戳 | 参考实现：`workTime = perfNow - d`，`d = rst - st`（毫秒差）。真样本 `workTime:1862, d:1844` 量级吻合；填 `st` 会差 13 个数量级 | `workTime = perfNow - (rst - st)` | `/tmp/kasada-full-reverse/vm/headers.go:77`；`/tmp/kasada-vm/mintcd-ref.mjs` |
| 7 | 阈值 `score * count >= difficulty`，answer 从 0 起 | 参考实现是 `score >= QDW/XQN`（除不是乘），answer 从 **1** 起。乘法等于把难度降两个数量级 | `score >= QDW/XQN`，answer 从 1 起。我方 Node 实现已与参考实现 **5/5 逐位全同**（含三组真实观测向量） | `/tmp/kasada-full-reverse/vm/work.go:44`；`cmd/emit` 对拍；commit `c11f67a` |
| 8 | 老化 jar 预热后铸 cd 更可信 | `d = rst - st` 在老化 jar 上是几十万毫秒，`workTime` 直接变负。真客户端在 `/tl` 回来**立刻**铸（d 几十毫秒） | **老化 jar 铸 cd 数学上不成立**。cd 只能在同会话 `/tl` 之后当场铸 | `/tmp/kasada-vm/aged-fire.mjs` 负值告警；commit `c11f67a` |
| 9 | 跨出口复用旧 jar = 即时判死 | 该现象与"这个出口本身已被判"**不可区分**：acct5 在全新 jar、空 cookie 的冷启动下同样第一发 429 0B + KFC | **降级为竞争解释**。"清 jar"仍是零成本纪律，但"复用旧 jar 会判死"未经干净出口对照，不能当结论 | commit `c11f67a`（batch28d 更正） |
| 10 | wgt/stc 是要算出来的字段 | 它们是**字体引擎 + 设备像素量化**的产物（wgt.k = font-size 扫描下不同高度值的个数；stc.p 恒 404 vs 真值 751），随 (字体集, DPR, zoom) 变、不随页面内容变 | **profile 常量**，用真浏览器采样钉住即可，不算过拟合 | commit `3fd243a`、`15a89fb` |
| 11 | 探针代码可以在 ips.js 源码里搜到 / 可以在 CDP 上下断点 | ips.js 是**迷你 VM**：探针是字符串表里的字节码，`new Function(r+_(...)+"}")()` 现执行；CDP 抓到的 190 个匿名脚本**全是包装器** | **不能在探针代码上下断点**。要吃得逆整个指令集（项目级），或走参考实现 | findings「第一课」；commit `10c375c`（batch28b） |
| 12 | 真浏览器基线是"通过态"参照 | 我们手上唯一的 realestate 真浏览器 HAR（12-09 23:03）**本身也是被判的**：/buy 429、/rent 429，两次挑战后仍 429，cookie `Country=US`（美国出口打澳洲站） | 那份 HAR 是"**被拦的真浏览器**长什么样"，不是通过态。**通过态基准仍缺** | `/downloads/session-4e8ece51.har` |

| 13 | `/tl` 回包 `body_len = 0`，说明服务端返回空响应 | **读取工具的假象**：CDP `Network.getResponseBody` 在 otto 上读到 **506 字节 JavaScript**（`try { const cookieValue = document.cookie.split(';').find(c => c.trim().startsWith('KP_REF=')) ... }`）；Playwright 的 `response.body()` 读不到这个体，才显示 0 或 -1 | **`/tl` 的回包是有内容的**（otto 506B JS，内容是 KP_REF 还原 + `document.referrer` 覆写）。任何"0B"读数都不再作为观测事实使用；要读回包体必须走 CDP | 2026-12-10 11:54 U5，`/tmp/u5-body-4582.3.bin` |

| 14 | cd 的盐（前像）按站随便取，或从别站样本套用 | **盐是站点常量，不是会话常量**：otto 的盐 = `055007ce12cd3b6d38d12f5b766695d2ad5698751e6ac87ba65fceac2db1a4fa`，**五份样本、两个不同挑战，5/5 复现**。旧实现用错了站的盐 | 每站单独取盐；盐用 `String.prototype.charCodeAt` hook 从页面里直接取（见 §14） | U1 线 2026-12-10 12:00 |
| 15 | 链式哈希把上一轮的 **raw bytes** 喂进下一轮 | 参考实现与真样本一致：链式哈希的输入是**上一轮的 hex 字符串**，不是 raw bytes | 链式哈希：`next_input = prev_hex_string` | U1 线 2026-12-10 12:00 |
| 16 | PoW 候选**从 0 起** | 候选起点是 **1**（v3 #7 的"answer 从 1 起"口径是对的，**旧实现没跟上**） | 候选起点 1 | U1 线 2026-12-10 12:00 |

## 2. 新口径下的判决位定义（替换旧的三档）

- **GET 导航**：不产生 cd，也不该带任何 kpsdk 头。信号只有 cookie 状态（`KFC` 出现 = 被判过）与状态码（429 带 667-669B 挑战体 = 正常挑战；429 0B = 被判且不给挑战）。
- **非 GET 受保护请求**：带 `x-kpsdk-ct` + `x-kpsdk-cd`（+ `x-kpsdk-v`/`h`）。这才是唯一能验证 cd 内容的判决位。
- 所以"判决发"这个说法要收窄：**导航发不是判决发**。

## 3. 自检清单（发之前先过一遍）

1. 载荷到底发出去了没有？（`/tl` 请求体非空？`tl-payload-*.bin` 存在且 >0B？）
2. jar 是不是全新、和这个出口绑定？（跨出口必清）
3. 我发的是 GET 还是非 GET？**GET 上不要发 cd。**
4. cd 是当场铸的还是老化 jar 铸的？（老化 jar 数学上不成立）
5. workTime 是负数吗？（是 = d 太大 = jar 不新鲜）
6. 这个出口是不是已知被封？（`/downloads/respool-*.conf` 里写着 acct5 被 realestate 软封）
7. 读数前先问：这一发的对照是什么？如果对照组也在同一个可疑出口上，结论只能写成"在该出口上"。

## 3.4 「过没过」的判据：状态码不算，渲染后的内容才算（2026-12-10 11:13，写死为规则）

**教训**：otto.de 挑战页回 **HTTP 400**，而解完挑战后正常页面同样以 400 起手（JS 解完再渲染）。今天我已经被状态码骗过一次（把已通过的 A 阶段判成没过）。**任何"看状态码判断过没过"的写法都是错的**，与 v3 #1（`/tl` 无条件 200）是同一类错误。

**过 = 下面三条同时满足（缺一不算）**
1. **渲染后 DOM ≥ 100,000 字符**。实测锚点：otto 正常页 1,005,537 / 1,294,133 / 2,494,015 / 2,550,101 字符；挑战页 **740 字符**。阈值取 100,000 留了两个数量级余量。
2. **标题非空且长度 ≥ 5**，且不等于挑战页标题（挑战页标题为空字符串）。
3. **不残留未执行的挑战脚本**：`document.querySelector('script[src*="ips.js"]')` 为 null，且 `document.body.innerText.length ≥ 1,000`。

**反例对照（同一次运行内）**：B/C 两个 headless 阶段 DOM = 740、标题空 → 三条全不满足；A 阶段 DOM = 2,494,015、标题 "Gefunden auf Otto.de" → 三条全满足，尽管它的初始状态码和 B/C 一样是 400。

## 3.45 「有头能过、无头不过」——并注明它推翻了外部那条结论

**结论**：在 otto.de 上，**有头真 Chrome 必过（3/3），无头一律不过（2/2，冷热 profile 无差别）**。

**跨防护厂商的共同下限（两条线的硬数字）**

| 厂商 | 站点 | 配置 | 冷启动第一发 | 结果 |
|---|---|---|---|---|
| PerimeterX | zillow | **冷 profile + 机房出口 + headed** | **403 / 5,776 B** | **200 / 490,677 B**（第一发就过） |
| Kasada | otto.de | 有头 + 新 profile（住宅 GB） | 400 / 685 B（挑战页） | **2,494,015 B** 正常页（3/3） |
| Kasada | otto.de | **headless** + 冷/热 profile | 400 / 740 B | **740 B 挑战页（2/2 挂）** |

注：PX 那条的 tenant 与 totalwine 不是同一个客户，所以这不是"同一个配置在同一个站上的重复"，而是**两个不同客户、两套机制**上的独立结果。
→ **共同下限：headed 是必要条件；headless 即使 profile 是热的也不成立。** 有数字的两条线同向，比单站形容词结论可靠。分水岭是 **headed / headless**，不是 profile 预热。

**与 ErrolMc/RealEstateMCP 的分歧点（写清楚，别以为谁错了）**：
- 他们：「patchright driving your real installed Chrome with a persistent profile, warmed up headed once … **Headless works from then on**」
- 我们：「真 Chrome + 持久化 profile + 有头热身一次 → 同 profile 重开 **headless 仍然不过**」
- 差异在于**他们用 patchright 打了指纹补丁，我们没打**。所以两种可能并存：① headless 本身被检测，patchright 的补丁把它抹掉了；② profile 里的 token 与 headed 会话的指纹绑定，headless 指纹一变就失效。**两种解释都还没排除**，要区分得做「headless + patchright 补丁」的对照。
- 实践结论不受影响：**我们这条线用有头 + xvfb，比依赖补丁更稳、更好维护。**

## 3.5 协议侧路线：已降级为资产，不再是主线（2026-12-10 11:11）

**降级依据（三条独立证据同向）**
1. browse.sh 的 realestate skill 文档：`lexa.realestate.com.au` / `services.realestate.com.au` 下的 REST 与 GraphQL「whitelisted to the mobile app's signed tokens」，直连 HTTP 必 429，唯一可靠面是有头浏览器渲染。
2. ErrolMc/RealEstateMCP：raw HTTP 每个端点都 429；**冷启动 headless 也必 429**（plain Playwright / 加反检测 / 打过补丁的 Chrome 全一样）；管用的是真 Chrome + 持久化 profile + 有头热身。
3. 我方 otto.de 首验（batch31）：**有头真 Chrome 一次就过，无头冷热 profile 一律不过** → 分水岭是 headed/headless，不是 profile 热度。
4. 端点面缺失：realestate 上不需要 app token 的非 GET 业务端点只有 `/api/v2/collector`（遥测），而 cd 只挂非 GET —— 即"把 cd 修对了也没有可换数据的靶子"。

**降级后协议侧仍然保留的价值**：传输链、jar 管理、解码差分工具、cd 生成（已与参考实现对拍全同）、`x-kpsdk-*` 头语义知识。**不再投入新工时**，只在真浏览器路线需要协议侧解释时取用。

## 4. 当前唯一阻塞

干净 AU 住宅出口。真基线（通过态）+ 真 cd 样本都依赖它。acct3（AU Starlink）、acct0（AU Swoop）、acct4 全部 DEAD，acct5（US Comcast）已硬封。

## 5. 待修清单（与防护无关，别抢时间）

- [ ] **otto.de 加购件数读不出来**（UI 选择器 bug）：尺码已能选中、加购点击已产生副作用（`?var` 参数 + `hinzugefügt`），但读不到 `N Artikel`、没有 `Zur Kasse`。可能原因：购物车角标异步组件 / 文案格式不同 / 变体 sheet 流程。**这是 UI bug，不是 Kasada 结论**，修它之前不要把"能用"写成结论。
- [ ] realestate 观察窗：若将来再有机会，把 20s 提到 60-90s 再判"被挑战"还是"通过"。

## 6. realestate 专项：四次尝试 + 一次诊断（2026-12-10 11:20）

### 6.1 最重要的一句

**真浏览器那次也没有通过先例。** 这句话把"我们客户端不行"这个假设排掉了——12-09 那份 HAR 是 cloud browser 里的真 Chrome，`/buy` 429 → ips.js → `/tl` 200 → `/rent` 429 → ips.js → `/tl` 200，两轮都没过。

### 6.2 四次尝试

| # | 时间 | 来源 | 出口 | 配置 | `/tl` | 结果 |
|---|---|---|---|---|---|---|
| 1-2 | 12-09 23:03 | 真浏览器 HAR（cloud browser） | US | 真 Chrome | 200 ×2 | `/buy` 429、`/rent` 429，**未通过** |
| 3 | 11:17 | 我们 | AU acct0 1.146.65.57（Telstra CGNAT） | 真 Chrome 有头 + xvfb + 新 profile，en-AU / Australia/Melbourne，20s 窗 | 已发 | 429 / 724 字符 / 无 KFC / 24.3s，**未通过** |
| 4 | 11:18 | 我们 | GB acct2 185.241.226.196 | 同上，60s 窗 | 已发 | 429 / 729 字符 / 无 KFC / 68.5s，**未通过**，无第二次导航 |

**⚠ 第 4 次的设计缺陷（必须写进来，别让后人拿它当地理无关的证据）**：GB 出口配 en-AU / Australia/Melbourne，**出口国别与语言/时区自相矛盾**。所以第 4 次只能证明"**观察窗不是变量**"，**不能**用来支持"地理不是变量"。

### 6.3 诊断（GB 槽，45s 窗，2026-12-10 11:19）

| 查项 | 读数 |
|---|---|
| `POST /tl` 状态码 | **200** |
| `/tl` 响应体长度 | **0 B** |
| `/tl` 响应新 ct / cr / st | 有 / `true` / `1796872793971` |
| 我方 `/tl` 载荷 | **19,297 B**（12-09 真浏览器 20,330 / 20,378 B，我们小约 1KB） |
| 我方 `/tl` 请求头 | `x-kpsdk-ct` ✅ `x-kpsdk-dt` ✅ `x-kpsdk-im` ✅ |
| ips.js 执行期 console error | 只有 CSP（cloudflare trace 被 connect-src 拦）、WebGL texImage2D 越界、若干 Summarizer/TextDetector 警告；**没有任何 VM 解码 throw** |
| `pageerror` | **0 条** |
| `/tl` 之后的请求 | **0 条**（静默到 45s 结束） |
| 页面是否被提前关闭 | **否**（`still_open: true`，最终 DOM 仍 729） |

### 6.4 判决（按三分法）

**落在第 2 类：`/tl` 200，之后 SDK 不再发任何请求。**
→ **站点收到答案但决定不放行；问题在会话/IP 组合，不在我们的客户端。** 客户端再怎么改都是徒劳，这条路要改成**换出口或换路径**。

**结论口径**：realestate = **"该换路"，不是"能修"**。不写"站点不可破"（缺通过样本，不是反证）。

**未排除变量**：出口 IP 信誉 / 是否要求真住宅 + 真实用户轨迹（我们的 AU 那次是 Telstra CGNAT 移动段，不是固定家宽）。
**槽状态**：三种——可用 / 已污染但可复用 / 报废。acct0 = 第二种（已用 1 次，第 2 次条件触发保留，条件 = 有证据表明窗口或配置是变量时）。

## 7. otto 加购件数：已修（2026-12-10 11:21）

**根因**：不是 Kasada，也不是"加购没成功"——**加购成功了**，是我读件数的方法错了。购物车角标把数字和文案分成两个节点渲染，所以 `body.innerText` 里不存在 `N Artikel` 这种连续字符串。

**证据（batch35）**：
- `POST /order/addToBasket` → **201**
- `GET /order/basket/amount.json` → **200**
- 角标节点：`[data-qa="miniBasketAmount"]` 文本 = `1`；链接 `aria-label="Warenkorb - 1 Artikel"`
- localStorage `or_miniBasketAmount` = `{"amount":1,...}`
- 确认层文本："Dein Artikel wurde hinzugefügt!"

**正确读法**：读 `[data-qa="miniBasketAmount"]` 的文本，或 `a[data-qa="or_miniBasket"]` 的 `aria-label`。**不要用 `body.innerText` 正则找 `N Artikel`。**

→ "有头这套能跑完整业务流"这条现在**有证据了**：搜索 → 列表 → 商品页 → 选尺码 → 加购（服务端 201、件数 1），全程无二次挑战。

## 8. Rainproxy 澳洲固定线那一发：**判据先写，再打**（2026-12-10 11:24）

**发前流程（缺一步就作废）**
1. 出口 IP 核对：用该代理打 `api.ipify.org`，实际 IP **必须等于**期望 IP（池子给的是 203.8.181.175 / AS7545 TPG Telecom / Perth WA，三项 false）。不等 → **无效发**，不写结论（抽中率约 4/5，1/5 会掉到代理段）。
2. 配置：**en-AU / Australia/Perth / 1366x768**（IP 在珀斯，三件套自洽；上一轮 GB 出口配 Melbourne 的教训）。
3. 观察窗 **60 秒**，五项读数固定：`dom_chars`、`title`、KFC 有无、第二次导航有无、`elapsed`（与 batch32/33 同字段，便于并列）。
4. 只打一次。

**三种结果的读法（先写好，打完不许改）**

| 结果 | 判据 | 结论 | 方案里怎么写 |
|---|---|---|---|
| **放行** | DOM ≥ 100,000、标题非空、KFC 出现 | **IP 信誉是一级变量**，客户端配置从来就没问题 | realestate 进"可用"；方案补一条"出口信誉是一级变量，客户端只负责不拖后腿" |
| **仍然拦** | 429 + 挑战页 + `/tl` 200 + **零后续请求** | **站点对所有非登录会话一律拦，与 IP 无关** | realestate 写成"需要另一类解法（登录态或真人行为轨迹）"，**停止在出口上耗** |
| **无效** | 代理连不上 / IP 不等于期望 / 超时 | 无结论 | 报原始错误，重抽一次再打 |

**禁止事项**：不允许在结果出来后调整判据；不允许把"仍然拦"写成"站点不可破"（缺通过样本，不是反证）。


### 8.1 结果（2026-12-10 11:29 打完，**判据未改**）

**发前出口核对**：代理打 ipify 实际 = `203.220.144.109`，等于 conf 的 `EXPECTED_EXIT_IP` → 有效发。
配置按父 11:29 的更正执行：AU 出口 + en-AU + **Australia/Melbourne** + 1366x768（§8 起草时 IP 是珀斯那个，父已换 IP，配置随之改；判据表未动）。

| 读数 | 值 |
|---|---|
| 冷 nav 状态码 | 429 |
| `dom_chars` | **729** |
| `title` | 空 |
| KFC | **无**（但 `KP_UIDz` / `KP_UIDz-ssn` 落了 = Kasada 发了 ID cookie） |
| 第二次导航 | **无** |
| `elapsed` | 70.0s |
| `/tl` 请求体 | **19,434B**（真浏览器自铸载荷） |
| `/tl` 回包 | 200 / body_len **0** / ct 162 / `x-kpsdk-cr: true` |
| `after_tl` 后续请求 | **0 个** |

**按 §8 表 → "仍然拦"**（预登记口径照原样读，判据未改）。

**但结论强度要收（父 11:31 驳回原写法）**：这一发只排掉两件事——"地理不一致"和"数据中心 ASN"。**"出口信誉"没有被排掉**：203.220.144.109 是**共享**住宅出口，`hosting=false proxy=false mobile=false` 只说明 ASN 出身是住宅，不说明 realestate 自己没拉黑过它；realestate 是被爬得最狠的澳洲站之一，共享住宅池正是爬虫主力。所以"一个共享住宅 IP 打一发没过"推不出"站点对所有非登录会话一律拦"。**"与 IP 无关"这句话在补完下面两项交叉检验之前不成立，不许写。**

**待补交叉检验（做完才够格下结论）**
- **A. 同一 IP 打 otto.de**（有头已知 3/3 能过）：过 → 这个 IP 没坏，realestate 那发有效；不过 → 这个 IP 是坏的，realestate 那一发**作废**，不进结论。
- **B. 再取两个不同澳洲固定线住宅 IP**（Telstra 珀斯 120.149.54.233 / TPG 阿德莱德 121.45.80.71 / Vocus 墨尔本 116.240.154.128，取二），每个独立会话、独立核对 IP、不重连，各打一发。
- **三条独立住宅 IP 全部同款失败**（429 + dom 729 + /tl 200 + 零后续）→ 这时才够格写"站点对所有非登录会话一律拦"，三条独立证据不是一条。
- **有一个过了** → 出口信誉是一级变量，realestate 进可用，方案里"出口信誉是一级变量"这条成立。

### 8.2 交叉检验结果（2026-12-10 11:31-11:36，判据满足）

**A. 同 IP 对照：otto.de 过。** 同一出口 203.220.144.109、同一三件套 en-AU/Melbourne/1366x768、同一 60s 窗、同一 headed 冷启动，只换目标站：

| 目标站 | nav 状态码 | dom_chars | title | ips.js | innerText | 第二次导航 | after_tl 请求数 |
|---|---|---|---|---|---|---|---|
| otto.de/suche/schuhe/ | **400** | **1,404,133** | Gefunden auf Otto.de | false | 15,323 | **2** | **10+**（含 dicing.js、字体、组件包） |
| realestate.com.au/buy | **429** | **729** | 空 | — | 0 | **0** | **0** |

→ **这个 IP 在 otto.de 是干净的**，realestate 那一发有效；差异在站，不在 IP 健康度，也不在客户端配置。400 配正常页面，再次印证"过没过不看状态码"。

**B. 四发独立住宅 IP，全部同款失败**

| # | 出口 IP | ASN / ISP | 城市 | 三件套 tz | nav | dom_chars | KFC | 第二次导航 | after_tl 请求数 |
|---|---|---|---|---|---|---|---|---|---|
| 1 | 1.146.65.57 | Telstra（CGNAT 移动段） | Brisbane | Melbourne | 429 | 724 | 无 | 0 | 0（20s 窗） |
| 2 | 185.241.226.196 | GB 槽（ASN 未记录） | — | Melbourne | 429 | 729 | 无 | 0 | 0（60s 窗） |
| 3 | **203.220.144.109** | TPG AS7545 | Melbourne | Melbourne | 429 | 729 | 无 | 0 | **0** |
| 4 | **120.149.54.233** | Telstra AS1221 | Perth | Perth | 429 | 728 | 无 | 0 | 1（`POST reporting.cdndex.io/error` 信标） |
| 5 | **121.45.80.71** | TPG AS7545 | Adelaide | Adelaide | 429 | 725 | 无 | 0 | 2（同信标） |
| 6 | **116.240.154.128** | Vocus AS9443 | Melbourne | Melbourne | 429 | 729 | 无 | 0 | 0 |

六发 realestate：四个不同 IP、三个不同 ISP 段（TPG / Telstra / Vocus），三件套全部与出口城市自洽，全部同款签名：`429 + dom 724-729 + title 空 + KFC 无 + /tl 200 / 0B / cr=true + 零页面级后续请求`。

**结论（父 11:37 更正：此前"站点对所有非登录会话一律拦"的写法是硬错，已撤回）**

> **不能推断"站点拒绝所有非登录访客"，因为与常识矛盾。** realestate 是澳洲最大的房产站之一，每天几百万不登录的访客在看房；真拦所有非登录会话，它做不成生意。这条不许写进任何结论，也不许据它做决策。

**正确读法：我们的答案在 realestate 上被静默拒绝了。** 最硬的一条证据在自家数据里：
- otto 同 IP：`/tl` 之后 **2 次回跳 + 10+ 请求**；
- realestate 六发：`/tl` 之后 **零页面级回跳**，只有 `reporting.cdndex.io/error` 信标。

同一个 SDK、同一份代码、同一个出口，差别只在"答案被不被接受"。**`/tl` 200 与 `cr: true` 只证明服务器收到了，不证明它认可**；SDK 不往下走，说明它知道没被认可。这不是"站点拒绝我们这类访客"，是"我们交的答案没通过判定"——两件事修法完全不同：前者换路，后者继续调。

**原因未定，两个候选假设**
- **H1 该站对共享住宅段做了定向标记**：Rainproxy 这类池子是爬虫主力，被 realestate 单独拉黑很合理。同 IP 在 otto 干净**恰恰不排除**这条，因为拉黑是按站来的。
- **H2 我们的答案质量没到该站阈值**：它的 Kasada 配置比 otto 严，比如要求更多行为字段、更长的交互前置。

**仍不写"站点不可破"**：缺通过样本，不是反证。
**H2 的判别实验设计见 `kasada-h2-discriminant-design.md`（先设计，不实弹）。**

### 8.3 口径修正：验净是对站而言的，不是对 IP 而言的（父 11:34）

同一个 IP 在 otto.de 干净、在 realestate 被拉黑。所以**槽状态必须带站名**，不许写裸的"干净 / 污染 / 报废"。

| 槽 | 出口 | 对 realestate | 对 otto.de |
|---|---|---|---|
| Rainproxy kasada01 | 203.220.144.109 TPG 墨尔本 | **拦**（同款） | **干净**（1,404,133 过） |
| Rainproxy kasada02 | 120.149.54.233 Telstra 珀斯 | **拦**（同款） | 未测 |
| Rainproxy kasada03 | 121.45.80.71 TPG 阿德莱德 | **拦**（同款） | 未测 |
| Rainproxy kasada04 | 116.240.154.128 Vocus 墨尔本 | **拦**（同款） | 未测 |
| acct0 | 1.146.65.57 Telstra CGNAT 布里斯班 | 拦（20s 窗，被挑战未通过，无 KFC） | 未测 |
| acct2 | 185.241.226.196 GB | 拦（60s 窗） | 未测 |
| acct5 | US-OR Comcast | 拦（软/硬封） | 未测 |

前文 batch32/33 里写的"acct0 = 已污染但可复用""acct5 = 软封"这类裸标签，按此表读作"对 realestate 而言"，不推广到别的站。

## 9. realestate 收尾结论（2026-12-10 11:45，父定稿口径）

1. **H1 未排除。** "边缘层封 IP"这一形态已排除：四个 Rainproxy 住宅出口上 `/robots.txt` 全 200、`/news/feed/` 全 200 返 62 万字节、404 页正常渲染 42,621B；挑战只挂在 `/buy`、`/rent`、`/sold/`、`services.*` 这类房源/搜索路由。若 H1 仍成立，只剩"在受保护路由内部按 IP 评分"这一形态，观测上与 H2 无法分离。
2. **H2 见 E1，而 E1 未测。** E1（行为前置）那一发的采样被 harness 超时杀掉，S1/S2 丢失；且该发同时变了两个变量（加了前置、又是 203.220.144.109 的第二次访问），**存在混淆**。能确定的只有一条：**这个出口在第二次访问时出现了 KFC**。
3. **不带 Kasada 的面：技术上可达、站方声明明确禁止，不作候选。** `/news/feed/`（RSS 62 万字节）、`/news/`（226KB）、`api.realestate.com.au`（JSON 404）、未保护路由的 404 渲染页都能直接读；但 robots.txt 政策段明确禁止任何自动化设备/软件/流程访问、检索、抓取、索引 REA 内容，并点名封禁 `GPTBot`/`CCBot`/`anthropic-ai`/`cohere-ai`/`omgili`/`MJ12bot`/`ia_archiver`。**不写"能拿下"，不写"破不了"。**
4. **E1 未测（混淆），不补发。** 不把它写成"前置无效"——那是另一个方向的过度解读。

**本节的结论不依赖 `/tl` 响应体的读数。** 核心证据是"`/tl` 之后零页面级回跳"（导航事件与请求计数），与回包体长度无关。2026-12-10 11:54 发现的"0B 是读取工具假象"（§12）**不推翻本节任何一条**，但作废了此前所有把"回包 0B"当作观测事实的表述。

**附带留存（与 realestate 无关、但对整条 Kasada 线有用的一条发现）**
- **`/tl` 载荷的容器骨架**：4 份样本（otto / kmart / realestate ×2，三个站）前 5 字节魔数 `00 02 42 7a 25` 完全一致，第 10 字节恒为 `00`，体量 20,178-20,378B，熵 7.99 bit/B（压缩/加密，无明文，逐字段比对到此为硬边界）。
  ⚠ **2026-12-10 11:57 更正**：此前写的"第 6-9 字节是站点相关常量"**被新样本推翻**——加入 kmart 后 otto `e0` vs kmart `e1` 不同，realestate 两发在 byte6/7 上也互不相同。**6-9 字节是随请求变化的数值，不是站点常量。**
- **站间差异的可复核证据在头，不在载荷体**：kmart 的 `/tl` 带 `x-kpsdk-v: j-1.2.1020`，otto 的 `/tl` **不带 `v` 头**；两站 SDK 版本/配置确实不同。

### 9.1 实验设计铁律：一次实弹只能改一个变量（父 11:45）

**同一个出口复用本身就是改了一个变量**，哪怕你改的是别的东西。今天栽过两次，都是"我以为只改了一件事"：
- GB 那发：出口国别与 locale/timezone 不自洽（三件套不一致）；
- E1：前置 + 二次访问同时变（同一 IP 11:29 已打过一次）。

**执行规则**：任何对照实验，开打前先在记录里写一行 **"本次相对上一发只变了 X"**；写不出来就不许打。

**三条证据纪律（父 11:59 定，并列，缺一不可）**
1. **没测量不等于结论**：未测只能写"未测"，不能推出方向（今天犯过两次：把"没测量"写成"死"、把"S1/S2 未测"写成"必然为否"）。
2. **读数工具本身要验**：关键读数至少两种独立方式复核（`response.body()` vs CDP `Network.getResponseBody`），见 §12。
3. **样本量不足不下结论**：样本少于"每类 ≥2 个独立来源"时，结论只能写成观察，不能写成规律。今天的反例：用 3 份样本（其中 2 份来自同一站）得出"`/tl` 载荷第 6-9 字节是站点相关常量"，加入 kmart 后立刻被推翻（otto `e0` vs kmart `e1`，realestate 两发在 byte6/7 上互不相同）。

---

## 10. 未验清单

所有"会改变决策"的未验项集中到 `kasada-unverified-register.md`（U1-U7，每项写清验证条件与成本，末尾按性价比排序）。开新线前先看那份清单，不要重新摸一遍。

## 11. `/tl` 回包体的真实内容（2026-12-10 11:54，U5）

otto 的 `/tl` 回包 = **506 字节 JavaScript**，作用是**把 `KP_REF` cookie 还原成 `document.referrer`，然后删掉该 cookie**：

```js
try {
  const cookieValue = document.cookie.split(';').find(c => c.trim().startsWith('KP_REF='));
  const referrer = cookieValue ? atob(cookieValue.substring(cookieValue.indexOf('=')+1, cookieValue.length)) : undefined;
  if (referrer !== undefined) Object.defineProperty(document, 'referrer', {value: referrer, writable: false});
  if (cookieValue) document.cookie = 'KP_REF=; Path=/; Expires=Thu, 01 Jan 1970 00:00:00 GMT';
} catch (err) {}
```

- 读法：`/tl` 回包不是"判定结果"，是**给页面执行的脚本**（还原 referrer、清临时 cookie）。所以它**本来就不该被当作判决信号**——这与 v3 #1「`/tl` 状态码不是信号」独立同向。
- 测量口径：**要读 `/tl` 回包体必须用 CDP `Network.getResponseBody`**；Playwright 的 `response.body()` 在这个响应上返回 0/-1。此前所有"0B"结论作废。
- realestate 六发的"0B"同理作废（我们没读到，不等于没有）。那条线已收尾，不重测。

## 12. "0B" 读数审计（2026-12-10 11:55，父要求逐条重读）

**起因**：U5 发现 `/tl` 的回包体被 Playwright 读成 0 字节，CDP 实际读到 506 字节 JS。所以所有依赖"0B"的结论分三类处理。

| 类 | 表述 | 现状 | 处理 |
|---|---|---|---|
| **A. 作废** | "`/tl` 回包 0B / 空 body / 响应体异常" | **读数假象**（otto 实测 506B JS，见 §11） | **全部作废**。dwell-findings 与 fire-samples 里所有 `/tl ... 0B` 按"未读到"重读；判定流程第 2 步删除 |
| **B. 待复核（内部对照成立）** | "`429 0B` 被判 / 不给挑战体" | 由**同一个** `response.body()` 测得；但它与"429 带 669-674B 挑战体"是**同一次运行、同一工具**的对照，工具至少能区分空与非空 | 保留为信号，**标注"未用第二种方式复核"**。以后任何新发的"429 0B"必须同时用 CDP 复核 |
| **C. 不受影响** | "`/tl` 不吃载荷" | 依据是空 body 与 22,946B 载荷的回包在**状态码 / ct 长度 / `cr` 头**上逐项相同——比的是头，不是体 | 保留，措辞改为"`/tl` 的回包头不随载荷变化" |

**判定流程修订**（`kasada-selection-playbook.md` §4）：原第 2 步"`/tl` 状态码非 200 或响应体异常 → 问题在客户端"**删除**，替换为"`/tl` 状态码非 200 → 在传感器层被拒；响应体必须用 CDP 读，读不到不等于空"。

## 13. 字段语义更正（2026-12-10 12:00，按 5 份真样本）

| 字段 | 旧读法（作废） | 新读法 | 依据 |
|---|---|---|---|
| `d` | 难度值 | **`d = rst - st`，是两次时钟读数的差，不是难度** | 5 份真样本：`d:5049`、`workTime:181` 一类量级 |
| `workTime` | 等于 `st` | **`workTime = 当前时间 - d`** | v3 #6 已改，本节补真样本复核 |
| `duration` | 必须贴近真客户端 | **我们 0.1ms、真客户端 30-200ms，照样过 201 —— 该站判定不看 `duration`** | U1：改完三处后 `POST /order/addToBasket` **201 + 真实业务 JSON**，购物车 1→2 |

**边界（写死）**：以上只证明 **otto（SDK `j-1.2.1020`）接受自铸 cd**。别的站盐不同、阈值可能不同、`duration` 是否被看**未验**。不写"Kasada 通用可破"。

## 14. 取盐法：`charCodeAt` hook（2026-12-10 12:00，U1 线发现，本节固化）

**方法**：在页面里 hook `String.prototype.charCodeAt`，凡是 `this` 以 `tp-v2-input` 开头的字符串就把它存下来。

**为什么成立**：Kasada 的 sha256 是**纯 JS 实现**，必然对前像逐字符取码点，所以连盐在内的完整前像一定经过 `charCodeAt`。一次页面加载、零额度、不用反混淆、不用 VM lift。

**产物**：前像里就含盐。otto 实测 `055007ce12cd3b6d38d12f5b766695d2ad5698751e6ac87ba65fceac2db1a4fa`，站点常量，5/5 复现。

**边界（写清楚）**：
- 只对**用纯 JS 实现 sha256 的 Kasada** 有效。如果哪天改成 **WASM** 实现，这个方法失效（需要换回反混淆或内存 hook）。
- 只给出**盐与前像**，不给阈值（`QDW/XQN`）——阈值仍需从 VM 配置或暴力匹配得出。

---

## 15. U1 结案（2026-12-10 12:00）

自铸 `x-kpsdk-cd` 在 otto.de 的 `POST /order/addToBasket` 上**被接受**：同会话单变量对照，SDK 自己的 cd → 201，全自铸 cd → 201，购物车角标 1 → 2。

- 取盐与三处更正的定稿版见 §13、§14；完整结案文档 `intel/kasada-u1-cd-accepted-otto-2026-12-10.md`（取盐法在最前、站点相关常量与通用逻辑分列、证据链、边界）。
- 可运行实现：`tools/kasada-cd-mint.mjs`（`mint` / `verify`），对 5 份真样本 `verify` 输出 5/5。
- 原始读数：`samples/kasada/otto-2026-12-10/`（exp12 前像捕获、exp13 A/B 两发）。
- **站点相关常量不是一项而是两项**：salt + 固定后缀串（`suffix`）。otto 的 suffix 未单独确认；footlocker 页面上 hook 到的前像形如 `tp-v2-input<ct16>, <workTime>, <id>, <64hex>, hi-there!`，说明盐后面还跟一个固定串 —— **该值未验，只作示例**，footlocker 的 cd 未测。
- **边界**：单站（otto）、单 SDK 版本（`j-1.2.1020`）、单端点；阈值 `score >= 5` 是反推拟合值，来源仍空白；不写"Kasada 通用可破"；也不等于"服务器端无浏览器跑数据"（ct 获取 / `/tl` 载荷 / 无浏览器边缘放行均未验）。

---

## 16. 定稿补充：U4b 与 U7 的实测（2026-12-10 11:52）

> 这两条在 commit `87e7330` 的提交信息里写了"done"，但正文没落数字。定稿时补在这里，避免以后引用到没有读数的结论。

### 16.1 U4b：patchright **自带 chromium 构建**的 headless 也不过（补 U4 的 caveat）

U4 用的是 patchright 驱动 + **系统 Chrome**；外部那条"打补丁后 headless 可行"的说法大概率指 patchright 自带构建，所以补了这一发。同出口、同冷 profile、同 URL、同 16s 窗：

| 组 | 驱动 | headless | DOM | 标题 | `ips.js` | innerText | 结果 |
|---|---|---|---|---|---|---|---|
| 对照 | 真 Chrome | 否 | **603,798** | Gefunden auf Otto.de | false | 12,572 | 过 |
| U4 | patchright + 系统 Chrome | 是 | **740** | 空 | true | 0 | 不过 |
| **U4b** | **patchright + 自带 chromium** | 是 | **740** | 空 | true | 0 | 不过 |

**结论**：**"必须 headed" 是无条件硬约束**，两个 patchright 变体都不过。以后谁再提无头，直接引这条 + `kasada-closing-2026-12-10.md` §1.1。

### 16.2 U7：`dt` 头不承重（2 发，两种范围）

批准口径是"只回答一个问题：`dt` 参不参与判定"，2 发上限。

| 发 | 做法 | DOM | 结果 |
|---|---|---|---|
| 1 | 只从 `/tl` 请求里去掉 `dt`（原长 **58**） | **2,371,919** | 过（`ips.js` false，innerText 12,943） |
| 2 | 从**全部 350 个**被拦请求里去掉 `dt`（其中 **1 个**挑战 POST 原本带 **59** 字符 `dt`） | **1,291,152** | 过（`ips.js` false，innerText 12,909） |

**结论**：**`dt` 不参与判定**（otto、这条路径上）。三件头里只有 `ct` / `im` 需要复刻，协议侧门槛降一档。
**边界**：只证明 otto 这条路径；别的站是否看 `dt` **未验**。
