# 字典格式契约（解码器侧）

**格式的所有者是字典道：`tools/px-v9-dictionary/`（见其 README）。** 本文件只是解码器消费该格式的约定记录；格式变更以字典道为准。

## 解码器接受的格式

```json
{
  "appId": "PXJeSgWPZK",
  "bundle": "main.min.js (bootbarn, fetched 2026-12-09)",
  "bundleSha256": "18bd5c7d...",
  "total": 18,
  "entries": [
    {
      "hash": "bRdXEyt6XiQ=",
      "meaning": "pageUrl",
      "evidence": "value-inference",
      "observedValue": "https://...",
      "note": "..."
    }
  ]
}
```

- 顶层必须含 `entries` 列表（缺了直接拒绝并指向字典道 README）；其余顶层字段（`appId` / `bundleSha256` / `captureSource` 等）原样带进输出的 `dictionary.meta`。
- 每条 entry：**解码器只用 `hash` 和 `meaning`**。`meaning: null` = 未映射，输出里保留哈希并计入 `unmapped[]`。`evidence` / `observedValue` / `note` 等是给字典道的溯源字段，解码器忽略，新增字段前向兼容。

## 映射行为

- `{t,d}` 事件的 `t` 和 `d` 的键都查字典：命中 → 输出 `name`；未命中 → `name: null` + 进 `unmapped[]`，`coverage` 给映射率。
- `--emit-skeleton out.json` 把本次解码遇到的未映射哈希写成**同格式**的骨架（`entries` 里 `meaning` 全 null，`captureSource` 记录来源），直接交给字典道合并。

## 现存字典（字典道维护）

| 文件 | 覆盖 |
|---|---|
| `tools/px-v9-dictionary/dictionary.PXJeSgWPZK.json` | 现行 bootbarn v9 bundle，18 个键（seq=0 首批），7 个有语义 |
| `tools/px-v9-dictionary/dictionary.8FCGYgk4.json` | Bloomberg classic bundle，189 个键 |

注意：boundary.json 的 4 个 btoa 指纹批还能多出 ~17 个 PXJeSgWPZK 键（跨事件类型），`--emit-skeleton` 可再生成供字典道合并。
