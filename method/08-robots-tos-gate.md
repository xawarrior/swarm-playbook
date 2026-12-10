# 08 · 开工前先过 robots / 条款这道门(2026-12-10 立)

> 一条新线开工前,先查这张表。表里没有的站,先补一行再动手。
> 规矩来自 realestate(用户 2026-12-10 明确"那就不试"):**技术可达 ≠ 允许**。

## 判读口径

- 四档:**允许** / **部分允许**(明确点名某些路径放行、某些禁)/ **明确禁止** / **需书面许可**。
- robots 与条款**分开记**,两者**取严**。robots 放行不等于条款放行。
- 引用要落到位置:robots 用行号或段落标题,条款用条款号。抄原文,不转述成"大概不让抓"。
- 取数方法:robots 用普通 curl 直取(本节全部 200);条款页常有 Akamai/CF 拦普通 curl(403/429),用 `curl_cffi` `impersonate='chrome'` 取;真拿不到就用有头 Chrome 复核一次,仍拿不到就写"未核",不猜。

## 表(2026-12-10 读数)

| 站点 | robots.txt | 条款 | 结论 |
|---|---|---|---|
| **glassdoor.com** | "Partially Block High-Quality AI/LLM Bots"段:`anthropic-ai`/`ClaudeBot`/`Claude-Web`/`GPTBot`/`Perplexity`/`Cohere` 等 `Disallow: /`,只 `Allow: /blog/ /Award/ /About/ /employers/`。`*` 组对多数 `/Job/` 页面放行(只禁 `_IP*` 分页、sort/filter 参数、`/api/`、`/graph`) | `/about/terms/` §16:禁 "Introduce software or automated agents to the services ... or to scrape, strip, or mine data ... without our express written permission" | **明确禁止**(需书面许可) |
| **zillow.com** | 第 265 行起单独给 `Claude-User`/`ClaudeBot`/`Claude-SearchBot` 一组:**42 条 Allow**(`/homes/for_sale/`、`/homes/for_rent/`、`/homes/recently_sold/`、`/homes/apartment-communities/` 等)+ 215 条 Disallow(含 `/homes/`),即白名单式放行 | `/corporate/terms-of-use/`:C 节 "you may copy information ... **without the aid of any automated processes**";禁止项含 "conduct automated queries (including screen and database scraping, spiders, robots, crawlers, **bypassing 'captcha'** ...)" | **矛盾体**:robots 主动给 Claude 代理开了房源页的门(2026-12-10 实测:真 Chrome 打 `/homes/for_sale/` 得 200 + 267 条房源,见下节),条款却禁自动化查询与绕验证码。取严 = 需书面许可 |
| **realestate.com.au** | 文件开头整段声明:禁任何 automated device/software/process 访问、检索、scrape、索引;`ClaudeBot`/`Claude-User`/`Claude-SearchBot`/`GPTBot`/`anthropic-ai`/`cohere-ai` 等一律 `Disallow: /` | REA Group `rea-group.com/terms-of-use/` "Restrictions on use of websites (a)":禁任何自动化装置/软件/流程访问、检索、scrape、索引 | **明确禁止** |
| **totalwine.com** | `*` 组禁 `/search/`、`/cart/`、`/checkout/`、`/my-account/`、`/login/` 等;商品页放行;无 AI 专属组 | `/customer-service/terms-and-conditions`:禁 "Use automated technology of other means to use the Sites or **scrape or crawl any pages or content**",只对公共搜索引擎开例外 | **明确禁止**(条款);robots 部分允许 |
| **otto.de** | `*` 组只禁 `/gate/`、`/onex/`、`/cdn-cgi/`;AI 组(`GPTBot`/`ChatGPT-User`/`OAI-Searchbot`/`PerplexityBot`/`Perplexity-User`)额外禁 `/kundenbewertungen/`、`/dcs/cr/reviews/` → 商品/搜索页对 AI 代理放行,评论页禁 | `otto.de/shoppages/rechtliches/agb` 逐条查:未见自动化/抓取禁止条款(注意:这是消费者 AGB,不是全站 Nutzungsbedingungen,**未核**) | **部分允许**(评论页禁);条款未见禁止 → 目前清单里最干净的一个 |
| **g2.com** | `*` 组禁 `/search/*`、`/comparisons/*`、`/login`、`/users/~` 等;无 AI 专属组 | `legal.g2.com/terms-of-use` §8 Prohibited Access and Data Use:禁 robots/crawlers/scrapers/**headless browsers**/data-mining;禁绕过 access controls、rate limits、bot detection、**CAPTCHAs**、robots.txt directives、IP blocking;禁用站内内容训练/评测模型 | **明确禁止**,而且条款直接点名 headless 与绕验证码 —— 正好命中我们 PX 线在做的事 |
| **walgreens.com** | `*` 组禁 `/search/`、`/reviews/`、`/checkout/`、`/cartsvc/` 等;商品页放行 | `/topic/help/generalhelp/termsofuse.jsp` 禁止项 (viii):"deploy or utilize any automated method of collecting content from our site, such as robots, crawlers, and scraping mechanisms",归入 "Prohibited Use" | **明确禁止**(条款);robots 部分允许 |
| **bootbarn.com** | `*` 组只禁若干筛选参数(`srule`/`prefn*`/`pmax` 等);无 AI 组;另发 `llms.txt`,明说 sitemap 是 "for programmatic crawling of the site" | `llms.txt` 指向的 `/terms-of-use` 当前 **410**(有头真 Chrome 同样 410,错误页);footer 只有 privacy/accessibility/bulk-buying,**条款未核** | robots **允许**;条款**未核** → 待补 |

