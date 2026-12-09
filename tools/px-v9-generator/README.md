# px-v9-generator

PX (HUMAN) v9 collector POST 批次生成器。Python 3 标准库，零依赖，纯离线。

编码链照 [px-v9-shuffle-key.md](../px-v9-shuffle-key.md) 实现（XOR 0x32 → base64 → UUID 位置矩阵排序散布，默认 sts 常量 `"1604064986000"`），信号名映射用 [px-v9-dictionary](../px-v9-dictionary/) 的字典文件，schema 按 dfp bootbarn 真抓包的 18 字段那套。

## 验证等级

- **selftest**：生成 → [px-v9-decoder](../px-v9-decoder/) 回解 → 参数字段逐值相等。`python3 px_v9_generator.py selftest --dict ../px-v9-dictionary/dictionary.PXJeSgWPZK.json`
- **字节级实证**：用 dfp bootbarn 真抓包（2026-10-31, uuid 9e02dcd0…）的真实批次重编码，输出与原 payload **940 字节完全相等**（compact separators）。生成器的编码链与线上客户端逐字节一致。

## 用法

```bash
# 自验（离线闭环，改代码后必跑）
python3 px_v9_generator.py selftest --dict ../px-v9-dictionary/dictionary.PXJeSgWPZK.json

# 生成一条 collector POST（输出 form 字段 + 编码后 body + 填充报告）
python3 px_v9_generator.py generate \
  --dict ../px-v9-dictionary/dictionary.PXJeSgWPZK.json \
  --params params.json --template ../px-v9-templates/templates.json \
  --tag 'T3E1cgkaJgBLdw==' --out post.json
```

params.json（语义名，和字典/模板对齐）：

```json
{"pageUrl": "https://target.site/page?url=aHR0cHM&frame=1",
 "platform": "Linux x86_64",
 "pxCounters": {"PX12738": 10, "PX12739": 0, "PX12740": 0, "PX12741": -1}}
```

`uuid`/`tsStart`/`tsEnd` 缺省自动生成（v1 UUID；tsEnd = tsStart+9ms，抓包实测首批间隔）。

输出 `report` 区分 `paramFields`（参数真值）/ `templateFields`（类型模板占位，含原因）/ `missingParams`（已知语义但参数和模板都没给）。

## 已知缺口（诚实边界）

1. **指纹值是模板占位**：18 字段里只有 6 个有语义映射（pageUrl/platform/uuid/两个时间戳/pxCounters），其余 12 个按字典 observedValue 的类型填模板值（0/false/null/""）。布尔字段沿用观测值（自动化标志改值是编造）。真值等模板道和采集道。
2. **bi / pc / pxhd 三个 form 字段不发送**：语义未逆（px-v9-endpoints.md），默认省略；采集补齐后用 `--extra-form '{"bi":"…","pc":"…","pxhd":"…"}'` 注入。缺它们服务端给多少风险分：未知，要真抓包+真投递验证。
3. **dvp /v 不发**（加密 blob 未逆，px-v9-inner-blob.md）；**/ns token 和 Server-Timing 回声**：seq≥1 批次需要，得从真实会话取（/ns 必须浏览器内取，TLS 指纹化；Server-Timing 从 performance resource timing 读 `timings` 条目的 description，塞进对应字段）。
4. **tag 硬编码抓包值**：新部署从 OB 响应/init.js 取真 tag。
5. **哨兵**：每批生成后回解校验（可用 `--no-sentinel` 关）。哨兵炸 = 默认 sts 常量漂移，回查 OB 响应有没有下发真 sts。
6. 只实现 seq=0 首批 schema（18 字段）。后续批次字段更多（dfp 189 那套的部分），等字典道扩 + 采集道抓。
