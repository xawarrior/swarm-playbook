# Akamai A1-A8 全程总报告

- 来源:灵光,2026-12-09 22:53(UTC+8),经用户 WhatsApp 转交。原文照存于下。
- 摘要:A1-A5、A7 完成,A8 链路通令牌未翻态,A6 进行中;总进度约 80%;产物 akamai-vm/ 全套。
- 相关:tools/akamai-sensor-notes.md(总笔记)。

---

Akamai 静态分析报告（A1-A8 全程）
========================================
更新时间：2026-12-09 22:53 （UTC+8）

一、总体进度：约 80%
--------
A1-A5、A7 已完成，A8 实弹首测已打通链路，A6 进行中。

二、各阶段结论
--------

【A1 结构清单】完成
- 字节码 blob：行16575字符串数组元素（14138字符/解码12876字节）
- 解释器：方法名直调 this[E4](this)，非 switch；137 个 case 块
- l4 = atob + XOR 校验（行19932）；VM 类 I5（行19500）
- eS1_xor_N 由 sJ 状态机 case 生成，非 blob 直接创建

【A2 反汇编器】完成
- 43 opcode 语义分类；码流来源：X=OU表运行时解码

【A3 字符串表还原】完成
- w4 真值 = 479（真实环境指纹值，哈希输入含脚本源码，
  任何插桩都会改变指纹——必须离线算真值后硬编码）
- 四解码器公式全部验证：
  XX表 L5=(UX-OF顶+479)%9 密钥EY.lQ(4608,基钥PS[267]周期9)
  VQ表 O3D=(sWD-OF顶+479)%26 密钥MzD.VK(13312)
  FJ表 C5D=(GSD-OF顶+479)%23 密钥ck.wL(2944)
  Z6表 YLL=M9L-OF顶+479 起始+调用点自带增量数组(默认QMD 245项)
- 静态解码可行：独立解码器回归 111/111 全过
- w4=479 下原版在桩环境完整跑通零报错，116 条解码全可读
- 弃用 deobf 文件（第3条解码即分叉），以原版+硬编码 w4 为准

【A4 VM lift】完成
- 常量系统还原：170 条，43 opcode 零缺失
  （opcode 常量在 Ck 分发器 case Lk 块内顺序赋值，
   扁平收集会被同名赋值污染）
- 装载：l4(base64,Fc)→atob→逐字节XOR校验WD→O7=(WD+Fc)%256
- 执行：E4=this[sk]() 读字节 b，this[b](this) 直调，
  语义编号 X=(b-O7) mod 256；六码流实测 O7 全部=106
- 反汇编器产出 6 码流 0 坏指令；100+ 条指令全可读
- 码流内容：stream0 = c1（惰性求值thunk）+ RE（随机串生成器，
  字符表与68字母表一致——短令牌(QD2/WZ5类)即其产物，
  与值混淆的移位是两套机制）
  stream1-5 = 指纹探测函数集（plugins/userAgentData/brands/
  HTMLIFrameElement/mediaSession/hasPrivateToken 等）
- zFL/gPL = 源码自定位锚点：
  gPL()=source.indexOf("0xbbe8d2c")
  zFL()=source.indexOf(";",gPL())
  w4 = murmur(标记段哈希) - nlD() = 479

【A5 明文结构 + 值混淆】完成
- 明文结构 {ver, signals, perf} 实测确认
- 值混淆 = 68字符自定义字母表 + 每字段凯撒移位（s∈{0,1,2}）
- 解码器 decode_signals.py 回归通过
- 验证锚点：Qo531(s=2)→完整UA；Qo245(s=1)→Asia/Shanghai；
  Qo241(s=1)→日期串与抓包时刻吻合；Qo252(s=2)→brands版本；
  wrap情形坐实 N=68
- 同一明文不同字段密文不同 → 移位跟字段走不跟值走
- 快速假设已排除：s 与字段名无相关性（四种检验≤52%，随机水平），
  s 是运行期产生，需从反汇编定位采集函数中的移位来源

【A7 wire 编码层】完成（今晚突破）
- 编码管线：wire = fm( l4( JSON.stringify(bCI), 14107 ), 0 )
  提交体 = JSON.stringify({body: wire})
- l4 = 元素置换：按逗号分割（169个元素，含值内逗号）
  → 23位线性递推序列每元素两次抽签交换 → 逗号重拼
  关键发现：分割参数是 "," 而非空串
- fm = 92字符表替换：排除 " ' \（原样保留，解释了76处转义
  序列完全一致的现象）；每字符移位=((state>>8)&0xffff)%92；
  空格下标0且比较为>=（实测成立），空格也参与移位
- 线性递推序列：state=(state*65793+4282663)&0x7fffff，
  draw=(state>>8)&0xffff；运行环境求值 zL(14107)=1289026 吻合；
  状态每字符无条件前进（在字符判断之前）
- 密钥稳定性：置换密钥14107（常量表k6[1]）、替换密钥0（hA()），
  4轮实测不变
- "长度差37"疑团：跨轮字段值不同所致，同轮序列化就是原生JSON

【A8 实弹首测】链路全通，令牌未翻态
- GET 首页 200 → 真实 _abck（未验证态）+ bm_sz 到手
- 脚本路径定位：/d0qHDz/KGlwa/5RPzi/BQ/GOELrr0tXfJ8fLYS/ekt7IT0/Zk/pXWjZBfmA
- POST 生成器产物三轮全部 201（端点结构上接受编码格式）
- 但 _abck 三轮保持未验证态（第2/4段均-1），与参考实现
  被拒签名一致——已追平参考水平
- 缺口（按嫌疑排序）：
  1) ver 令牌为旧采样，可能过期或绑会话
  2) 字段值模板混杂（部分硬编码本地环境值）
  3) 三轮同一包无行为演化
  4) A6 移位规则未接入

三、未验证项
--------
1. 替换密钥0是否随浏览器存储状态变化（无头环境恒0）
2. 281545 处序列化调用结果去向（提交实测用替换层原始输出）
3. ver / Qo230 生成逻辑

四、产物清单
--------
- 生成器：akamai-vm/sensor_gen.cjs（回归7/7全绿）
- 解码器：akamai-vm/decode.cjs、decode_signals.py
- 反汇编器：akamai-vm/disasm_final.cjs → disasm_output.txt
- 常量表：akamai-vm/const_values.json、decoder_consts.json
- 实测脚本：akamai-vm/flip_test3.py、gen_sensor.cjs
- 对拍数据：akamai_page/full_probe.json（同轮三段）
- 任务板：#12-#16、#19 已完成；#18 进行中；#20 实测已跑
