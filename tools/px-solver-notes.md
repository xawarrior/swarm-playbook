# px-solver 摸底笔记（2026-12-09）

状态：**备用 / 部分验证**。repo: github.com/KeyCode17/px-solver（Rust，输入 URL → 输出 `_px3` cookie）。
结论：能编译、能对 zillow 铸出真 `_px3`，但端到端（cookie + curl_cffi 抓 zillow）本轮未打通，且 zillow 目前对新鲜机房 IP 的 curl_cffi/httpcloak 直接放行，用不上它。**存档备用，不上产线。**

## 它是什么

- v1 是**收割机（harvester）路线**：用 stealth Chromium 真实过 PX 验证拿到 `_px3`，不是协议级合成。
- native `_px3` 合成（px-native, v1.8.0）需要 per-tenant 校准包，只带 pedidosya（eT15wiaE），作者自己标注"live validation pending"。zillow 的没有，未验证。
- `_px3` 是 **IP 绑定**的：solve 出口 IP 必须和后续请求出口 IP 一致。
- 需要 API key + allowlist 配置才能 solve；有审计日志。
- zillow 的 PX tenant app id = **PXHYx10rg3**（从页面源码取得，将来做 native 校准包要用）。

## 构建

- 依赖里 chromiumoxide_cdp 编译 RSS >2GB：**2GB 沙箱和 1GB+2.5GB swap 的 VPS 都 SIGKILL**（release opt3/opt2、debug opt0 全试过）。需要 ≥4GB 内存机器（本轮用 Colab 12GB，cargo release 约 15 分钟）。
- Kaggle CPU kernel 排队 1 小时+ 不上机（2026-12-09 实测），急用别等它。
- Colab CLI（google-colab-cli 0.8.1，需 Python ≥3.12，uv 装）可用；`--timeout 0` 必须加（默认 30 秒无输出就断）。沙箱无 keyring，OAuth token 不落盘，每次运行授权一次。`colab new/upload/exec/ls/download` 走 session tunnel token（存 ~/.config/colab-cli/sessions.json），不需要重复 OAuth；`colab stop` 需要。脚本在远端用 Popen + start_new_session 驻留，本地进程死了不影响远端。

## 四个坑（Colab 上实踩）

1. **cargo 工作目录**：脚本 clone 完没 cd 进 repo 就 cargo build → "could not find Cargo.toml"。修法：`os.chdir(repo)` 或 `--manifest-path`。
2. **8080 被占**：Colab 运行时自己就监听 8080。px-server 绑 `127.0.0.1:8080` 直接 Address in use，solve 全打空。修法：换端口（如 18080）。
3. **孤儿 px-server 抢端口**：`Popen(shell=True)` 起服务后 `terminate()` 只杀掉 shell 壳，px-server 变孤儿带**旧 keys.yaml** 继续监听 → 下一跑 keygen 换了新 secret，请求打到旧服务报 `invalid api key secret`。识别信号：health 返回的 uptime_secs 对不上（555s vs 刚启动）。修法：起服务前 `pkill -f 'target/release/px-server'`。
4. **root 下 Chrome 拒启**：chromiumoxide 裸启 Chrome，root 报 "Running as root without --no-sandbox is not supported"，源码没留传参口。修法（不改源码）：把 `/usr/bin/google-chrome-stable` 换成 wrapper：`exec /usr/bin/google-chrome-stable.real --no-sandbox --disable-dev-shm-usage --disable-gpu "$@"`。

另：allowlist 是**精确主机名匹配**，`zillow.com` 不覆盖 `www.zillow.com`，两个都要写。

## 验证结果（2026-12-09，Colab 出口）

- solve：通。`_px3` + `_pxvid` 真 cookie，4.5s，第二次缓存命中 77ms，审计 outcome=Solved。
- baseline（无 cookie，curl_cffi chrome 指纹）：早三跑 200 真页（`__NEXT_DATA__` 在），与沙箱 DC IP 基线、攻坚组 httpcloak 8/8 一致；**反复测试后同出口翻成 403 PX "Press & Hold" 挑战页**（IP 被降权）。
- run1/run2（带 `_px3`，同出口 curl_cffi）：403 PX 拦截。因 baseline 同跑也挂，无法区分是 IP 信誉还是 cookie/指纹问题。**干净 IP 下 cookie 的价值 = 未验证。**候选原因：IP 信誉降权；Colab NAT 池多 IP 出口撞上 `_px3` IP 绑定；solve 返回 UA 是 HeadlessChrome 与 curl_cffi 指纹不一致。

## 收编建议

- 现在**不需要**：zillow 现阶段的门槛在 TLS/HTTP 指纹不在 IP/cookie，curl_cffi/httpcloak 直接过。
- 后备价值已验证：PX 哪天开始拦裸客户端时，它确实能铸 `_px3`。届时要上，必须：同出口 IP（最好住宅代理）+ 指纹一致（UA/TLS 对齐 solve 时的浏览器），或者直接借它的 browser pool 抓页面。
- 复跑脚本和证据在任务沙箱 /tmp/pxcolab.py、/tmp/pxout/（test-results.json、solve-*.json、zillow-*.png/html、px-server.log）。

## 复验：zillow PX 403 是 IP 问题还是 cookie 问题（2026-12-09 20:00-20:20 +08，Colab 新出口 34.182.178.184）

**一句话结论：两个都有，但根因是"铸 cookie 本身"。** solve 用的 HeadlessChrome 访问 zillow 会让出口 IP 短暂被降权（无 cookie 的裸请求也 403），而 solve 附带下发的 `_pxvid` 带着被判 bot 的访客身份，只要带上它就 403；`_px3` 单独带不翻态、不救场。不是 UA/TLS 指纹对不上，也不是 Colab NAT 换出口。

