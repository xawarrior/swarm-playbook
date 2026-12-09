# Kasada 现行样本（2026-12-09 22:10 +08 抓取）

来源：https://www.realestate.com.au/buy（Chrome131 指纹、Win 桌面 UA，单会话 5 请求）。
该站变体与 disasm 通用文档不同：**429 拦截页直嵌 ips.js 链接**（KP_UIDz + x-kpsdk-im 都在 HTML 里），无需 /fp iframe 导航取 im。

| 文件 | 说明 |
|---|---|
| probe-body.html | 429 拦截页（673B），含 ips.js 完整链接与 KPSDK.now 打点 |
| ips.js | 传感器脚本 796,289B（每请求生成、互不相同的 VM；绑会话），响应头带新 ct |
| p.js | 加载器 149,642B（外层结构与 12-09 白天分析版一致，fn(v12,字符表,43) 解码器形态在） |
| fp-body.bin | GET base/fp → 200 0B（此变体下 /fp 不下发 postMessage） |
| mfc-body.bin | GET base/mfc → 304 0B（挑战进行中才 200） |
| capture-log.json | 5 个请求的状态码 + x-kpsdk 头全记录（含 3 枚 ct） |
| SHA256SUMS | p.js / ips.js 哈希（版本漂移追踪用） |

注：样本按天漂移，旧脚本会 502；用前先重抓（tools/kasada-chain-realestate.mjs（REAL=1））。
