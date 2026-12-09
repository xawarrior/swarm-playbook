# px-cloud v9 内层 blob（2026-12-09 21:37-21:39 +08）

任务：长 blob 的内层编码公开资料没人解开过，拿公开样本实解。结论：**"内层"不是一个东西，是四层，其中三层本轮解开了，真正没解的只有 dvp blob 和 32-hex 指纹值两处**。

## 已解（全部样本实证）

### 1. PX-Show 测试页的 url= 内层参数 —— 就是纯 base64
bootbarn 真实抓包里 pageUrl 字段的 `?url=aHR0cHM6Ly93d3cuYm9vdGJhcm4uY29tL...` 直接 b64decode 就是 `https://www.bootbarn.com/on/demandware.store/Sites-...`（补 '=' 填充即可，74 字节全明文）。dfp boundary.json 里的同款也是纯 b64。这层根本没有加密。

### 2. boundary 抓包里 ["btoa", <400字符>] 的"乱码" —— XOR 0x32 的待编码批次
dfp 在 stringify 边界抓到的 btoa 输入（形如 `iIFzEt^pdBCkf{…`）不是乱码：XOR 0x32 后就是 `[{"t":"HwFlBVpqYTI=","d":{"bRdXEyt6XiQ=":"https://…` —— 即 sensor 批次在 base64 之前的形态。链路全通：typed JSON → XOR 0x32 → btoa → 走 px-v9-shuffle-key.md 的传输层。

### 3. boundary 里另一组 ["btoa", <328字符高位字节>] —— XOR 0xd3 的 app-meta JSON
形如 `¨ñ¥ñéñ±¶ç…` 的条目 XOR **0xd3** 解出完整合法 JSON（尾段 `…:10000000,"p":"hc_embedded"}`），是 `{"v":<uuid>,"a":"PXJeSgWPZK","l":<url>,…}` 应用元信息对象。前一个 json 条目是它的截断版（边界抓取长度截断），不是两种格式。**0xd3 这个 key 从哪派生：未解**（试过 unobpx 的 Gf 公式套 uuid/tag，得 74/65/9/100，都不是 0xd3）。

### 4. collector 响应 ob 字段 —— b64 + 单字节 XOR，key 由 tag 派生（公式验证通过）
用 unobpx 的 Gf 公式：`e=(31e+c)%2147483647; key=((e%900)+100)%128`，套本抓包 tag `T3E1cgkaJgBLdw==` 得 key=0x09，解出标准命令串 `ooIIoI|_px3|330|<hex>:<b64>:1000:<b64>…`（_px3 cookie 下发命令）。命令分隔 `~~~~`，字段分隔 `|`。v9 沿用经典格式，未变。

## 结构化但未定性

### 5. 分片清单数组（boundary 条目 13-18）
6 个数组 `[0,5461,…] [5462,10923,…] … [27310,32768,…]`，字段 `[起始, 结束, 4095, "000", 3, 8, <64-hex>, 1532.69…]`：一个 **32768 字节对象分 6 片上传**，每片带 64-hex（疑似 per-chunk sha256）和一个毫秒浮点（耗时）。4095 可能是片大小-1 或 flags。被分片的本体是什么：未知（候选：大指纹 blob / 脚本自校验哈希清单）。生成器要复现：需真抓包看这些数组进哪个 POST 的哪个字段。

## 未解（精确卡点）

### 6. dvp.px-cloud.net/v 的 blob（450 字节请求、≥1000 字节响应）
- 不是单字节 XOR：0-255 全扫，无一给出可打印前缀。
- 不是再一层 b64 文本：b64decode 后熵高、无结构。
- 无 form 参数，裸 body。
- 公开资料：dfp 只定性 "device verification protocol (encrypted blob)"；unobpx 明确它的 AES-256-GCM 工作是针对 snr.js（iovation，不是 PX）；pxre 无 dvp 记录。
- **卡点：疑似真加密（ keyed，可能 AES-GCM 族），静态分析拿不到 key。下一步只能运行期插桩（dfp mitm.mjs 路子，在 bundle 的 encrypt/subtle 调用点下钩）或大量抓包做已知明文分析。**

### 7. boundary 条目 29 的 32-hex 值
`{"FmgsbFMGJl4=":"729f8d4f7f8d25bac3eeb8224346a4f9","DhA0VEh4PGQ=":"981f7d41abcd4453540e85554ef78612",…}`——128-bit hex 值挂在哈希字段名下。候选：设备字段的 MD5/HMAC/截断 SHA。无公开记录，缺已知明文对，**卡点同上：需要运行期 trace 或可控输入抓包做差分**。

## 对生成器的意义
写采集 POST 的 payload 本体（层 1-4）已 fully solved，可合成；分片清单（5）可照结构造但内容语义待抓包；dvp（6）和 32-hex 值（7）是仅有的两个"必须真抓包/插桩"项——和 px-v9-endpoints.md 的补齐清单是同一份。
