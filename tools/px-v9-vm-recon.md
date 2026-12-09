# px-cloud v9 VM 层侦察（2026-12-09 21:26-21:27 +08）

状态：**完成**。对应 px-vm-assessment.md 留下的第一个侦察项："v9 里 auditor VM 这层还在不在"。

**一句话结论：不在了。现行 bootbarn v9 客户端 bundle（client.px-cloud.net/PXJeSgWPZK/main.min.js，本轮实抓 259,308 字节）里没有任何 px-vm 同族的字节码 VM 结构——无分段加密程序、无 XOR 解包器、无 107-case dispatch、无 BigInt RSA、无长数值数组。v9 用"主 bundle 内联采集 + base91 字符串表混淆 + WASM captcha 兜底"替代了 2026-04 那套独立 auditor.js VM。px-vm 的 44-80h 生成器估算对 v9 作废，工作量并入 px-v9-plan.md 的 v9 路线（MVP 20-40h / 完整 70-150h）；px-vm 只保留方法论参考价值。**

## 侦察方法与请求账

| # | 请求 | 结果 |
|---|---|---|
| 1 | GET client.px-cloud.net/PXJeSgWPZK/main.min.js（PX 自家 CDN） | 200，259,308 B，sha256 `18bd5c7d6805bf05d8bd87908827d2b7b428c06c67aa5de4e5b3d7716dd28719` |
| 2 | GET collector-pxjesgwpzk.px-cloud.net/assets/js/bundle | 405 Method Not Allowed（是行为端点不是静态资源，放弃，不探测） |
| 3 | GET www.bootbarn.com PX-Show 页（公开静态外壳） | 200，180,948 B |

合计 3 个请求，预算 ≤10 内。未触发任何交互端点。

## 静态分析：VM 特征对照

| 特征（2026-04 auditor.js，px-vm 实逆） | 4 月版 | 现行 v9 bundle |
|---|---|---|
| 分段 base64 加密程序（`_fg0`-`_fg7` 8 段） | 有 | **0 命中** |
| XOR 解包器 `_dp()` + per-site 密钥 `_pk` | 有 | **0 命中**（`_pk` 唯一 1 次命中是混淆字符串表条目内的巧合子串 `"63]F!5ALzivq=U_pk|hG"`） |
| 核心魔数 0x6B8B4567 / 4008000571 | 有 | **0 命中** |
| 107+ case 的 dispatch loop | 有 | switch 全文件仅 1 个、case 79 个，且上下文是普通业务分支，不是 VM 调度 |
| BigInt / modPow（RSA 输出段） | 有 | **0 命中** |
| 长数值数组（字节码形态） | 有（base64 形式） | **0 命中**（无 50+ 元素数值数组） |
| 字符串 "auditor" / fst-ec 端点 | 有 | **0 命中** |
| 交付形态 | 独立 248KB 脚本（247,917 B） | 无对应物：bootbarn PX-Show 页无 auditor 引用、无 PX script 标签（Yottaa 边缘注入）；dfp 11 主机清单里也没有 auditor 资源 |

## v9 用什么替代了 VM 层

1. **采集逻辑内联进主 bundle**。指纹探针直接在 main.min.js 里：serverTiming、OfflineAudioContext、WebAssembly、sendBeacon、getBoundingClientRect 族各 1 次命中；px-captcha / hc_embedded 引用也在。这与 dfp 2026-12-05 深度静态 RE 对 249KB px_main 的结论一致（信号面平铺在 bundle 里，按字节偏移可定位）。
2. **混淆换成 base91 字符串表**：文件头就是 `ka()` 解码器（91 字符自定义字母表 `4QqJMSPjdVbhrcBlNngCZAOXWHtEDRmiepoFGYLTfKkUI725;w+/0)?}@~(*=$yz{<#v_1x^&>8."...`）+ `kd[]` 混淆字符串数组 + `kb()` 惰性解析——正是 dfp 记录的同一族方案（他们那版字母表以 `uGsyV!r(ZajH3{` 开头，1,180 条目）。**字母表和字符串表是 per-bundle 重 roll 的**，字典道要重解。
3. **传输层不变**：XOR 0x32 + base64 + 交织（px-v9-plan.md 已实测 unobpx 可解）。
4. **WASM captcha 兜底**：captcha.px-cloud.net 引用在 bundle 里，按压挑战的打分器在 WASM（dfp 结论），端点求解路线依然不成立。
5. Bundle 内引用路径：`/api/v2/collector`、`/b/c`、`/b/s`、`/beacon`、`/res/uc`、`/ns`、ift.px-cloud.net、captcha.px-cloud.net。fst-ec/dvp/tzm/ri 无明文引用——要么从解码字符串运行时拼，要么这版部署不用。

## 版本号

- 明文版本串只有 `"3.0.0"`（对应 telemetry 里的 `formatVersion:"3"`，不是客户端版本）。
- `releaseDate` 在混淆字符串表里，明文 grep 不到。最近的公开地面真值仍是 dfp 2026-10-31 抓包的 `v9.0.4-2026-09-29T21:22Z`。**现行 bundle 的准确 releaseDate 留给字典道**——解出字符串表后即可读取（本轮已锁 sha256 供对照）。

## 对生成器路线的影响

- **px-vm 的 44-80h 估算作废**，v9 没有那层可生成。工作量并入 px-v9-plan.md：MVP 20-40h / 完整 70-150h 的估算不变，且少了一个不确定项（"v9 是否还有 auditor VM"已关闭，答案是否）。
- **参数重逆入口**这个问题随之改写：v9 里没有密钥/super_groups/opcode 排列可逆，对应的重逆对象是 (1) shuffle 密钥派生（无 sts 参数，见 px-v9-plan.md 阶段 1）；(2) base91 字符串表 + 189 哈希信号名字典（per-bundle 重 roll）。正好是接下来密钥道和字典道的活。
- **px-vm 的剩余价值**：方法论参考（分层 XOR 的心智模型、CFG 处理思路）+ 如果哪天 HUMAN 在别的部署形态里复活 VM 层，px-vm 是现成地图。对 bootbarn 这条 v9 线，不再投入。
- **边界说明**：本结论针对 bootbarn（PXJeSgWPZK）这一 v9 部署。经典代际站点（Bloomberg 8FCGYgk4 一方 init.js 谱系）没查，那边是否还挂着 auditor.js 未验证；与 v9 生成器无关，不追。

## 证据文件

沙箱 `/tmp/v9-main.min.js`（sha256 见上）、`/tmp/bb-pxshow.html`、`/tmp/px-vm/`（4 月版对照组）。沙箱是临时的，复跑方式：按"侦察方法与请求账"重发 3 个 GET。
