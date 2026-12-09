# px-cloud v9 shuffle 密钥派生（2026-12-09 21:28-21:29 +08）

状态：**已解决，字节级往返验证通过**。

**一句话结论：v9 没有换 shuffle 算法，只是把 sts 从"服务端下发"换成了硬编码默认常量 `"1604064986000"`。整个派生链和经典代际（unobpx 记录）逐字节一致：用 dfp 仓库里 bootbarn v9 的真实抓包做样本，解码出完整 JSON、再重新编码，与抓包原文 940 字节完全相等。px-v9-plan.md 里"密钥派生变了、2-6h 硬骨头"的判断作废——实际答案不到 1 小时就验证了，是"没变"。**

## 验证证据

- 样本：dfp-redteam-human-px `artifacts/px-posts.json` 第 1 条（bootbarn，appId=PXJeSgWPZK，seq=0，uuid=9e02dcd0-d525-11f1-a700-779d2a35cf85，payload 940 字符）。
- 解码：去交织 → base64 → XOR 0x32 → 得到 689 字符合法 JSON（`[{"t":"HwFlBVpqYTI=","d":{18 个键}}]`）。
- 结构验证：20 个插入字符按计算位置逐一取出，正好按序拼出 shuffle key `G^S}DNK8DNa>D`K}GK77`。
- **往返验证：重新编码（XOR 0x32 → base64 → 计算位置 → 散布插入）与抓包原文逐字节相等。**

## 完整派生链（伪代码，encode 方向；decode 即逆操作）

```
常量:
  XOR_KEY   = 0x32            // 50，传输 XOR，十年未变
  STS_CONST = "1604064986000" // v9 硬编码的默认 sts（经典代际的服务端下发缺省值）
  KEY_MAT   = xor_each_byte(base64(STS_CONST), 10)
            = "G^S}DNK8DNa>D`K}GK77"        // 20 字符，本部署恒定

输入: plainJson, uuid（POST 的 uuid 参数，v1 UUID）

1. x     = xor_each_byte(plainJson, 0x32)
2. B     = base64(x)                        // 标准 base64，含 '=' 填充
3. r     = xor_each_byte(base64(uuid), 10)  // 位置矩阵，36 字符
4. positions:                                // 20 个插入位置
   for i in 0..len(KEY_MAT)-1:
     row = floor(i / len(r)) + 1
     col = i % len(r)
     pos = r[col] * r[row]                  // 字符码相乘
     if pos >= len(B):
       pos = floor(pos / maxVal * (len(B)-1))   // maxVal = 同式全 i 的最大值
     while pos in positions: pos += 1       // 碰撞递增去重
5. sort(positions)                          // ⭐ 排序后按序对应 KEY_MAT 字符
6. 散布填充：final[sorted_pos[i]-1] = KEY_MAT[i]（1 基），
   其余槽位按序填入 B 的字符
7. payload = final，作为 form 字段 payload= 发出（urlencode）
```

decode：按 sorted_pos 从大到小 pop → base64（补 '='）→ XOR 0x32 → JSON。

## v8→v9 到底改了什么

| 项 | 经典代际（unobpx 记录） | v9（bootbarn 实测） |
|---|---|---|
| sts 来源 | 服务端下发（init.js 内联或 OB 响应），缺省 "1604064986000" | **POST 参数里不再带 sts，客户端直接用缺省常量** |
| shuffle key | xor(b64(sts), 10)，随 sts 变 | 恒定 `G^S}DNK8DNa>D`K}GK77`（20 字符） |
| 位置矩阵 | xor(b64(uuid), 10) | 不变 |
| 位置算法 | r[col]*r[row] → 线性映射 → 碰撞递增 | 不变 |
| 插入语义 | 排序后按序插入 | 不变（本轮确认是"排序+按序散布"，unobpx 的 Go 注释没写清这层） |

推论：v9 砍掉 sts 参数是因为密钥不再依赖服务端时间戳——这是对经典协议的**简化**不是**加强**。风险升级流程（captcha 后）或后续 seq 的 POST 是否重新引入真 sts：未验证，单一样本只覆盖 seq=0。

## 修正与存档

- **修正 px-v9-plan.md**：未知项第 1 条"shuffle 密钥派生变了"不成立；阶段 1（传输收尾 2-6h）缩到≈0，MVP 估算下沿降至 ~18h。当时的误判来源：我用 Go 版 DecodeSensor 测试时粘贴的 payload 被截断，乱码是我自己的输入错误，不是算法差异。
- dfp 文档里"XOR window garbles after a prefix on those specific values"那条 honest boundary，针对的是 Bloomberg 生产抓包（2026-05，经典代际，13 个 body）——那边可能有真 sts 或指内层 blob 问题（见 px-v9-inner-blob.md），与 v9 bootbarn 传输层无关。
- 对采集道的要求（px-v9-capture-plan.md 衔接）：每批抓包解码时先用默认 sts 验证；若某批解出乱码，回查该会话 OB 响应里有没有下发 sts——这是检测"密钥派生是否真的按部署/按流程变化"的零成本哨兵。
- 生成器注意：uuid 参与位置矩阵，**每发一个 POST 换 uuid 就必须重算交织**；pc/pxhd/bi/en 等其他 form 字段不参与 shuffle（逐一暴力试过，全部排除）。

## 未验证项

- 其他 appId / 后续 seq / captcha 后流程是否仍用默认 sts。
- Bloomberg 式一方部署（8FCGYgk4 谱系）的 sts 行为。
- 现行 bundle（今天抓的 main.min.js，sha256 18bd5c7d...）里该常量的静态定位：混淆字符串表解开后可交叉确认（字典道顺手做）。
