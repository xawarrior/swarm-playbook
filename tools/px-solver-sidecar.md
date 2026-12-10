# PX press-and-hold 求解边车（wafer BrowserSolver，不带 wreq）

来源：2026-12-10 对 Averyy/wafer 的评估（`intel/wafer-eval-2026-12-10.md`）。结论是 wafer 的 HTTP 客户端对我们两条墙没用，但它的 **PX press-and-hold 浏览器求解器**在冷 profile 上连过 4 发，所以单独拆出来当边车。

脚本：`tools/px-solver-sidecar.py`

## 它是什么 / 不是什么

- 是：一个 CLI，输入 URL + 挑战类型 + 代理 + 超时，输出 JSON（cookies、UA、最终 status、body 落盘路径）。
- 不是：通用抓取器。没有挑战时它会先做一次 curl 预检，直接返回那次响应（`"solved": false`），不启动浏览器。
- 不引 wreq：只 import `wafer.browser.BrowserSolver`，wreq 那条 TLS 客户端完全不参与。

## 安装（Python 3.12+，为什么必须 3.12）

`wafer-py` 0.7.22 要求 `requires-python >=3.12`；`wreq 0.13.0` 只有 cp311+ 轮子。在 3.10 上 `pip install wafer-py` 会解析到 **0.0.1 空壳**（能 import、零 API），别踩。

```bash
curl -sL https://github.com/astral-sh/uv/releases/latest/download/uv-x86_64-unknown-linux-gnu.tar.gz | tar xz
export PATH=$PWD/uv-x86_64-unknown-linux-gnu:$PATH
uv python install 3.12
uv venv -p 3.12 /opt/pxsolver
VIRTUAL_ENV=/opt/pxsolver uv pip install "wafer-py[browser]==0.7.22"
/opt/pxsolver/bin/python -m patchright install chromium   # ~120MB
apt-get install -y xvfb                                    # headed 必需
```

## 调用

```bash
xvfb-run -a /opt/pxsolver/bin/python tools/px-solver-sidecar.py \
  --url https://www.totalwine.com/ \
  --proxy "http://TOKEN:@host:port" \
  --challenge-type perimeterx \
  --timeout 95 --solve-timeout 60 \
  --out /tmp/body.bin
```

输出（实测一发）：

```json
{"ok": true, "status": 200, "body_bytes": 1044136, "body_path": "/tmp/body.bin",
 "preflight": {"status": "403", "bytes": 5745, "challenge_marker": true},
 "cookie_count": 5,
 "cookies": [{"name":"_pxvid"},{"name":"_px2"},{"name":"pxcts"},{"name":"idm_guid"},{"name":"twm-userStoreInformation"}],
 "user_agent": "Mozilla/5.0 (X11; Linux x86_64) ... Chrome/157.0.0.0 Safari/537.36",
 "browser_version": "157.0.8103.78", "elapsed_s": 35.0}
```

退出码：`0` 拿到 2xx body（含"无挑战直接返回"）｜`1` 没解出来｜`2` 环境问题（无 DISPLAY、import 失败）。

参数：`--headless` 不推荐（见边界）；`--no-preflight` 跳过 curl 预检；`--cookies FILE` 传入起始 cookie（Playwright 格式）；`--timezone` 对齐目标站时区。

## 已知边界（都是实测，不是猜）

| 边界 | 证据 |
|---|---|
| **必须 headed**（Xvfb 即可） | totalwine headless 89s 超时 → 403；headed 通过 |
| 单发约 33–40s | 4 发实测 33.0 / 35.0 / 38.9 / 39.8s |
| 冷 profile 可用 | 4 发全部冷启动，无热 profile |
| 不是万灵药 | Kasada（realestate.com.au）headed/headless 都不过：429 / 667B 反复再挑战 |
| 出口要现验 | URnetwork 槽 10 分钟内会重绑（住宅→机房），判读前必须 ipify + ip-api 现查 |
| 无会话持久化 | 每次进程一个全新浏览器；要复用就把 cookies 传 `--cookies` 或用 `--out` 的 body |
| 依赖面 | 必需：patchright + chromium + 标准库 + curl（预检）+ Xvfb。可选（PX press-and-hold 用不到）：opencv（slider/grid）、onnxruntime（reCAPTCHA 图片网格）、quickjs-ng（JS 挑战） |
| **press-and-hold 之外的挑战** | 默认路径只对 press-and-hold 有效。slider（滑块/拼图缺口）已另开可选分支，见下面「可选分支：滑块」，**demo 1/3，真站 0 发**；九宫格/icon/word 类没有模型，明确不解；reCAPTCHA 图片网格仍走 wafer `_recaptcha_grid.py`（onnxruntime + 模型），本仓库未装未验 |
| 站点不一定弹挑战 | 干净住宅出口上，bootbarn / wayfair / sephora / target / walmart 都不弹；同一出口 zillow 弹。**"没弹挑战"是"不适用"，不是"失败"** |

