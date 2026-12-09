# px-cloud v9 信号字典（2026-12-09 21:31-21:34 +08）

信号名（形如 `bRdXEyt6XiQ=` 的 12 字符 base64）是采集批次的字段名，**每个 bundle 重新摇一摇**（per-bundle re-roll），所以字典必须是可插拔数据文件，生成器按 appId+bundle 哈希加载，永不硬编码。

## 文件

| 文件 | 覆盖 | 映射强度 |
|---|---|---|
| `dictionary.PXJeSgWPZK.json` | 现行 bootbarn v9 bundle 的 18 个字段名（seq=0 首批发） | 全部来自抓包值推断；4 个高置信（pageUrl、platform、uuid、两个时间戳），其余只记类型和候选，**不猜** |
| `dictionary.8FCGYgk4.json` | dfp 的 Bloomberg 一方部署 classic  bundle，189 个字段名 | 75 个有 bundle 上下文证据（dfp 原有），178 个有本轮从抓包残段抢救的观测值 |

## 关键结论

1. **v9 bundle 里没有哈希字面量**（189 个 dfp 哈希 + 18 个 v9 哈希，在现行 main.min.js 里 0 命中；base91 字符串表 1216 项里也没有）。dfp 的 classic bundle 里哈希是硬编码字面量，可以上下文窗口映射；v9 改成了运行期计算，静态上下文映射这条路在 v9 上断了。
2. **v9 映射主路 = 抓包值语义**：解出真实 payload（方法见 px-v9-shuffle-key.md），值本身就是证据（URL、平台串、uuid、epoch 毫秒）。dfp 的 13 个 Bloomberg 抓包虽然存在"前缀后乱码"，残段抢救仍给 178/189 个哈希配上了观测值。
3. **跨 bundle 语义槽位对齐成立**：dfp 空间 `InJQeGcTUEI=`（上下文 props=[platform]）与 v9 空间 `aHoSfi0VGkQ=` 同值 "Linux x86_64" 同语义；两个空间的首槽都是 pageUrl。语义是稳定的，摇的只是名字。
4. **前缀分组现象**：v9 里 URL 相关两个键共享 4 字节前缀（6d175713）；某布尔键前缀 4f7135 与 POST tag（4f713572…）同根。指向"键 = 组前缀 + 组内序号"或"从 tag/种子派生"的生成方式，是逆出运行期派生式的线索（未解，见下）。

## 新版本重建字典的流程

1. **记录 bundle 身份**：抓 `main.min.js`，记 sha256、appId、抓取时间。字典按 `dictionary.<appId>.json` 命名，文件头写 bundleSha256。
2. **解字符串表**：跑 `dfp/scripts/pcx/decode-strings.mjs`（或本目录记录的 Python 等价物：正则抽 91 字符 alphabet + kd 数组 + base91 解码）。v9 现行 bundle 已解码，1216 项，存 `/tmp/v9-strings.json`（会话临时，重建时重抓）。字符串表里有全部明文属性名（navigator 各属性、performance.now 等），是理解采集逻辑的词汇表。
3. **试字面量映射（classic 路）**：`build-dictionary.mjs` 的路子——哈希若为字面量，取 ±200 字节上下文 + kc(N) 解析 + 已知属性名表。v9 命中 0，直接跳过。
4. **抓包值映射（v9 主路）**：按 px-v9-capture-plan.md 抓 seq=0 首批，按 px-v9-shuffle-key.md 解码，逐字段按值定语义。已知锚点：pageUrl（首槽）、uuid（与 POST 参数相等）、epoch 毫秒对、platform 串、PX 内部计数器对象。
5. **跨 bundle 对齐**：新 bundle 的键和旧字典不同名，但同语义槽的值同形。用值模式（URL/uuid/时间戳/平台串/布尔）把新键接到旧语义上。
6. **标未映射，不猜**：值看不出语义的，只记类型（数值/布尔/null）和候选，meaning 置 null。

## 未解（精确卡点）

- **运行期键名派生式**：v9 键从哪来不知道。线索：(a) 4 字节组前缀；(b) 与 POST tag 的同根前缀；(c) pxre 记录 classic 代有 Ed() 数组 rotation + gd(N) 访问器 + 每版本换选择器的传统。下一步需要运行期 trace（在沙箱外用 mitm/插桩，dfp 的 mitm.mjs 路子），纯静态分析到此为止。
- Bloomberg 抓包"前缀后乱码"是否就是内层 blob 问题：待内层道判定。
- 189 个里仍有 11 个连残段值都没抢救到（乱码区内）；114 个无语义（只有值证据）。
