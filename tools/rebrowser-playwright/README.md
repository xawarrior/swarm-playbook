# rebrowser-playwright（已收编 2026-12-10）
playwright 的 drop-in 替换，源码级 patch 掉 CDP 自动化泄漏（Runtime.enable 等）。
上游：rebrowser/rebrowser-patches（★1491 MIT）。本包 rebrowser/rebrowser-playwright（Apache-2.0）。

## 安装
npm i rebrowser-playwright
npx rebrowser-playwright install chromium   # 必须用本包自己的 CLI 装浏览器，版本号与 playwright 官方不同步（1248 vs 1255）

## 验证记录（hello-world PASS）
启动 chromium headless shell 156.0.8078.4，about:blank 页评估：
navigator.webdriver === false，UA 正常 Chrome。脚本 verify.js。
自验漏点：https://bot-detector.rebrowser.net/
