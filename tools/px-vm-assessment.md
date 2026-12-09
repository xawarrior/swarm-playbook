# px-vm 文献评估（2026-12-09）

状态：**已读全仓 + 全流程本地复跑验证**。repo: github.com/B9ph0met/px-vm（3 个 commit，2026-04-04 初版，2026-04-05 最后更新）。

**一句话结论：px-vm 是 2026-04-02 部署的那版 PerimeterX auditor 字节码 VM 的完整静态分析工具链（提取→解密→opcode 表→CFG 反汇编→伪代码清洗），五个阶段全部可运行、文档与代码一致，方法论和算法骨架可直接抄；但它钉死在一个静态版本上（全部密钥、魔数、字段名、opcode 排列都是 seed=12755 这一版的），且它是"反汇编器"不是"生成器"。距现行 px-cloud v9 约 8 个月 + 至少一个协议代际。给 v9 写生成器时，分析方法论和验证方法直接用，全部参数表必须重逆，生成方向（编码器）要从零写。**

## 验证方法（本评有多少是自己跑过的）

克隆仓库后在沙箱（node v22.23.5）顺序跑了全部五个阶段，无报错：

- `extractor.js`：从 auditor.js 提取 8 段 `_fg*` base64，`_dp()` XOR 解出 program.json（1230 常量、112 函数、seed=12755、nonce=1603730985、v=1、x=1、g=1）。
- `decrypt_constants.js`：1095 个字符串常量全部解出，0 错误。
- `build_opcodes.js`：171 条 opcode（107 基础 + 40 蜜罐 + 24 填充），Fisher-Yates 排列校验 valid=true。
- `cfg.js`：112 个函数全部反汇编，5642 条可达指令，逐函数 .asm + .json 落盘。
- `cleaner.js 79`：fn79（主指纹采集器）1194 条指令出带表达式注释的伪代码。
- `super_groups.json` 确认为 16 组超指令（jq length=16）。

一处与 readme 对不上：readme 说"112 函数 5435 指令保留、fn79 有 1109 条"，实跑是 5642 / 1194。量级一致，疑似 readme 是中间版本数字，不影响结论。

## Q1：覆盖哪个版本？结构是否完整可复用？

**覆盖版本**：2026-04-02 PerimeterX 部署的 auditor.js 字节码 VM（readme "Background" 明确写了部署日期），程序内部版本字段 v=1。这是 PX 经典代际的**二级指纹层**：8 段 base64 加密程序 + per-site XOR 密钥 `_pk` + VM 解释器（107+ case dispatch）+ BigInt RSA 加密指纹输出 + 源码自哈希完整性校验（`_0x8df7`，改一个字节解密就静默失败）。仓库只覆盖这一个静态版本，作者自己声明 "covers only one (static) VM version … no dynamic solvers or production solver implementations"。

**结构完整性（对照任务问的四个数字，全部属实且可复跑）**：

| 结构 | 声明 | 实测 | 可复用性 |
|---|---|---|---|
| 5 层解密 | bytecode：静态 murmur XOR → per-函数 XOR（含完整性哈希子层）→ per-block 滚动 XOR → opcode 排列（Fisher-Yates + 位置偏移 + 块偏移）→ per-指令操作数 XOR；常量另有 2 层（静态 murmur + LCG PRNG 流） | 五层都在 cfg.js/decrypt_constants.js 里实现且跑出正确结果 | **算法骨架直接可用**；所有密钥和魔数（STATIC_KEY=4008000571、INTEGRITY_HASH=3753403323、`_pk`=893686289、env mask=127）是这一版的，新版要重逆 |
| 107 基础 opcode | 覆盖完整 JS 语义（算术/比较/属性/调用/闭包/try-catch/for-in/正则） | opcode_table.json 171 条，排列校验通过 | **语义集可直接用**（生成器要 emit 的就是这套语义）；bytecode 值排列是 per-build 的，不能抄数值 |
| 40 蜜罐 opcode | 算术/比较的等价变体（ADD 写成 `(a^b)+2*(a&b)` 等），seed 确定性生成，19 个父 op 带 1-3 个变体 | 40 条全部解析出父 op 和操作数宽 | 概念和生成算法（0.7 概率 + 40 保底）可用；trapVariants 表是按这一版 dispatch 抄的，新版要重抄 |
| 16 超指令组 | leader opcode 多读一个 sub-byte 二次 dispatch，可跳到完全不同的 op（FOR_IN_NEXT 的 sub=100 实际是 MAKE_CLOSURE） | super_groups.json 确为 16 组 | 机制理解直接可用；**这张表本身是完全 per-build 的，必须重逆** |

另有两样 readme 没吹但值钱的东西：**CFG 反汇编器**（worklist 遍历所有执行路径，非破坏性地应用 5 层解密，正确处理块边界的重叠指令——线性反汇编器在 block 1+ 直接出垃圾）和 **cleaner**（栈模拟器，把字节码洗成带表达式注释的伪代码，fn79 注释覆盖率 ~85%）。

作者的验证声称：对照浏览器执行 trace 600 条指令、14 个函数、栈 delta 0 不匹配，34 个不同 opcode 全过。本轮未复现这步（需要浏览器 trace），但静态管线全通。

## Q2：离现行版本代差多大？

**8 个月 + 至少一个协议代际。**