### 证据（同一出口 IP 34.182.178.184，ipify 全程 3+ 次一致，curl_cffi chrome152 指纹）
1. 新 IP 裸请求 200（672KB 真页，`__NEXT_DATA__` 在）。
2. 紧接 solve（4.2s，headless chrome 访问 zillow）后，**同 IP 裸请求立刻 403**（5816B PX 拦截页）。带 `_px3`+`_pxvid`（对齐 UA 去掉 Headless、solve 原 UA、curl 默认 UA 三种）全部 403。两分钟内再测，裸请求恢复 200。→ IP 降权是 solve 的浏览器访问造成的，短暂（<2 分钟）。
3. IP 恢复后同一秒对比：裸 200；仅 `_px3` 200；仅 `_pxvid` **403**；两者都带 **403**；乱填 200 字节 `_px3` 200（被忽略）。重复 2 轮结果一致。→ `_pxvid` 是毒药，`_px3` 不是。
4. 再来一次全新 solve（换 host 绕缓存，zillow.com）：solve 完立刻裸请求 403，仅 `_px3` 也 403（响应体大小与裸请求相同 5816B），重复 3 轮。→ `_px3` 在降权窗口里没有救回任何一次请求，没有"获信"迹象。
5. 判定：**仍 403**（既没翻态也没 200）。

### 归因
- IP 问题：成立但属"自伤"——solve 之后 IP 被降权，<2 分钟恢复；Colab 出口本身干净（Scamalytics 2/100，baseline 200）。
- cookie 绑定问题（NAT 换出口）：本次未复现，Colab 出口 IP 全程固定；"同出口"条件满足的情况下依然 403，所以不是换 IP 造成的。
- cookie 本身：`_pxvid` 带入即 403（确证）；`_px3` 是否被信任：**未验证**，因为 zillow 对干净 IP 的裸请求本来就放行，没有"裸 403、带 px3 200"的窗口可观察，降权窗口里 px3 又没救回（见 4）。
- 指纹问题（Headless UA vs curl Chrome 指纹）：不是主因。UA 对齐/不对齐结果一样都 403；注意 curl_cffi 最高只有 chrome152，solve UA 是 Chrome/159，版本号对不齐，**严格对齐**未验证。

### 住宅出口这条路没跑成（重要）
给的住宅池出口（URnetwork 免费 guest 槽，HTTP 代理）**每个连接换一个出口 IP**（ipify 依次 31.94.18.81、141.147.118.110、31.94.18.81，都不是 conf 里写的 109.148.226.49），没有粘性。铸 cookie（浏览器一条连接）和发请求（curl 另一条连接）拿不到同一个 IP，第一轮"住宅同出口"测试作废。要做住宅同 IP 验证需要真正粘性的住宅代理（付费或自建），本次免费路线做不到：**住宅同出口：未验证**。

### 对收编的影响
- 不要把 px-solver 铸的整包 cookie 原样喂 curl_cffi：丢掉 `_pxvid`，且 solve 之后给出口留 ≥2 分钟冷却。
- 即便如此，zillow 干净 IP 裸请求直接过，cookie 暂时没有增益；真要用到（PX 开始拦裸客户端时），先得有粘性住宅出口，再重做"裸 403 → 带 px3 是否 200"这一步。
- 速率：同 IP 连续约 10 次请求后出现 429（纯限流，与 PX 无关）。

复跑脚本：Colab /content/pxtest2.py ~ pxtest6.py（会话结束即丢）；关键逻辑即上面 2-4 三组对比。

## 补轮：住宅同出口（2026-12-09 20:40-20:42 +08，GB Fibrenest 185.241.226.196，URnetwork 钉 provider 粘性槽）

**一句话结论：住宅同出口下，没有任何证据显示 `_px3` 能让被 PX 挡的请求获信；降权窗口里 `_px3` 救不回请求，窗口外单带 `_px3` 反而 403（本轮 cookie 来自被拒页，带毒）。** 未验证项见末尾。

### 方法
- 同出口验证：铸前 ipify A=185.241.226.196，铸后立刻 B=185.241.226.196，A=B，本轮有效。粘性槽实测稳定。
- 铸 cookie：没用 px-solver（Rust 需 ≥4GB 机器编译，本轮未重建），改用同类 harvester 路线：沙箱里 playwright + 真 Chrome（headless，UA HeadlessChrome/157）走住宅代理访问 www.zillow.com，页面标题为 "Access to this page has been denied"（即该浏览器自己被 PX 判 bot），拿到 `_px3`(651B) `_pxvid` `pxcts`。
- 请求端：curl_cffi impersonate=chrome142（沙箱版本不支持 chrome152，指纹版本未对齐），UA 把 Headless 去掉，访问 www.zillow.com/homes/，同一代理。
- 铸前基线：裸请求 200（280KB，`__NEXT_DATA__` 在）。

### 状态码序列（每行同一时刻四种 cookie 组合：裸 / 仅_px3 / _px3+pxcts / 全套含_pxvid）
| 铸后 | 裸 | 仅_px3 | _px3+pxcts | 全套 |
|---|---|---|---|---|
| +0s | 403 | 403 | 403 | 403 |
| +17s | 403 | 403 | 403 | 403 |
| +35s | 200 | 403 | 403 | 403 |
| +53s | 200 | 403 | 403 | 403 |
| +72s | 200 | 403 | 403 | 403 |
（后续轮次因沙箱命令超时未跑完。）