## 白名单实测:zillow `/homes/for_sale/`(2026-12-10 11:52)

方法:真 Chrome 157 有头(Xvfb,无补丁、无 solver、不点任何挑战浮层),只打 robots 里 `Allow: /homes/for_sale/$` 这一条(不带查询参数、不带地名),两个美国住宅出口各一发。

| # | 出口 | 状态码 | 渲染后 DOM 字符 | 标题 | 结果数 | PX 浮层 | 耗时 |
|---|---|---|---|---|---|---|---|
| 1 | 46.217.95.186 | 200 | 726,812 | Real Estate & Homes For Sale - 0 Homes For Sale \| Zillow | 0(出口地理定位到 Liberal MO 64728,该镇无库存) | 有,"Before we continue… Press & Hold" | 20.9s |
| 2 | 51.194.52.156 | 200 | 1,080,457 | Ashburn VA Real Estate - Ashburn VA Homes For Sale \| Zillow | 267 results / 82 个 zpid / 348 个 property-card 标记 | 有,同上 | 24.7s |

结论:
- **白名单是真的**:站方允许的路径直接 200,服务端就把整页房源渲染出来了,没有跳验证页、没有 403、没有 IP 段拦截。cookie 里只有 PX 遥测(`_px3`/`pxcts`/`_pxvid`),没有 CF/DataDome/Akamai/Kasada 标记。
- **技术上仍有一道门**:两发都弹 PX 的 Press & Hold 浮层。但这道门不挡数据 —— 267 条房源已经在 DOM 里,而我没有点、没有绕、没有加补丁。
- 因此 zillow 的性质从"破"变成"走正门能读到,只是站方会弹人机确认"。要不要在浮层存在时继续读,是条款判断(§C 禁 automated queries),不是技术判断。
- 边界纪律:全程只打 Allow 的 `/homes/for_sale/`,没有用 `/homes/for_sale/Ashburn-VA/` 这类带地名的路径(那不在 Allow 里,落在 `Disallow: /homes/`)。

## 这张表已经改变过的判断

- **glassdoor**:12-09 有一份自称跑通的 Cloudflare recipe(`tools/glassdoor_fetch.py`),技术上可行,但 robots 点名禁 AI 代理、条款 §16 禁自动化 → 记"站方声明禁止,不做",不是"做不到"。边界见 `tools/glassdoor-cf-recipe-boundary.md`。
- **zillow**:我们正在打,而条款明确禁"automated queries"与"bypassing captcha"。robots 那组 Claude 白名单是站方给的唯一正面信号 → 要打就该按白名单路径打,或者去要授权;按 PX/验证码硬绕是在条款最痛的地方踩。
- **g2**:条款 §8 把 headless 与绕 CAPTCHA 单列,我们的 PX 线在 g2 上的实验正好落在这两条上。
- **totalwine / walgreens**:两家的 robots 都放行商品页,但条款禁自动化。已跑通的业务流(加购、商品页)在条款上不干净。

## 未核清单(别当允许)

- otto 的 Nutzungsbedingungen(非 AGB 部分)、bootbarn 条款页(410)。
- repo 里出现过但没开火的目标:`nike.com`、`weedmaps.com`、`ifood.com`。
- 所有"部分允许"的站,具体路径是否落在允许段,开火前要按 URL 逐条对一遍 robots 的通配规则。
