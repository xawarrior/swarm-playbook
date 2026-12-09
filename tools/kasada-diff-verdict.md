# MITM diff 实验判决 + Go 援军对照（2026-12-09 23:16 +08，VM道）

输入：真浏览器采集（session-4e8ece51.har 25 entries、两枚 ips.js、events.jsonl、出口 51.194.52.150 Windstream 整会话未切）+ reverseSHA256/kasada-full-reverse（57★，纯 Go 全量 KPSDK 重写）。

## 判决：今夜两个嫌疑都不是凶手

**① 盐/cd —— 对 realestate /buy 是伪命题。**
- 真浏览器全流程 **0 枚 x-kpsdk-cd**：两发 /tl 只带 ct/dt/im，两次导航（含 /tl 之后的）只带 cookie，无任何 kpsdk 头。
- kasada-full-reverse 的 BuildCD（vm/headers.go，j-1.2.522 静态逆）实锤机制：**wrapper 404/405 对 GET/HEAD 直接跳过 cd**——cd 只在非 GET 请求（API/POST 流）上铸造。文档里 Twitch gql 那种才是 cd 的战场。
- 所以我们 stage C 的四种 cd 变体全灭与盐无关：那一发是 GET，cd 本来就不需要，带错也只是噪声。

**② 指纹自洽 —— 也不是今夜的分野。**
- 真 Chrome 157（Linux X11 有头）+ 真住宅 IP + 完全自洽的指纹，两发 /tl 全 200（cr=true），页面照样停在 429 挑战页。与灵光 15:44 的观察（原生标签页 ~10 分钟自过）对照：/tl 200 是**受理**，不是放行。

**真凶：挑战裁决的时机/驻留机制。**
- 同会话、同路径、带着会话 cookie 立即重载 = **0 字节裸 429**（判决性拒绝，连挑战页都不再给）。换路径或全新会话 = 673B 挑战页重开。
- 放行发生在"挑战页保持活着"之后（原生 ~10 分钟）：驻留期 ips.js 的 workers/timers 持续活动（采集里见到 blob: worker ×3、cdndex 遥测、'ftp:' 探测），可能伴随重复 /tl 或服务器端会话老化。
- 我方沙箱链与真浏览器在 /tl 之前的每一步逐请求同形（429 页→ips.js→/tl 25KB 00 02 载荷→200），**纯协议链已被真浏览器对照证实忠实**。

## cd 构造完整真相（ kasada-full-reverse 逆向实锤，打 API 型目标时直接用）

- seed = `"tp-v2-input" + ct[:16] + ", " + workTime + ", " + id [+ ", " + YKJ] [+ ", " + ZSR]`；YKJ = state.yzv.ykj（SDK 运行态盐=灵光找到的 loader 常量），QDW/XQN 默认 10/2，threshold = QDW/XQN，score = 2^52/(前13nibble+1)，nonce 从 1 起，链式 hex 串。**灵光公式与官方逐字节一致，我方 PoW 实现已属正确。**
- workTime = now − (rst − st)；duration = performance.now 差值（浮点 ms）；id = 32 hex（Math.random 而非 crypto）。
- **/mfc 是 echo 服务**：请求头送 `x-kpsdk-h: 01` 才回 `01F4…`（送 02 回 02F4…），不送 h 头一律 304——解开了我们"任何时点 /mfc 都 304"的谜。
- verdict 码表（x-kpsdk-r 减号后 base64 首字节）：**7=放行（{"reload":true}）**、0=挑战重发（受理再来一轮）、1=拒绝（指纹/头/IP）。我们采集里 probe/ips 的 r=1-AA → 0x00=挑战重发，一致。/tl 响应的 r 值下次必录。

## kasada-full-reverse 实弹结果

- 本机编译通过（Go 1.25，kasada VM child 44MB + solve-api 19MB），API 全链跑到 solve 步。
- **422：当前 realestate ips.js 不匹配 j-1.2.917/1020 decoder profile**（"fresh handler key: candidates=0"）；ips.js 加 `x-kpsdk-v=j-1.2.917` 参数请旧 build 亦失败（服务端给了另一 build 839KB 但仍非所知 profile）。
- 结论：它的指纹/VM 求解能力对**当前 build** 用不上（与 wre 线同一堵"当次脚本 VM lift"墙），但机制知识（本文件上半）已全部吸收进我方链路。

## 下一步（按序）

1. **驻留实验**（我方 harness 可自理）：沙箱里让传感器活着跑 10+ 分钟（interval 不设 60 次上限、不导航、记录它自发的一切后续请求），每分钟纯 cookie GET /buy 探一次放行。这是复刻"原生 10 分钟自过"的最直接路径。
2. 若驻留期传感器要发新请求（重复 /tl、行为上报），全部转发并记录——那里面就是放行的最后一块。
3. 采集规格 v2（若需要真浏览器再采）：停在挑战页 ≥12 分钟不导航，录全重复 /tl + 最终 200 导航的头 + 每响应 x-kpsdk-r 全文。
4. API 型 Kasada 目标（POST 保护）直接上 BuildCD 真相 + 我方已验证 PoW，cd 已不再是黑盒。