### 判定
- 降权窗口约 17-35s（上一轮 Colab 为 <2 分钟）：浏览器访问确实造成同 IP 裸请求短暂 403，复现。
- 窗口内（+0s、+17s）：裸 403，带 `_px3` 也 403，**`_px3` 没有救回任何一次**。→ 不获信。
- 窗口外：裸 200，只要带这套 `_px3` 就 403（含不带 `_pxvid` 的两种组合）。→ 本轮的 `_px3` 是被判 bot 的 cookie，带上反而有害。这与 Colab 一轮"仅 `_px3` 200 被忽略"不同，差别可能来自 cookie 的来源（被拒页 vs solve 成功页）。
- 同一 IP 下响应体大小：裸/px3 拦截页 5792B，全套 5900B（带 `_pxvid` 多 108B，与上一轮"`_pxvid` 有毒"一致方向）。

### 未验证项
- **px-solver 本体铸的 `_px3`（stealth Chromium，solve 判通过的那种）在住宅同出口下是否获信：未验证。** 本轮 cookie 来自普通 headless Chrome 且页面被拒，不能代表 solve 的产物。要补需 ≥4GB 机器（Colab）上跑 px-server，出口走同一粘性代理，再重复上面的表。
- 严格 UA/TLS 对齐（Chrome/157 vs curl_cffi chrome142）：未验证，沙箱 curl_cffi 版本上限 142。
- 只跑一轮（5 行），未重复。
- 总体：zillow 对干净住宅 IP 裸请求直接放行，没有"裸 403 稳定、带 cookie 才 200"的窗口，`_px3` 目前无增益，收编建议不变。

### 补轮 2：px-solver 本体（solve 判通过）+ 住宅同出口（2026-12-09 20:58-21:03 +08）

**一句话结论：用 px-solver 本体铸的 `_px3`，在住宅同出口下同样不获信：降权窗口内带 `_px3` 仍 403，窗口外单带 `_px3` 也 403。上一章"住宅同出口：未验证"关闭，答案是不获信。**

方法
- Colab 新会话（CPU 12GB），px-solver 当前 main 编译 10m17s（Chrome 159 装好，root 用 wrapper 加 --no-sandbox，端口 18080）。
- 坑：**px-server 的浏览器不能带账号密码的代理**（文档写明，带 user:pass 会被剥掉）。解法：本地无认证转发 127.0.0.1:3128 自动加 Proxy-Authorization。
- 坑：**URnetwork 钉 provider 的边缘 by-us-fmt-5-edge-4 从 Colab 直连 CONNECT 无响应超时**（TCP 通，沙箱侧 IPv4 能通），原因未查明。绕法：沙箱起转发，`colab ssh` 反向隧道 `-R 127.0.0.1:3128`（Colab 只允许一个 ssh 连接，其余操作用 `colab exec`）。Colab 出口因此就是住宅 IP。
- solve：POST /v1/solve，url=https://www.zillow.com/，proxy=http://127.0.0.1:3128，10.2s，审计 outcome=Solved，返回 `_px3`(651B)+`_pxvid`(36B)，solve UA=HeadlessChrome/159。
- 同出口：铸前 A=185.241.226.196，铸后 B=185.241.226.196，A=B 有效；铸前裸请求 200（280KB）。
- 请求端 curl_cffi chrome152，同一隧道，www.zillow.com/homes/。

状态码序列（铸后，每行同时刻四组合：裸 / 仅_px3(UA 去 Headless) / _px3+solve 原 UA / 全套含_pxvid）
| t | 裸 | 仅_px3 | _px3+solveUA | 全套 |
|---|---|---|---|---|
| +0s | 403 | 403 | 403 | 403 |
| +15s | 403 | 403 | 403 | 403 |
| +31s | 200 | 403 | 403 | 403 |
| +53s | 200 | 403 | 403 | 403 |
| +69s ~ +117s（共 5 行） | 200 | 403 | 403 | 403 |
合计 8 行，降权窗口约 15-31s（与上轮一致，是 solve 的浏览器访问自伤）。

判定
- 窗口内：裸 403，带 `_px3` 也 403，没救回任何一次。窗口外：裸 200，带 solve 的 `_px3`（含不带 `_pxvid`、用 solve 原 UA）反而全 403。`_px3` 不获信，且带上有害。
- 与普通 headless Chrome 铸的 cookie 表现一致（大小同为 651B），所以上一补轮"cookie 来自被拒页"的保留项也基本排除：solve 本体的产物也一样。
- 与 Colab 机房 IP 那轮（仅 `_px3` 200 被忽略）略有差异：住宅出口下 `_px3` 会让请求 403，原因未查。未验证：这是否因 solve 的 HeadlessChrome 在 zillow 页被判 bot 而 `_px3` 带 bot 分数（推测，没测）。
- 未验证：UA/TLS 严格对齐（curl_cffi 最高 chrome154，solve 是 Chrome 159）；只跑一轮，未重复；solve 页面本身是否被 PX 判 denied 没抓页面确认。
- 总体：收编建议不变，zillow 对干净住宅 IP 裸请求放行，`_px3` 无增益，且不要在带 `_px3` 的请求上附加。

## PerimeterX_RE 收编验证（2026-12-09 21:05-21:12 +08，住宅同出口 185.241.226.196 GB Fibrenest，URnetwork 钉 provider acct3 粘性槽，铸前/铸后 ipify A=B 一致，判净 100）

**一句话结论：纯算法铸票链路真实可复现（collector 接受、cookie 格式正确、beacon 200），但在我们的 GB 住宅出口下没有一个站出现"裸 403 → 带票 200"：totalwine 带票仍 403，iFood 业务层挡在 Cloudflare（PX 之前）。作者 10/10 的复现前提是 BR/US 住宅出口，我们不具备，未验证。**

