# bootbarn 现行 v9 实采（2026-12-09 16:07 UTC = 12-10 00:07 +08）

来源：攻坚-zillow 真 Chrome 157 headed (Xvfb) + respool-us 51.194.52.150（前后一致）。首页直接放行无 px-captcha（真内容落盘）。bundle sha256=28aa13fdbb5e0f7b…（1273.429，与字典版 18bd5c7d 不同 build）。

## 流量结构（每页）
main.min.js → /ns?c=<v1 uuid> → collector ×3（seq 0/1/2）。**无 /assets/js/bundle 腿、无 dvp 流量**。第二页同样结构 + 多发一次 collector（seq=3）+ 一次 HEAD main.min.js（CDN 元数据通道：active-cdn=Fastly-RG / x-served-by / cache-control=max-age=600）。

## 回声双实锤（值级）
- **Server-Timing→批次**：main.min.js 响应头 `timings;desc="<~700B b64>"`，原样出现在下一个大批次字段 **KxMREW55GiI=**（04/10 两页各一次，逐字节一致）。
- **/ns→批次**：/ns 响应体（~492B b64 blob，非明文 token）原样出现在其后**每一批**字段 **SlJwEA86eyY=**（seq 1/2/3 全带）。

## 批次结构（4 类事件）
seq=0 引导批 19-20 字段；seq=1 指纹大批 208 字段（bool 79/str 65/int 50/dict 7/list 5/None 1/float 1，含 2 条记录）；seq=2/3 小批 15-17 字段。**字段哈希名与字典版零重叠**（per-bundle 重 roll 实锤，传输编解码不变）。

## 其他
- 全程未下发任何 _px 族 cookie（仅 _pxhd 删除），do:null——本次会话 PX 纯遥测不执法。
- 真 Chrome 指纹批里也有 TypeError 收集字段（width 未定义、null[0]）——传感器收集异常文本是常态，非沙箱专属。
- /tmp/bb-live 的 12 个条目文件 + 6 个 decoded 已归档；HAR 原件 10MB 在 /downloads/session-trim-9e3438a3.har（未归档）。

## 对生成器
1. 传输层不用动；**字典必须按 28aa13fd 重建**（build-dictionary 跑新 main.min.js）。
2. 回声两字段进生成器：/ns 先取后传（TLS 敏感，要么真浏览器取要么指纹一致客户端），Server-Timing desc 同理。
3. 模板换真源=本目录 04 批次（真 Chrome 157 全字段观测值），替换 dfp HeadlessChrome 模板。
4. bundle 腿封套问题降级：现行 build 无此腿（dfp 抓包的历史形态或旧 build 特有）。
