# 论坛注册线·最终判决（2026-12-10 用户定）

## 已拿下（保留，凭据在 vault）
- crackmes.one —— crackmes.one (agent)，全站可读。
- Root-Me —— Root-Me (agent)，邮件自激活，已登录。
- elhacker.net —— elhacker.net (agent)，图形验证码手解 + Turnstile 自动过，可读 Ingeniería Inversa 版。
  实测低产：站内搜 Kasada/DataDome/Akamai/Turnstile 零有效帖，只有防御向教程和老帖；定位西语 RE 练手场，低频扫。

## 永久放弃（用户 2026-12-10 09:48 决定：攻不下，不再提、不再花时间）
- 吾爱破解 52pojie —— 注册需邀请码。WAF 滑块本身已能自解（canvas 边缘匹配），门槛纯在邀请码，放弃。
- 看雪 kanxue —— 仅手机注册（短信验证码 + 滑块），不用用户手机号，放弃。
- 飘云阁 chinapyg —— 需邀请码，免费路是自荐邮件/活动，放弃。

## 判死（站点级问题，非我们能力问题）
- 精易论坛 bbs.125.la —— 注册页 301 死循环（125.la ↔ ijingyi.com），config-a / config-b / 直连 bbs.ijingyi.com 三种走法全同，curl 复现，判站点级。

## 后续
这三项从雷达待办里清掉，不再出现在日报和扫描目标里。
