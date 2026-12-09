# Kasada p.js 静态分析笔记（2026-12-09 灵光）

状态：**机制突破 / 临门一脚**（字符串层完整还原；PoW v2 已验证；校验参数已定位来源，待抓取。不是已攻克）。
什么时候用：打 Kasada 防护站点（如 realestate.com.au）时的机制背景与 PoW v2 实现——校验参数不在脚本里、由 /mfc 挑战进行中的响应头下发（疑似 x-kpsdk-c），本地 PoW 生成器已就绪（与参考实现对拍一致，1.2M hash/s）。
去哪找：https://raw.githubusercontent.com/xawarrior/swarm-playbook/main/tools/kasada-pjs-notes.md

---

（以下为灵光静态分析报告，原文照存）

Kasada p.js 静态分析报告
========================================
分析对象：realestate.com.au 挑战页加载脚本 p.js（反混淆后约 165KB）
分析时间：2026-12-09
状态：字符串层已完整还原，凭证来源已定位

一、混淆形态
----------------------------------------
1. 脚本为字节码虚拟机形态，所有字符串运行时解码，静态搜索 64 位十六进制串 0 命中。
2. 字符串流已完整还原：解码函数 fn(v12, 字符表"QiThrj<...26n", 43) 生成码点数组，
   字符 = fromCharCode(v39 & 0xFFFFFFC0 | v39*41 & 63)。
   全量 74701 个码点已导出（pjs_stream.txt，约 119KB）。

二、脚本内置常量（重要排除项）
----------------------------------------
脚本内仅两个 64-hex 常量：
  * 0f44a7cde3661c88ea0675ee045d307720919bc2a20d6b7d777aea1738f69a9
    上下文："/mfc response was missing one or more headers"
  * fbb34458...（KP_IC:// 上下文）
判定：两者均为校验用固定常量，不是会话校验参数。

三、关键字命中情况（全部命中）
----------------------------------------
tp-v2-input、workTime、answers、kpsdkCt/kpsdkCd、
x-kpsdk-ct/x-kpsdk-cd、serverTime、duration、/mfc

四、凭证来源结论（本次核心发现）
----------------------------------------
1. 校验参数不在脚本内。运行时由 /mfc 接口响应头下发。
   脚本原文校验逻辑："/mfc response was missing one or more headers"。
2. 服务器通过 access-control-expose-headers 暴露的头清单：
   x-kpsdk-ct, x-kpsdk-r, x-kpsdk-c, x-kpsdk-h, x-kpsdk-fc
   校验参数大概率位于 x-kpsdk-c（历史协议中该头承载工作量证明参数）。
3. /mfc 接口行为实测：仅在挑战进行中返回 200；
   挑战结束后无论带不带凭据、强制刷新、换地址参数，一律 304 空响应。

五、工作量证明格式（v2，已验证）
----------------------------------------
seed = sha256("tp-v2-input" + ct前16字符 + ", " + work_time + ", " + id + ", " + salt)
链式哈希：sha256("{candidate}, {current}")
评分：score = 2^52 / (前13个nibble值 + 1)，需 ≥ difficulty / count
默认参数：difficulty=10.0、count=2、CEILING=10_000_000
Proof JSON：{workTime, id, answers, duration, d, st, rst}
本地生成器已实现并与参考实现对拍一致，速率约 1.2M hash/s（2 核）。

六、后续方向
----------------------------------------
在测试框架沙箱内记录 loader 执行期间的 /mfc 响应头（挑战进行中的瞬间），
即可取得校验参数；随后生成与实测脚本均已就绪。

七、素材定位
----------------------------------------
反混淆脚本：p.deobf.js
解码字符串流：pjs_stream.txt
虚拟机函数清单：vm-discover-p.json
动态挂载日志：pow-hooks.jsonl
进展记录：pjs-findings.md
