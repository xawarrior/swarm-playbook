# gost 协议转换层（灵光方案吸收 2026-12-10）

用途：合成客户端（curl_cffi/impit 等只认无认证 HTTP 代理的）经本地 socks5 上住宅出口（带 token 认证的上游）。

```
gost -L socks5://:10800 -F "http://TOKEN:@host:port"
```

要点（灵光实测）：
- 客户端代理参数写 socks5h://（域名解析走代理），写 socks5 会本地解析泄漏。
- 转换层常驻 nohup 挂后台，端口 10800。
- 上游令牌格式 TOKEN:@host:port（空密码带冒号），与 respool 池格式一致，直接对接。
- 单会话 2 分钟全流程 OK；高并发低频为佳，别并发。

对应我们的基建：respool.py get 出 http://TOKEN:@host:port → gost -F 直接吃；客户端走 socks5h://127.0.0.1:10800。
