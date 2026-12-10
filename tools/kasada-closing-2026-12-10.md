# Kasada 线结案（2026-12-10 12:05）

> **状态：主线收尾，全部实弹停止。** 用户决定："技术都留着，等有用到才把技术拿去用。"
> 本文写给**没跟过这条线的人**：不读其他文件，也能知道哪条结论能用、哪条不能用、为什么。
> 判读口径的权威版本仍是 `kasada-verdict-v3.md`（已定稿，不再更新）；本文是它的"读法说明书"。

---

## 0. 先读这三条（今天最贵的产出，比任何单条结论都重要）

三条**并列，缺一不可**。今天几乎每一个错误都是违反其中一条造成的。

**① 没测量不等于结论。**
未测只能写"未测"，不能推出方向。今天犯过两次：把"没测量"写成"死"；把"S1/S2 未测"写成"必然为否"。

**② 读数工具本身要验。**
关键读数至少用两种独立方式复核。标准组合：Playwright `response.body()` vs CDP `Network.getResponseBody`。案例见 §3 —— 同一个响应，一个说 0 字节，一个说 506 字节 JS。

**③ 样本量不足不下结论。**
每类少于"2 个独立来源"时，结论只能写成**观察**，不能写成**规律**。反例见 §2 第 4 条。

### 由这三条推出的实操规则

- **一次实弹只改一个变量。** 开打前先在记录里写一行"本次相对上一发只变了 X"；写不出来就不许打。**同一个出口复用本身就是改了一个变量。**
- **"过没过"不看状态码。** otto 的挑战页回 **400**，解完挑战的正常页**同样以 400 起手**（JS 解完再渲染）。判据是渲染后的内容：DOM ≥ 100,000 字符 / 标题非空且 ≥5 字 / 无 `ips.js` 残留 / 观察窗内有第二次导航。
- **槽状态必须带站名。** 同一个 IP 在 otto 干净、在 realestate 被拦。不许写裸的"干净 / 污染 / 报废"。

---

## 1. 什么被证明了

### 1.1 有头是**硬约束**，不是经验（四组实测，同一站、同配置）

| 配置 | DOM 字符 | 标题 | `ips.js` 残留 | 结果 |
|---|---|---|---|---|
| 有头真 Chrome（3 次） | 1.0M – 2.6M | "Gefunden auf Otto.de" | false | **3/3 过** |
| 有头真 Chrome（U4 对照组） | **603,798** | 同上 | false | 过 |
| 裸 headless（2 次） | **740** | 空 | true | 不过 |
| headless + **patchright + 系统 Chrome**（U4） | **740** | 空 | true | 不过 |
| headless + **patchright 自带 chromium 构建**（U4b） | **740** | 空 | true | 不过 |

→ **"必须 headed" 是无条件硬约束。** 外部"打指纹补丁后 headless 可行"的说法（ErrolMc/RealEstateMCP）在 otto 上被证伪，**两个 patchright 变体都试过**，不是只试了一个。
→ 跨厂商同向：PerimeterX（zillow，冷 profile + 机房出口 + headed → 第一发 200 / 490,677B）。**分水岭是 headed/headless，不是 profile 热度。**

### 1.2 完整业务流跑通（有头）

搜索 → 列表 → 商品页 → 选尺码 → 加购：`POST /order/addToBasket` **201 + 真实业务 JSON**，`GET /order/basket/amount.json` **200**，购物车件数 **1→2**，全程无二次挑战。

读件数的正确方式：读 `[data-qa="miniBasketAmount"]` 的文本，或 `a[data-qa="or_miniBasket"]` 的 `aria-label`。**不要用 `body.innerText` 正则找 `N Artikel`** —— 角标把数字和文案分成两个节点，正则永远匹配不到（v3 §7）。

### 1.3 自铸 cd 被真实站点接受（单站）

三处修正后 `POST /order/addToBasket` **201 + 业务 JSON**：
1. 盐是**站点常量**（otto `055007ce12cd3b6d38d12f5b766695d2ad5698751e6ac87ba65fceac2db1a4fa`，5/5 复现），旧实现用了别站的盐；
2. 链式哈希的输入是**上一轮的 hex 字符串**，不是 raw bytes；
3. PoW 候选**起点是 1**，不是 0。

取盐方法：hook `String.prototype.charCodeAt`，`this` 以 `tp-v2-input` 开头就存下来。**边界：只对纯 JS 实现的 sha256 有效，改成 WASM 即失效。**

### 1.4 `dt` 头不承重（2 发，两种范围都测了）

| 发 | 做法 | DOM | 结果 |
|---|---|---|---|
| 1 | 只从 `/tl` 请求里去掉 `dt`（原长 58） | **2,371,919** | 过 |
| 2 | 从**全部 350 个**被拦请求里去掉 `dt`（其中 1 个挑战 POST 原本带 59 字符 `dt`） | **1,291,152** | 过 |

