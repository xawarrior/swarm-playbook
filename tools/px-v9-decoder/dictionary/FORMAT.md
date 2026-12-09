# px-signal-dictionary/1 — 可插拔信号字典格式

px-v9-decoder 与字典道（tools/px-v9-dictionary/）之间的数据契约。
解码器只读这个格式；字典道产出这个格式。SDK 换 bundle = 换一个字典文件，解码器代码不动。

## 文件结构

```json
{
  "format": "px-signal-dictionary/1",
  "meta": {
    "site": "bootbarn",
    "appId": "PXJeSgWPZK",
    "bundle": "client.px-cloud.net/PXJeSgWPZK/main.min.js",
    "bundleSha256": "18bd5c7d...",
    "releaseDate": "v9.0.4-2026-09-29T21:22Z",
    "generatedAt": "2026-12-09",
    "source": "build-dictionary run / manual RE / decoder skeleton"
  },
  "stats": { "total": 189, "mapped": 75 },
  "signals": {
    "HwFlBVpqYTI=": {
      "name": "pageUrl",
      "category": "page",
      "confidence": "dfp-manual-re",
      "samples": ["https://www.bootbarn.com/..."],
      "count": 12,
      "bundleOffset": 108321,
      "propsInContext": ["history"],
      "callsiteContext": "...",
      "notes": null
    }
  }
}
```

## 字段规则

- `format`（必填）：必须是 `"px-signal-dictionary/1"`。解码器校验，不匹配直接拒绝。
- `meta`（建议全填，允许 null）：字典对应哪个站、哪个 bundle。哈希信号名是 **per-bundle 重 roll** 的，`bundleSha256` 是判断字典是否过期的依据；`releaseDate` 从 telemetry / 字符串表读取。
- `signals`（必填）：键是 base64 形态的 64-bit 哈希信号名（出现在 `[{"t":...,"d":{...}}]` 的 `t` 和 `d` 的键里）。
  - `name`：语义名。**解码器只用这个字段**；`null` = 未映射，输出里保留哈希原名并计入 unmapped 列表。
  - 其余字段（`category` / `confidence` / `samples` / `count` / `bundleOffset` / `propsInContext` / `callsiteContext` / `notes`）都是给字典道的溯源信息，解码器原样忽略，新增字段也允许（前向兼容）。
- `confidence` 约定值：`dfp-manual-re`（人工逆向确认）、`callsite-structure`（调用点结构恢复）、`inferred-from-sample`（从样本值推断，待确认）。

## 解码器的映射行为

- `t` 命中 → 事件 `signal.name`；`d` 的键命中 → 字段 `name`。
- 未命中 → `name: null`，哈希进输出的 `unmapped[]`，`coverage` 统计映射率。
- `--emit-skeleton out.json` 把本次解码遇到的所有未映射哈希写成本格式的骨架（`name` 全 null），作为字典道的补全输入。

## 现有种子

| 文件 | 站 | 覆盖 |
|---|---|---|
| `bloomberg-8FCGYgk4.json` | Bloomberg 经典 bundle | 189 哈希，3 个已命名（dfp 人工 RE） |
| `bootbarn-PXJeSgWPZK.json` | bootbarn v9 bundle | 35 个实测观测哈希，1 个推断命名；待字典道补全 |
