# 指挥方法和做法（10 条）

搜索日期 2026-12-09。每条带原链接。「数据」里的数字是来源自己报的，未复现。

[English summary](../README.md#english)

### R1. 主从式：lead 拆活，子 agent 并行

*Anthropic 多 agent 研究系统*

- **是什么**：lead 先把计划写进外部记忆，再并行派子 agent。每个子任务要有目标、输出格式、工具与来源指引、边界。
- **数据**：Opus 4 带 Sonnet 4 子 agent，在他们的内部研究评测里比单 Opus 4 高 90.2%（内部评测，不是公开基准）。多 agent 约耗 15 倍于聊天的 token。
- **可以抄**：按难度定投入：简单查事实 1 个 agent、3 到 10 次调用；对比类 2 到 4 个子 agent；复杂研究 10 个以上。一次先起 3 到 5 个并行。
- **坑**：指令太短，子 agent 会重复搜同一件事。不适合共享上下文、依赖多的活，多数编码也不适合。
- **原链接**：[Anthropic 原文](https://www.anthropic.com/research/multi-agent-research-system)

### R2. 写入保持单线程，多 agent 只出智能

*Cognition，2026-04-22*

- **是什么**：并行写手式 swarm 仍少有落地。有效的是：多个 agent 贡献判断，写操作只有一条线。
- **数据**：干净上下文的 review agent 能查出写代码那个看不到的错。Devin Review 平均每个 PR 抓到 2 个 bug，约 58% 严重。
- **可以抄**：子线只交证据和结论，对外发话、改页面、改记忆都由主 agent 做。审核线不给它看写作线的上下文。
- **坑**：他们 2025 年的提醒仍成立：并行 agent 的动作带隐含决定，会互相冲突。大型 demo 都有简单可验证的成功标准。
- **原链接**：[Cognition 2026 原文](https://cognition.com/blog/multi-agents-working) · [Cognition 2025 原文](https://cognition.com/blog/dont-build-multi-agents)

### R3. 双账本：任务账本和进度账本

*Magentic-One（微软研究院）*

- **是什么**：调度者维护两份账本。任务账本记事实、猜测、计划；进度账本每步回答固定问题，并带卡住计数。
- **可以抄**：卡住就退一步改计划，不盲目重试。任务清单就是任务账本，可以把「事实 / 猜测 / 计划」三栏写进去。
- **坑**：以上来自二手解读文章，没读原论文。
- **原链接**：[解读：Abjad](https://abjad.si/reviews/fourney-magentic-one-2024/) · [解读：Euler Fold](https://www.eulerfold.com/research-decoded/magentic-one-multi-agent-orchestration)

### R4. 两档编排：先用写死的路径，必要时才让模型选路

*AWS 多 agent 模式分类*

- **是什么**：第一档由你定路径（顺序、条件、路由、并行）。第二档由模型运行时选路，更灵活，但 token、延迟、调试成本更高。默认从第一档开始。
- **数据**：10 步每步 95% 可靠，端到端只剩 59.9%；20 步只剩 35.8%（文章自称是假设模型，无重试的纯串行）。
- **可以抄**：失败重试要有上限，到上限升级给人，不做无界循环。依赖的交接越多，风险越乘。
- **原链接**：[AWS 原文（2026-11-16）](https://aws.amazon.com/blogs/machine-learning/taxonomy-of-multi-agent-design-patterns-anti-patterns-and-lessons-from-manufacturing/)

### R5. 拆在能核验的地方，每个 agent 配一个 critic

*AWS Builder：生产多 agent 六条经验*

- **是什么**：每个 agent 配一个独立检查，按书面规则返回通过或不通过。有的 critic 是纯代码，有的是 LLM 加代码。
- **可以抄**：每条线交付前，用一份写好的验收清单判定；能用脚本判的就用脚本（比如删钥匙后是否回 403）。
- **核实程度**：只读了搜索摘要，没通读全文。
- **原链接**：[AWS Builder 原文](https://builder.aws.com/content/2ycswQ15MrwLJyiRE8Qb32i5PCS/6-lessons-from-building-production-multi-agent-system-on-aws)

### R6. 失败分类：多 agent 为什么失败

*MAST 失败分类（UC Berkeley 等）*

- **是什么**：给多 agent 失败做了分类。搜索结果里点名的有：不知道何时终止、不主动澄清而去假设、任务跑偏、过早终止。
- **可以抄**：简报里写明终止条件和「拿不准就问」的规则，交付时核对是否偏题。
- **核实程度**：只读了摘要和案例文章，没通读论文。
- **原链接**：[论文（arXiv）](https://arxiv.org/html/2503.13657) · [IBM x Berkeley 案例](https://huggingface.co/blog/ibm-research/itbenchandmast)

### R7. 预算、截止时间、重试：用代码强制，不靠提示

*可靠性与预算文章*

- **是什么**：预算控制器在开工前预留资源，结束后记实际用量，超过硬上限就不再放行新活。「让模型节约」不是强制。
- **可以抄**：传绝对截止时间，不传相对超时。重试只放在最底层调用，子线失败后父线不要再套一层重试，降级或升级。token 花了却产出不可用（内容被拒、编造工具调用）时，改提示或换模型，不要原样重试。
- **核实程度**：都是个人或小团队博客，当经验参考，不当标准。
- **原链接**：[预算控制器](https://stanleycyang.com/writing/agent-workflow-budget-controller) · [跨 agent 预算与级联失败](https://gaos6e.github.io/AI-Agent-Engineer/en/multi-agent-and-protocols/04-cross-agent-budgets-cascading-failures-and-hitl) · [错误恢复与熔断](https://openllm.wavise.com/blog/multi-agent-error-recovery)

### R8. 子 agent、agent team、worktree 三种并行怎么选

*Claude Code 实践*

- **是什么**：子 agent：自成上下文，只回结果。agent team：队员之间要互相沟通，成本最高，仍属实验。各自独立分支就用各自 worktree。
- **可以抄**：多条假设同时查，能避免先入为主（Addy Osmani）。一次性任务 agent 相当于子 agent，只交结果最省。
- **原链接**：[Agentastic 对比](https://www.agentastic.dev/blog/claude-code-subagents-vs-agent-teams) · [Addy Osmani](https://addyosmani.com/blog/claude-code-agent-teams/)

### R9. Kimi K2.5 Agent Swarm：训练调度者，子 agent 冻结

*Moonshot*

- **是什么**：被训练的是调度者，子 agent 冻结，它们的输出当作环境观察。
- **数据**：宣称最多 100 个并行子 agent、1500 次工具调用、约 4.5 倍提速（二手文章转述，厂商宣称）。
- **坑**：依赖强的任务收益小；小任务编排开销大于收益。
- **原链接**：[论文（arXiv）](https://arxiv.org/html/2602.02276v2) · [架构解读](https://makerpulse.ai/kimi-k2-5-agent-swarm-architecture/)

### R10. 抓取类 swarm：并行开太多会把机器压垮

*反爬和抓取方向*

- **是什么**：有人开源了一个 skill，10 个子 agent 同时开 100 个无头 Chrome 标签，跑通了，但吃掉 38GB 内存，机器崩了（dev.to 文章）。
- **可以抄**：并行度要按机器内存封顶。和「编译把生产机压垮」是同类教训，印证 method/02。
- **没找到**：没搜到成熟的「反爬专用 swarm」开源案例，只有通用抓取架构文章。这块只能靠自己的实战规矩（见 method/）。
- **原链接**：[dev.to 案例](https://dev.to/hunter_g_50e2ec233acd07b5/when-ai-agents-hijack-chrome-the-rise-of-autonomous-sub-agent-swarms-298b) · [抓取多 agent 架构指南](https://www.searchcans.com/blog/multi-agent-web-scraping-architecture-guide/)

