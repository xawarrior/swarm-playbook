# 值得看的开源 repo（8 个）

星数和版本是 2026-12-09 搜索结果里看到的。没有一个试跑过；许可证和活跃度以仓库当前页面为准。

### R11. LangGraph

*46,004 星 · MIT · 1.3.0（12-08）*

- **指挥模型**：图：节点加边，共享状态；确定性代码和模型决策可混用。
- **可以抄**：持久执行和检查点：长任务断了能接着跑。对应「断流不丢活」的要求。
- **何时用**：要自建编排器时。多数场景不必引入，只借思路。
- **原链接**：[GitHub](https://github.com/langchain-ai/langgraph)

### R12. OpenAI Agents SDK

*31,081 星 · MIT · 0.26.2（12-01）*

- **指挥模型**：轻量：agent 加 handoff（交接）加 guardrail（护栏）加 tracing。Swarm 的正式后继。
- **可以抄**：护栏：输入输出各自带检查。交接写成显式的工具调用。
- **坑**：状态默认不持久，要持久得自己建。
- **原链接**：[GitHub](https://github.com/openai/openai-agents-python) · [对比文章](https://the-agent-report.com/2026/07/ai-agent-frameworks-comparison-2026-langgraph-crewai-autogen/)

### R13. CrewAI

*1.15.51（12-08）· 星数未取到*

- **指挥模型**：角色式 crew，有层级（hierarchical）模式：一个经理 agent 分派。
- **可以抄**：角色加目标加背景的写法，可以借来写简报。
- **核实程度**：星数没在搜索里取到，指挥模型来自第三方对比文章。
- **原链接**：[GitHub 发布页](https://github.com/crewAIInc/crewAI/releases/tag/1.15.51)

### R14. Microsoft Agent Framework

*14,655 星 · MIT · python-1.27.0（12-08）*

- **指挥模型**：Python 和 .NET 的多 agent 工作流框架；微软的 Magentic 编排模式在其生态里。
- **可以抄**：双账本思路（见 R3）。
- **核实程度**：没通读文档，Magentic 是否内置没核实。
- **原链接**：[GitHub](https://github.com/microsoft/agent-framework)

### R15. AutoGen

*61,977 星 · 已归档*

- **状态**：GitHub 页面标为 ARCHIVED，微软说不再维护，也不建议用于生产。
- **结论**：不推荐。星数很高但已停更，印证「星数不等于靠谱」。
- **原链接**：[GitHub](https://github.com/microsoft/autogen/)

### R16. ruflo（原 claude-flow）

*83,162 星 · v3.85.1（12-08）*

- **指挥模型**：自称 swarm 编排平台，带自适应记忆、联邦，接 Claude Code 和 Codex。
- **可以抄**：值得翻它的任务分派和记忆设计，但先别装。
- **坑**：有 issue 反映 swarm 状态在两次 MCP 调用之间没持久化（#1034）。星数大，质量未验证。
- **核实程度**：许可证没核实，没试跑。
- **原链接**：[GitHub](https://github.com/ruvnet/ruflo) · [Issue #1034](https://github.com/ruvnet/claude-flow/issues/1034)

### R17. OpenAI Swarm

*22,201 星 · MIT · 教学用*

- **状态**：README 标明实验和教学用途。最近一次提交是 2026-04-15 的钩子版本固定。
- **结论**：只当教材读：不到千行，handoff 的最小实现。
- **原链接**：[GitHub](https://github.com/openai/swarm)

### R18. 黑板式和 worktree 式小项目

*新冒出来的，都很小*

- **黑板式**：Network-AI：共享黑板加并发控制，接 12 个框架。星数没取到。
- **worktree 式**：taskplane（100 星，TypeScript）、CoCoPilot、Swarm Mode for Copilot：每个 agent 一个 git worktree 并行写代码。
- **结论**：只记名字，没验活跃度，没试跑。要用再单独摸底。
- **原链接**：[Network-AI](https://github.com/Jovancoding/Network-AI/discussions/2) · [taskplane](https://github.com/HenryLach/taskplane/) · [CoCoPilot](https://github.com/patrick-knight/cocopilot)

