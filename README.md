# swarm-playbook

多智能体（swarm）实战手册：怎么指挥一群一次性 agent 干活，少走弯路。
A practical playbook for running a swarm of short-lived agents under one coordinator.

中文为主，末尾有 [English summary](#english)。

## 这是什么

两部分内容：

1. **我们自己的七条实战规矩**（[method/](method/)）：从真实的攻坚类调研 swarm 里总结出来，案例已匿名化。
2. **网上最新的多智能体做法和开源 repo**（[research/](research/)）：10 条做法、8 个 repo，每条带原链接和「可以抄什么」。

两部分合成一条 9 步流程：[process-v2.md](process-v2.md)。

适合的形态：**1 个调度者 + 多个一次性任务 agent + 跨会话的持久记忆**。

## 七条规矩

| 规矩 | 一句话 |
|------|--------|
| [01 先拆墙再派活](method/01-recon-before-attack.md) | 攻坚前先派便宜的侦察线，把墙拆成层，再按层派线 |
| [02 构建不上生产机](method/02-build-off-production.md) | 重编译放免费算力平台，生产机只跑轻量服务 |
| [03 平台禁区提前分流](method/03-triage-platform-limits.md) | 派活前先判断是否碰平台政策，碰到的部分改成机制核验和公开实现调研 |
| [04 互证常态化](method/04-cross-verify.md) | 大结论由两边独立得出再定案 |
| [05 证据标配](method/05-evidence-standard.md) | 交结果必须带截图和「删钥匙对照」 |
| [06 出口先验活，判读按档](method/06-exit-and-verdict.md) | 出口先验活再开打；判读看响应形态，不看感觉；判据先拿真浏览器基线校准 |
| [07 看起来对但会暴露](method/07-plausible-but-exposed.md) | 纯协议还原的坑清单：自校验值碰不得、反混淆产物会分叉、结构对不等于内容过；失败形态按表判「受理」还是「放行」 |

## 外部调研一览

| 编号 | 内容 | 要点 |
|------|------|------|
| R1 | Anthropic 多 agent 研究系统 | 主从式；简报四要素；按难度定并行度 |
| R2 | Cognition 2026 | 写入单线程；干净上下文的审核线 |
| R3 | Magentic-One | 任务账本加进度账本；卡住就改计划 |
| R4 | AWS 模式分类 | 先用写死路径；重试有上限 |
| R5 | AWS Builder 六条经验 | 每个 agent 配一个 critic |
| R6 | MAST 失败分类 | 终止条件、澄清、跑偏 |
| R7 | 预算与重试 | 用代码强制预算；绝对截止时间 |
| R8 | 三种并行怎么选 | 子 agent / agent team / worktree |
| R9 | Kimi K2.5 Agent Swarm | 训练调度者，子 agent 冻结 |
| R10 | 抓取类 swarm | 并行太多会压垮机器 |
| R11 到 R18 | LangGraph、OpenAI Agents SDK、CrewAI、Microsoft Agent Framework、AutoGen（已归档）、ruflo、OpenAI Swarm、小型黑板式和 worktree 式项目 | 见 [research/repos.md](research/repos.md) |

## 工具（tools/）

下属沙箱直接取货的小工具，raw 下载即可用：

| 工具 | 一句话 | 用法 |
|------|--------|------|
| [tools/sandbox-check.sh](tools/sandbox-check.sh) | 沙箱开工体检：内存/磁盘/负载不达标先报告，别硬开工 | `sandbox-check.sh [--json] [--no-clean] [--need-mb N]`，退出码 0=能开工 1=勉强 2=别开工 |
| [tools/handoff.sh](tools/handoff.sh) | 成品自动回收：扫描产物目录、生成清单、打包 tar.gz 落到交接目录，幂等 | `handoff.sh <任务名> [--src 产物目录] [--dest 交接目录]`，取货认 `<任务名>-latest.tar.gz` |
| [tools/HANDOFF-PROTOCOL.md](tools/HANDOFF-PROTOCOL.md) | 交接协议：目录约定和下属完工时的一条命令 | 给下属的派活简报里引用即可 |

## 诚实说明

- 调研日期是 2026-12-09。星数、版本、许可证以各仓库当前页面为准。
- 没有试跑过任何列出的 repo。
- 数据类数字（例如 90.2%、15 倍 token、4.5 倍提速）是来源自己报的，没有复现。
- 部分来源只读了摘要或二手解读，卡片上标了「核实程度」。
- 没找到成熟的「反爬专用 swarm」开源案例。
- process-v2 是草案，还没有在足够多的真实任务上验证。

欢迎 issue 和 PR：补案例、补来源、指出错误。

## English

**swarm-playbook** is a field guide for running a swarm of short-lived agents under a single coordinator, with persistent memory across sessions.

- `method/`: seven rules learned from real multi-agent research runs (recon before attack, never build on the production box, triage platform-policy limits before dispatch, cross-verify big conclusions, require evidence with every result, verify exits and verdict criteria before firing, and treat "looks right" as the most expensive failure mode in protocol-level replay). Cases are anonymised.
- `research/`: 10 write-ups of current multi-agent practice (Anthropic's orchestrator-worker research system, Cognition's single-threaded-writes finding, Magentic-One's task and progress ledgers, AWS pattern taxonomy, failure taxonomies, budget and retry controls, and more) plus 8 open-source repos. Each entry links its source and says what to borrow.
- `process-v2.md`: a nine-step process merging both.

Caveats: research was done on 2026-12-09; no repo was run by us; numbers such as "90.2%" or "15x tokens" are the sources' own claims; process-v2 is a draft.

License: MIT.
