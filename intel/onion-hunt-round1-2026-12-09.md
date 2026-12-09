# 洋葱猎场·第一轮结果（2026-12-09 深夜，雷达线）

## 路线验证
- Tor 客户端：沙箱内 Tor Expert Bundle 16.0.4（免 root，/tmp 部署），bootstrap 100%，check.torproject.org 确认 IsTor:true。重装命令已存雷达唤醒提示。
- dark.fail（明网）：指南所列 Ahmia/Exploit.in/Archive.today/Proton 洋葱地址全部与 dark.fail 目录一致，地址可信。dark.fail 监控把 Dread/Exploit.in/Archive.today 标为 Offline（与实测部分吻合，部分偏保守）。

## Ahmia（搜索引擎）：两端都不可脚本化
- 洋葱版：/search/?q=* 一律 302 跳根页（curl，带 UA/cookie/referer 均同）。
- 明网版：云浏览器渲染后仍是壳，常见词也无结果，疑对数据中心出口静默断供。
- 结论：Ahmia 搜索暂弃。洋葱发现渠道改靠 dark.fail 目录 + 已知地址。

## Archive.today / 死站考古
- 洋葱镜像与明网 archive.ph/is 对 Tor 出口和数据中心 IP 均弹 Cloudflare 人机验证；云浏览器 config-a 路由 provider_unreachable，config-h 可通（已记录）。
- wasm.ru 最新快照 2014-11-11（改版公告页）；exelab.ru 2022-04 快照已是色情垃圾站（域名被抢注）。
- Wayback CDX 全量 URL 检索 exelab.ru* / wasm.ru*：kasada/datadome/akamai/antibot/cloudflare/fingerprint 零命中。两站内容早于现代反爬体系，考古线收工。

## Exploit.in：门槛已破解，站点当前宕机
- Verify Humanity = ALTCHA PoW（challengeurl=/get-challenge，SHA-256，maxnumber 50000）。
- 已写求解器 tools/exploit_in_altcha.py（过 tor socks，n=8338 实测 /verify 302 通过并种 captcha_custom cookie，2h 有效）。
- 过门后论坛后端 502 Bad Gateway（nginx 上游挂），与 dark.fail "Offline" 一致 → 待复核，已排 2h 后自动重试。
- 情报价值：ALTCHA 方案本身就是"新型反爬门槛"样本——自托管 PoW，无第三方依赖，求解成本秒级。

## 未决
- XSS.is 当前洋葱地址未核实（指南要求以其官方 TG/公告为准；dark.fail 未收录）→ 待核。
- Dread 按用户实测跳过。

## Exploit.in 后续（12-10 02:23 补记）
00:12 / 02:23 两次自动重试：ALTCHA 门均秒过（n=7817 / n=14315），后端连续 3 次 502 Bad Gateway。判定站点级宕机，暂停自动重试，等用户定（选项：几天后再探 / 找其明网镜像或 TG 公告确认状态 / 放弃此猎场）。求解器 tools/exploit_in_altcha.py 保留可用。
