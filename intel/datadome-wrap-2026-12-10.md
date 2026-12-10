# DataDome 线收尾归档（2026-12-10）

**结论口径：技术保留 / 默认不启用。**
不写"DataDome 可破"，也不写"DataDome 不可破"。真正的结论是：**这个靶场在当前条件下不产生可用信号。**

- 跨两条线、七个观测点（本线 3 发 + 出口池线独立 4 发）全部 403，**从未拿到过一次 200 正文**，连靶场的通过门槛（200 页面里带 `pagehash_`）都没摸到。
- 出口池线四组差异极大的出口（德国电信固定线 / Charter / Comcast / 本机直连）**渲染结果字节级一致**：1482 字符、title `datashield.co`、正文 0 字符。**四列全一致＝零判别力**，无法把任何一组结果归因于出口质量，同样也无法归因于浏览器 profile。
- 所以本线只记录了两种响应形态，没有产生任何能支持或反驳"可破 / 不可破"的证据。

---

## 1. 测了什么

- **靶子：DataDome 自己公开给研究者的 bounty 测试环境**，本次用 `bounty-fastly.datashield.co`（同类还有 `bounty-nodejs` / `bounty-nginx` / `bounty-cloudfront` 三个 `.datashield.co` 域名）。
- **不是自选的第三方真实站点。** 这一点决定了这件事的性质：靶场是厂方明示邀请研究者跑抓取机器人的地方，不涉及绕第三方站点的条款。
- 商业 DataDome 站一个都没打，原因见第 3 节。

**授权依据（这条线唯一站得住的东西）**

| 项 | 值 |
|---|---|
| 来源 | https://yeswehack.com/programs/datadome-bot-bounty |
| 页面自报最后更新 | 2026-09-24 |
| 访问日期 | 2026-12-10（Asia/Kuala_Lumpur） |
| 同源镜像 | https://firebounty.com/57908-datadome-bot-bounty/ |

转述（逐字原文以 URL 为准，未在本文件内复制，理由见 `intel/datadome-target-authorization-2026-12-10.md` 第 4 节）：

1. 项目公开目标是找出绕过 DataDome 机器人防护的方法，做法是实现一个抓取机器人去打它们**专用的测试环境**。
2. 页面写明 DataDome 自行发布并维护若干**面向研究者的专用靶场域名**，并逐一列出（四个 `bounty-*.datashield.co`）。
3. 范围另含 `*.captcha-delivery.com`、`js.datadome.co`、`api-js.datadome.co`。
4. 厂方自定验收标准三条，直接可用作判据：**只有从页面内容里取到的 `pagehash_<随机串>` 才算真内容**；HTTP 状态码不算；**拿到 datadome cookie 不等于绕过**；成立量级是单 IP 3 万次放行请求（本项目不追求该量级，只做技术判定）。

**robots.txt 冲突与裁定**：`bounty-nodejs` 的 robots.txt 是通配 UA 全站禁（25 字节，测试应用样板）；其余三个靶场的 robots.txt 本身就在 403 后面读不到。裁定为**以项目页的明示授权为准，不以 robots 字面为准**（理由、反面清单、边界见 `intel/datadome-target-authorization-2026-12-10.md`）。该裁定只覆盖 `*.datashield.co` 上的厂商靶场，不外溢到任何第三方站。

---

## 2. 看到了什么（原始读数）

**事先写死的通过门槛**：渲染后 DOM ≥ 3000 字符 **且** title 非空 **且** 无 DataDome 拦截标记 **且** 正文 > 500 字符 **且** 页面里有 `pagehash_`。四条同时满足才算过。判据一律看渲染内容，不看状态码。

