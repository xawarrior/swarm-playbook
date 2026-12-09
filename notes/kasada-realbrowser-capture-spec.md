# 真浏览器 Kasada 会话采集规格（给云浏览器 agent）

目的：采一份**从冷挑战到 200 通过**的完整真浏览器会话，与 VM 道沙箱链对照，分离最后 429 闸的两个嫌疑（盐派生 vs 指纹自洽）。最值钱的是 **x-kpsdk-cd 的线上真值**——拿到 2 枚以上真实 cd，离线爆破器（tools/kasada-cd-verify.mjs）可以直接定死 PoW 盐派生公式。

## 出口

- 住宅代理 acct4 或 acct5（主 agent 给 conf）。**整个会话钉死一个出口一个 IP**——Kasada 会话绑 IP，中途轮换=废卷。若池子是每请求轮换型，必须先钉会话再开始。

## 采集机制（关键约束）

- **首选 CDP / Playwright 网络层录制**（Network.requestWillBeSent + responseReceived + getResponseBody，或 Playwright page.on('request'/'response') + response.body()）。理由：通过后的受保护请求头由 **service worker** 附加，页内 JS 注入看不到导航请求头，只有 CDP/代理层能看到全量。
- 录制必须含：**请求头原始顺序**（Kasada 校验头序）、POST 原始字节（octet-stream，base64 存）、全部响应头、响应体。
- 纯观察，不改任何请求（no routing/mock）。
- 若云浏览器无法 CDP 录制 → 回复主 agent，VM 道在 VPS 起 mitmproxy 链（acct conf 改作上游），浏览器走它（需忽略证书错或装 CA）。

## URL 序列

1. 冷启动直接开 `https://www.realestate.com.au/buy`（预期 429 挑战页，~673B，自动跑 ips.js）。
2. **不要手动刷新、不要点任何东西**。让挑战自己跑；/tl 提交被接受后页面会自己 reload。
3. 等到真 200 列表页出现，上限 15 分钟（12-09 15:44 实测：同住宅 IP 原生浏览器 ~10 分钟自过）。
4. 通过后再做 1 次导航（点任一房源，或再开一次 /buy）——抓"通过后"的受保护请求头（后续请求的 cd 形态）。
5. 若 15 分钟不过：照样交付已录数据（/tl 载荷 + 每次重试的 cd 已经是金矿），并注明未通过。

## 要录的请求范围

- 全部 `www.realestate.com.au` 文档导航（429 页、reload、最终 200）。
- 全部传感器路径 `/149e9513-01fa-4fb0-aad4-566afd725d1b/*` 下的请求：ips.js、p.js、/tl、/mfc、/fp 及其它任何出现的。
- 每个请求：方法、URL、**全部请求头（原始顺序，x-kpsdk-* 一个不许丢）**、POST 体原始字节、响应状态、**全部响应头（x-kpsdk-ct/r/c/h/fc/st、set-cookie）**、响应体。
- `x-kpsdk-cd` 的值必须逐字符保真，不得 parse 后重序列化（键序是值的一部分）。

## 交付物

1. `session.har`（HAR 1.2，含 content；大文件若 HAR 装不下就单独存）。
2. `ips.js`、`p.js` 单独文件各一份（~800KB/~150KB，分析要用原文）。
3. `timeline.txt`：墙钟时间线——挑战页出现、每次 /tl 提交、reload、首个 200 的时刻。
4. 出口信息：实际用的出口 IP（采集里 ifconfig 一下或记录 conf 名）。
5. 数据不用脱敏：ct 几分钟就过期，全保真才能离线验证。

## 验收

- HAR 里至少 1 个 POST /tl（体以 `00 02` 开头）、至少 1 枚 x-kpsdk-cd 出现在请求头里（2 枚以上最好——单样本爆破会假阳性，双样本交叉才定死）。
- 若通过：最终 200 导航的请求头完整可见（含 service worker 附加的头）。
