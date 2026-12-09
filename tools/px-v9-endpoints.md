# px-cloud v9 端点与 Server-Timing（2026-12-09 21:35-21:38 +08）

依据：现行 bootbarn v9 bundle（main.min.js, sha256 18bd5c7d…）静态分析 + dfp 抓包（px-posts.json）+ pxre/unobpx 公开记录。本轮把 bundle 的 base91 字符串表全量解出（1216 项，见 px-v9-dictionary/README.md），下列字符串均为表内实证。

## 端点全景

| 端点 | 何时调用 | 参数 | 期望响应 | 响应用在哪 |
|---|---|---|---|---|
| `collector-<appId小写>.px-cloud.net/api/v2/collector` | 启动首个 POST（seq=0） | form: payload/appId/tag/uuid/ft/seq/en/bi/pc/pxhd/rsc | `{"do":…,"ob":"<b64>"}` | ob 解码后驱动后续行为（do=null 本例） |
| `collector-<appId小写>.px-cloud.net/assets/js/bundle` | collector 之后，连发数次 | 同族 form | `{"do":…,"ob":"<b64>"}` | 同上；dfp 抓包见 3 连发 |
| `https://ift.px-cloud.net/ns?c=<uuid>` | 启动时（OU()：采样率 1=100%），之后每 10 分钟 setInterval 刷新 | query `c` = rx() 新生 uuid | 200 文本（token） | **回传**：存 IU，后续批次字段 `"O2MOIX4LChc="=IX()`；最近一次 resource duration 存 IV，经 IY() 进字段 ke(1126) |
| `https://dvp.px-cloud.net/v` | bundle POST 序列之后（dfp 抓包：第 8 个请求） | **body 是裸加密 b64 blob**（无 form 字段，约 200+ 字符） | 裸加密 b64 blob（dfp 抓包截断在 1000 字符） | 未逆；dfp 定性为 device verification protocol，与 captcha 流程关联 |

### /ns 的关键坑（pxre 坑 #21）
/ns 是 **TLS 指纹化**的：服务端按 TLS/JA3 指纹校验。用 node/curl 取 = 自曝。生成器要用 /ns，必须从和目标一致的浏览器 TLS 栈发出（真浏览器或指纹一致的客户端）。现行 v9 bundle 的 host 是 `ift.px-cloud.net`（pxre classic 记录是 `tzm.px-cloud.net`，按部署/年代不同）。dfp bootbarn 抓包里**没有** /ns 请求——可能那台采集机被采样剔除或时序未覆盖，抓包补齐项。

### dvp 的现状
现行 v9 bundle 里 **0 字面量引用**（源码、字符串表、b64 都没有），URL 大概率由服务端配置/ob 下发。生成器选择：(a) 复放抓包 blob——session 绑定，几乎必死；(b) 暂时不发，接受风险分影响；(c) 逆 blob 格式（未做，blob 看起来像再一层 b64+加密，候选与内层 blob 同源，见 px-v9-inner-blob.md）。**必须真抓包补齐**：完整未截断的 dvp 请求/响应、它在 v9 流程里的触发条件。

### ri：未找到
现行 bundle 源码、1216 项字符串表、b64 候选里都没有 `ri`/`/ri` 端点的痕迹；dfp 抓包也没有。它可能是经典代际的旧端点（v9 已并入 collector/bundle 序列）或完全由服务端下发。标未定位，不猜。

## Server-Timing（疑似 nonce 回声通道）——已实锤

现行 bundle 的读法（不是 plan.md 里记的 "vh"，是 **`timings`**）：

```
t = performance.getEntriesByName(<脚本URL sn>, "resource")[0].serverTiming
for entry in t: if entry.name === "timings": xk = entry.description   // xr() 返回
```

回声路径（两处）：
1. `FM()`：`e[198]=xr()`，若非空 → `e[0]["R38yPQIVNg4="]=e[198]` —— description 原样塞进外发事件。
2. PX561 事件构造处（111354 偏移）：`var k=xr()` 与该事件的 Rl5zHAMycyg=/CzN+cU1YeUQ=/BFgxGkEwMyk=/JVkQW2AxEGk= 等字段同批。

**结论：Server-Timing 的 description 是 server→client 的隐蔽下发值，客户端读出来后在后续批次里原样回声。** 生成器要造它：必须有真实响应头（或伪造 PerformanceResourceTiming 入口，但服务端只信回声值和它签发的是否一致）。缺：一个带 `Server-Timing: timings;desc="…"` 的真实响应样本——dfp 抓包没存响应头，**必须真抓包补齐**。

### 附带：CDN 元数据 HEAD 通道
同区代码（xc/xl）对脚本 URL 发 XHR HEAD，读 4 个响应头进 5 个变量：
`active-cdn`→xf、`x-served-by`→xg、`cache-control`（解出 maxAge→xh、stale→xi）、`x-px-cs-source`→xj。经 xm()/xn()/xo()/xp()/xq() 供上报。生成器若静态托管 bundle 文件，这 4 个响应头要造得像。

## 抓包补齐清单（给采集道）
1. 完整 dvp /v 请求+响应（不截断）+ 触发时点。
2. ift /ns 真实交换（注意 TLS 指纹，必须浏览器内抓）。
3. collector/bundle 响应的 Server-Timing 全头。
4. ri 端点若在真实流量里出现，记录全参数。
