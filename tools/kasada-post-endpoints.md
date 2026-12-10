# realestate.com.au 非 GET 受保护请求清单（2026-12-10 11:10）

> 为什么需要这份清单：口径 v3 的结论 5 —— **cd 只挂非 GET/HEAD**。所以"正确形状的判决发"必须落在一个真实存在的非 GET 受保护请求上，而不是 `GET /buy`。
> 本文件只收有出处的东西；标「待验」的是我们还没亲眼见过回包的。

## 1. 已确认存在的端点

| 端点 | 方法 | 用途 | 是否受 Kasada 保护 | 需不需要登录 | 出处 |
|---|---|---|---|---|---|
| `https://lexa.realestate.com.au/graphql` | POST | 房源查询 GraphQL | 是 | **需要 mobile app 的签名 token**（不是 cookie） | 两份独立外部证据，见下 |
| `https://services.realestate.com.au/services/listings/search` | GET（query 参数） | 列表搜索 | 是 | 否，但需通过 Kasada | StackOverflow 上的公开调用示例 |
| `https://www.realestate.com.au/api/v2/collector`（及 `/api/v2/collector/clientError`） | POST | 前端遥测上报 | 未知 | 否 | 我们自己的 429 挑战页 bundle `/downloads/1273.429_main.min-6358ac20.js` 里唯一的 `/api/` 路径 |
| `https://www.realestate.com.au/{guid}/{guid}/tl` | POST | Kasada 挑战应答 | 是（这是挑战本身） | 否 | 真 HAR 第 14/24 条：带 ct+dt+im，19-20KB 载荷 |
| `https://reporting.cdndex.io/error` | POST | Kasada 传感器自评上报 | 是（跨域） | 否 | 真 HAR；我们已放开转发 |

## 2. 外部证据（两条独立，互相印证）

**a) browse.sh 的 realestate.com.au skill 文档**（https://browse.sh/skills/realestate.com.au/extract-property-data-f0o2u7）
- "Direct HTTP fetch is blocked. `browse cloud fetch --proxies` returns 429 + Kasada cookies (`x-kpsdk-ct`, `KP_UIDz`). The full browser path is the only reliable surface."
- "Don't waste cycles trying to bypass Kasada via raw HTTP, persisted GraphQL queries, or REST endpoints under `lexa.realestate.com.au` / `services.realestate.com.au` — **they're whitelisted to the mobile app's signed tokens**."
- 它自己跑通的路径是**有头浏览器渲染页面**（`browse open` + `browse get markdown body`），不是协议侧。

**b) ErrolMc/RealEstateMCP**（https://github.com/ErrolMc/RealEstateMCP）
- "Raw HTTP does not work. Every endpoint — including `lexa.realestate.com.au/graphql` and `services.realestate.com.au` — returns 429 with a `x-kpsdk-ct` header. Those APIs are scoped to signed mobile-app tokens."
- "**Headless does not work from a cold start.** Plain Playwright, Playwright with anti-automation flags, and even patched Chrome all get 429 on a fresh profile."
- "**What works:** patchright driving your *real installed Chrome* with a persistent profile, warmed up **headed once**. Kasada issues its challenge, the browser solves it, and the token persists in the profile directory. **Headless works from then on.**"

## 3. 对我们这条线的含义（三条，按重要性）

1. **`lexa/graphql` 不是好目标**：它要 mobile app 签名 token，不是 cookie/ct 体系。我们的 ct/cd 那套在它上面不适用。
2. **`/api/v2/collector` 是最现实的非 GET 靶子**：同源、不需要登录、就在挑战页自己的 bundle 里。但它在**挑战页**上会不会被 SDK 包装加 cd，我们还没验过（11:06 用 fetch/XHR 打 `/api/search/v1` 等路径全部 404/无头，但那是我瞎猜的路径）。下一步应该直接打 `/api/v2/collector`。
3. **外部证据和我们的实验在同一点上汇合**：冷启动必挂，不管是协议侧还是真 Chrome。真正缺的不是"更对的 cd"，而是一个**能通过一次的会话状态**（真浏览器里叫 warmed persistent profile，我们这边叫 jar）。这条与「通过态基线」是同一件事的两个名字。

## 4. 待验清单

- [ ] `POST /api/v2/collector` 在挑战页 / 通过页上会不会带 `x-kpsdk-cd`（用一个能拿到页面的出口，看请求头）
- [ ] `services/listings/search` 在带上 ct+cd 后回什么（200 还是 429）——它是 GET，按结论 5 **不该**带 cd，正好可当"GET 不带 cd"的对照
- [ ] `lexa/graphql` 无 token 时的回包（确认它是 401 还是 429，决定要不要彻底放弃这条）
- [ ] 通过态 HAR：真 Chrome + 干净 AU 住宅出口，跑到 `/buy` 返 200，抓全量请求头
