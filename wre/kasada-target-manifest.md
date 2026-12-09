# wre × Kasada target manifest

- 日期:2026-12-09。维护:攻坚道。配套:tools/kasada-pjs-notes.md(灵光 p.js 机制)、intel/kasada-disasm-doc.md(disasm.dev 全文归档)、notes/kasada-429-flow.md(429 流程消化)。
- wre = web-re-toolkit(github.com/proofofbots/web-re-toolkit,Rust+V8,132★)。产物两个二进制:`wre`(CLI)与 `wred`(sidecar 守护,供各语言 client 驱动)。
- 构建入口:Colab 笔记本 Drive `wre-build-1209.ipynb`(id 1HRDIv9TyAsElOyjSD9nJjpWiLxvhfH7N),冷启动 cells 已补齐(clone→rustup→cargo fetch/V8→build→smoke→scp)。

## 目标站点与端点

标定站:realestate.com.au(受保护端点 /buy)。Kasada 传感器路径 `base = /<GUID1>/<GUID2>`(从拦截页 p.js 的 src 读)。

| 端点 | 方法 | 作用 | 输入 | 输出(要留存的) |
| --- | --- | --- | --- | --- |
| `base/p.js` | GET(页面加载) | 加载器 | — | SDK 版本 `x-kpsdk-v`(形如 j-1.2.xxx,从它的请求读) |
| `base/mfc` | GET | 握手一 | 会话 | 响应头 `x-kpsdk-h` |
| `base/fp?x-kpsdk-v=` | GET(**iframe 导航**,固定 429) | 握手二 | 会话 | 响应头 `x-kpsdk-ct`;响应体 `window.parent.postMessage('KPSDK:MC:<im>:..','*')` 里的 `im` |
| `base/ips.js?KP_UIDz=<ct>&x-kpsdk-v=<v>&x-kpsdk-im=<im>` | GET | 传感器脚本(每请求生成,绑会话) | 同会话同出口 | 脚本原文(base64 不得重排) |
| `base/tl` | POST(application/octet-stream,HTTP/1.1) | 提交载荷 | 载荷原始字节(0x00 0x02 开头)+头 ct/dt/im/v,referer=/fp | `{"reload":true}`;**新** `x-kpsdk-ct` + `x-kpsdk-st`(传感器时钟 ms) |
| 受保护端点(如 /buy) | 原方法 | 业务请求 | 头:新 ct + h + v + 每请求新铸 `x-kpsdk-cd` | 业务响应 |

## 输入清单(wre 要吃到什么)

- 会话:cookies + 固定出口(住宅/机房按验枪纪律;kasada 机房/脏 IP 全 429,住宅可过,见换IP总表能力矩阵卡)。
- UA:Windows 桌面 Chrome(Mozilla/5.0 (Windows NT …,Chrome/≥100,Safari/537.36;非 Edge/Opera/Vivaldi/Brave/Yandex/三星/移动),配同版本 sec-ch-ua。
- accept-language:完整列表(tl 那一发);受保护请求那一发浏览器只送单 locale。
- /fp 取的 ct+im;/mfc 取的 h;ips.js 原文。
- (自研路线)ips.js 的 VM 载荷解:走 v9-VM 道/wre 的 discover-probe-lift;disasm 的 /tl 是付费黑盒,只参照协议形状。

## 输出清单(wre 要交出什么)

- `x-kpsdk-ct`(新)、`x-kpsdk-st`、`x-kpsdk-h`、`x-kpsdk-v`。
- /tl 载荷原始字节 + 提交头序(ct/dt/im/v,client hints 按 Chrome 真实顺序混插)。
- 每请求一个 `x-kpsdk-cd` JSON 串(workTime/id/answers/duration/d/st/rst;键序参与取值,不得 parse 重序列化;不得复用)。

## 与 VPS 二进制的对接方式

- VPS:206.217.141.91(root)。二进制路径 `/root/wre`、`/root/wred`(笔记本最后一格 scp 上去,密钥 /tmp/id_wre 由用户侧注入,非仓库资产)。
- 调用约定(上游文档):client 按 `WRE_BINARY` → `WRE_WRED` → 工作目录向上找 `target/release/wred` → PATH 的顺序定位二进制;驱动 wred 走 sidecar 协议(op schema 在仓库 wre-client)。
- 本地直接用 CLI:`/root/wre <subcommand>`(deobfuscate / mount / vm discover / probe / lift / payload 等,smoke.sh 覆盖 CLI 面)。
- 纪律:VPS 二进制与 Colab 构建产物同源同 commit;复活后先重新 scp 再验收,不用旧二进制冒充新构建。

## 验收标准(复活后照单验收)

1. **CLI 3/3**:smoke.sh 全程跑通,CLI 端到端三项(deobfuscate/mount+hash、VM discover+probe+lift、payload round-trip+diff)全过,无 skip 无 FAIL。
2. **JA3/JA4 逐字一致**:wre 出口请求的 JA3 与 JA4 指纹串,与**同版本真 Chrome** 当场取的真值逐字符对拍一致(不预写死参考串,随 Chrome 版本漂移,验收时现场取真值)。
3. 构建可复现:全新 Colab VM 从第一格跑到 smoke.sh 通过,中途无手工补丁。
4. 以上全部实测,不许凭构建成功代验收;任何一项不过即未复活,状态写回总表对应卡。

## 已知卡点(12-09 晚,来自 kasada-pjs-notes.md)

- 灵光链路(p.js 字符串全还原、PoW v2 1.2M hash/s 对拍一致)带 ct+cd 仍 429,回 981B 二段挑战页;加载器报 "no spare child realm for an iframe" 挂起 = /fp 的 postMessage 没人接(disasm 文档已确证该环节)。
- 待补:postMessage 应答器/iframe 子域环境,或纯协议绕开 iframe(手工 mfc→fp→ips.js→/tl)。
- 未验证情报:PoW 疑似只查存在不验真(未实测,验收时顺带验)。