→ **`dt` 不参与判定**（otto、这条路径上）。这条把协议侧的门槛降了一档：三件头里只有 `ct` / `im` 需要复刻。

### 1.5 载荷内容承重

同一请求两种处理：原样放行 → **过**（DOM 2,435,087）；把 **offset 8000-8099 共 100 字节 XOR 0xFF** → **不过**（DOM **743**，标题空，`ips.js` true）。
→ 载荷必须真，"造一个体量够的"不成立。载荷熵 **7.99 bit/B**（压缩/加密，无明文），逐字段比对是硬边界。
caveat：改字节可能触发完整性校验失败，与"字段语义不对"不可区分。

### 1.6 `ct` 可以用纯 HTTP 拿到（协议侧唯一一条实测结论）

纯 `curl`、无浏览器、无代理、机房 IP、`GET https://www.otto.de/suche/schuhe/` → **400 + 685 字节挑战体 + `x-kpsdk-ct` 已签发**（值与 `KP_UIDz` cookie 相同）、`x-kpsdk-r: 1-AA`、`access-control-expose-headers` 里列出 `x-kpsdk-ct/x-kpsdk-r/x-kpsdk-c/x-kpsdk-h/x-kpsdk-fc`。

→ **ct 纯 HTTP 可取；签发这一步没有看到 TLS 指纹 / HTTP2 设置被校验。**
→ **边界：完整判据（铸 cd + 业务请求 201）未达成，所以这条只说明"取 ct 不需要浏览器"，不说明"无浏览器可行"。** 详见 `kasada-protocol-only-design.md` §6。

---

## 2. 什么被推翻了，为什么

| # | 旧说法（作废） | 为什么错 | 现状 |
|---|---|---|---|
| 1 | `d` 是难度值 | 它是**两次时钟读数的差** `d = rst - st`（5 份真样本：`d:5049` / `workTime:181` 量级） | `workTime = 现在 - (rst - st)` |
| 2 | `duration` 必须贴近真客户端 | 我们 **0.1ms**、真客户端 **30-200ms**，照样 201 | 该站**不看** `duration` |
| 3 | `/tl` 返回 200 = 服务端"受理"了载荷 | `/tl` 是**无条件 200**：有效 ct / 不带 ct / 空 body / 3 字节 `"abc"` 四发对照全 200，全返新 ct + `cr: true` | `/tl` 状态码**不是信号**；"受理"这个词从判读词汇里删除 |
| 4 | `/tl` 载荷**第 6-9 字节是站点相关常量** | **样本量不足**：3 份样本里 2 份来自同一站。加入 kmart 后 otto `e0` vs kmart `e1` 不同；realestate 两发在 byte6/7 上也互不相同 | 只有 **5 字节魔数 `00 02 42 7a 25` + 第 10 字节 `00`** 稳定。站间真正不同的证据在**头**：kmart 的 `/tl` 带 `x-kpsdk-v: j-1.2.1020`，otto 不带 |
| 5 | `tm` 是行为墙头号嫌疑 / 后来又写"`tm` 不承重" | 两次实验都在**脏出口**（acct5，已被 realestate 软封）上做的 | `tm` 既没被证明承重、也没被证明不承重。能说的只有"**载荷整体**承重"（§1.5） |
| 6 | 老化 jar 预热后铸 cd 更可信 | 老化 jar 上 `d` 是几十万毫秒，`workTime` 直接变负 | **老化 jar 铸 cd 数学上不成立**；cd 只能同会话 `/tl` 之后当场铸 |
| 7 | "打指纹补丁后 headless 可行" | 两个 patchright 变体在 otto 上都是 740（§1.1） | headed 是硬约束 |
| 8 | "`/tl` 回包 0B = 服务端返回空" | **读数工具假象**，见 §3 | 全部作废 |

---

## 3. 单列：`0B` 是读数工具假象（不是结论错，是仪器骗了我们）

**现象**：Playwright 的 `response.body()` 在 `/tl` 上返回 **0**（realestate）或 **-1**（otto），于是我们把它写成"回包为空 / 响应体异常"。

**真相**：CDP `Network.getResponseBody` 在 otto 上读到 **506 字节 JavaScript** —— 内容是"把 `KP_REF` cookie 还原成 `document.referrer`，然后删掉该 cookie"：

```js
try {
  const cookieValue = document.cookie.split(';').find(c => c.trim().startsWith('KP_REF='));
  const referrer = cookieValue ? atob(cookieValue.substring(cookieValue.indexOf('=')+1, cookieValue.length)) : undefined;
  if (referrer !== undefined) Object.defineProperty(document, 'referrer', {value: referrer, writable: false});
  if (cookieValue) document.cookie = 'KP_REF=; Path=/; Expires=Thu, 01 Jan 1970 00:00:00 GMT';
} catch (err) {}
```