| # | 时间(+08) | 臂 | 出口（实弹时 ipify 实测） | 文档状态 | 渲染 DOM | 正文 | 拦截标记 | 判决 |
|---|---|---|---|---|---|---|---|---|
| A1 | 11:49 | Chromium 159（stock，headed，冷 profile） | 167.17.49.32 · US Dallas · Grande · ip-api proxy=true | **403** | 348 字符 | 8 字符（正文只有一个词 `scraping`） | `server: DataDome`、`x-datadome: protected`、datadome cookie；**无** captcha iframe | 硬挡 |
| B1 | 11:50 | Chromium 159（同上） | 178.93.43.135 · PE Lima · Lumina | **403** | 1482 字符 | 0 | captcha-delivery 命中 3、`var dd={'rt'` 命中 1、geo.captcha-delivery 命中 2、captcha iframe 存在 | captcha 变体 |
| D1 | 11:52 | Chromium 159（同上） | 109.175.203.50 · US RCN · hosting=false proxy=false（本次唯一"干净住宅"） | **403** | 348 字符 | 8 字符（`scraping`） | 同 A1 | 硬挡 |
| D2 | 12:04 | Firefox 159（同上） | 51.194.52.154（**出口已换血**，非 D1 同 IP） | **407** | — | — | 代理认证失败 | **无效发，作废** |

- 原始记录：`samples/datadome/2026-12-10/fire.jsonl`（每发在读数产生的那一刻追加一行，未事后补写）。
- 截图：`samples/datadome/2026-12-10/shot-A1-hardblock.png`（整页只有一个词 `scraping`）、`shot-B1-captcha.png`（"Access is temporarily restricted"，正文点名出口 IP）、`shot-D1-hardblock.png`。
- 未单独归档响应体字节：测量时只落了 DOM 长度、正文、标记位与截图，没有把 403 响应体另存。

**两种拦截形态的来源不明，不要归因**：同一臂（Chromium）在三个出口上分别拿到硬挡 / captcha 变体 / 硬挡；但出口池线四组差异极大的出口拿到的渲染又完全一致。所以"形态由出口决定"这个说法**不成立**，现有样本也不支持任何其他归因。B1 的 captcha 页正文点名了出口 IP，只能说明该页把 IP 写进了文案，不能证明形态由 IP 决定。

**D2 为什么作废**：本想做"同出口、只换浏览器引擎"的 Firefox 对照。12:04 实弹时 URnetwork 免费槽在 12 分钟内换血（109.175.203.50 → 51.194.52.154），同出口条件不成立，且返回 407 代理认证失败。这一发不计入任何结论，也不构成"Firefox 也不行"的证据。

> 口径更正：给 main 的中间回报里说"两发 403"，实际有效发是 **3 发**（A1/B1/D1 全部 403）+ 1 发作废（D2/407）。以本文件为准。

### 2.1 跨线合并证据（出口池线独立四发，2026-12-10）

出口池线在同一时段独立跑了四组对照，与本线互不共用会话：

| 出口 | 类型 | 渲染结果 | 纯 HTTP 结果 |
|---|---|---|---|
| 82.22.105.58 / AS3320 | 德国电信固定线，ip-api hosting/proxy/mobile 三项全 false | 1482 字符 / 3-4 个子资源 / title `datashield.co` / 正文 0 字符 | 403，`server: DataDome`、`x-datadome: protected`，773 字节 interstitial（"Please enable JS and disable any ad blocker" + captcha-delivery.com 脚本） |
| Charter 住宅 | 商业住宅线 | 同上，字节级一致 | 同上 |
| Comcast 住宅 | 商业住宅线 | 同上，字节级一致 | 同上 |
| 本机直连 | 机房直连 | 同上，字节级一致 | 同上 |

- 有头、非 headless、等 12 秒再刷新，四组**一次都没拿到 200 正文**。
- **判读：四列全一致＝零判别力。** 这个靶场对出口质量、对浏览器 profile 都不产生区分信号，拿它当"能不能过 DataDome"的判别靶是无效的——不是"我们打不穿"，是"这个靶子不给信号"。
- 与本线合并看：七个观测点里 5 次是 1482 字符 captcha 变体（B1 + 出口池线四发），2 次是 348 字符硬挡（A1/D1，正文只有 `scraping`）。两种形态都出现过，但形态差异**既不能归因于出口，也不能归因于 profile**——现有样本不支持任何一种归因。

---

## 3. 什么路走不通（平台限制，不是没试）

