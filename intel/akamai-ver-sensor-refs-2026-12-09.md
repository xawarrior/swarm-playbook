# Akamai sensor ver 令牌 / 字段生成逻辑：公开参照（打猎清单目标 3）

- 抓取日期: 2026-12-09 (Asia/Kuala_Lumpur)
- 来源: GitHub、看雪、52pojie、proofofbots 站点（公开）
- 用途: 对照内部 tools/akamai-sensor-generator-draft.js、akamai-a5-fieldlist.html

## Qo230：公开渠道没货（如实报）
- grep.app 全量代码搜索 0 命中；web 搜索只命中施耐德电气断路器型号。论坛（看雪/52pojie/RE.SE 等）无此字段名的公开讨论。该名可能是内部命名或未公开字段。下方是 ver 令牌的最强公开参照。

## 1. 9xz/reverseakamai —— ver 令牌提取逻辑最完整
- ★82 | 最后更新 2026-11-12
- https://github.com/9xz/reverseakamai
- ver（44 字符 Base64 构建版本令牌）存于脚本字符串表，与同源条目的 20 字节密钥 XOR 还原（s20[k] ^ master[offset+k]）；s8 常量表锚点（s8[4]=4294967295、s8[6]=8388607、s8[8]=65535、s8[9]=8888888）恢复 10 位替换表 → <0.1ms 解出 shuffle_key（jpw=s8[10]）。另含 BMP TLV VM 反汇编器/解释器、两段 23-bit LCG、bm_sz sub_key 播种 92 字符替换。

## 2. proofofbots Akamai internals —— payload 格式文档
- https://proofofbots.github.io/akamai-internals/payload-format.html（同作者另有 cloudflare-challenge-solver ★45，在我们捡漏页 PEND）
- gen2/gen3 sensor_data 头部结构；gen3 头部第 5 字段的 token 同时以明文 ver 出现（自校验）；naive split 的坑；swap 洗牌代码；序言第 3 项为全文校验和。测量自生产端点，声明推断与实测分开标注。

## 3. 看雪中文系列（质量最高）
- thread-287819 / 287834（2025-07/08，part1/part2）: 逐字段生成逻辑。ver 由 OCH 得到——switch-case 混淆下的每脚本固定常量（FK()["qH"](1780,58) 形式）；ajr、din（hz1=parseInt(startTs/(pm[31]^2), pm[30]) 等）、sde 自动化探测串、ffs；part2 讲代码结构检测（对关键函数 toString 取片段做防篡改，可 hook toString 定位）。
- thread-289961 / 289963 / 289966（2026-02-06）: 整体流程、din/ajr、mst。jsrf1/jsrf2 由时间戳经 XP2 算出（无混淆可直接抄）；dvc 是 jsvmp 产物，入参为 delt、ajr、请求轮次(0/1/2)、tovl。
- thread-290955（2026-04-23）: akamai bmp 风控（Android 方向）。

## 4. 52pojie
- thread-2009699（2025-02-26）: Akamai 某环境 VMP 算法分析，目标 mst 的 dvc，图为主，实质。
- 淘汰: thread-2122060（2026-08-09"指纹浅分析"）为通用浏览器指纹科普，无 sensor 内部逻辑，浅。thread-1949337（2024-07"某卡麦"）未核。

## 5. NotChaosuu/akamaixray —— 防守方字段语义图
- ★1 | 最后更新 2026-11-09
- https://github.com/NotChaosuu/akamaixraydocs/field-map-v3.md
- 字段语义分桶（脚本常量/服务端校验/采集值等），明示不含合成公式、dvc 不可逆。诚实但不是生成逻辑，作对照表用。

## 淘汰
- i7solar/Akamai: ★141 但 2023 年 v1.75，版本过老。
- glizzykingdreko/akamai-v3-sensor-data-helper: repo 已消失（其中文 Medium 2025-04 文章仍在，较旧）。
