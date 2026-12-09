# Kasada / wre 资产盘点（2026-12-09 22:08 +08，资产盘点道）

目标：判断"应用 disasm.dev 文档打 429 二段"哪些零件现成、哪些要新造。结论先行：

**现成**：PoW v2 生成器（已验证）、p.js 字符串解码算法（已文档化）、wre CLI（今天编译验收全过，已上 VPS）、住宅 MITM 桥（可复用）、x-kpsdk 头体系认知。
**要新造**：iframe postMessage 应答器（按 disasm.dev 协议）、iframe 子域环境（"no spare child realm" 卡点）、/mfc 挑战进行中响应头抓取、wre 的 Kasada target manifest、样本集中归档（现在散在灵光环境）。

## 1. repo 里的 Kasada / wre / 429 / 指纹桥资产

| 文件 | 内容 | 新旧 |
|---|---|---|
| `tools/kasada-pjs-notes.md` | **核心资产**。p.js（realestate.com.au 挑战脚本）静态分析：字符串层完整还原（解码算法 fn(v12,字符表,43) 已记录）；PoW v2 格式+参数已验证（与参考实现对拍一致，1.2M hash/s）；校验参数来源定位（/mfc 响应头 x-kpsdk-ct/r/c/h/fc）；两个 64-hex loader salt 实锤。晚间实测：凭证生成链全通（ct+cd 秒级收敛），但带凭证打目标仍 429 → 981 字节二段挑战页；住宅出口同 429（排除 IP 因素）。卡点：iframe 消息循环跑不完（"no spare child realm for an iframe"）。 | 今天 20:42（c31f873+6449287），最新 |
| `tools/akamai-sensor-notes.md` | wre 线的编译/运行实证：`.tmp/wre-build` 路径、RUSTY_V8_ARCHIVE 等环境变量、`cargo test -p wre-client-akamai` 用法、wre deobf 3 轮收敛 7569 处重写。对象虽 Akamai，wre 用法通用。 | 今天 19:12 |
| `tools/akamai-vm-strings-notes.md` | 方法学：特征校验函数碰不得（w4 自哈希，插桩即污染），先硬编码真值再插桩。打 Kasada loader 时同款纪律适用。 | 今天 20:39 |
| `tools/px-solver-notes.md` | 一处 429 提及：纯限流（同 IP 连续 ~10 请求），PX 语境，与 Kasada 的 429 二段不是一回事，注意区分。 | 今天 21:36 |
| `tools/glassdoor_fetch.py` / `ipcheck.py` / `respool.py` | 429 只是通用状态码检测（Cloudflare/限频语境），非 Kasada 资产。 | 今天 18:40-41 |
| `research/repos.md` | agent 编排框架调研，无 Kasada/wre 条目。 | 今天 |
| `method/02-build-off-production.md` | 大编译放 Colab/Kaggle 的方法卡——wre Colab 线就是这条的实践。 | — |

**repo 里没有的**：任何 .ipynb、任何 Kasada 前端样本（p.js / ips.js / p.deobf.js）、wre 源码。repo 只有笔记和工具脚本。

## 2. wre Colab 笔记本状态

**文件**：Google Drive `wre-build-1209.ipynb`（id `1HRDIv9TyAsElOyjSD9nJjpWiLxvhfH7N`，今天 15:06 修改，1654 B，3 个 cell）。
链接：https://drive.google.com/file/d/1HRDIv9TyAsElOyjSD9nJjpWiLxvhfH7N/view

