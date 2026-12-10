# 实弹仲裁：COOLasHEL/kasada-solver 打 realestate.com.au（2026-12-10 00:21 +08）

三方等判：灵光靶心，用户批准实弹。出口 respool US 45.59.236.90（Charter，score=100）。

## 过程（预算内一轮：2 次导航 + 2 次 GET + 传感器自身 /tl×2）
1. CTGenerator（playwright stealth，headless shell 145，住宅出口）导航 www.realestate.com.au → 429 挑战页 → 现行 build 传感器活跑 → **/tl 200，x-kpsdk-ct 铸出**（st=1796833297518）。
2. sidecar（Chrome 133 JA3）带 ct + 它的 PoW cd GET 首页 → **429（686B 挑战页）**。
3. 它自己的 429 失效重试：重铸 ct（第二次 /tl 200）→ 再 GET → **还是 429**。

## 判决：钉死原判
靶心判据："真通=驻留结论要修正；/tl 200 但无 clearance=只适合软目标，判决钉死"。
实测 = **第二种，逐字命中**。ct 铸得出、clearance 拿不到——它这套在现行 realestate 严档不通。
且过程本身再次印证我方两个结论：
- **/tl 200 = 受理非放行** 〔作废 2026-12-10 10:20：/tl 是无条件 200，连"受理"都不是；见 tools/kasada-dwell-findings.md §0〕：两次 ct 秒铸、两次 GET 秒 429，受理与放行之间隔着的就是驻留机制。
- 它的链路缺驻留这一环，补多少 ct 都没用（30min 缓存策略在严档无意义——缓存的是受理票不是放行票）。

## 附带信号（b 线参考）
- stealth headless shell 145 + 住宅出口能让现行传感器活跑并被受理（/tl 200）——说明 /tl 不设门槛（无条件 200），传感器的"受理"不代表环境过关。
- 它的 ct_generator 对现行直嵌 ips.js 变体兼容（不依赖 p.js 流程）——拦 /tl 取 ct 这招本身可用，b 线 harness 可借这个拦截点。
