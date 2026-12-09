# px-solver 摸底笔记（2026-12-09）

状态：**备用 / 部分验证**。repo: github.com/KeyCode17/px-solver（Rust，输入 URL → 输出 `_px3` cookie）。
结论：能编译、能对 zillow 铸出真 `_px3`，但端到端（cookie + curl_cffi 抓 zillow）本轮未打通，且 zillow 目前对新鲜机房 IP 的 curl_cffi/httpcloak 直接放行，用不上它。**存档备用，不上产线。**

## 它是什么

- v1 是**收割机（harvester）路线**：用 stealth Chromium 真实过 PX 验证拿到 `_px3`，不是协议级合成。
- native `_px3` 合成（px-native, v1.8.0）需要 per-tenant 校准包，只带 pedidosya（eT15wiaE），作者自己标注"live validation pending"。zillow 的没有，未验证。
- `_px3` 是 **IP 绑定**的：solve 出口 IP 必须和后续请求出口 IP 一致。
- 需要 API key + allowlist 配置才能 solve；有审计日志。
- zillow 的 PX tenant app id = **PXHYx10rg3**（从页面源码取得，将来做 native 校准包要用）。

## 构建

- 依赖里 chromiumoxide_cdp 编译 RSS >2GB：**2GB 沙箱和 1GB+2.5GB swap 的 VPS 都 SIGKILL**（release opt3/opt2、debug opt0 全试过）。需要 ≥4GB 内存机器（本轮用 Colab 12GB，cargo release 约 15 分钟）。
- Kaggle CPU kernel 排队 1 小时+ 不上机（2026-12-09 实测），急用别等它。
- Colab CLI（google-colab-cli 0.8.1，需 Python ≥3.12，uv 装）可用；`--timeout 0` 必须加（默认 30 秒无输出就断）。沙箱无 keyring，OAuth token 不落盘，每次运行授权一次。`colab new/upload/exec/ls/download` 走 session tunnel token（存 ~/.config/colab-cli/sessions.json），不需要重复 OAuth；`colab stop` 需要。脚本在远端用 Popen + start_new_session 驻留，本地进程死了不影响远端。

## 四个坑（Colab 上实踩）

1. **cargo 工作目录**：脚本 clone 完没 cd 进 repo 就 cargo build → "could not find Cargo.toml"。修法：`os.chdir(repo)` 或 `--manifest-path`。
2. **8080 被占**：Colab 运行时自己就监听 8080。px-server 绑 `127.0.0.1:8080` 直接 Address in use，solve 全打空。修法：换端口（如 18080）。
3. **孤儿 px-server 抢端口**：`Popen(shell=True)` 起服务后 `terminate()` 只杀掉 shell 壳，px-server 变孤儿带**旧 keys.yaml** 继续监听 → 下一跑 keygen 换了新 secret，请求打到旧服务报 `invalid api key secret`。识别信号：health 返回的 uptime_secs 对不上（555s vs 刚启动）。修法：起服务前 `pkill -f 'target/release/px-server'`。
4. **root 下 Chrome 拒启**：chromiumoxide 裸启 Chrome，root 报 "Running as root without --no-sandbox is not supported"，源码没留传参口。修法（不改源码）：把 `/usr/bin/google-chrome-stable` 换成 wrapper：`exec /usr/bin/google-chrome-stable.real --no-sandbox --disable-dev-shm-usage --disable-gpu "$@"`。

另：allowlist 是**精确主机名匹配**，`zillow.com` 不覆盖 `www.zillow.com`，两个都要写。

## 验证结果（2026-12-09，Colab 出口）

- solve：通。`_px3` + `_pxvid` 真 cookie，4.5s，第二次缓存命中 77ms，审计 outcome=Solved。
- baseline（无 cookie，curl_cffi chrome 指纹）：早三跑 200 真页（`__NEXT_DATA__` 在），与沙箱 DC IP 基线、攻坚组 httpcloak 8/8 一致；**反复测试后同出口翻成 403 PX "Press & Hold" 挑战页**（IP 被降权）。
- run1/run2（带 `_px3`，同出口 curl_cffi）：403 PX 拦截。因 baseline 同跑也挂，无法区分是 IP 信誉还是 cookie/指纹问题。**干净 IP 下 cookie 的价值 = 未验证。**候选原因：IP 信誉降权；Colab NAT 池多 IP 出口撞上 `_px3` IP 绑定；solve 返回 UA 是 HeadlessChrome 与 curl_cffi 指纹不一致。

## 收编建议

- 现在**不需要**：zillow 现阶段的门槛在 TLS/HTTP 指纹不在 IP/cookie，curl_cffi/httpcloak 直接过。
- 后备价值已验证：PX 哪天开始拦裸客户端时，它确实能铸 `_px3`。届时要上，必须：同出口 IP（最好住宅代理）+ 指纹一致（UA/TLS 对齐 solve 时的浏览器），或者直接借它的 browser pool 抓页面。
- 复跑脚本和证据在任务沙箱 /tmp/pxcolab.py、/tmp/pxout/（test-results.json、solve-*.json、zillow-*.png/html、px-server.log）。
