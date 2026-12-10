# 免费住宅代理·观察与跳过清单（main 2026-12-10 定规后维护）

## 报之前的四条硬规
1. **去重**：报前先翻自己前几天的日报，同一服务只在新出现或门槛变化时报。
2. **来源**：除官网自述，至少一个独立来源（第三方实测 / 论坛多个独立帖 / 有人贴出真实出口 IP 验证）。只有官网自述的不报。
3. **门槛**：不要卡、不要 KYC、不要手机（要短信且拒虚拟号的一律算卡点）。要共享自己带宽、要 Telegram 加频道的跳过。
4. **不自己注册**，注册由用户/main 决定。

## 直接跳过（类别）
- 仅 Telegram / QQ 客服 + 无独立来源 —— 典型低质量或灰色转售，出口质量不可控、随时跑路。**这比"要卡"更该跳过。**
- 要卡在档 / 要 KYC 交证件 / 要手机短信且拒虚拟号 / 要共享自己带宽（Honeygain、PacketStream、ByteLuxir 类）/ 要 Telegram 加频道 / 页面本身是空壳。

## 已判条目
| 服务 | 判定 | 理由 |
|---|---|---|
| URnetwork | 存量，不再报 | 唯一走通的免费住宅（30GiB/天，不绑卡）；漫游 5-15 分钟，不满足 Kasada 驻留 10 分钟+ 窗口 |
| QuanticData | **待用户点头**，不再当新机会报 | 100MB 住宅 5 天、不要卡、不要 KYC，**唯一卡点是要短信验证且拒虚拟号 = 用户手机号**；另一条猎捕线 12-10 已验。只有门槛变化（如去掉短信）才再报 |
| ZooProxy | 跳过 | 仅 Telegram @ZooProxy7 / QQ 客服，无工单无邮箱；官网定价页 403；双十二促销话术；除官网与一份转 V2EX 的 deal 帖外无独立来源 |
| ProxiesFood | 跳过 | 住宅免费试用仅 15 分钟，且必须走 Telegram bot 领取 |
| kawaka9099-hash/free-us-residential-proxy、lj1013240912/ur-draw | 已报（URnetwork 工具） | 锁定单提供方抽节点的 UR 封装脚本 |
| kandotrun/kaiwa、TurboNodes/Turbo、iogrid/iogrid | 已报（线索级） | 极小的开源 P2P 住宅代理网络，无第三方评测 |

## 背景
"免费 + 不绑卡 + 不实名"条件下这类服务已接近枯竭，是市场结构决定的；两条专门猎捕线已于 12-10 关闭，改由日常雷达顺带盯，成本压到最低，命中才报。

---

# 日常扫描优先级（main 2026-12-10 定）
**"下架、改名、限流收紧"的优先级高于"发现新工具"。** 新工具是加法，下架是会让现有东西直接坏掉的减法。
每轮扫描顺序：① 先查已知在用的有没有变（OpenRouter 免费清单、Groq 限额、CF Workers AI / AI Studio 定价、已在雷达页的免费入口）② 再看有没有新的。
发现下架/改名/收紧时，先在自己的 repo 和能读到的项目里 grep 该 id（只看引用，不改文件），按三种结果报：有引用且在跑（附路径行号）/ 有引用但只是文档或页面文案（标非生产）/ 无引用（一句"已查，无引用"）。

## OpenRouter 免费清单基线（2026-12-10 12:30 直查 /api/v1/models，共 11 个 :free）
- google/gemma-4-26b-a4b-it:free
- google/gemma-4-31b-it:free
- liquid/lfm-3-1.7b:free
- meta/muse-ember-1.1:free
- nvidia/nemotron-3-nano-omni-30b-a3b-reasoning:free
- nvidia/nemotron-3-ultra-550b-a55b:free
- nvidia/nemotron-3.5-lightning:free
- nvidia/nemotron-3.5-super-vl:free
- recursive/flint-v1.1:free
- scaledown/toolcall:free
- ~recursive/flint-latest:free

（12-10 12:30 本次变化：particle-ai/particle-1:free 已从清单消失，1M 上下文那款，用户代码若挂着该 id 会 404。）
