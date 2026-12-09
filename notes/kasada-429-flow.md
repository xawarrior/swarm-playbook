# Kasada 429 二段挑战(iframe/postMessage)流程消化笔记

- 日期:2026-12-09。来源:disasm.dev 公开 Kasada 文档(全文归档在 intel/kasada-disasm-doc.md,含原文 URL)。
- 对接现有资产:本笔记对照 tools/kasada-pjs-notes.md(灵光 12-09:p.js 字符串层全还原、PoW v2 生成器就绪、卡在 429 后二段挑战 iframe 消息循环)。
- 性质:disasm 是商业 solver(ksd.antibotapi.com,/tl 计费、/cd 免费),文档公开的是**协议形状与消息流**,不含 ips.js 载荷算法本身;其 "/tl 求解" 黑盒等价于我们要自研的部分。机制参照价值高,代码不可直接取用。

## 一、完整消息流(被 429/403 拦下之后)

记号:`base` = 传感器路径,即拦截页里 `<script src="/<GUID1>/<GUID2>/p.js">` 中 /p.js 之前的部分;传感器端点都挂在 base 下。

1. **探测拦截**:响应 403 或 429,页面加载 `base/p.js`(有些站每页都加载,流程相同)。
2. **`GET base/mfc`**:响应头 `x-kpsdk-h` 留存——之后打受保护请求要带上(来自自己的 /mfc,不是别处的)。
3. **`GET base/fp?x-kpsdk-v=<VERSION>`:这是 iframe 环节的关键一步**。
   - 必须**作为一次 iframe 导航**发出;它固定回 **429**(文档明说 this is normal)。
   - 429 响应体是一段 JS,核心动作:
     `window.parent.postMessage('KPSDK:MC:<im>:<x>:<y>', '*')`
   - 从该 postMessage 载荷取两样:`x-kpsdk-ct` 响应头 + 体里的 `im` 值(`KPSDK:MC:` 之后到下一个 `:`/`'`/`"` 为止的字符)。
   - `VERSION` 是站点在用的 SDK 版本(形如 `j-1.2.657`),从站点自己的 p.js 请求里读,会变动。
4. **拼 ips.js 链接**:`base/ips.js?KP_UIDz=<CT>&x-kpsdk-v=<VERSION>&x-kpsdk-im=<IM>`,用**同一会话(cookies+代理出口)**取脚本。脚本绑定取它的会话,换会话取则载荷被拒。
5. **求解 /tl 载荷**(disasm 是 POST 脚本给 ksd.antibotapi.com/tl;我们这条线是自研/灵光 VM 路线)。返回一组 `x-kpsdk-*` 头 + base64 载荷,解码后原始字节以 `0x00 0x02` 开头。
6. **`POST base/tl`**:HTTP/1.1、`application/octet-stream`、原始字节;只带 `x-kpsdk-ct`、`x-kpsdk-dt`、`x-kpsdk-im`、`x-kpsdk-v`(求解方返回的),client hints 按 Chrome 真实顺序混插,`referer` 是第 3 步的 /fp URL。传感器接受时回 `{"reload":true}`。
7. **留存新令牌**:/tl 响应头里的**新** `x-kpsdk-ct`(之后一律用新的,发旧 ct 是"载荷对但仍失败"的最常见原因)和 `x-kpsdk-st`(传感器时钟,毫秒)。
8. **每个受保护请求带 PoW**:头 `x-kpsdk-cd`,值是 JSON 串,字段序就是值的一部分(**不得 parse 后重序列化**):
   `{"workTime":<ms>,"id":"<32hex>","answers":[..],"duration":<ms>,"d":<难度>,"st":<st>,"rst":<ms>}`
   请求头组合:`x-kpsdk-ct`(新)+`x-kpsdk-h`(自己的 /mfc)+`x-kpsdk-v`+`x-kpsdk-cd`;头序与 /tl 那一发不同(accept-language 上移、cd 夹在 v 与 user-agent 之间、无 sec-fetch-storage-access)。浏览器在这一发只送单 locale(如 `en-GB`),不是完整列表。
9. **纪律**:cd 一请求一铸,复用即穿帮;载荷只在会话过期时重解;ips.js 几天内有效,旧脚本 502,先重取脚本再排查。

## 二、涉及的前端对象与端点清单

