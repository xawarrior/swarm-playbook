# Kasada /tl 载荷结构与 cd 派生：外部公开参照（打猎清单目标 1）

- 抓取日期: 2026-12-09 (Asia/Kuala_Lumpur)
- 来源: GitHub、看雪、crawlex 博客（公开，无需登录）
- 用途: 对照内部 cd 盐派生与 /tl 载荷工作（tools/kasada-cd-verify.mjs、notes/kasada-429-flow.md）
- 评级口径: 只收实质技术内容；营销引流淘汰

## 1. reverseSHA256/kasada-full-reverse —— 本目标最强公开参照
- ★57 | 创建 2026-10-11 | 最后更新 2026-12-05
- https://github.com/reverseSHA256/kasada-full-reverse
- 内容: 纯 Go 全量重写 Kasada SDK——p.js 引导、ips.js 挑战、字节码 VM、浏览器指纹、加密与 PoW。从一个 /fp 响应约 0.4s 构建 /tl 载荷与四个 x-kpsdk-* 头。network-free 设计（自带 transport，bogdanfinn/tls-client）。
- 版本覆盖: README 标 j-1.2.1020；测试引用 j-1.2.992 / j-1.2.1001——正中现行 j-1.2.10xx 系。历史样本到 j-1.2.522/903/917。
- 判定逻辑: x-kpsdk-r 首字节 7=通过，0=重新挑战。
- 实测结论: 能复现。已 clone 并跑 `go test ./...`：全部包通过（vm 5.6s，cmd/reference 1.3s，vmtool 0.2s）。代码完整、无外部付费依赖。

## 2. JWally/dfp-redteam-kasada —— 现行部署的 cd 校验强度实测
- ★0 | 创建 2026-10-31 | 最后更新 2026-12-05
- https://github.com/JWally/dfp-redteam-kasada
- 内容: 授权红队报告（Twitch/Nike/FootLocker，SDK j-1.2.940）。x-kpsdk-cd 在线上是明文 JSON；关键发现：该部署上 cd 只查存在性不验真伪，ct 绑定才是真闸门；scripts/mint-ct.mjs 不跑 VM 直接铸 ct，实测 POST gql.twitch.tv/integrity 拿 200。
- 价值: 回答了"cd 盐派生在这些站上是否必需"——至少该部署不验。与内部爆破器路线互补。

## 3. 看雪 thread-293027（2026-09-23）—— KPSDK 协议采集帖
- https://bbs.kanxue.com/thread-293027-1.htm
- 样本站 otto.de，SDK j-1.2.779（偏老一系，非 10xx）。协议级采集流程记录，可作背景，不作现行版本依据。

## 4. crawlex 博客（2026-05-20）
- https://blog.crawlex.net/blog/kasada-kpsdk-token-vm/
- KPSDK 128 位 token、VM 与混淆字节码的机制长文，英文，机制描述与 disasm.dev 互补。

## 淘汰
- nslsolver.com 2026-12-07 博文: 概念性营销文（导流其 $1.50/千次 API），明说"不是配方"。淘汰。
- lktop/kpsdk: ★9，2021 年，x-kpsdk-ct/cd 算法分析但版本过老。淘汰。
