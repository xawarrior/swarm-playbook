# px-v9-templates

v9 生成器的诚实指纹模板库。字段名用语义名（`navigator.platform` 那套），和 [px-v9-dictionary](../px-v9-dictionary/) 的 `meaning` 对齐，直接喂 [px-v9-generator](../px-v9-generator/) 的 `--template`。

## 原则（诚实边界）

- 值只有两个来源：**真实样本**（标来源+观测次数）或**官方公开文档**（标文档依据）。其余一律在 `verified` 里标 **合成未验证**——现在的三套模板都是"官方格式 + 真实版本号锚点"的合成搭配，没有整组真实观测，用起来心里有数。
- 真实锚点：dfp 采集机的 userAgent 证实 Chrome **148.0.7778.96** 构建号真实存在（2026-10-31 观测）。桌面 UA 按官方惯例写 `148.0.0.0`。
- `observedAnchor` 里那条 HeadlessChrome 样本**只作版本锚点，不是可用模板**。

## 模板清单

| id | 平台 | 关键值 |
|---|---|---|
| windows-chrome-148 | Win32, 1920×1080, dpr 1 | Chrome 148.0.0.0 |
| mac-chrome-148 | MacIntel, 1512×982, dpr 2 | Chrome 148.0.0.0 |
| android-chrome-148 | Linux armv8l, 412×915, dpr 2.625 | Chrome 148.0.7778.96（真实构建号） |

## 怎么加新模板

1. 复制一套 `templates[]` 条目，换 id/label。
2. 值优先从真实抓包归纳：同一会话里出现的组合整体抄（内部一致性免费），在 `source` 写样本出处和出现次数。
3. 文档来源的值写明文档；自己对出来的搭配在 `verified` 标"合成未验证"。
4. 跑一遍一致性检查清单（下）；然后过 `tools/px-v9-harness/run_tests.py` 确认生成器吃了不破坏闭环。

## 字段一致性检查清单（新模板必过）

- [ ] userAgent 里的平台串 ↔ `navigator.platform`：Win32 ↔ "Windows NT"，MacIntel ↔ "Macintosh"，Linux armv8l ↔ "Android/Linux"（Android 的 platform 常见 `Linux armv8l`）。
- [ ] Chrome 主版本号在 UA 里只出现一次，桌面写 `.0.0.0`，Android 写真构建号。
- [ ] screen.width/height ≥ availWidth/availHeight；Windows 差值常见 40-48px（任务栏），macOS 38px 上下（菜单栏+程序坞）。
- [ ] devicePixelRatio：桌面 Windows 1（或 1.25/1.5 缩放），Mac Retina 2，Android 2.5-3.5；dpr ≠ 1 时 screen 是 CSS 像素不是物理像素。
- [ ] maxTouchPoints：桌面 0，Android ≥ 5。
- [ ] languages[0] ↔ timezoneName/timezoneOffsetMinutes 别打架（zh-CN 配 Asia/Shanghai -480 这类）；offset 符号注意：东八区是 **-480**（getTimezoneOffset 语义）。
- [ ] hardwareConcurrency/deviceMemory：桌面常见 4/8/16，deviceMemory 是 2 的幂上限值（≤8）；Android Chrome 才回 deviceMemory。
- [ ] connection.rtt：有线桌面 50 上下，移动 100+；effectiveType 与 rtt 匹配（4g ≤ ~ hundreds）。
- [ ] 同一模板生成的所有事件共用同一套值（CONSTANT 纪律，px-v9-plan.md 阶段 6）。

## 已知缺口

- 没有整组真实观测的模板（三组都是合成未验证）；采集道抓到真实会话后按上面流程换成真组合。
- canvas/WebGL/音频指纹不在本库（那是真浏览器才产得出的哈希，占位没有意义）——生成器对应字段继续走字典观测值占位。