| 对象/端点 | 角色 | 要点 |
| --- | --- | --- |
| `base/p.js` | 加载器/拦截页脚本 | src 路径定义 base;version 从它的请求读 |
| `base/mfc` | 握手第一步 | 下发 `x-kpsdk-h`(受保护请求要带) |
| `base/fp?x-kpsdk-v=` | **iframe 导航**,固定 429 | 体内 `window.parent.postMessage('KPSDK:MC:...','*')` 下发 `im`;响应头给 `x-kpsdk-ct` |
| `window.parent.postMessage` / `KPSDK:MC:` 消息 | iframe→父页通道 | 载荷格式 `KPSDK:MC:<im>:<x>:<y>`;`im` 是拼 ips.js 链接的三要素之一 |
| `base/ips.js?KP_UIDz=&x-kpsdk-v=&x-kpsdk-im=` | 传感器脚本(每请求生成、互不相同的 VM) | 绑会话;base64 原样,不得重排 |
| `base/tl` | 载荷提交口 | octet-stream;接受回 `{"reload":true}` 并换新 ct、给 st |
| `x-kpsdk-*` 头族 | 会话凭证 | ct(会轮换)/dt/im/v/h(自 /mfc)/cd(每请求新铸);r/dv/fc 空串≠缺席,不要乱补 |
| PoW JSON(workTime/id/answers/duration/d/st/rst) | 每请求过路费 | 按站加盐(domain 错=形状对但站点拒,不报错);键序参与取值 |

## 三、客户端必须自己构造/提交的数据

- ips.js 链接三要素:`KP_UIDz`(=/fp 的 ct)、`x-kpsdk-v`(版本)、`x-kpsdk-im`(/fp postMessage 里的 im)。
- /tl POST:解码后的载荷原始字节 + 四个头(ct/dt/im/v)+ 与 UA 一致的 sec-ch-ua(按 Chrome 版本生成,含每版变化的假 "Not A Brand" 项)+ referer=/fp URL。
- 受保护请求:新 ct + h + v + 新铸 cd;UA 必须是 Windows 桌面 Chrome(Mozilla/5.0 (Windows NT 开头、Chrome/≥100、Safari/537.36,非 Edge/Opera/Vivaldi/Brave/Yandex/三星/移动),payload 描述的机器、语言、时区要与请求自洽(disasm 的 ip 字段只用于定载荷时区,缺省 Europe/London)。
- 主机口径:/tl 认 `ips_link` 的 host(发脚本的),cd 认 `domain`(受保护 API 的),两者常不同(Twitch:k.twitchcdn.net vs gql.twitch.tv)。

## 四、文档给出的关键代码/算法细节

- postMessage 载荷样例:`KPSDK:MC:AALVrtI5A_dxWNuz...G6I:D1gEBXBUXVxYQg:F142AkFRRE1F`——三段冒号分隔,第一段即 im。
- /tl 载荷起始字节 `0x00 0x02`;CT 形如 `2:AAB...`(base64 解码可见 "transport-token" 字样)。
- cd 样例字段:workTime、id(32 hex)、answers(数值数组,灵光实测见过 [2,11])、duration、d(难度)、st、rst;disasm 的 /cd 接受可选 `work_time`(声称完成时刻,传感器时钟),缺省=st。
- 文档附 Go/Python/JS 三语 solvePayload/solveProofOfWork 参考实现(只是调他们 API 的客户端,机制价值在请求/响应形状,已归档)。

## 五、对照我们的卡点(12-09 晚状态)与下一步启发

- 灵光链路(p.js 字符串全还原、PoW v2 对拍一致、ct+cd 齐)实测仍 429、回 981 字节二段挑战页,加载器报 "no spare child realm for an iframe" 后挂起——**disasm 文档正好补上了这块拼图:二段挑战的 iframe 就是 /fp 导航,它固定 429 并用 postMessage('KPSDK:MC:...') 向父页交 im**。我们环境里缺 iframe realm,等价于这条消息没人接,加载器自然一直等。
- 下一步候选(按文档推):① 给执行环境补 iframe 子域/或手工模拟 /fp 导航并代答 postMessage(自己当 parent 收 KPSDK:MC),让加载器的"重新问询"闭环;② 纯协议路线可以绕过加载器:手工走 mfc→fp(取 ct+im)→ips.js→自解载荷→/tl,根本不需要 iframe 存在——这要求 ips.js 载荷自解(VM 路线,与 v9-VM 道汇合);③ 注意 ct 轮换纪律(/tl 之后用新 ct)与 cd 不重用,这两点我们发射脚本已具备。
- 未验证标注:以上 ①② 均为按文档推断的方案,未实测;disasm 文档面向自家 API,未描述"无 iframe 时传感器是否接受纯协议 /tl 提交",需实测确认。