| 问 | 答 |
|---|---|
| 是什么 | proofofbots/web-re-toolkit（公开 Rust 逆向工具包，24 crates）的 Colab 构建+冒烟+投递脚本。cell0: apt libclang + `cargo build --release`（/tmp/wre 下）；cell1: `wre --version` + `scripts/smoke.sh`；cell2: scp `wre`/`wred` 到 VPS `root@206.217.141.91:/root/` |
| 能不能直接跑 | **不能一键重跑**：笔记本里没有 git clone / rustup 安装 cell（假设 /tmp/wre 已存在，而 Colab VM 是临时的）。冷启动要补：rust 工具链 + clone web-re-toolkit + V8 预编译库下载（首次编译吃网络） |
| 依赖什么 | apt libclang-dev/clang、cargo、网络（V8 静态库）、约 14 分钟编译（今天实测）、目标 VPS 的 ssh 私钥（/tmp/id_wre，会话临时文件） |
| 上次产出 | 今天 15:44 验收报告：wre CLI 逆向功能全过——反混淆（8 pass 代码还原）、VM lift（dispatch 循环+opcode 分型+还原 JS）、payload diff、forge，3/3 验收；二进制已 scp 上 VPS。14:40：TLS 指纹计算器 JA3/JA4 与权威站逐字一致（GREASE 和 HTTP/2 两条路径未验证）。笔记本本身没保存输出（结果在战报里，不在文件里） |
| 相关笔记本 | `Untitled23.ipynb`（今天 14:17，469 B）：只是 tail 构建日志的辅助 cell。`cf-solver-test-1209.ipynb`（今天 11:27，47 KB）：Cloudflare 求解线，同属桥家族但非 Kasada |

## 3. Kasada 前端样本现状

| 素材 | 状态 |
|---|---|
| p.deobf.js（反混淆后 ~165KB） | **不在 repo、不在 Drive、不在本沙箱**。在灵光的工作环境里（笔记"素材定位"节列了全部文件名） |
| pjs_stream.txt（74701 码点字符串流，~119KB） | 同上 |
| vm-discover-p.json / pow-hooks.jsonl / pjs-findings.md | 同上 |
| 样本版本日期 | 2026-12-09 当天从 realestate.com.au 挑战页抓的现行 p.js |

**归档缺口**：样原料全部散在灵光环境，repo 只有笔记。打 429 二段前要先让灵光把这批文件推上 repo（或重新抓一份，p.js 版本按天漂移）。

## 4. 打 429 二段：零件清单

| 零件 | 状态 | 出处 |
|---|---|---|
| PoW v2 生成器（cd 铸造） | ✅ 现成已验证（灵光环境，需取回或照笔记公式重写，公式在笔记第五节） | kasada-pjs-notes.md |
| p.js 字符串解码算法 | ✅ 现成（算法已文档化，可直接重实现） | kasada-pjs-notes.md 第一节 |
| wre CLI（deobf / vm lift / wire forge / grade） | ✅ 现成，二进制在 VPS，Colab 可重建（14 分钟+补 clone 步骤） | 上文 §2 |
| 住宅 MITM 桥 | ✅ 可复用（15:44 战报：链路搭通，token 铸得出） | 战报；桥代码不在 repo，在 VPS/执行线环境 |
| x-kpsdk 头体系（ct/r/c/h/fc 语义） | ✅ 认知现成；/mfc 挑战进行中的 c 头**没抓到**（晚间实测只有 h/fc） | kasada-pjs-notes.md |
| disasm.dev iframe 二段协议文档 | 🔄 兄弟线正在抓取归档 | 攻坚 archiver 线 |
| iframe postMessage 应答器 | ❌ 要新造（按 disasm.dev 协议模拟二段应答） | — |
| iframe 子域执行环境 | ❌ 要新造/补（"no spare child realm" 是 loader 跑不完的硬卡点） | — |
| wre 的 Kasada target manifest（TOML） | ❌ 要新造（wre 模型：target 专属部分全在一个 manifest） | web-re-toolkit 文档 |
| Kasada 样本集中归档 | ❌ 要做（见 §3 缺口） | — |
| 情报线索：PoW 疑似只查存在不验真 | ⚠️ 0★ 来源，未验证；若属实可跳过 cd 铸造 | 15:26 战报 |

## 5. 一句话给合成会（23:30）

打二段不缺"懂"（协议、PoW、头体系都懂），缺三样"跑"：二段协议应答器、iframe 子域环境、挑战进行中的 /mfc c 头抓取；另有两样"整"：灵光素材归档、wre Kasada manifest。wre 老底子（VPS 二进制 + Colab 构建线）是现成的主力工具。
