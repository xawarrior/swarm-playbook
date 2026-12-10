# 雷达日报轮 2026-12-10（四条线定向 + 免费住宅代理主题）

## 入页新条目（雷达页 gen 37，35 已核 / 21 待核）
1. B00H0O/kasada-vm —— ★39，2026-06 建，2026-08-14 最后推，许可证 GitHub 识别 NOASSERTION。
   Node 沙箱跑 p.js 指纹 VM，从 /tl 领服务端认可的 x-kpsdk-ct（作者称 200），x-kpsdk-h 走 /mfc；
   附 dump/破解字符串表/反汇编任意 p.js 版本的工具，目录含 Emrovsky 反编译 VM + Rust lifter。
   cd（每请求 PoW）作者标 WIP：bytecode 已解、字符串表已破、PoW 机制已摸（sha256、约 2 轮、阈值 5），
   卡在父侧 VM 的 seed 混了不出网的值。ct 与 IP/UA/TLS 绑定，需同会话复用。
   → 这正是用户 12-10 问的「KPSDK VM lifter」，本轮最高价值。
2. B00H0O/kasada-solver —— ★9，MIT，2026-10-09。作者称一次铸 x-kpsdk 全套头（ct/cd/h/v）+ cookie。
3. Averyy/wafer —— ★42，Apache-2.0，2026-12-10 仍在推。Python 反检测 HTTP 客户端（wreq = Rust + BoringSSL）：
   TLS/HTTP2 指纹、WAF 挑战识别与求解、cookie 缓存、代理、限流；作者称已在 Cloudflare / Akamai / DataDome /
   PerimeterX-HUMAN / Imperva / Kasada / F5 Shape / AWS WAF / Radware / 阿里 Baxia / GeeTest v4 / reCAPTCHA v2
   上实测，逐站结果带日期在 docs/site-list.md。pip install wafer-py。多厂商一栈，对我们四条线通用。
4. COOLasHEL/kasada-solver —— ★41，2026-03 建，无 LICENSE。Playwright stealth 拦 /tl 取 ct（30min 缓存）
   + 纯 JS tp-v2 PoW 算 cd（<5ms）+ reqflow-sidecar 发 Chrome133 JA3、明确禁 HTTP/3。
5. Meterel DataDome 滑块 Tampermonkey gist —— MIT，2026-05，只匹配 geo.captcha-delivery.com/captcha/*；
   作者称 DD 滑块不校验 trusted events，合成事件即过，但 IP/指纹差照样判 bot。
6. 免费住宅出口候选：kandotrun/kaiwa（★3 MIT 2026-06，P2P 可编程住宅代理）、TurboNodes/Turbo（★19 Apache-2.0
   2026-08，分布式住宅代理）、iogrid/iogrid（★3，带宽+算力网格）。都很小，无第三方评测，线索级。

## 判无价值（不进页）
- 0x6a69616e/kpsdk-solver ★76 但 2024-04 后停更；icemellow-me/captcha-solver-suite ★1；
  nixbro/Kasada-Solver ★21 只是概述文档；capzy-ai/Datadome-Solver 是 $0.001/solve 付费营销壳；
  glizzykingdreko/datadome-chrome-extension-solver 仓库已 404。
- Akamai：除已归档的 proofofbots/web-re-toolkit、9xz/reverseakamai、glizzykingdreko akamai-v3-sensor-data-helper
  外无新货，_abck 一批科普文（medium/sparkproxy/hproxy）无技术增量。
- PX：仍只有已归档的 KeyCode17/px-solver（v1.8.0）与 pxsolver-native crate，无新货。

## 主题（免费住宅代理）
生态里免费+真住宅+规模化仍只有 URnetwork 一家；新出现的是几个极小的开源 P2P 网络（上列第 6 条）。
URnetwork 相关工具（kawaka9099-hash/free-us-residential-proxy 锁单提供方抽节点、lj1013240912/ur-draw）
已于 12-10 01:46 报过，不重复。

## 到期提醒（≤3 天）
- Openference 免费档（雷达页已核条目）：DeepSeek V4.1 Flash 到 2027-01-31，但另 2 款 2026-12-11 23:59 UTC 到期。
