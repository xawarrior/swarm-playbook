# DataDome 纯协议解/滑块机制：活跃 repo（打猎清单目标 2）

- 抓取日期: 2026-12-09 (Asia/Kuala_Lumpur)
- 来源: GitHub（公开，无需登录）
- 口径: 近半年有动的优先；只收实质技术内容

## 1. buggerlogger/datadome-captcha-solver —— 唯一达标的纯协议滑块解
- ★13 | 创建并最后更新 2026-08-27（约 3.5 个月前，达标）
- https://github.com/buggerlogger/datadome-captcha-solver
- 内容: 纯协议解 dd.t=fe 滑块验证码。把 DataDome 的 VM check 放进 node:vm 里跑，自带 happy-mock DOM、设备画像、@napi-rs/canvas 做 GPU/canvas 仿真，codec/recover 依赖全内置。输入验证码 URL，返回 datadome cookie；不碰被保护站点，验证 cookie 是使用者的事。支持 buildPayload 只构建不发送。
- 实测结论: 代码实质、自包含、无外部付费 API。npm install github:buggerlogger/datadome-captcha-solver 成功；ESM 模块可加载；buildPayload(html, captchaUrl) 需要真实验证码页 HTML，read-only 限制下未对活站发起求解。无自带测试脚本。

## 2. vsmutok/FuckCaptcha（datadome.md）—— 机制参照
- ★205 | 最后更新 2026-12-07（活跃）
- https://github.com/vsmutok/FuckCaptcha/blob/main/docs/captchas/datadome.md
- 内容: DataDome 挑战类型（press&hold、滑块）、x-dd-b 响应头、captcha-delivery.com / js.datadome.co 识别、datadome cookie 与 IP/UA/指纹绑定。机制文档非求解器。

## 3. SeleniumBase —— 滑块示例
- 活跃大项目，2026 年新增/更新 DataDome 滑块绕过示例（commit 09fd1f3）。浏览器自动化路线，非纯协议。
- https://github.com/seleniumbase/SeleniumBase

## 淘汰
- capzy-ai/Datadome-Solver: ★0，$0.001/solve 商业服务引流。淘汰。
- eftehassanpp/simple-datadome-deober: ★17，2025-03，tags.js 反混淆器，超半年未动。淘汰（存档备注）。
- glizzykingdreko/datadome-chrome-extension-solver: repo 已消失。淘汰。