### 仓库结构（实际）
- 9 个可复用算法原语在 `revers/`（payload XOR/交织、PC HMAC-MD5、OB 解码、SID 隐写、UUID v1、djb2、memory、anti-tamper、/ns）。
- 坑记录实际是三套：`bug_report/gotchas/` 19 条叙事版 + `skill/AI_re/references/gotchas.md` 23 条权威逐字段版（冲突以这份为准）+ `bug_report/1-4` 四篇聚合速读。命令里说的"68 条"对应这三套合计。
- 档位方法论：宽档（ifood/grub/walmart，2-POST）→ 严档（totalwine，3-POST+EV3）→ 严档+（academy，TLS/IP 绑定，生成器私有未公开）。
- 与我们经验互相印证的坑：#14b/#15「Cookie 被签发 ≠ PX 边缘信任它」（totalwine 原作者自己踩过）、#13 IP 速率限制伪装成算法失败、#21 `/ns` token 是 TLS 指纹化的（node 取会暴露身份，严档+ 才致命）。

### 复现记录（每站 ≤15 请求，站间 ≥30s）
- 离线 smoke：ifood 21/21、grub 17/17、totalwine 22/22、walmart 15/15 全过。
- **iFood（宽档，_px3）**：直连和住宅出口铸票都成功（collector 2-POST 200，_px3 ttl=330）。业务 GraphQL：裸请求 403（4564B，**Cloudflare "Attention Required" 页，不是 PX**），带 `_px3`+`_pxvid`+`_pxcts` 同出口同样 403 同页。CF 层（疑似 geo/WAF）在 PX 之前挡，GB 出口下 cookie 增益不可观察。作者 10/10 用 BR 住宅（BrightData country-br）。**未验证：BR 住宅出口下业务 200。**
- **TotalWine（严档，_px2）**：裸请求 403 PX 拦截页（5745B，"Access to this page has been denied" + px-captcha，真 PX 层）。铸票成功（3-POST 链 collector 全 200，EV3 11 字段，seq=2 beacon 200，_px2 为正确 eyJ 格式，ttl=330）。带 `_px2`+`_pxvid` 同出口 GET 搜索页：**仍 403 PX captcha（5853B），跑 2 轮一致**。→ 作者 10/10 在 GB 住宅出口下**未复现**。最可能原因是严档把 IP 信誉/地理放首位（其 README 明确要求美国住宅代理）；次要嫌疑 #21（/ns 用 node 取）。**未验证：US 住宅出口下是否 200。**
- **Walmart/Grubhub**：只跑离线 smoke。walmart 作者自己标注仅 PX 层（主防是 Akamai，超范围）；grub 业务验证需 US 出口，未试。

### zillow / bootbarn 对打
- **没打成**：PerimeterX_RE 不带 zillow/bootbarn 的 tenant pack（AppID/TAG/FT/BI/模板全缺）。它的移植方法论是抓 6 批真样本锁 STATIC 字段（skill/AI_re 流程），单站要数小时 RE 工作，本轮不具备。zillow AppID=PXHYx10rg3 已知（见上文 zillow 章），但 TAG/FT/BI 需从 zillow 当前 SDK 逆出。
- px-solver 侧结论沿用前章：zillow 住宅同出口下 `_px3` 不获信。
- 双方共同结论：zillow 现阶段对干净住宅 IP 裸请求直接放行，PX cookie 无增益场景。

### 收编建议
- **机制结论可信、可收编为零件**：`revers/` 9 原语 + 模板方法论 + 坑记录是三样真有价值的东西；铸票链（collector 侧）实测可复现。
- **"10/10" 是有出口前提的营销数字**：宽档要目标国住宅 IP（BR/US），严档在此之上还看 IP 信誉。与我们 anti-bot-walls 卡片"profile 和出口都要对"一致。
- 若未来给 zillow/bootbarn 做 per-tenant 模板，照 `skill/AI_re` 的 6 批抓包流程走，并需要目标国粘性住宅出口（免费 URnetwork 钉 provider 只有 GB，不够用）。
- 证据：本轮日志在任务沙箱 /tmp/PerimeterX_RE（clone 自 github.com/waterbili/PerimeterX_RE，29★，2026-06 更新）。
## bootbarn 验枪：PX-Show 拦截形态 + v1.10 标定测试（2026-12-09 21:06-21:12 +08，沙箱机房出口 18.236.178.122 / 住宅 GB Fibrenest 185.241.226.196）

**一句话结论：bootbarn 确实是"裸请求即被拦"的 PX 站（机房、住宅两个出口裸请求都被 302 进 PX-Show），但 px-solver v1.10 的原生标定对它结构性不成立：bootbarn 跑的是 HUMAN 新一代 px-cloud v9 客户端，全站没有 px-native 合成所针对的经典 `[{t,d}]` sensor 语法，标定无从下手。判定：无法标定（协议代际不匹配，不是环境没建起来）。**

### 拦截形态（裸 curl，每请求间隔 ≥35s，全程 4 个请求）

| # | 出口 | UA | 结果 |
|---|---|---|---|
| 1 | 机房 | curl 默认 | **406，0 字节正文**（Varnish/Fastly 边缘直接拒，无 Location，没到 PX 层） |
| 2 | 机房 | Chrome/131 | **302 → `/on/demandware.store/Sites-bootbarn_us-Site/default/PX-Show?url=…&frame=…`**（相对 Location），Set-Cookie 只下发 `_pxhd`（无 `_px3`/`_pxvid`） |
| 3 | 机房 | Chrome/131 | GET PX-Show → **200，181KB 整站 HTML 外壳**：无服务端渲染的拦截文案、无 PX script 标签；PX 由 Yottaa 边缘注入（siteKey `AlF2x2KZXmxk3g`，与公开研究一致），挑战 UI 靠客户端 JS 渲染 |
| 4 | 住宅 | Chrome/131 | 同 #2：**302 → PX-Show** + `_pxhd` |

