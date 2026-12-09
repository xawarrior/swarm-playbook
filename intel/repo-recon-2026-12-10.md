# 用户点名 5 库摸底（2026-12-10 00:10，GitHub API 实测）

## 1. rebrowser-playwright —— 可收编
- 现址 rebrowser/rebrowser-playwright（原 rebrowser-patches 组织已改名 rebrowser；旧名 404）。npm 包 ★66 / python 版 ★107，核心在 rebrowser/rebrowser-patches（★1491，MIT，2026-11-02 仍在更新）。
- 干什么：patch 掉 puppeteer/playwright 的自动化泄漏（Runtime.enable、CDP 指纹等），源码级补丁，不是配置层。
- 用法：npm 装 rebrowser-playwright 当 playwright 直接替换。自带检测页 bot-detector.rebrowser.net 可自验。

## 2. j4k0xb/webcrack —— 可收编
- ★3102，MIT，2026-12-08 仍在更新。
- 干什么：反混淆 obfuscator.io、unminify、解 bundle。对拆 sensor/ips.js 这类混淆产物是直接生产力。本地 CLI 跑，免费无卡。

## 3. abrahamjuliot/creepjs —— 可收编（注意新鲜度）
- ★2567，MIT，最后推 2026-06-11（半年未动）。
- 干什么：浏览器指纹画像基准站，验反检测配置的漏点。在线版 abrahamjuliot.github.io/creepjs 直接用，也可自部署。
- 定位：验收工具，不是绕过工具；搭配 rebrowser/camoufox 调指纹后用它打分。

## 4. kasada-full-reverse 更新 fork / 同类 KPSDK lifter —— 有更强替代，可收编
- reverseSHA256/kasada-full-reverse（★57，BSD-3，12-05）的全部新 fork 都是 ★0 镜像，无实质更新。
- 同类更强：proofofbots/web-re-toolkit（★134，MIT，2026-12-08 活跃）——Akamai V2/V3 sensor + pixel + PoW + _abck、Kasada interrogation + /tl 全部 headless 解（小 V8 沙箱，不起浏览器）。作者就是 akamai-internals 文档那一家，与我们既有情报同源互证。另有姊妹项目 cloudflare-challenge-solver。
- 建议：优先收编 web-re-toolkit 作为 KPSDK/Akamai 主线，kasada-full-reverse 留作 Go 实现参照。

## 5. zfcsoftware/puppeteer-real-browser + Camoufox —— 一死一活
- puppeteer-real-browser：已改名 ZFC-Digital/puppeteer-real-browser（★1646，MIT），README 顶部明写 "This repo will no longer receive updates"，最后推 2025-09-03 → 判死，不收编。
- daijro/camoufox（★14317，MPL-2.0，2026-12-04 活跃）：反检测 Firefox（C++ 层改指纹，不起 Chromium），python 接口，定位与 rebrowser 互补（Firefox 内核 vs Chromium 补丁）→ 可收编。

## 附：搜索过程顺带发现
- botswin/BotBrowser ★2686 MIT 2026-12-07 活跃（指纹防御浏览器）
- techinz/browsers-benchmark ★467 MIT 2026-12-06（各自动化方案绕过率基准，选型参考）
- kedrzu/flaneur ★4 MIT 2026-12-07（stealth Chrome for AI agents，新而小，观察）