## 实测战绩（totalwine.com，PX press-and-hold）

| # | 出口 | 结果 | 用时 |
|---|---|---|---|
| 1 | 82.68.10.123 Zen / GB 住宅 | 200 / 1,044,136B | 39.8s |
| 2 | 84.8.157.199 Oracle / GB 机房（hosting+proxy 双标记） | 200 / 1,044,136B | 33.0s |
| 3 | 104.207.51.101 3xK / GB | 200 / 1,044,136B | 38.9s |
| 4 | acct0（已漂） | 200 / 1,044,136B（CLI 端到端） | 35.0s |

反面样本：另一个被同 IP 连打 4-5 次的出口上 headed 1 过 1 挂；headless 0/1。

## 为什么它能过而我们以前过不了

不是 profile 温度，是**输入轨迹**：PX press-and-hold 验的是按住那一下的移动与抖动。wafer 自带 7 类录制轨迹（idles 31 / paths 29 / holds 21 / drags 26 / grids 45 / slide_drags 16 / browses 20），坐标是相对量、按目标框换算，所以与具体站点无关；我们以前是"脚本长按 11-16 秒"，按的是时长不是人味。云浏览器能过，很可能是因为它热到根本没弹挑战。

## 第二站通用性（zillow.com，PX tenant PXHYx10rg3）

| # | 出口 | 结果 | 用时 |
|---|---|---|---|
| 1 | 67.170.169.154 Comcast Portland OR（住宅，hosting/proxy/mobile 全 false） | preflight 403/5,776B 带挑战 → **200 / 490,677B**，35 cookies（含 `_px3`/`_pxvid`/`pxcts`），title "Zillow: Real Estate, Apartments, Mortgages & Home Values" | 31.2s |
| 2 | 同上，11:25（间隔 12 分钟） | **200 / 490,677B**，同 title | 24.7s |
| 3 | 同上，11:38（间隔 12 分钟） | **200 / 490,677B**，同 title | 25.0s |

第二站 **3/3**，全部冷 profile、headed、同一住宅 IP。合计（totalwine 4 + zillow 3）= **7/7**，单发 24.7–39.8s。

运维坑：URnetwork 这条边空闲后第一次请求常 16–25s（有一次 25s 超时无响应），**ipify 没回不等于槽死**，重试再判；但不能拿空结果开打。

选站过程（同一出口 curl 探测）：dtlr.com 200/745KB 不弹挑战（不适用）；weedmaps.com 3KB "Client Challenge" 是 **F5 Shape** 不是 PX（`/_fs-ch-*` 资源）；asda/stockx/citygear 是 Cloudflare；bootbarn / wayfair / sephora / target / walmart 全部 200 不弹；**zillow 403 + px 标记**，才是可用的第二站。

## 可选分支：滑块 / 拼图缺口（`--challenge-type slider`）

2026-12-10 加。**这是 demo 页验证，不是真站验证**：我们手上没有真用滑块的靶站，下面所有"过"都只发生在 GeeTest v4 官方演示页上。PX 自己的滑块没有靶站，一发没打。

### 调用

```bash
xvfb-run -a /opt/pxsolver/bin/python tools/px-solver-sidecar.py \
  --url https://www.geetest.com/en/adaptive-captcha-demo \
  --proxy "" --challenge-type slider \
  --click 'text="Slide CAPTCHA"' --click '.geetest_btn_click' \
  --wait-widget 20 --evidence-dir /tmp/px-slider-evidence
```