- "裸请求即被拦"在两个出口都成立——这是 zillow 线一直没有的观察窗（zillow 干净 IP 裸请求直接 200）。
- 拦截形态 = 302 进 Salesforce Commerce 的 PX-Show controller + `_pxhd` 标记，与公开研究记录的 PX-Show 部署一致。

### PX 部署实况（今日核实）

- tenant app id：**PXJeSgWPZK**。`client.px-cloud.net/PXJeSgWPZK/main.min.js` 今日 206 可达（PX 自家 CDN，不计入目标请求预算）。
- 部署与公开研究 JWally/dfp-redteam-human-px（2026-10-31，客户端 v9.0.4-2026-09-29）一致：8 个 px-cloud/px-cdn 主机，telemetry 走 `collector-pxjesgwpzk.px-cloud.net/api/v2/collector`，captcha 为 px-cdn 的 hc_embedded；拦截判定 = 服务端打分（launch 签名/UA/软件 GL/行为包），clean-launch 真 Chrome 直接拿全站。

### 标定测试（px-solver v1.10，main 5fa3f61）

- px-native 的标定对象是**经典 init.js 代际**的 `[{t,d},…]` sensor batch（tag `AzNweUVTcEw=`/`egoJQD9rDHs=` + ~90 base64 字段键，源自 pedidosya eT15wiaE 抓包；Bloomberg PX8FCGYgk4 的一方 init.js 属同代）。
- bootbarn 的地面真值（公开抓包 boundary.json，JSON.stringify 边界，30 条记录逐条检查）：全部是**类型化 JSON 对象**（navigation / visitor meta / behavior bundle / risk heartbeat）+ btoa 前的 XOR 料 + WebGL 指纹对象；**没有任何 `[{t,d}]` 事件**，也没有一方 `/b/s` 式 sensor 端点。
- 所以 capture_sensor 在此站抓不到 default_batch 可 diff 的事件流，calibrate 无输入可跑。**判定：无法标定。**给 bootbarn 出校准包 = 给 v9 px-cloud 协议重写一套合成器，超出 px-solver 现有 native 路线（v1.10 仍是经典语法 + 单 pedidosya 包）。
- 未跑 Colab 重建/Camoufox 抓包：缺的是目标语法而不是机器，建了也抓不到 `[{t,d}]`。

### 未验证/边界

- 今日未实际驱动浏览器抓 bootbarn 的 v9 telemetry（遵守"只做 HTTP GET 层面观察"+ 请求预算）；代际判定基于 10-31 公开抓包 + 今日 PX-Show 存活、px-cloud 客户端 206 可达、同一 Yottaa siteKey 三项旁证。v9 客户端现行版本号未核对。
- harvester 路线（stealth 浏览器真过 PX 铸 `_px3`）在 bootbarn 未测；按 zillow 补轮 2（solve 铸的 `_px3` 住宅同出口不获信）+ 公开研究（gate 是 launch 签名不是 cookie），预期价值低，要做是另一轮。
- PX-Show 对 curl 返回整站外壳而非拦截文案的原因未查（候选：未带 dwsid/匿名会话 cookie；挑战本就纯客户端渲染）。
- 步骤 3（裸 vs `_px3` 对比）未执行：标定未成功，按任务约定不进入。


## 外部情报两则（2026-12-09 收编）

### 会话一致性纪律（源自 github.com/TomoeGozen82/walmart-px-bypass 的文档）
该 repo 是 Walmart 美/加 web+mobile 的 bypass 工程，文档部分是公开的 PX 方法论；solver 本体是付费 Takion API（takion/ 只是它的开源客户端，要 TAKION_API_KEY），我们不用它的 solver，只抄纪律：
- 同一 TLS + UA + cookie 集贯穿整个会话，中途换 UA 立刻被标。
- session lock：solve 用哪个代理出口，后续请求就用哪个（与本笔记上文 _px3 IP 绑定一致）。
- header 形状：sec-ch-ua 与 user-agent 一致，sec-fetch-* 与请求类型一致。
- cookie 连续：_px3/_pxvid/_pxde/pxcts 必须一起走。
- 判拦截看 Location 头不看状态码：302 可能只是正常未登录跳转；307 location:/blocked?url=... 才是 PX 拦截；还有第三种形态——200 但 JSON body 里带 /blocked 的 redirectUrl（GraphQL 接口常见）。与我们"查正文不查状态码"同纪律。
- 两条入口：px_init（站点还没盯上你时预铸干净会话，95% 场景）和 pxhc（已被拦后的 captcha 恢复路，慢但救会话）。

### _pxvid 的角色（源自 blog.crawlex.net/blog/perimeterx-vid-sensor-bello/，2026-05-28，21 分钟长文）
- _pxvid 是约一年期的访客锚点 / join key：PX 用它把多次会话拼成同一个"访客"。
- 推论 1：被污染的 _pxvid 是负资产——带一个已进黑名单的 vid 比不带更糟（与我们 12-09 "solve 下发的 _pxvid 带毒，带上就 403" 的实测一致）。
- 推论 2：清光 cookie 也不是解药——全新无 vid 访客掉进 cold-start 桶，默认更可疑，待遇更糟。
- 该文还覆盖 bello collector 脚本（每次加载重命名自身函数 + VM 式保护）、PX 编号字段语法（PX315/PX320 等）、press-and-hold 挑战的计量与签名回执；_px3/PXHD 校验握手另有一篇。

