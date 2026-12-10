# DataDome 线样本（2026-12-10）

靶场：`bounty-fastly.datashield.co`（DataDome 自行发布给研究者的 bounty 测试环境）。
授权依据与 robots 冲突裁定：`../../../intel/datadome-target-authorization-2026-12-10.md`
收尾归档与结论口径：`../../../intel/datadome-wrap-2026-12-10.md`

## 文件

| 文件 | 对应 |
|---|---|
| `fire.jsonl` | 四发的原始测量记录，每发在读数产生的那一刻追加一行（未事后补写）。字段：arm / exit_ip / exit_info / doc_status / server / x_datadome / final_url / title / dom_chars / text_chars / text_head / webdriver / ua / has_dd_iframe / dd_scripts / pagehash / cookies / markers / verdict / elapsed_s |
| `shot-A1-hardblock.png` | A1：Chromium 159 / 出口 167.17.49.32（US Dallas）→ 403 硬挡，整页只有一个词 `scraping` |
| `shot-B1-captcha.png` | B1：Chromium 159 / 出口 178.93.43.135（PE Lima）→ 403 captcha 变体，页面显示 "Access is temporarily restricted" 并点名出口 IP |
| `shot-D1-hardblock.png` | D1：Chromium 159 / 出口 109.175.203.50（US RCN，hosting=false proxy=false）→ 403 硬挡，与 A1 同形态 |
| `shot-D2-void-407.png` | D2：Firefox 159 / 出口已换血 → 407 代理认证失败，**作废发**，仅作记录 |

## 通过门槛（事先写死）

渲染后 DOM ≥ 3000 字符 **且** title 非空 **且** 无 DataDome 拦截标记 **且** 正文 > 500 字符 **且** 页面里有 `pagehash_`。四发无一满足。
判据一律看渲染内容，不看状态码；拿到 datadome cookie 不算绕过（这条是厂方自己的验收口径）。