- 仓库钉的版本：2026-04-02 部署，仓库最后 commit 2026-04-05，之后 8 个月无任何更新。
- 现行版本（本 repo tools/px-solver-notes.md 的今日核实）：bootbarn 跑的是 HUMAN 新一代 **px-cloud v9 客户端**（公开抓包 v9.0.4-2026-09-29，JWally/dfp-redteam-human-px 2026-10-31），telemetry 是类型化 JSON 对象 + collector v2 端点，**没有经典 `[{t,d}]` sensor 语法**。px-vm 分析的 auditor VM 属于经典代际组件。
- 关键未知（本轮未验证）：**v9 客户端里是否还保留 auditor.js 这一二级 VM 层**。如果保留了，代差是"同一组件的 8 个月轮换"（算法骨架大概率还在，参数全换）；如果砍了或换了形态，px-vm 对 v9 生成器的直接价值只剩方法论。这是动手前第一个要确认的侦察项（1-2 小时，抓一份现行 v9 客户端看有没有 `_fg*`/`_dp` 结构）。
- 即使同代，per-build 的 Fisher-Yates 排列 + per-site `_pk` 也意味着**任何数值表都不可跨部署复用**，能复用的从来只有算法。

## Q3：做新版生成器，哪些直接用，哪些重做？

背景：目标是"生成器"（合成合法 VM 程序/指纹输出），px-vm 是反方向工具（分析器）。

**直接可用（抄走不谢）：**
- 分层解密的算法骨架：每层都是 XOR 流，解密函数写出来就等于给出了加密函数（XOR 对称），写编码器时对照着反转即可，省去重新理解的时间。
- 107 opcode 的语义全集 + 操作数宽度表（OP_SIZES/BASE_SIZES）：生成器要 emit 的指令集就是这个；JS→这套指令的 lowering 规则可以从 cleaner 的栈模拟反向推。
- CFG 方法论：重叠指令、块边界滚动 XOR、超指令二次 dispatch 的处理方式，是验证生成产物的标准答案。
- cleaner.js 栈模拟器：**直接就是生成器的验证器**——生成的字节码喂回 px-vm 自己的 CFG+cleaner，能反汇编出等价伪代码即格式正确。
- 蜜罐/填充/超指令的生成算法思路（PRNG 种子→确定性变体选择），新版生成器要复刻这套"每 build 不同"的噪声。

**必须重做（没有捷径）：**
- 全部参数：`_pk`、keyMap（"uo"/"dk" 这类两字符混淆字段名是 per-build 随机的）、STATIC_KEY、INTEGRITY_HASH、trapVariants、super_groups.json、opcode 排列——全部要从现行 auditor.js 重逆。px-vm 的脚本结构照抄、常数全换。
- 环境指纹位掩码（`_0xaf48` 的 8 个探测位）和 seed 派生链：v9 若改了探测集，effective seed 就全变。
- **编码方向本身**：程序 JSON 组装、5 层加密的正向实施、完整性哈希的正向计算（要先把 VM 源码哈希算对）、蜜罐/超指令包装器。px-vm 一行都没有，估计占生成器总工作量的一半以上。
- RSA 指纹输出段：px-vm 只记录了"用 BigInt modPow、e=65537"，modulus 来源和输出格式没展开，要补逆。

## Q4：工作量估算与验证方法

**前置侦察（先做，决定后面是否存在）**：抓现行 v9 客户端确认 auditor VM 层是否还在、形态是否同族。1-2h。

若 v9 仍有同族 auditor VM：

| 阶段 | 内容 | 估算 |
|---|---|---|
| 重逆现行版本 | 对照 px-vm 的已知结构逆新版 auditor.js，提取全部新参数（熟练路径，有旧版当地图） | 8-16h |
| 改造分析工具链 | px-vm 五脚本换参数跑通新版，CFG+cleaner 出新版伪代码 | 4-8h |
| 写生成器 | JS 子集→107 指令的 lowering、5 层加密正向实施、完整性哈希、蜜罐/超指令噪声生成、RSA 输出段 | 24-40h |
| 验证 | 见下 | 8-16h |
| **合计** | | **44-80h** |

若 v9 已换掉 auditor VM 层：本层工作量归零，px-vm 价值限于方法论参考，生成器目标改为 v9 的类型化 JSON telemetry（那是另一条线，不在本评估范围）。

**验证方法（三层，由便宜到贵）：**
1. **往返一致性（离线，分钟级）**：生成器输出的 program → 喂回改造后的 px-vm CFG+cleaner → 反汇编出的伪代码与生成的输入语义等价。这层能抓掉所有格式错误。
2. **VM 内执行对照（作者本人的方法，离线）**：把生成的字节码注入真实 auditor.js 的 dispatch loop（headless 浏览器），逐指令 trace 栈 delta，与生成器的栈模拟对照，0 不匹配为通过。作者的 600 指令 / 34 opcode 基准可以直接复用为回归集。
3. **端到端（在线，请求预算内）**：生成的指纹输出走完 RSA 段发给 collector，看是否 200 且不触发风控升档。这层才证明"像真的"，前两层只证明"格式对"。

## 收编建议

- 收：`extractor/decrypt_constants/build_opcodes/cfg/cleaner` 五件套的**算法骨架和流程**、opcode 语义表、CFG 处理重叠指令的方法、cleaner 当验证器的用法、以及"分层 XOR + per-build 排列 + 蜜罐/超指令"的心智模型。
- 不收：任何数值（密钥、魔数、字段名映射、super_groups、opcode 排列），全部是 seed=12755 这一版的快照。
- 注意：作者自述用 AI 辅助写了文档和工具（readme "Notes"），数字类声称（5435 vs 实测 5642）确有漂移，引用其文档里的具体数字前要本地复跑确认。
- 动手顺序：先花 1-2h 确认 v9 是否还有 auditor VM 层，再决定 44-80h 的生成器路线是否启动。