**影响面**
- 所有"`/tl` 回包 0B / 空 body / 响应体异常"的表述**全部作废**；判定流程第 2 步（"响应体异常 → 问题在客户端"）**删除**。
- **不影响** realestate 的收尾结论：它的核心证据是"`/tl` 之后**零页面级回跳**"（导航事件与请求计数），与回包体长度无关。
- 同一天**第二次**同类问题：纯协议 C 路线里 `fetch` 的 `res.text()` 报 0 字符，而 CDP 读同类响应有 506B JS。

**为什么单列**：这类错误的后果不是"结论错"，而是**让人去改客户端**——真正坏的是仪器。它比一条错结论更贵，因为它会把工时引到错误的方向。

---

## 4. 边界（写死，别外推）

- **单站** otto.de；**单 SDK** `j-1.2.1020`；**单端点** `POST /order/addToBasket`。
- 阈值 `QDW/XQN` 的来源**仍是空白**（otto 上 `score >= 5` 是**反推拟合值**，不是读出来的配置）；`duration` / `dt` 是否被别的站看，**未验**。
- 不写"Kasada 通用可破"；不写"无浏览器已可行"；不写"站点不可破"（缺通过样本，不是反证）。
- **realestate**：H1（按站定向标记共享住宅段）**未排除**，H2（答案质量没到该站阈值）**未测**——E1 那一发同时变了两个变量且采样丢失，**不补发**。不带 Kasada 的面（RSS / api 子域 / 404 渲染页）**技术上可达、站方 robots.txt 明确禁止自动化访问并点名封 AI 爬虫 → 站方声明明确禁止，不作候选**。
- §1.6 的 ct 实测是在**直连机房 IP** 上做的，出口国别与 locale 不自洽（机房 + en-AU）。这条结论跟着这个边界走。

---

## 5. 留下的资产（"技术都留着"具体指什么）

1. **cd 生成器（已入库可运行）**：`tools/kasada-cd-mint.mjs`（`mint` / `verify`，对 5 份真样本 `verify` 5/5）+ 三处修正 + `charCodeAt` 取盐法。可直接复用，前提是目标站仍是纯 JS sha256。站点相关常量是**两项**（salt + 固定后缀串 `suffix`），otto 的 suffix 未单独确认。
2. **载荷基线**：5 字节魔数 `00 02 42 7a 25` + 第 10 字节 `00`；体量 20.2-20.4KB；熵 7.99；改 100 字节即挂。任何"载荷像不像真的"的判定都从这里起。
3. **判读口径 v3**（含 §9.1 三条纪律）、**选站 playbook**（实验台 = otto；zillow 走它自己的 42 条 robots Allow 路径）、**未验清单**（U1-U7，每项带验证条件与成本）。
4. **测量纪律与"过没过"的四条渲染判据**（§0）。
5. **有头 + xvfb 那一套**：跨厂商共同下限，比依赖指纹补丁更稳、更好维护。
6. **槽台账口径**：槽状态必须带站名（§0）。

---

## 6. 暂停 / 未做

- **纯协议侧（A/C 路线）：设计已出、部分实测、按用户决定暂停。** 文件 `kasada-protocol-only-design.md`，其中 §6 的 ct 实测结论保留（真测出来的，不因线停而丢弃）。
- **未做**：C 的完整判据（下游 201）、缺口二 B（载荷参数化）、阈值 `QDW/XQN` 的来源、跨站复测。
- **不再做**：实弹、取样、修出口、补判据。

---

## 7. 文件索引

| 文件 | 作用 |
|---|---|
| `kasada-verdict-v3.md` | **判读口径，唯一权威版本**（已定稿） |
| `../intel/kasada-u1-cd-accepted-otto-2026-12-10.md` | U1 结案：自铸 cd 被接受（取盐法、常量分列、证据链、边界） |
| `kasada-cd-mint.mjs` | 可运行的 cd 生成/校验实现（`mint` / `verify`，5/5） |
| `../samples/kasada/otto-2026-12-10/` | 原始读数：exp12 前像捕获、exp13 A/B 两发、5 份真 cd 样本 |
| `kasada-closing-2026-12-10.md` | 本文，结案与读法说明书 |
| `kasada-protocol-only-design.md` | 纯协议侧设计 + A/C 实测（已暂停） |
| `kasada-selection-playbook.md` | 选站与实验台边界 |
| `kasada-unverified-register.md` | U1-U7 未验清单（每项带验证条件与成本） |
| `kasada-fire-samples.md` | 实弹流水（batch 编号） |
| `kasada-dwell-findings.md` | 实验流水与早期判读 |
| `kasada-h2-discriminant-design.md` | realestate H2 判别实验设计（未执行） |
