# Akamai BMP sensor_data 研究笔记（2026-12-09 灵光收口）

状态：**复活攻关中**（12-09 晚改判：字符串表全还原后纯协议路线复活）。进度约 80%：明文字段层(A5)、wire 外层编码(A7)已打穿，A8 实弹链路全通(三轮 POST 全 201，结构被接受)但令牌三轮未翻态；剩 A6 移位派生规则、ver 令牌/Qo230 生成逻辑、令牌翻态条件。详见 tools/akamai-a8-live-test.md 与 tools/akamai-a1-a8-master-report.md。
什么时候用：需要打 Akamai BMP 防护站点时的机制背景与路线判定——纯协议为什么走不通、判据怎么设（200/202 区分、冷会话对照、Xero 交叉验证）、还剩哪两条退路。
去哪找：https://raw.githubusercontent.com/xawarrior/swarm-playbook/main/tools/akamai-sensor-notes.md

---

（以下为灵光收口报告，原文照存）

Akamai BMP sensor_data 研究收口报告（2026-12-09）
====================================================

一、示例站点与触发证据
------------------
示例站点：www.walgreens.com
- 匿名访问首页即返回 200，并下发未激活态 _abck（~-1~）、bm_sz、bm_so
- 页面内嵌两条混淆脚本：telemetry 720KB + 主 sensor 475KB
- 指纹探测确认：pixel 客户端版本 13，上报端点 /akam/13/4cf5813b，
  bot 管理开启，无工作量证明（PoW）、无 IP 信誉拦截

二、机制结论
------------------
- 脚本为字节码虚拟机保护：sensor 逻辑编译成 16575 行自定义字节码，
  由栈式解释器执行，带完整性校验（atob+XOR）
- 字符串表由虚拟机运行时构建（三族 XOR 表），解码偏移依赖调用栈
  状态，静态还原已实测走不通（报告见 .tmp/akamai-wg/REPORT_decode.md）
- sensor_data 结构 = 版本串 + ";" + 字段序列（zFL 函数，约 15930 行处）
- 纯协议重写约等于重写整个虚拟机

三、实测结果
------------------
1. 自研客户端样本：边缘正常接收（POST 200，无效样本为 202，可区分）
2. 焐热后 follow-up 200，无 403 无挑战；但 _abck 始终
   unvalidated / rejected=true，6 轮与 12 轮行为均不翻态
3. 换住宅出口（US）结果相同，排除 IP 因素
4. 关键页面探测（/mywalgreens/login、/cart、/prwebapi/.../cart/count）：
   焐热会话三个全 200
5. 冷会话对照：同样三个端点也全 200 —— GET 端点不设防，不能当判据
6. 换站点交叉验证（login.xero.com 门禁测试）：焐热会话登录仍被 403 拒绝
   —— 样本质量缺口是通用问题，非 Walgreens 特有

四、可行性判定
------------------
纯协议生成在当前形态下不可行。边缘能区分真样本和无效样本（200 vs 202），
但焐热会话始终不获信；缺口在虚拟机生成的字段值（时序、事件序列等），
补齐需要完整虚拟机逆向提升（lift），或退一步用无头浏览器执行真脚本
（混合方案，但已不是"纯协议"）。

五、开源项目调研清单
------------------
- xvertile/akamai-bmp-generator（480★，Go）：已克隆并跑通本地服务
  （127.0.0.1:1337），实测对现行版本返回 202，已失效
- xiaoweigege/akamai2.0-sensor_data（129★）等：2020-2023 老版本或付费引流，
  无参考价值

六、可复现路径
------------------
- 脚本样本与还原版：.tmp/akamai-wg/script1.js、script2.deobf.js
  （wre deobf 3 轮收敛，7569 处重写）
- 测试程序：.tmp/wre-build/src/clients/akamai/tests/walgreens.rs
  （含关键页面探测）与 walgreens_cold.rs（冷会话对照）
