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