- `--click` 只给 demo 用（先点标签页再点 "Click to verify"），真站不弹窗就不用给。点不动时自动退化成 `element.click()`，因为演示页有个导航浮层挡指针。
- 浏览器配置与 press-and-hold 完全同一条：`hardened_launch_config` 同一套 launch args、headed + Xvfb、同一套代理拆解、冷 profile。没有第二套浏览器。
- 出口：`0` 解出｜`1` 未解出（含 `failed` / `unverified` / `unsupported`）｜`2` 环境问题。站点不弹挑战记 `outcome: "not_applicable"` 并退 `0`，**不记失败**。

### 依赖

只多一个 `opencv-python-headless`（`_cv.py` 的缺口定位）。轨迹不需要新包：默认用自带的 smoothstep 曲线（等价 pyclick 的 ease-in-out，没引 pyclick）；`--drag-path recorded` 才用 wafer 自带的 26 条真人拖动 CSV。ddddocr / onnxruntime / PIL 都没装，也没用到。

### 三发原始数字（GeeTest v4 slide，demo 页，headed，无代理，2026-12-10）

| # | 定位缺口 x（原图像素） | CV 置信 | 实际拖动 | 按住时长 | 事件数 | 结果 | 页面证据 |
|---|---|---|---|---|---|---|---|
| A | 124 | 0.985 | 117.8px | 3724ms | 67 | **过** | `.geetest_result_tips` = `geetest_success`，文案 "3.7 s. You beat 62% of users" |
| B | 219 | 0.951 | 208.1px（撞 track 上限） | 2797ms | 49 | 不过 | 同上节点 `geetest_fail`，"Please try again" |
| C | 93 | 0.585 | 88.4px | 1337ms | 55 | 无判定 | 无 success/fail 标记，widget 仍在 → 记 `unverified`，不算过 |

**1/3。** 判据只有一条：widget 自己打出 `geetest_success`（或文案含 success / 通过）。widget 只是关掉、或没有任何标记，一律记 `unverified`，不记过。

调参过程（同一 demo，全部留档）：前 7 发用 wafer 的录制轨迹回放，0 过 7 挂——拖动 4–6s、垂直漂移最大到拖距的 1/3、按下点落在把手外。换成 smoothstep + 先做一段真实接近移动（pointermove 再 pointerdown）后，第 8 发过。所以**"按下之前要有真实移动"是这条路径的关键**，不是轨迹形状。

### 解得了 / 解不了

| 挑战 | 状态 |
|---|---|
| 拼图缺口滑块（GeeTest v4 slide 这一类：一张底图 + 一块可拖的缺口块） | **demo 1/3**。真站 0 发，不能算可用 |
| PX slider（PerimeterX 自家滑块） | **未验**。代码走同一分支，选择器可用 `--bg-selector/--piece-selector/--handle-selector/--track-selector` 覆盖；没有靶站，一发没打 |
| 九宫格 / icon / word 顺序点击（GeeTest icon、IconCrush） | **不解**。需要图标/文字分类模型，本分支没有；检测到 `.geetest_ques_tips` 有题面且没有底图时直接报 `unsupported` |
| reCAPTCHA 图片网格 | **不解**。wafer 的 `_recaptcha_grid.py` 要 onnxruntime + 模型，本仓库没装没验 |
| press-and-hold | 走原路径，7/7，不受本分支影响 |

### demo 与真站的区别（写清楚，别混）

- demo 页的 widget 是公开 key、固定布局、`.geetest_bg/.geetest_slice_bg/.geetest_btn/.geetest_track` 一套类名；真站可能是 shadow DOM、iframe、canvas 绘制、或完全不同的 vendor。
- demo 不过风控：GeeTest 演示页不做 IP/指纹/行为评分，真站会。**demo 过 ≠ 真站过**，本仓库目前没有任何真站滑块证据。
- demo 的 CSS 缩放在 0.95（`getBoundingClientRect` 285 vs 图片 300），换算已按 `rect_w / 图片宽` 做；真站缩放比例不一定一样。

### 留证

每次跑在 `--evidence-dir` 下落：`*-widget.png`（拖动前）、`*-bg.png` / `*-piece.png`（原始拼图）、`*-notch.png`（底图上画出定位线，肉眼可核）、`*-result.png`（判定后）、`*-attempt.json`（本次全部数字）。没有截图或 DOM 判据的一律不算过。
