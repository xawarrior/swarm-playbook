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
| **只对 press-and-hold 有效** | 这个组件不是"一个通吃所有挑战"的求解器：PX slider / grid / reCAPTCHA 走的是 `_cv.py`（opencv）和 `_recaptcha_grid.py`（onnxruntime）那条可选路径，本仓库这条边车没装、没验。要那几类挑战，先单独装可选依赖再验，别默认它行 |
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
