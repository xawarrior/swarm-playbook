# px-v9-decoder

PX (HUMAN) v9 / 经典代际 sensor 流量解码器。Python 3 标准库，零依赖，纯离线。

改编自公开解码器 [sardanioss/unobpx](https://github.com/sardanioss/unobpx)（Go，MIT），在原算法上做了三处现货化改造：

1. **直接喂抓包文件**：dfp 风格的 `px-posts.json`、标准 HAR、dfp `boundary.json` 三种抓包直接输入，不用手工抠 payload/uuid。
2. **信号名映射可插拔**：哈希信号名 → 语义名的映射全部外置在字典数据文件里（格式 `px-signal-dictionary/1`，见 [dictionary/FORMAT.md](dictionary/FORMAT.md)），代码里零硬编码。
3. **干净的命名 JSON 输出**：结构化事件/字段、映射覆盖率、未映射清单，以及**诚实的解码完整度**（v9 的 shuffle 密钥派生未逆出，长 payload 只能解出干净前缀，工具明确报告 `cleanPrefixBytes` 而不是默默输出乱码）。

## 用法

```bash
# 整包解码：抓包文件里每个带 payload 的 POST 都解
python3 px_v9_decoder.py capture px-posts.json --dict dictionary/bootbarn-PXJeSgWPZK.json

# boundary.json（JSON.stringify 边界抓的明文批次，codec 无关）
python3 px_v9_decoder.py boundary boundary.json --dict dictionary/bootbarn-PXJeSgWPZK.json

# 单条 payload（payload 很长可以 @文件）
python3 px_v9_decoder.py payload '<encoded>' --uuid '<uuid>' [--sts '<sts>']

# OB 响应（collector 返回的 {"ob": "..."}，XOR key 从 tag 派生）
python3 px_v9_decoder.py ob '<base64-ob>' --tag 'T3E1cgkaJgBLdw=='
python3 px_v9_decoder.py xorkey 'T3E1cgkaJgBLdw=='    # 只算 key

# 常用选项
#   --out out.json        写文件而不是 stdout
#   --emit-skeleton s.json 把本次遇到的未映射哈希写成字典骨架（字典道的补全输入）
```

## 输入

| 来源 | 格式 | 命令 |
|---|---|---|
| mitm/playwright 抓的 collector POST 列表（dfp `px-posts.json`，`[{url, method, postData}]`） | capture |
| 浏览器 DevTools 导出的 `.har`（`log.entries[].request.postData`） | capture |
| dfp `boundary.json`（`{"r":[["json",len,"..."],["btoa","..."],...]}`） | boundary |
| 单条 payload + uuid（+可选 sts） | payload |

v9 的 POST 没有 `sts` 参数是正常的；此时用 unobpx 的默认 fallback 密钥，并在输出的 `transport.stsSource` 标注 `default-fallback`。

## 输出样例（bootbarn 实测）

```json
{
  "batchType": "v9-mixed",
  "records": [
    {"index": 1, "kind": "typed-json",
     "data": {"commonDimensions": {"optState": "active"}, "eventTimestamp": 1793449351165, ...}},
    {"index": 5, "kind": "xor32-classic-batch", "partial": true,
     "events": [
       {"index": 0,
        "signal": {"hash": "HwFlBVpqYTI=", "name": null},
        "fields": [
          {"hash": "bRdXEyt6XiQ=", "name": "pageUrl",
           "value": "https://www.bootbarn.com/..."},
          {"hash": "S3UxMQ4cPAQ=", "name": null, "value": 0}
        ]}
     ]}
  ],
  "coverage": {"fieldsTotal": 43, "fieldsNamed": 2, "signalsTotal": 4, "signalsNamed": 0},
  "unmapped": ["BF4+GkEzMy4=", "GCoiLl5FLB0=", ...]
}
```

记录类型：`typed-json`（v9 明文事件，字段全命名）、`inline-json`（cc/rf/fp 控制记录）、`uuid`（v1 UUID）、`xor32-classic-batch`（XOR 0x32 包的经典 `{t,d}` 指纹批，字典映射在这层生效）。

传输层抓包（capture 命令）的输出额外带 `transport`（编码方式、sts 来源）和 `decodeComplete` / `cleanPrefixBytes`。

## 新版本来临时换字典的流程

哈希信号名 per-bundle 重 roll，SDK 一更新旧字典就废。流程：

1. 抓新 bundle 的样本（采集道：boundary hook 优先，codec 无关；或 mitm 抓 collector POST）。
2. 记录新 bundle 的 sha256 和 telemetry 里的 `releaseDate`。
3. 先跑一遍解码 + `--emit-skeleton new.json`：拿到新 bundle 全部观测哈希的骨架字典。
4. 把骨架交给字典道（tools/px-v9-dictionary/，build-dictionary 式调用点结构恢复）补 `name`；人工 RE 的高价值信号直接手填。
5. 更新 `meta.bundleSha256` / `meta.releaseDate` / `stats`，`--dict` 指向新文件。解码器本身不用动。

## 能解什么、不能解什么（2026-12-09 实测）

**能解**：
- 经典代际 sensor payload 全长解码（XOR 0x32 + base64 + UUID/sts 交织，与 unobpx 逐字节一致）。
- v9 抓包的干净前缀（bootbarn 实测 ~282 字节），前缀里的 `{t,d}` 事件和字段照常映射。
- boundary.json 全量：12 条 typed JSON + 8 条控制记录 + 4 条 UUID + 4 个 XOR 指纹批（dfp 抓包本身把值截断在 400 字符，字段级打捞照常出哈希）。
- OB 响应解码（tag 派生 XOR key，实测解出 `_px3` cookie 下发命令）。

**不能解（已知边界，都写进输出而不是静默失败）**：
- v9 长 payload 的后段：shuffle 密钥派生未逆出（v9 无 sts 参数），前缀之后乱码，超长时整包 base64 校验失败报 `undecodable`。这是密钥道的活，逆出后 `--sts` 传正确密钥即全长解码。
- 未映射哈希的语义：字典只有 1-3 个命名，其余等字典道。
- dvp `/v` 加密 blob（抓包 entry 7/9）：未逆，capture 命令跳过。
- Snare/OBS（AES-256-GCM）：unobpx 有，本工具没移植（标准库无 AES；PX 主线用不到）。

## 验证记录

- bootbarn `px-posts.json` entry 0：解码前缀与 Go 原版 unobpx 输出逐字节一致（`[{"t":"HwFlBVpqYTI=","d":{"bRdXEyt6XiQ=":"https://www.bootbarn.com/...`）。
- `boundary.json`：43 个字段 / 35 个唯一哈希回收进骨架字典。
- OB：tag `T3E1cgkaJgBLdw==` → key 9，解出 `ooIIoI|_px3|330|<cookie>` 命令流。