## 复测：PerimeterX_RE × 美国住宅出口（2026-12-09 21:17-21:21 +08，US Windstream 住宅 51.194.52.150 Ashburn VA，URnetwork 钉 provider acct4 粘性槽，全程 9 次 ipify A=B 一致，判净 100；repo HEAD ef76688）

**一句话结论：出口侧全部成立（9/9 同一 IP、美国住宅、ASN 判净 100），纯算法铸票在美国住宅出口下照样真实可复现（两站 collector 全 200、cookie 格式/ttl 正确、beacon 200）；但业务层与 GB 出口结果相同：totalwine 带票仍 403 PX captcha（两轮，5853B 与 GB 轮字节数完全一致）。iFood 有一处实质变化：美国出口下 CF 地理层消失，裸 GraphQL 从 CF "Attention Required"（4564B）变成 PX captcha（4437B），即第一次到达 iFood 的 PX 层，但带 _px3 全套仍 403。作者"10/10（需 US 住宅）"在真实 US 住宅出口下未复现——差距不在国家/住宅属性，在 IP 信誉或会话信号（gotcha #14b/#15：cookie 被签发 ≠ PX 边缘信任它）。**

### 方法（与 21:05 轮一致）
- 同一 repo（github.com/waterbili/PerimeterX_RE，本轮 HEAD ef76688），同一脚本：stample/<site>/px_cookie/{smoke_test,business_api_demo}.js，HTTPS_PROXY 注入住宅出口。
- 出口验证：直连 35.88.0.135 vs 代理 9 次全部 51.194.52.150（开测 5 连 + 铸前、每站后、收尾各 1）。
- 请求预算内：totalwine 9 次（裸 1 + 两轮各 3 POST + 1 GET），ifood 4 次（裸 1 + 2 POST + 1 GraphQL），站间 ≥35s。

### 逐条对照（旧 = GB Fibrenest 185.241.226.196 轮，21:05-21:12）

| 检查项 | 旧（GB 住宅） | 复测（US 住宅） | 变化 |
|---|---|---|---|
| 离线 smoke | ifood 21/21, grub 17/17, totalwine 22/22, walmart 15/15 | 完全相同 | 无 |
| totalwine 裸 GET 搜索页 | 403 PX 拦截页 5745B | 403 PX 拦截页 5745B（px-captcha ×4，"Access to this page has been denied"） | 无 |
| totalwine 铸票 | 3-POST 全 200，EV3 11 字段，seq2 beacon 200，_px2 eyJ 格式，ttl=330 | 两轮均同（8.4s / 16.6s） | 无 |
| totalwine 带票 GET（_px2+_pxvid 同出口） | 403 PX captcha 5853B，两轮一致 | 403 PX captcha 5853B，两轮一致 | 无（字节数都相同） |
| ifood 裸 GraphQL | 403 CF "Attention Required" 4564B（CF 在 PX 之前挡，cookie 增益不可观察） | 403 **PX captcha** 4437B（meta px-captcha + window._pxVid） | **变：CF 地理层过了，到达 PX 层** |
| ifood 铸票 | 2-POST 200，_px3 ttl=330 | 同（3.0s） | 无 |
| ifood 带票 GraphQL（_px3+_pxvid+_pxcts） | 403 CF 同页 | 403 PX captcha（"Access to this page has been denied"） | 变：可观察了，但 cookie 不获信 |

### 判定（诚实记录：部分通过）
- **通过**：出口稳定性（9/9 同 IP）；铸票链两站复现；旧轮全部观察在美国出口下可重述。
- **未通过**：两站业务层均无 200。US 住宅对 PX 边缘信任零增益——totalwine 产出与 GB 逐字节相同的 captcha 页。
- **半个证伪**：旧结论"需要目标国住宅出口"对 iFood 的 CF 地理层成立（US 出口确实过了 CF，新观察），对 PX 层不成立。
- 剩余差距按嫌疑排序：① PX 信誉库对免费/共享住宅出口的判定（URnetwork 出口可能被标，作者用的是 BrightData 付费住宅）；② gotcha #21（/ns token 用 node 取，TLS 指纹暴露）；③ 会话行为信号（真浏览器 launch 签名）。免费路线内可试②③变体，①需换出口源。
- 边界：出口 21:12 钉、21:17-21:21 测，持有时长未考；Scamalytics 等第三方信誉未查（respool conf 已标注）；单 IP 单次，非多样本。

### 未验证项
- 真浏览器（patchright/Camoufox）经此出口打 totalwine：可区分"IP 信誉不够"与"node TLS/行为信号不够"。
- 换第二个美国住宅 provider 重测：可区分"这个 IP 被标"与"PX 对纯算法票一律不信任"。

## 复测第二轮：真浏览器（patchright headed Chromium）× 美国住宅出口（2026-12-09 21:27-21:36 +08，同一 US Windstream 住宅 51.194.52.150，URnetwork acct4 粘性槽，每步前后 ipify A=B 全部一致；repo HEAD ef76688）

**一句话结论：两个假设分清了——严档站（totalwine）卡的不是"缺真浏览器行为信号"，是出口 IP 被标（一票否决）。真浏览器裸访问、真浏览器+算法票、真浏览器浏览 70s 后再带票，全部 403 PX captcha；而且带票拒绝页与裸访问拒绝页逐字节相同（仅 uuid 不同），PX 边缘在第一个请求就弹挑战，行为信号根本没有机会进入判定。iFood 在美国出口下前门被 Cloudflare 交互挑战挡住（45s 不自解，按纪律不点），浏览器路径到不了 PX 层。**

