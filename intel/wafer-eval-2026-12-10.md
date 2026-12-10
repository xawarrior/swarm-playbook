# wafer (Averyy/wafer) 同出口对照 — 2026-12-10

评估对象：Averyy/wafer（PyPI `wafer-py`，底层 wreq/Rust+BoringSSL）。作者自报的站点清单见 `docs/site-list.md`，未独立复现前一律当自报。

## 0. 安装坑（先记）

- `pip install wafer-py` 在 Python 3.10 上装到 **0.0.1 空壳**：可 import，无任何 API、无依赖。
- 真包 **0.7.22**（2026-12-08 上传）要求 **Python >=3.12**；`wreq 0.13.0` 只发 cp311+ 轮子。
- 复现环境：uv + CPython 3.12.16 + `wafer-py[browser]==0.7.22`（wreq 0.13.0 / patchright 1.64.4 / chromium 1248 / chromium_headless_shell 1248）。

## 1. 出口（自建 URnetwork guest 槽，未碰共享池）

| 槽 | IP | ISP / 地理 | judge |
|---|---|---|---|
| 自建-0 | 109.148.226.49 | BT Public Internet Service / GB Manchester | score 100 |
| 自建-1 | 117.20.68.172 | Aussie Broadband / AU Brisbane | score 100 |

共享池 acct3（116.91.213.251，10:45 老化实验）全程零请求。

## 2. Kasada 线：realestate.com.au/buy（AU 住宅，冷会话）— 不过

| 手段 | 结果 |
|---|---|
| curl 基线（同出口） | 429 / 669B 挑战体 |
| wafer 纯 TLS（Profile.Chrome154） | 429 kasada，带挑战体 |
| wafer 浏览器求解 headless | "solved 5 cookies" → 注入 → 重试仍 429（日志：kasada refused the retry after the browser cleared it）→ render 落在挑战页 → 就地再解 → 77s 超时 → 最终 **429 / 667B** |
| wafer 浏览器求解 headed（Xvfb） | 同 headless：**429 / 667B / 90s** |

最终 cookie：`Country, reauid, KFC, KP_UIDz-ssn, KP_UIDz`。

判读：
1. TLS/H2 指纹在 Kasada 服务端零增益（与 curl 同结果）。
2. 它的 "browser solve" 是浅判：发得出 cookie ≠ 导航被接受，和我们 /tl 200 之后被判同构。
3. 形态差异：我们的失败是 `/tl` 后 **429 0B**（挑战被压制）；wafer 是 **429 667B 反复再挑战**（解不完）。形状不同，结论相同。
4. `KFC` cookie 在它的失败会话里同样出现，与 `tools/kasada-fire-samples.md` 的 ADVISORY 假设同向（样本 +1）。
5. 其 `docs/site-list.md` 对 realestate.com.au 的 "browser-solve verified 429→browser→200 626KB（2026-02-21）" 今日从 AU 住宅**复现不出来**。

## 3. PX 线

### 3.1 bootbarn.com（GB 住宅）— 该出口上 PX 不拦

| 路径 | curl | wafer TLS |
|---|---|---|
| `/` | 200 / 301,540B | 200 / 302,032B（真页面，发 `_pxhd`） |
| `/search?q=boots` | 200 / 961,934B | — |
| `/cart` | 200 / 180,346B | — |

三条路径零 PX 标记（无 px-captcha / _pxAppId / Press and Hold）。**wafer 的 200 不能归功于指纹**：同一出口 curl 一样 200。

### 3.2 totalwine.com（真 PX press-and-hold，GB 住宅）

| 手段 | 结果 |
|---|---|
| curl 基线 | 403 / 5,745B `Access to this page has been denied` |
| wafer 纯 TLS | 403 / 同一拒绝页 → 指纹无效 |
| wafer 浏览器求解 **headed（Xvfb）** | **过**：路径 `to_center_from_ur_003.csv` + `hold_019.csv`(85 抖动点) → `#px-captcha removed` → perimeterx passthrough **1,044,134B / 200 / 5 cookies / 63.7s** |
| wafer 浏览器求解 headless | 不过：89s 超时 → 403 / 5,745B |
| 同出口 ~4 分钟后第二发 headed | 不过：88.8s 超时 → 403 / 5,745B |

