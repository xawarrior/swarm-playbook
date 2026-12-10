# H2 判别实验设计：realestate 是"答案被拒"还是"出口被标记"（2026-12-10 11:38）

## 0. 前提事实（已测，不再重复）

| 事实 | 值 | 出处 |
|---|---|---|
| 六发 realestate（四 IP / 三 ISP 段） | `429 + dom 724-729 + title 空 + KFC 无 + /tl 200/0B/cr=true + 零页面级后续` | `kasada-verdict-v3.md` §8.2 |
| 同 IP 打 otto.de | `dom 1,404,133`、`/tl` 之后 **2 次回跳 + 10+ 请求**、`pass=true` | 同上 |
| `/tl` 200 与 `cr:true` 的含义 | 服务器**收到**，不表示**认可** | 本节核心前提 |
| 接受与否的唯一可靠信号 | `/tl` 之后页面是否继续走 | otto 对照 |

## 1. "答案被接受"必然出现的信号（判定表）

在 otto 的成功样本上反推，五条按强度排序，S1/S2 是硬信号：

| 编号 | 信号 | otto（接受） | realestate（六发） |
|---|---|---|---|
| **S1** | `/tl` 之后出现第二次 `framenavigated`（同 URL 或目标路由） | **有，2 次（15.5s / 28.5s）** | **无** |
| **S2** | `/tl` 之后同源文档/静态请求数 | **10+**（dicing.js、polyfills、字体、组件包） | **0**（仅 cdndex 错误信标） |
| S3 | `document.body.innerText` 长度 | **15,323** | **0** |
| S4 | `document` 字符数 | **1,404,133** | **724-729** |
| S5 | 会话级 cookie 是否落地（otto：`JSESSIONID`/`visitorId`；realestate：只有 `Country`/`KP_UIDz`/`KP_UIDz-ssn`/`ew_bkt`/`reauid`） | 有 | **无** |
| S6 | DOM 内是否还引用 `ips.js` | 否 | **是**（四发测了，全 true） |

**用法**：任何一发，S1 与 S2 同时不出现 = 答案未被接受。**不看状态码**（otto 是 400 却全过）。

## 2. 缺的那块数据：otto 的 `/tl` 请求体全文

- 现在只有长度（19,118B），**没有落盘 post_data 全文**。realestate 六发同样只有长度（19,296-19,434B）。
- 长度落在同一区间（19.1-19.4KB），说明**载荷体量不是差异点**，差异只可能在字段内容/取值。
- 需要一次 **capture run**：headed 真 Chrome、直连不走代理（成本 0，不占 Rainproxy 额度），在 otto 搜索页抓 `/tl` 的 `request.post_data` 全文 + 响应头 + `response.body()`。
- 同时抓 realestate 一发的同项（已有 slot 可复用，但需一次实弹，占 20-30MB；也可从 12-09 的 HAR 里取，HAR 里存了 postData 则零成本）。
  **先查 HAR**：`/downloads/session-4e8ece51.har` 里 `/tl` 条目若带 `request.postData.text`，就不需要新实弹。

## 3. 字段级比对维度（拿到两份载荷后逐项对）

1. 顶层字段名集合与数量（差集双向列出）
2. telemetry / 行为数组的元素个数与时间分布
3. `workTime` 量级（毫秒）
4. `answers` 位数与元素个数
5. `h` / `m` / `st` / `ct` 四件是否齐、是否与请求头一致
6. 有无站点独有参数（realestate 的 challenge 参数名与 otto 是否同构）
7. 键盘/鼠标/滚动事件计数（H2 若成立，通常这里差一个量级）

## 4. 判别实验（需父批准才实弹）

| 实验 | 设计 | 若过 | 若不过 |
|---|---|---|---|
| **E1 行为前置** | 同出口（`203.220.144.109`）、同站：先进 `/` 停留 30-60s，滚动 3-5 次、点 2-3 个站内链接，**再**导航到 `/buy` 触发挑战 | H2 方向成立：行为字段不足是主因 | H2 的行为维度被削弱 |
| **E2 出口类别** | 同站、换一个"没被任何爬虫用过"的住宅出口（用户自家宽带/移动热点这类，父已让用户开浏览器那条的自然延伸） | H1 成立：站点对共享住宅段定向标记 | H1 被削弱 |
| **E3 交叉** | E1、E2 都不过 | — | 结论降级为"该站对这类自动化浏览器整体更严"，**仍不写不可破** |

**预登记判据（写死，打完不许改）**：以 §1 的 S1+S2 为唯一判准；S1 与 S2 同时出现才算"过"。

## 5. 顺带：Kasada 之外的读数据面（父 11:37 第 2 项，进行中）

| 面 | 结果 | 备注 |
|---|---|---|
| `www.realestate.com.au/robots.txt` | 200，2,094B | 见下 |
| `www.../sitemap.xml`、`/sitemap_index.xml` | 404，但返回 42,621B 渲染页（带 `__NEXT_DATA__`） | 404 页**不走挑战** |
| `api.realestate.com.au/` | **404 + `application/json`，103B** | **JSON 面存在且不挑战**，待摸路径 |
| `services.realestate.com.au/` | **429，520B** | 有挑战 |
| `www.../graphql` | 404 渲染页 | 无公开 GraphQL |
| `www.../news/feed/` | **200，`application/rss+xml`，622KB** | 新闻 RSS 可用，非房源数据 |

**robots.txt 的两个层面（都要如实报）**
- 机器可读规则：`User-agent: *` 只禁 `/chat` 与那条 `149e9513-.../2d206a39-...` 挑战路径；`/news/` 对 `googlebot-news` 单独放行。
- 政策声明段（原文）：明确禁止任何自动化设备/软件/流程访问、检索、抓取或索引 REA 网站内容，仅允许搜索引擎收录；并**点名封禁** `GPTBot`、`CCBot`、`anthropic-ai`、`cohere-ai`、`omgili`、`MJ12bot`、`ia_archiver` 等。
- 结论层面：这是站点自己写下的"不许自动化访问"的声明，与"技术上能不能"是两件事。要不要继续摸 `api.realestate.com.au`，需要父/用户定，不是我在技术层能替他们决定的。