### 方法
- patchright 1.64.4（Python），Chromium 156 headed 模式跑在 Xvfb 下（xvfb-run），viewport 1366x900，locale en-US。
- 全程同一出口：浏览器启动代理 = conf 的钉住 provider；每个实验步骤前后各一次 api.ipify.org 验证，8/8 全部 51.194.52.150。
- 票：node mint.js 调 PerimeterX_RE stample 原链（totalwine _px2 3-POST，ifood _px3 2-POST），HTTPS_PROXY 同出口；铸前/铸后 curl ipify 一致。
- 纪律：挑战页弹出只记录不点击（totalwine px-captcha、iFood CF Just-a-moment 均未交互）；totalwine 显式请求 14 次（6 POST 铸票 + 8 GET，浏览器 PX 自动 beacon 另计），iFood 11 次，均 ≤15；站间间隔 ≥40s。

### totalwine 逐条（严档）

| 实验 | 时间 | 结果 | 原始字节 | 判定 |
|---|---|---|---|---|
| a. 真浏览器裸访问搜索页 | 21:29:36 | 403 "Access to this page has been denied" | 5745B（raw response body） | 与 21:17 轮 node 裸访问的 5745B 同尺寸 |
| b. 真浏览器 + _px2/_pxvid/_pxcts（票 21:28:10 铸，ttl=330，seq2 beacon 200） | 21:29:54 | 403 同上 | 5745B | 带票零增益 |
| c. 首页裸访问 | 21:30:20 | 403 captcha（首页第一发就被拦，5868B） | — | 边缘首请求即判 |
| c. 原地浏览 70s（滚动，不点挑战） | 21:30-21:31 | captcha 常驻不退 | — | 挑战弹出，按纪律未点 |
| c. 浏览后搜索页（无票） | 21:31:41 | 403 | — | 无增益 |
| c. 浏览后搜索页（新票 21:30:0x 铸） | 21:31:45 | 403 | — | 组合仍败 |

**字节级对照（a vs b）**：两页 5745B，diff 仅 12 行、全部是 `window._pxUuid` 及嵌 uuid 的 captcha.js URL。b 页的 _pxUuid = 我们所铸票的 uuid（5f167680-f3d4-…）——PX 边缘读到了票、认得 uuid，仍发 captcha 页。即"cookie 被签发 ≠ 边缘信任它"（gotcha #15）在真浏览器下原样复现。
与 21:17 node 轮对照：node 带票拿的是 5853B 变体，真浏览器带票拿 5745B 变体（与裸访问同版）——页型有细微差别，结论无差别。

### iFood 逐条（宽档）

| 实验 | 时间 | 结果 |
|---|---|---|
| 裸：www.ifood.com.br 首页 | 21:33:32 | 403 CF "Just a moment..."（5962B），交互式挑战 |
| CF 等待 45s（不点）后重载 | 21:34:28 | 仍 403 Just-a-moment（45207B），不自解 |
| 跨域 GraphQL fetch（credentials:include） | 21:34:28 | FETCH-ERR（挑战源下 CORS/网络层失败，状态不可观测） |
| 带票（_px3/_pxvid/_pxcts，21:34:43 铸）同流程 | 21:34:55-21:35:51 | 完全同上：CF 挑战不退，GraphQL 不可观测 |

对照 21:17 node 轮：node 裸 GraphQL 直达 API 主机拿到 PX captcha 4437B（过了 CF 地理层）；真浏览器走前门被 CF 交互挑战挡死。CF 这层对这个出口 IP 也是信誉判定。

### 判定（诚实记录：假设①成立）
- **"缺真浏览器行为信号"假设被证伪**（在此出口上）：headed 真浏览器提供了完整 JS 环境、真实 TLS、真实 UA，totalwine 判定逐字节不变。且边缘在首请求即弹 captcha，行为信号根本没进入判定窗口。
- **"出口 IP 被标"假设成立（gating factor）**：US 住宅 + 判净 100 + 真浏览器 + 有效算法票，四个条件同满足仍 403，剩余变量只有 PX/CF 信誉库对这个 URnetwork 免费共享出口的标记。
- **边界**：本实验不能区分"这个特定 IP 被标"与"PX 对免费/共享住宅段一律不信任"——需第二个美国住宅 provider（付费住宅或另一家免费源）重测才能收束。也不能回答"干净 IP 是否单独就够"（可能两者都要，但这个出口是一票否决项）。
- **免费路线结论**：收编复测到此，免费路线内（URnetwork 住宅 + 纯算法票 + 真浏览器）totalwine 严档不可过。下一步要么付费住宅出口（花钱，先停），要么按 gotcha #21 修 /ns 的 node TLS 指纹后在新出口上再试（但本轮证据表明 TLS 不是当前瓶颈——边缘连票的内容都不看就弹挑战）。

### 未验证项
- 第二个美国住宅 provider 重测同一矩阵（区分"此 IP 被标" vs "免费住宅段被标"）。
- 干净出口下"真浏览器 vs 纯算法票"谁够：本轮无法测（出口先被否决）。

## 复测第三轮：双美国住宅出口对打（2026-12-09 21:43-21:48 +08，US Verizon FiOS 住宅 98.115.41.228 Havertown PA，URnetwork 钉 provider acct5 粘性槽（第二个独立出口），全程 13 次 ipify（含浏览器内 1 次）A=B 全部一致；repo HEAD 74dc446，PerimeterX_RE HEAD ef76688）

