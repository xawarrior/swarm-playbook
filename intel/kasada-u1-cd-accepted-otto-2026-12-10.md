# U1 结案：自铸 x-kpsdk-cd 在 otto.de 上被放行（2026-12-10）

**一句话**：项目第一次拿到"带自铸 cd 的请求被真实站点接受、返回真实业务数据"的样本——`POST /order/addToBasket` 201，购物车角标 1 → 2。

**比 201 更值钱的是取盐方法**（§1）：hook `String.prototype.charCodeAt` 就能把前像连盐一起捞出来，零额度、不反混淆、不用 VM lift。有了它，我们对任何 Kasada 站都有办法拿到盐；没有它，201 只是运气。

---

## 1. 取盐方法（核心资产）

### 怎么做
在页面加载**之前**注入：

```js
window.__pre = [];
const cca = String.prototype.charCodeAt;
String.prototype.charCodeAt = function (i) {
  try {
    if (this.length > 25 && this.length < 600 &&
        this[0] === 't' && this[1] === 'p' && this[2] === '-' && this[3] === 'v') {
      if (window.__pre.length < 50 && window.__pre.indexOf(String(this)) < 0) window.__pre.push(String(this));
    }
  } catch (e) {}
  return cca.call(this, i);
};
```

然后正常触发一次受保护的非 GET 请求（页面自己点一下加购即可），读 `window.__pre`。拿到的是完整前像，盐就是倒数第一个字段（有的站后面还跟一个固定串，见 §2）。

otto 实测拿到的前像：
`tp-v2-input0sLaK8HBVObqugNA, 1796875209001, fb376f1054f701ca97b303241a5f9be4, 055007ce12cd3b6d38d12f5b766695d2ad5698751e6ac87ba65fceac2db1a4fa`

### 为什么成立
Kasada 的 sha256 是**纯 JS 实现**，不调系统 `crypto.subtle`（这条 12-09 已由灵光线独立确认）。纯 JS 实现对前像做哈希前必须逐字符取码点，必然经过 `String.prototype.charCodeAt`。前像以 `tp-v2-input` 开头，长度 100+ 字符，所以过滤条件（长度 25–600、前四字符 `tp-v`）几乎不可能误捕。

### 什么时候失效
- **Kasada 改成 WASM 或原生实现 sha256**：整个方法立刻失效，回到反混淆/VM lift。
- 前像不再以 `tp-v2-input` 开头（改前缀）：改过滤条件即可，方法本身还在。
- 页面在 hook 注入前就已经算完 PoW（极早期脚本）：用 `add_init_script` / 文档开头的注入时机可避免，但如果 SDK 在浏览器内置页面（如 about:blank iframe）里算，hook 要装到那个 context 上。

### 它不给什么（重要）
- **不给阈值**。前像里没有 `QDW/XQN` 这类参数，阈值是脚本内的常量或服务端下发的，我们这次是靠**反推真样本的 answers** 拟合出来的（`score >= 5`，count=2）。换站阈值是否相同**未验**。
- 不给 ct、不给 /tl 载荷、不给会话状态。它只解决"盐"这一件事。

---

## 2. 可运行的铸 cd 实现

`tools/kasada-cd-mint.mjs`（可直接跑，不是片段）：

```
node tools/kasada-cd-mint.mjs mint --ct '<x-kpsdk-ct>' --st <ms> --rst <ms> [--site www.otto.de]
node tools/kasada-cd-mint.mjs verify samples/kasada/otto-2026-12-10/real-cd-samples-verified-5.json
```

输入：`ct`（/tl 响应头 `x-kpsdk-ct`，同一挑战窗口内不变）、`st`/`rst`（挑战级时间戳，同一窗口内所有请求共用，可从任意一条真 cd 读）。
输出：一行 cd JSON，键序固定 `workTime,id,answers,duration,d,st,rst`，直接塞进 `x-kpsdk-cd` 头，**不要 parse 再序列化**（键序参与取值）。

**站点相关（换站只改 `SITES` 里那一行）**
| 常量 | otto 的值 | 说明 |
|---|---|---|
| `salt` | `055007ce12cd3b6d38d12f5b766695d2ad5698751e6ac87ba65fceac2db1a4fa` | 每站不同；**是站点常量不是会话常量**（见 §4） |
| `suffix` | `null` | 有的站在盐后面还跟一个固定串 |
| `threshold` / `count` | `5` / `2` | 默认值来自 otto；跨站是否一致**未验** |

**通用（不随站变）**：前像模板 `tp-v2-input{ct[:16]}, {workTime}, {id}, {salt}[, {suffix}]`；链式哈希；候选起点 1；`score = 2^52/(前13个hex nibble+1)`；`d = rst - st`；`workTime = now - d`。

**未验观察（只作示例，别当结论）**：footlocker 页面 hook 出来的前像形如
`tp-v2-input<ct16>, <workTime>, <id>, d49a6b7b…2525, hi-there!`
——盐后面跟了一个固定串 `hi-there!`。**cd 是否被接受未测**，只是说明"站点相关常量"里确实存在 suffix 这一项。

---

## 3. 三处更正：旧实现错在哪（错一处就不过）