1. **Safari / WebKit 这一臂：Linux 环境下平台不支持。**
   本机 Ubuntu 22.04、无 root。playwright webkit 首启缺 `libgtk-4.so.1`、`libevent-2.1.so.7`、`libgstcodecparsers-1.0.so.0`、`libavif.so.13`；手动从 jammy 归档取 deb 解包补上这四个之后，再启仍缺 `libcairo-script-interpreter.so.2`、`libgav1.so.0`、`libyuv.so.0`，依赖链继续往下走。真 Safari 在 Linux 上不存在。**结论：这条臂是平台不支持，不是没试。以后别再在 Linux 上花时间，要 Safari 臂只能上 macOS 或真机。**
2. **商业 DataDome 站不能作靶：授权问题，不是技术问题。**
   同日逐个查 robots 与条款，凡明确禁止自动化访问或禁止绕过其访问限制措施的一律出局：StubHub / Viagogo（同一套 ToS，禁任何机器人/蜘蛛/抓取器或其他自动化手段，并禁绕过其 robots 规则或任何其他用于限制访问的措施）、Leboncoin（robots 首段明禁自动化方法）、Reuters（robots 首段明禁自动化采集）、Vinted（robots 对通配 UA 全站禁）、g2（按指定直接排除）。**这不是"打不过"，是"不该打"。**
3. **出口粘性撑不住受控设计。**
   URnetwork 免费住宅槽本次 12 分钟内换血两次（acct0: 109.175.203.50 → 51.194.52.154；acct1: 51.194.52.151 → 45.59.236.90，后者在仓库 bad_ips 里）。"同一 IP 上间隔 10 分钟打两发"在这类出口上做不到。要做受控对照，必须换固定住宅线（Rainproxy 一类的固定线，凭证不在本仓库内）。

---

## 4. 技术保留清单（以后要用时从这儿取）

| 资产 | 位置 | 说明 |
|---|---|---|
| 靶场 + 授权依据 | `intel/datadome-target-authorization-2026-12-10.md` | URL、日期、版本、robots 冲突裁定、商业站反面清单 |
| 判据 | 本文件第 2 节 | DOM 字符数 + title + 标记位 + `pagehash_`；不看状态码；cookie ≠ 绕过（厂方口径） |
| 两种拦截形态 | 本文件第 2 节 + 截图 | 348 字符硬挡（正文 `scraping`）/ 1482 字符 captcha 变体（captcha-delivery iframe + geo.captcha-delivery）；出口决定给哪种 |
| 另一类用途 | `captcha-simple.datashield.co` | DataShield Testing Portal，无拦截。测不了"能不能过拦截"，但能测 DataDome JS tag 的采集与判定行为。端点清单见授权文档第 5 节 |
| harness | 本次会话 `/tmp/dd/fire.py`、`/tmp/dd/tls.py` | fire.py：单变量单发、JSONL 即时落盘、冷 profile、headed(Xvfb)、webdriver 压制、出口实弹前验活。tls.py：curl_cffi TLS impersonation profile 探针（chrome/firefox/safari），**本次未对靶场开火** |

---

## 5. 未验证项（不要当结论引用）

- **三条 profile 谁过谁不过**：没测到。Chromium 三发全 403；Firefox 对照因出口换血作废；Safari 平台不支持。
- **TLS 指纹层**（curl_cffi 的 chrome/firefox/safari impersonation profile）：探针写好了，一发没打。
- **云浏览器"现实最好情况"基线**（真 Chrome + 热 profile + 它自己的出口）：没打。
- **历史结论"Firefox/Safari profile 能过、Chrome 被拒"在当前 build 上是否成立**：本次没有产生任何能支持或反驳它的有效数据。这条历史结论的状态**不变**（仍只是 2026-12-07/08 的观测，未复现）。
- **这个靶场能不能被任何客户端通过**：未验证。现有七个观测点全部 403，且四组出口渲染字节级一致，说明它当前不产生可用信号。以后谁要拿 `bounty-*.datashield.co` 当判别靶，得先解决"它到底给不给 200 正文"这个前提，否则打多少发都是零判别力。

---

## 6. 状态

用户 2026-12-10 12:04 定调：收尾，不再实弹；技术保留，等有用到时再拿。本文件即该线的归档。