首过那发 **body 未落盘**（只记了字节数），1.04MB vs 拒绝页 5.7KB 是"真页面"的间接依据，待受控复现时用标题/DOM 核实。

## 4. 与我们现有栈的差别

- **TLS/H2 指纹**：两条墙上与 curl 无差别，不值得为它改栈。
- **Kasada**：wafer 撞同一堵墙，没有新增能力。
- **PX press-and-hold**：真正的差别是 **冷 profile + 容器内 headed 求解** 就能过一次；我们目前靠"云浏览器 + 热 profile"。成功率未定（headed 1/2、headless 0/1）。
- 附带可拆件：挑战类型识别（kasada/px/datadome/akamai/cf/shape/imperva/awswaf/turnstile/recaptcha/hcaptcha/brave）、cookie 缓存、Kasada 会话存储（TTL 1800s）。

## 5. 待办

- PX 受控复现：全新出口 → ipify + ip-api 验净 → 三发全 headed，间隔 ≥10 分钟，任一发 403 即停；body 落盘并核标题/DOM。
- 求解器能否脱离 wafer HTTP 客户端单独跑（最小依赖）。

## 6. PX 受控复现（totalwine.com，三发全 headed，冷 profile）

协议：每发先 ipify + ip-api 验出口；冷 profile；headed（Xvfb）；body 落盘核 title/DOM；间隔 ≥10 分钟；任一 403 即停。

| # | 时间 | 实际出口 | ip-api | 结果 | 用时 | 轨迹 |
|---|---|---|---|---|---|---|
| 1 | 10:30 | 82.68.10.123 | Zen Internet Ltd / AS13037 / GB London / hosting=false proxy=false | **200 / 1,044,136B** | 39.8s | path 92 点 2.3s → hold 95 点 → `#px-captcha removed` |
| 2 | 10:41 | 84.8.157.199 | Oracle Corporation / AS31898 / GB London / **hosting=true proxy=true** | **200 / 1,044,136B** | 33.0s | path 56 点 2.2s → hold 81 点 → `#px-captcha removed` |
| 3 | 10:52 | 104.207.51.101 | 3xK Tech GmbH / AS200373 / GB London / hosting=false **proxy=true** | **200 / 1,044,136B** | 38.9s | path 97 点 3.1s → hold 72 点 → `#px-captcha removed` |

三发 body 全部落盘：title 均为 `Total Wine & More | Liquor Store and Alcohol Delivery`，`px-captcha` 命中 0，无 "Access to this page has been denied"，正文 "wine" 3954 / "product" 249 / 价格符号 31 / 链接 23。

要点：
1. **通过率 3/3**（此前在另一个已被同 IP 连打 4-5 次的出口上是 1 过 1 挂；headless 0/1）。
2. **三发都是冷 profile**，没有热 profile 依赖。
3. 出口粘性没有撑住：同一个 URnetwork 槽 10 分钟内三次重绑（住宅 → Oracle 机房 → 3xK），所以"同出口同 IP"的严格条件实际未满足；反过来看，第 2 发在 hosting+proxy 双标记的机房出口上照样按过去了。
4. 我们自己的栈在机房出口上是被 Press & Hold 卡死的（三次 11-16s 长按全失败）。这条差别指向的结论是：**PX 的分水岭不只是"热 profile / 住宅出口"，而是"人味输入轨迹"** —— wafer 带 31 idle + 29 path + 21 hold + 26 drag + 16 slide + 45 grid + 20 browse 的录制轨迹库。
5. 复现脚本依赖仅 patchright + chromium + stdlib，headed 需 Xvfb。
