# px-v9-decoder

PX (HUMAN) v9 / 经典代际 sensor 流量解码器。Python 3 标准库，零依赖，纯离线。

改编自公开解码器 [sardanioss/unobpx](https://github.com/sardanioss/unobpx)（Go，MIT），在原算法上做了三处现货化改造：

1. **直接喂抓包文件**：dfp 风格的 `px-posts.json`、标准 HAR、dfp `boundary.json` 三种抓包直接输入，不用手工抠 payload/uuid。注意 PX 的 form body 里 `+` 是字面量（base64 字母表），本工具按此解析——用标准 `parse_qsl` 会把 `+` 变空格、约 282 字节处开始损坏（实测踩过）。
2. **信号名映射可插拔**：哈希信号名 → 语义名的映射全部外置，用字典道（[tools/px-v9-dictionary/](../px-v9-dictionary/)）的字典文件，代码里零硬编码。契约见 [dictionary/FORMAT.md](dictionary/FORMAT.md)。
3. **干净的命名 JSON 输出**：结构化事件/字段、映射覆盖率、未映射清单，以及诚实的解码完整度（`decodeComplete` / `cleanPrefixBytes`；解不完整时明确报告，不静默输出乱码——这也是检测"密钥派生是否漂移"的哨兵，见 tools/px-v9-shuffle-key.md）。

## 用法

```bash
# 整包解码：抓包文件里每个带 payload 的 POST 都解
python3 px_v9_decoder.py capture px-posts.json --dict ../px-v9-dictionary/dictionary.PXJeSgWPZK.json

# boundary.json（JSON.stringify 边界抓的明文批次，codec 无关）
python3 px_v9_decoder.py boundary boundary.json --dict ../px-v9-dictionary/dictionary.PXJeSgWPZK.json

# 单条 payload（payload 很长可以 @文件）
python3 px_v9_decoder.py payload '<encoded>' --uuid '<uuid>' [--sts '<sts>']

# OB 响应（collector 返回的 {"ob": "..."}，XOR key 从 tag 派生）
python3 px_v9_decoder.py ob '<base64-ob>' --tag 'T3E1cgkaJgBLdw=='
python3 px_v9_decoder.py xorkey 'T3E1cgkaJgBLdw=='    # 只算 key

# 常用选项
#   --out out.json          写文件而不是 stdout
#   --emit-skeleton s.json  把本次遇到的未映射哈希写成字典格式骨架（字典道的合并输入）
```

## 输入

| 来源 | 格式 | 命令 |
|---|---|---|
| mitm/playwright 抓的 collector POST 列表（dfp `px-posts.json`，`[{url, method, postData}]`） | capture |
| 浏览器 DevTools 导出的 `.har`（`log.entries[].request.postData`） | capture |
| dfp `boundary.json`（`{"r":[["json",len,"..."],["btoa","..."],...]}`） | boundary |
| 单条 payload + uuid（+可选 sts） | payload |

v9 的 POST 不带 `sts` 参数是正常的：v9 硬编码默认常量 `"1604064986000"`（密钥道已解，见 tools/px-v9-shuffle-key.md），本工具默认使用并在 `transport.stsSource` 标注 `default-fallback`。若某批抓包解出乱码，先回查该会话 OB 响应有没有下发真 sts，再用 `--sts` 传。

## 输出样例（bootbarn 实测）

```json
{
  "batchType": "classic-td",
  "decodeComplete": true,
  "events": [
    {"index": 0,
     "signal": {"hash": "HwFlBVpqYTI=", "name": null},
     "fields": [
       {"hash": "bRdXEyt6XiQ=", "name": "pageUrl", "value": "https://www.bootbarn.com/..."},
       {"hash": "aHoSfi0VGkQ=", "name": "navigator.platform", "value": "Linux x86_64"},
       {"hash": "S3UxMQ4cPAQ=", "name": null, "value": 0}
     ]}
  ],
  "coverage": {"fieldsTotal": 18, "fieldsNamed": 7, "signalsTotal": 1, "signalsNamed": 0},
  "unmapped": ["S3UxMQ4cPAQ=", "..."]
}
```

boundary.json 输出为 `v9-mixed` 批次，记录类型：`typed-json`（v9 明文事件，字段全命名）、`inline-json`（cc/rf/fp 控制记录）、`uuid`（v1 UUID）、`xor32-classic-batch`（XOR 0x32 包的经典 `{t,d}` 指纹批，字典映射在这层生效；dfp 抓包把长值截断在 400 字符时按字段级打捞，标 `partial: true`）。

## 新版本来临时换字典的流程

哈希信号名 per-bundle 重 roll，SDK 一更新旧字典就废。流程（细节见字典道 README）：

1. 抓新 bundle 样本（boundary hook 优先，codec 无关），记 bundle sha256 + telemetry 的 `releaseDate`。
2. 先跑解码 + `--emit-skeleton new.json`：拿到全部观测哈希的骨架（字典道格式）。
3. 字典道按抓包值语义补 `meaning`（v9 主路）或调用点结构恢复（classic 路）。
4. `--dict` 指向新字典。解码器本身不用动。

## 能解什么、不能解什么（2026-12-09 实测）

**能解**：
- 经典代际和 v9 的 sensor payload **全长解码**（XOR 0x32 + base64 + UUID 交织，v9 密钥 = 默认 sts 常量；与密钥道的字节级往返验证结论一致）。bootbarn 两条真实抓包（940/2036 字节）都完整解出。
- boundary.json 全量：12 条 typed JSON + 8 条控制记录 + 4 条 UUID + 4 个 XOR 指纹批（43 个字段、35 个唯一哈希回收）。
- OB 响应解码（tag 派生 XOR key，实测解出 `_px3` cookie 下发命令）。
- 经典代际带真 sts 的抓包：`--sts` 传入即可。

**不能解（已知边界，都写进输出而不是静默失败）**：
- 未映射哈希的语义：字典道只命名了一部分（bootbarn 7/18），其余在 `unmapped[]`。
- 指纹 blob 内层编码（若某条 btoa blob 里还有一层）：标记 `undecodable`/`partial`，等内层道。
- dvp `/v` 加密 blob：未逆，capture 命令跳过并计数。
- Snare/OBS（AES-256-GCM）：unobpx 有，本工具没移植（标准库无 AES；PX 主线用不到）。

## 验证记录

- bootbarn `px-posts.json` entry 0/2：全长解码 `decodeComplete: true`，18 字段；与密钥道的往返验证（重编码 = 原文 940 字节）同源同结论。
- 字典联调：`--dict dictionary.PXJeSgWPZK.json` → 18 字段中 7 个命名（pageUrl、navigator.platform 等）。
- `boundary.json`：4 个 XOR 指纹批字段级打捞 43 字段 / 35 哈希；`--emit-skeleton` 输出可合并回字典道。
- OB：tag `T3E1cgkaJgBLdw==` → key 9，解出 `ooIIoI|_px3|330|<cookie>` 命令流。
