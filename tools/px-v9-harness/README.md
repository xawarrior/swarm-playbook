# px-v9-harness

v9 生成器的离线验证台。Python 3 标准库，零依赖，纯离线，一键：

```bash
python3 run_tests.py          # 人读报告，出口码 0 全绿 / 1 有失败 / 2 环境错误
python3 run_tests.py --json   # 机器可读报告（CI 接这个）
```

## 三项检查

| 检查 | 内容 | 通过标准 |
|---|---|---|
| `roundtrip` | 生成器编码 → [px-v9-decoder](../px-v9-decoder/) 回解 → 参数字段逐值与输入相等；外加字节锚点：同参数重编码必须等于 dfp bootbarn **真抓包原文**（samples/bootbarn-post1.payload.txt，940 字节） | 零差异 |
| `structure` | 生成批次 vs 真抓包 fixture（samples/bootbarn-post1.expected.json）：18 字段的字段集/字段序/类型/值域逐项比对；form 字段序比对 | 零意外差异 |
| `sentinel` | 两例负样本：头部篡改（乱码批次）、字段集漂移（截断批次）——哨兵都必须明确炸出 `SENTINEL:` 报错 | 全部拦下 |

## 已知差异（known-gap，不算失败）

- form 字段缺 `bi`/`pc`/`pxhd`：语义未逆（px-v9-endpoints.md），生成器诚实省略，采集补齐后经 `--extra-form` 注入。补齐后把本 fixture 的 `formFieldOrder` 期望值同步即可转为强制检查。

## 固有属性（不是 bug）

- **错 sts 编码的批次回解依然合法**：shuffle key 的 20 个字符按位置移除、内容不参与校验。哨兵防的是"默认常量导致整批乱码"（结构层），防不了"key 字符值错"（内容层）——后者只能靠字节锚点抓。两个负样本因此都打在结构层。

## 接口约定（接 CI）

- 入口：`python3 run_tests.py [--json]`，无任何参数依赖、无网络、无写盘。
- 出口码：0 全绿；1 至少一项 FAIL（`--json` 的 `checks[].diffs` 是差异清单，`knownGaps` 单列已知缺口）；2 环境错误（缺 decoder/generator/字典/fixture 文件）。
- 样本自含：`samples/` 两个 fixture 都来自 dfp bootbarn 真抓包（2026-10-31 POST #1），换代时重抽：expected.json 用 decoder 解真抓包取字段/类型/值域；payload.txt 取原文。
- 依赖路径约定：与 `px-v9-generator/`、`px-v9-decoder/`、`px-v9-dictionary/` 同级（tools/ 下）。移动目录结构时改 `run_tests.py` 顶部的 `TOOLS`。

## 当前状态（2026-12-09 21:44 +08）

```
[PASS] roundtrip {'paramFields': 6, 'templateFields': 12, 'byteAnchor': True}
[PASS] structure {'fieldsChecked': 18}
[PASS] sentinel {'cases': 2}
== ALL GREEN ==
```
