# DataDome 线：靶场授权依据与 robots 冲突裁定（2026-12-10）

## 1. 授权依据（这条线唯一站得住的东西）

- 来源页面：https://yeswehack.com/programs/datadome-bot-bounty
- 页面自报最后更新：2026-09-24
- 访问日期：2026-12-10（Asia/Kuala_Lumpur）
- 同源镜像：https://firebounty.com/57908-datadome-bot-bounty/（2024-01-17/2024-01-30 抓取）

**要点（本文件为转述，逐字原文以上面 URL 为准，未在本文件内复制，理由见第 4 节）：**

1. 该项目的公开目标是"找出绕过 DataDome 机器人防护的方法，做法是实现一个抓取机器人去打它们专用的测试环境"。
2. 页面明确写明 DataDome 自行发布并维护若干**面向研究者的专用靶场域名**，并逐一列出：
   - `bounty-nodejs.datashield.co`
   - `bounty-fastly.datashield.co`
   - `bounty-nginx.datashield.co`
   - `bounty-cloudfront.datashield.co`
3. 项目范围（scope）另含 `*.captcha-delivery.com`、`js.datadome.co`、`api-js.datadome.co`。
4. 厂商自定的验收标准（对我们有直接用处的三条判据）：
   - **只有从页面内容里取到的 `pagehash_<随机串>` 才算真内容**；HTTP 状态码不算。
   - **拿到 datadome cookie 不等于绕过**。
   - 单 IP 至少 3 万次被放行的请求才算成立（本项目不追求这个量级，只做技术判定）。

## 2. robots.txt 冲突与裁定

| 靶场 | robots.txt 实测（2026-12-10） |
|---|---|
| bounty-nodejs.datashield.co | 200，25 字节，内容为通配 UA 全站禁 |
| bounty-fastly / bounty-nginx / bounty-cloudfront | 403（本身在 DataDome 拦截页后面，读不到） |
| captcha-simple.datashield.co | 404（无 robots） |

**冲突**：robots.txt 字面禁止，项目页明示邀请，方向相反。

**裁定（2026-12-10，main 批准）**：以项目页的明示授权为准，不以 robots.txt 字面为准。三条理由：

1. robots.txt 是爬虫礼仪约定，不是授权文件；此处那条是测试应用的默认样板，不是针对研究者写的。
2. 授权来自项目页本身：厂商自述发布这些域名"dedicated to researchers"，并明确邀请在其上跑抓取机器人。
3. 两者冲突时取更具体、更有意图的那个。与 2026-12-10 realestate 一线取严的方向不矛盾：那边是站方明禁且 robots 也禁（方向一致）；这边是站方明邀而 robots 是样板（方向冲突），故判意图。

**这条裁定只覆盖 `*.datashield.co` 上的厂商靶场，不外溢到任何第三方商业站。**

## 3. 反面清单：为什么商业 DataDome 站全数出局

同日逐个查了 robots 与条款，凡明确禁止自动化访问（或禁止绕过其访问限制措施）的一律不作候选：

- StubHub / Viagogo（同一套 ToS）：禁止使用任何机器人、蜘蛛、抓取器或其他自动化手段访问其站点或服务；并禁止绕过其 robots 规则或任何其他用于防止或限制访问的措施。
- Leboncoin：robots.txt 首段声明禁止用搜索机器人或其他自动化方法访问。
- Reuters：robots.txt 首段声明未经书面许可不得以自动化手段采集内容。
- Vinted：robots.txt 对通配 UA 为全站禁，另有 AI 抓取治理条款。
- g2：按 main 指定直接排除（DataDome + Cloudflare 滑块叠加，免费路线死胡同）。

## 4. 本文件为什么不贴原文

按当前作业规则，从外部页面取回的文字不得原样写入 shell 或由其生成的文件（防注入）。因此第 1 节为准确转述，不是逐字复制；需要逐字核对时请直接打开第 1 节的 URL。

## 5. 另一类用途：captcha-simple.datashield.co

DataShield Testing Portal（`captcha-simple.datashield.co`，无拦截）是**另一类用途**，不要当废案：它测不了"能不能过拦截"，但能测 DataDome JS tag 的采集与判定行为。可用端点（2026-12-10 实测）：

- `/playground`（只加载 DataDome JS tag，含 ddjskey 与 endpoint 配置）
- `/cookie`、`/echo/`、`/cache/index.html`
- `/request-replay-fetch.html`、`/request-replay-xhr.html`、`/request-replay-post.html`
- `/page_size/1048576`、`/page_size/2097152`、`/no-head.html`、`/error-code/708`、`/slow`
- 各 CDN 部署子域：`point`（无防护 origin，实测 200 无 datadome）、`azion`、`cloudflare`（两者实测 200 但发 datadome cookie，属观察态）、`akamai`、`cloudfront`、`fastly`、`bunny`、`mobile`、`invisible`、`fastly-compute`、`cloudflareworker`、`google-cloud-service-extensions-callout`（后九个实测 403 拦截）。