| # | 旧实现（`kasada-aged-fire.mjs` / `kasada-chain-realestate.mjs`） | 实测正确 | 为什么错一处就不过 |
|---|---|---|---|
| 1 | 盐用 realestate 的 `0f44a7cd…` / `fbb34458…` | otto 是 `055007ce…` | 盐进前像，盐错 → 整条 hash 链全错 → answers 全错 |
| 2 | 链式哈希 `sha256("{c}, " + 上一轮 hash 的 **raw bytes**)` | `sha256("{c}, " + 上一轮 hash 的 **hex 字符串**)` | 第二轮起输入不同 → 第一个 answer 对、后面全错 |
| 3 | 候选从 **0** 开始 | 从 **1** 开始 | 差一位 → answers 整体偏移，几乎必然不匹配 |

难度公式本身**是对的**：`score = 2^52/(前13 nibble+1) >= 5`（等价旧写法 `score*count >= 10`，count=2）。

自检：`node tools/kasada-cd-mint.mjs verify …` → **5/5**。

---

## 4. 证据链

| 项 | 内容 |
|---|---|
| 站 / SDK | www.otto.de，Kasada `j-1.2.1020` |
| 端点 | `POST /order/addToBasket`（站点自己 `KPSDK.configure` 里的受保护非 GET 端点；otto robots 允许，只禁 /gate/ /onex/ /cdn-cgi/） |
| 真 cd 样本 | 5 份，**来自两个不同挑战**（ct16 = `0ysA2W8b6sAMAbca` ×4、`0sLaK8HBVObqugNA` ×1） |
| 盐稳定性 | 同一个盐把 5 份全部复现 5/5 → **站点常量，不是会话常量**，协议侧可按站硬编码 |
| 单变量对照 | 同会话、同页面、两发都走同一个 CDP `Fetch.continueRequest` 拦截，**只有 `x-kpsdk-cd` 的值不同** |
| A 发（SDK 自己的 cd，拦截但不改） | **201**，业务 JSON（itemId / addToBasketId / addedItemsCount:1） |
| B 发（**全自铸**：我们的 workTime / 随机 id / 我们的 answers / 我们的 duration） | **201**，业务 JSON，购物车角标 **1 → 2** |
| B 发 cd 原文 | `{"workTime":1796875265919,"id":"00003778729ce624da9af9371805c800","answers":[5,25],"duration":0.1,"d":1217,"st":1796875256522,"rst":1796875257739}` |
| 原始记录 | `samples/kasada/otto-2026-12-10/exp13-120044.jsonl`（两发的请求头、cd 原文、前像、响应体） |
| 真样本 | `samples/kasada/otto-2026-12-10/real-cd-samples-verified-5.json` |

**cd 字段语义（从真样本读出，修正 verdict-v3 §6）**
- `d = rst - st`，**不是难度**。
- `workTime = 现在(ms) - d`。
- `id` 每请求随机 32 hex；`answers` 每请求重算。
- `duration` 真客户端 30–200ms，我们 0.1ms，**没有被判定**（B 发照样 201）。

---

## 5. 边界（写死，别扩写）

- **单站**（otto.de）、**单 SDK 版本**（`j-1.2.1020`）、**单端点**（`POST /order/addToBasket`）。不是跨站结论。
- **阈值来源仍是空白**：`score >= 5` 是从 otto 真样本反推的拟合值，不是从脚本或服务端读到的参数。别的站阈值是否相同未验。
- **盐要按站取一次**（一次性、零额度），不是通用常量。
- **仍不是"服务器端无浏览器跑数据"**：这次是浏览器在发请求，只把 cd 换掉了。ct 获取、/tl 载荷、无浏览器时边缘是否放行——全部未验，属另一条线。
- 出口是 AWS 机房（us-west-2），不是住宅；otto 在机房出口上有头 Chrome 3/3 通过。
- realestate 按站方 robots 明确禁止自动化，全程未作候选。
- **不写"Kasada 通用可破"。** 写的是："在 otto 上，用这套方法铸出的 cd 被接受。"

---

## 6. 顺带留下：判决位怎么找（可复用）

页面里的 `window.KPSDK.configure({...})` 直接列出受保护端点清单（含 method / domain / path）。otto 的清单：
`POST /dcs/*`、`GET /p/*`、`POST /cr-report-review/*`、`POST /contact-feedback/feedback`、
`POST /order/addToBasket`、`GET/POST /customer-registration/*`、`GET /wishlist-view/*`、
`POST /wishlist-view/item`、`GET/POST /customer-identity/lostPassword/*`、
`POST /customer-contact-details-emailaddress/change`、`GET /crocotile/tile/data/*`、`GET /suche/*`、`GET /damen/*`。

→ 任何 Kasada 站，先读这个清单再按 robots 筛，就不用猜端点。
注意：这个调用不一定内联在 HTML 里（footlocker / crocs / wizzair 都没抓到内联的），那时要从 bundle 里找，或改用"看哪条请求带了 `x-kpsdk-cd`"来反推判决位。

## 7. 纪律备注（父 11:58 定）

页面级实弹与同会话业务 POST **分别计数**：前者 2 发/出口，后者 20 次/会话，且只在同一次判定内使用。
今天对 `/order/addToBasket` 共发约 12 个 POST（4 个成功 201），属后者。