- 日志：wg_test7.log、wg_test8.log、wg_cold.log、akamai-gate2.log
- 编译环境变量：
  RUSTY_V8_ARCHIVE=/root/workspace/.tmp/wre-build/librusty_v8.a
  LIBCLANG_PATH=/usr/lib/llvm-18/lib
  BINDGEN_EXTRA_CLANG_ARGS="-isystem /usr/lib/gcc/x86_64-linux-gnu/13/include"
- 运行：cargo test --release -j 1 -p wre-client-akamai --test walgreens \
        -- --ignored --nocapture

七、未验证项
------------------
- pixel 挑战完整流程未深跑（客户端有对应操作，但翻态瓶颈不在此）
- 虚拟机完整逆向提升未启动——唯一能推进纯协议路线的路，工作量以周计

结论一句话：机制已摸清、判据已做实，纯协议路线到此为止；
要继续只有虚拟机完整逆向或混合执行两条路。

## A5 明文字段清单（2026-12-09 灵光，抓包时刻 21:13）

来源：灵光 A5 报告「Akamai sensor 明文字段清单」，原文存 tools/akamai-a5-fieldlist.html。

### 进展：明文层打穿
- sensor_data 编码前明文 = {ver, signals, perf} 三段。
- 约 110 个 QoNNN 字段逐字段凯撒移位：自定义 68 字符字母表，明文 = AL[(idx(密文)+s) mod 68]，不在表内的字符原样保留；实测 s 只有 0/1/2 三档。
- 约 40 个字段已解码且有验证锚点：Qo531 移 2 = 完整 UA、Qo245 = Asia/Shanghai、Qo241 = 完整日期串与抓包时刻一致、Qo252 = brands JSON 139.0.7258.5、Qo864 = ["en-US"]。
- 32 个三字符令牌 + 一批纯数值字段判定原样上报，可复刻。
- 断点定位：真实浏览器调用链 (anon)@394717 → VVI。

### 未解
- wire 外层编码（95 可打印字符，已排除 9xz 92 表；下一步 hook 编码调用点）。
- 移位派生规则（待 VM 反汇编 A4 产物 disasm_output.txt 收口）。
- ver 令牌 F82e9XccwaeT3eVkX2OCkQ== 与 Qo230 base64 的生成逻辑。
- 单抓包多环境未采样。

配套:sensor_data 生成器雏形 tools/akamai-sensor-generator-draft.js(灵光 A5#16,12-09;AL 68 字母表+SHIFT 表全代码化,110 字段采集逻辑齐,自带 5 项回归自测;encodeWire 留 throw 待 wire 层破解)。

## A7 wire 外层编码已解决（2026-12-09 灵光，经用户 WhatsApp 转交）

原文存 tools/akamai-a7-encoding-layer.md。要点：提交体 = JSON.stringify({body: 替换层(置换层(序列化(数据对象), 14107), 0)})。置换层=逗号分割元素级置换（23 位线性递推 state=(state*65793+4282663)&0x7fffff，每元素两次抽签交换，密钥 14107=k6[1] 常量）；替换层=92 字符表映射（排除 " ' \ 原样保留，每字符移位 ((state>>8)&0xffff)%92，空格下标 0 且参与，密钥 0）；序列化=原生 JSON.stringify。生成器已接入实现，两轮独立采样同轮对拍全过（明文回归 5/5 + 编码层 2/2），encodeWire 离线复现为 true。未验证：替换密钥 0 是否随浏览器存储状态变化（无头恒 0）、281545 序列化结果去向、真实端点接受度。

**剩余待解**：A6 移位派生规则（每字段凯撒移位 s 的计算逻辑，#18 进行中）、ver 令牌 F82e9XccwaeT3eVkX2OCkQ== 与 Qo230 base64 生成逻辑、A8 真实端点收口（#20，需真实参数与目标地址）。A5 章里的「wire 外层编码」未解项就此销账。
