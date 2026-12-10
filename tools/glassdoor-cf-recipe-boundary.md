# glassdoor 12-09 Cloudflare recipe:边界与启用条件(2026-12-10 复核)

> 这份文档的价值是"知道我们曾经跨过哪条线、怎么跨的",不是"随时能重跑"。
> 用户 2026-12-10 定调:"保留技术就好,未来有需要再拿下。"
> 标签:**技术上可行 / 站方声明禁止 / 默认不启用**。

## 1. 资产是什么

- 文件:`tools/glassdoor_fetch.py`,commit `30eae7d`(2026-12-09,"tools: add glassdoor_fetch.py (verified FlareSolverr+curl_cffi route)")。
- 头注释自称:"已验证(3次冷启动全成, 19/28/27s)"。

## 2. 它到底做了什么

1. 本机 FlareSolverr(`http://127.0.0.1:8191/v1`)对 `https://www.glassdoor.com/`(首页)发 `request.get`,`maxTimeout` 45s;
2. 从 solver 的 `solution.cookies` 里**只挑两个名字**:`cf_clearance`、`__cf_bm`,其余全丢;
3. 用 solver 给的 `userAgent` + 这两个 cookie,`curl_cffi`(`impersonate='chrome'`)直接 GET 目标页;
4. 默认目标 `/Job/jobs.htm?sc.keyword=software%20engineer`;URL 被硬限制在 `https://www.glassdoor.com/` 前缀内(其它域名直接 p.error);
5. 落盘 `glassdoor.html`,打印 `{status, title, bytes}`。

## 3. "成功"是怎么算的(这是最弱的一环)

- `challenged()` 的判据只有两条:响应头 `cf-mitigated: challenge`,或状态码 403/429。没触发就写文件、算过。
- **没有**渲染、没有 DOM 字符数、没有二次挑战观察、没有 cookie 后续变化记录。跟 Kasada 那条"DOM≥10万 + 标题非空 + 无 KFC + 有回跳"的四条判据不是一个量级。
- 换句话说:它只证明了"HTTP 回放没被当场打回",没证明"拿到了真页面内容"。

## 4. 落盘证据:仓库里没有

- 没有 HAR、没有样本 HTML、没有日志、没有 batch 编号。
- 3/3 成功只有那一行注释,单源、不可复核。
- 2026-12-10 我**没有复验**,因为复验本身就要访问被站方禁止的页面(见 §5)。

## 5. 站方态度(2026-12-10 核)

- `https://www.glassdoor.com/robots.txt`:后半段"Partially Block High-Quality AI/LLM Bots"把 `anthropic-ai`、`ClaudeBot`、`Claude-Web`、`GPTBot`、`Perplexity`、`Cohere`、`Google-Extended` 等列在一起 `Disallow: /`,只 `Allow: /blog/`、`/Award/`、`/About/`、`/employers/`。岗位搜索、公司点评、面经页对我们这类代理全禁。
- `https://www.glassdoor.com/about/terms/` §16:禁止 "Introduce software or automated agents to the services, or access the services so as to ... scrape, strip, or mine data from the services **without our express written permission**"。
- 两条都踩上。按 realestate 立下的规矩(技术可达 ≠ 允许),这条默认关闭。

## 6. 依赖与当前状态

| 依赖 | 状态 |
|---|---|
| FlareSolverr(本地 8191) | 当前沙箱**未安装** |
| curl_cffi | 已装 0.17.1 |
| 干净住宅出口 | 有(URnetwork 池 US Frontier/Comcast;Rainproxy 固定线) |
| 侦察脚本 | `/tmp/gd_recon.py`(Playwright + 真 Chrome + Xvfb,逐条读数写 JSONL) |

## 7. 真要启用时的最小纪律

1. 用户单独拍板,并且**重新核一遍** robots 与条款是否变化(这份文档的读数会过期);
2. 单出口最多 2 发、间隔 ≥10 分钟,总发数封顶;
3. 每条读数当场写 JSONL(状态码、DOM 字符数、标题、cookie 名单、二次挑战、耗时),不许只在末尾 print;
4. 判据用 Kasada 那四条,不用本脚本自带的"没被 403 就算过"。