**一句话结论：第二个独立美国住宅出口（不同 ISP、不同州、不同账号槽）逐点复现第一轮（Windstream 51.194.52.150）的全部结果：totalwine 裸/带票均 403 PX captcha 5745B，字节对照只差 uuid，带票页 _pxUuid 就是所铸票的 uuid；iFood 被 CF Just-a-moment 403 挡死且 45s 不自解，GraphQL fetch 网络层失败，带票零增益。两个出口结果一致 → "这个 IP 被标"被排除，"免费住宅段被 PX/CF 信誉库标记"成立（免费路线内可收束的范围）。严格说区分不了"URnetwork 全池被标"与"一切免费住宅段被标"，但对免费路线工程结论相同：免费美国住宅出口作为一类不可用。**

### 方法（与第二轮完全同矩阵）
- patchright 1.64.4（Python），Chromium 156 headed（xvfb-run），viewport 1366x900，locale en-US；浏览器启动代理 = respool-us2.conf 的钉住 provider。
- 出口：Verizon（AS701）FiOS，Havertown PA；与第一轮 Windstream Ashburn VA 不同 ISP 不同州；conf 标注判净 100，hosting/proxy/mobile 全 false。
- ipify 验证：开测 5 连 + 浏览器内访问 1 次 + 每实验步骤前后 + 收尾 2 连，13 次全部 98.115.41.228（直连对照 = 沙箱机房 35.81.169.228）。
- 票：mint.js 调 PerimeterX_RE stample 原链（totalwine _px2 3-POST，ifood _px3 2-POST），HTTPS_PROXY 同出口；铸前/铸后 ipify 一致。
- 纪律：totalwine 显式请求 6 次（3 POST 铸票 + 3 GET），iFood 9 次（2 POST 铸票 + 5 GET + 2 GraphQL fetch），均 ≤15；站间 45s；挑战页只记录不点击。

### 逐条对照（旧 = 第一/二轮 US Windstream 51.194.52.150，21:17-21:36）

| 检查项 | 旧（Windstream VA） | 第三轮（Verizon PA） | 变化 |
|---|---|---|---|
| ipify A=B | 8/8 51.194.52.150 | 13/13 98.115.41.228 | 无（各自全程稳定） |
| totalwine 真浏览器裸搜索页 | 403 PX captcha 5745B | 403 PX captcha 5745B（px-captcha ×4） | 无（同尺寸同页型） |
| totalwine 铸票 | 3-POST 全 200，ttl=330，seq2 beacon 200 | 同（uuid c7c9ad30-f3d6-…，beacon 200，_px2 eyJ 格式 236 字符） | 无 |
| totalwine 带票搜索页（_px2+_pxvid+_pxcts） | 403 5745B；与裸访问 diff 仅 12 行 uuid；页内 _pxUuid=票 uuid | 403 5745B；与裸访问 diff 仅 12 行（_pxUuid + 两条 captcha.js URL）；页内 _pxUuid=票 uuid c7c9ad30 | 无（逐点复现） |
| totalwine 真浏览器裸首页 | 403 5868B | 403 5745B | 页型变体差异，判定相同（首请求即拦） |
| iFood 裸首页 | 403 CF "Just a moment..." 5962B | 403 CF "Just a moment..." 5974B | 无（变体字节差） |
| iFood 等 45s（不点）重载 | 403 Just-a-moment 45207B（挑战 bootstrap 变大） | 403 Just-a-moment 5974B（同尺寸） | 变体差异，判定相同（45s 不自解） |
| iFood 跨域 GraphQL（浏览器 fetch，credentials:include） | FETCH-ERR（挑战源下网络层失败） | Failed to fetch（同形态） | 无 |
| iFood 带票（_px3+_pxvid+_pxcts）同流程 | CF 挑战不退，GraphQL 不可观测 | 同（首页 5972B / 重载 5973B，fetch 仍败） | 无 |

### 判定（诚实记录：免费住宅段被判死，免费路线内）
- **"这个 IP 被标"假设排除**：两个互相独立的美国住宅出口（不同 ISP、不同州、URnetwork 不同账号槽）产出逐点相同的结果，单 IP 因素解释不了。
- **"免费住宅段被标"成立（本实验可收束范围内）**：免费住宅出口作为一类，即使 ASN 判净 100 + 真浏览器 + 有效算法票 + 同出口会话一致，PX/CF 边缘都在首请求弹挑战。与 PerimeterX_RE 作者 10/10 用 BrightData 付费住宅互为对照：差距在 IP 信誉库的付费/免费分桶，不在国家、住宅属性、浏览器或票算法。
- **边界（诚实）**：两个样本都来自 URnetwork 免费 guest 池（不同 provider 槽）。本实验区分了"单 IP 被标" vs "池/段级被标"，但不能区分"URnetwork 全池被标"与"一切免费住宅段被标"；对"免费路线能否过严档 PX"这个工程问题答案相同：不能。收束后一问题需付费住宅或第三家免费源，均超免费路线。
- **三轮合订的免费路线终局**：严档（totalwine）= IP 信誉一票否决，票的内容不被读取（边缘认得 uuid 仍弹 captcha，gotcha #15 第三次复现）；宽档（iFood）= CF 信誉层在 PX 之前挡死，cookie 增益不可观察。免费路线内（URnetwork 住宅 + 纯算法票 + 真浏览器）两档均不可过。剩余路径只有付费住宅出口（花钱，先停）。
- 证据：本轮原始响应体在任务沙箱 /home/sandbox/out/（tw_bare/tw_ticket/tw_home/ifood_bare1-2/ifood_ticket1-2.html + 两张票的 JSON）。

### 未验证项
- 付费美国住宅（BrightData 级）下同一矩阵："付费/免费分桶"假说的正向半边未验。
- CF 对 iFood 重载页型差异（旧轮 45207B vs 本轮 5974B）的触发条件未查，不影响判定。
