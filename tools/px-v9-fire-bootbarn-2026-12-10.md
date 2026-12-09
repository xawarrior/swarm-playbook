# bootbarn 试射 #1（2026-12-10 00:05 +08）

用户批准实弹（23:57）。验证台三项先跑：roundtrip（字节锚点 940B 全等）/structure（18 字段）/sentinel（2 负样本）= **ALL GREEN**。

## 试射配置
- 合成批次：生成器产物（dfp 观测值指纹 + 新 v1 uuid + 新 ts 窗 + pageUrl=bootbarn 首页，platform Linux x86_64，全 6 参数字段填充，无 missing）。
- 出口：respool 美国住宅 51.194.52.153（Windstream，score=100），ipify 前后一致（纪律通过）。
- 客户端：curl_cffi chrome 指纹，UA=HeadlessChrome/148.0.7778.96（与载荷内 dfp 观测值一致）。
- 目标请求预算消耗：1（collector POST seq=0）。

## 结果：受理（非放行也非拦截，=序章正常）
- POST collector-pxjesgwpzk.px-cloud.net/api/v2/collector → **200**，`{"do":null,"ob":"<b64 2140 chars>"}`。
- 无 set-cookie（seq=0 不下 _px 族，与 dfp 一致）。
- 无 `Server-Timing: timings` 回声头（仅 timing-allow-origin:*）——回声通道在 collector 腿没出现，按端点文档它挂在脚本资源响应上，需真浏览器采。
- **判读**：do:null + 有 ob = 服务端当正常启动序列处理，没有当场挑战升级。合成批次的传输层（编码/信封/参数字段）过线。

## 已发现的"要换真"清单
1. **bundle 腿载荷封套与 collector 不同**：dfp 真抓 /assets/js/bundle POST 的 postData 是另一编码格式（非 XOR0x32+UUID 矩阵），生成器目前只覆盖 collector 腿。连发序列要打 bundle 腿，先解 bundle 封套（dfp px-posts.json 有 3 枚实物）。
2. **ob 响应体落盘截断**（harness 记 2000/2196 字符）：下一次开火存全文。ob 命令流内容未读（挑战升级与否在 ob 里）。
3. dfp 观测值指纹=HeadlessChrome 采集机：服务器若做指纹信誉，这版载荷的"真人度"天花板就是 dfp 那台机。换真优先级：UA/platform 簇 → WebGL/canvas 哈希 → 时区语言簇（模板文件目前是亚洲时区中文，未启用）。

## 下一步（按序）
1. 解 bundle 腿封套 → 生成器覆盖 → 连发序列（collector+3×bundle）看 cookie 下发。
2. ob 命令流解码（unobpx 形状法）确认无挑战升级指令。
3. 真浏览器补采：/ns 交换（TLS 指纹敏感，必须浏览器内）+ 脚本资源的 Server-Timing timings 头 + 完整 dvp /v。
