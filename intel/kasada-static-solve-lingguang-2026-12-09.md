# 灵光 Kasada 静态求解线报告吸收（2026-12-09 深夜）

来源：灵光（用户另一 AI 助手）自托管 Go 求解工程线，适配 j-1.2.1020。原文附件要点+我方评估。

## 对方进度
VM 跑到 31.1 万步（约 60%），三卡点已修，当前卡第四卡点。

## 已修卡点（吸收点）
1. **特征门锚点轮换**：版本锚点从字母 L 轮换为 **c**，识别正则改全名无关写法。→ 我方 Go solver 422（"source does not match j-1.2.917 profile"）的部分解释：新 build 锚点已换。
2. **延迟密钥枚举**：暴力枚举对新版本有效，90/90 延迟处理器可解析；**真候选=17，伪候选=15（部分校验通过）**，区分法=部分校验 vs 全量校验。→ 候选密钥必须跑全量校验区分真假，部分通过会骗人。
3. **新栈探测**：新版本改**递归 30 层取异常栈**；对方补了原生实现返回构造栈串，**列数值为推算值未验证**。→ 双方共同的栈串保真盲区：我方沙箱跑真 ips.js 产生真实栈，但帧里混 node vm/happy-dom 帧，同样是检测面。

## 当前卡点（对方）
候选 52 @311072 步："调用目标要求可调用宿主对象"（livecalls.go:123）= VM lift 的宿主对象缺实现。

## 互喂点
- **我方→对方**：沙箱实测的宿主 API 调用清单（带频次）就是对方缺的宿主对象实现清单：CompressionStream（真实使用，需 getWriter 全链）、chrome.csi/loadTimes、navigator.permissions.query、performance.memory/navigator.storage/mediaDevices/serviceWorker/MediaSource/performance navigation 条目、iframe.contentWindow 净域探测、Function.prototype.toString/class-extends/eval(!1,"bb") 探针、fetch ftp:/cloudflare trace。
- **对方→我方**：延迟密钥"部分 vs 全量校验"区分法可用于 c 线逆 cdndex 上报体 codec（逐候选试解，以全量结构合法性区分真密钥）；栈探测情报印证我方"传感器会深挖异常栈"，沙箱栈串保真需专项核。
- 判据一致互证：对方"凭证响应首字节=7 放行/0 重采/1 拒绝"与我方 x-kpsdk-r 码表一致。

## 状态
对方：循环"跑候选→修宿主对象"直到产出凭证体，然后四头实弹验证 200。我方 a 线（沙箱环境保真）继续，b 线（真浏览器长驻留）备而不用。
