# creepjs（已收编 2026-12-10）
浏览器指纹画像基准，验收反检测配置漏点。上游 abrahamjuliot/creepjs ★2567 MIT（注意：2026-06 后未更新）。

## 安装/运行
git clone https://github.com/abrahamjuliot/creepjs
python3 -m http.server 8901 --directory creepjs/docs
浏览器开 http://127.0.0.1:8901/ （在线版 abrahamjuliot.github.io/creepjs 亦可）

## 验证记录（hello-world PASS）
本地 serve docs/，首页 title "CreepJS"，creep.js（550KB）200 加载正常。
定位：验收工具，不绕过；调完 rebrowser/camoufox 指纹后用它打分。
