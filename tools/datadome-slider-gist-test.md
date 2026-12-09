# DataDome 滑块自动解 gist 实测判决(2026-12-10 凌晨)

- 对象:gist.github.com/Meterel/79a46f4a690d54e6cb33257092ef873b(2026-05,MIT,Tampermonkey userscript)
- 原文要点:rAF Proxy 直调回调(破节流)+ 合成 mousedown/mousemove/mouseup 一把拖满;前提"DD slider 不校验 trusted events";作者自述 IP/指纹差照样封。
- 判决:**判死(对 2026-12 现行 DataDome build)**。机制前提已不成立。

## 实测过程(g2.com,真 DataDome)

环境:本机 google-chrome 157 有头(Xvfb),Playwright 驱动,住宅代理出口。

1. 出口 respool-us(Windstream 51.194.52.150):g2 403 拦截页,captcha 链接参数 `t=bv` → captcha 页是 human-contact-form 变体(让你填表联系支持),**根本没有滑块**。IP/指纹门先于滑块。
2. 出口 respool-us2(Verizon 98.115.41.228):captcha 链接 `t=fe` → **滑块出现**(#captcha-container .slider,宽 280px)。
3. 注入 gist 核心(rAF Proxy+合成 mouse 三连):执行无报错,**滑块纹丝不动**(transform 恒 none,位移 0)。
4. 加测变体(pointerdown/move/up + mouse 事件、20 步分段拖动):同样不动。60 秒观察不跳转,datadome cookie 不翻态;回拉 g2 仍 403。
5. 结论:现行 build 的滑块不响应不可信合成事件(gist 前提"不校验 trusted events"已失效),或事件监听挂点已变;gist 的 rAF 伎俩也无的放矢。**不是"滑块过了但整体不放行",是滑块根本没动**——作者警告的 IP 层拦截(us1 实测)是另一道独立的门,两道都过不去。

## 顺带情报(对 DataDome 线有用)

- DataDome 403 拦截页正文内嵌 captcha 直链(geo.captcha-delivery.com/captcha/?initialCid=...&t=XX&...),可提取直达,不必等 c.js 跳转(实测 c.js 在我们的环境不自动跳)。
- `t=fe` = 滑块变体;`t=bv` = human-contact 硬挡变体。出口决定给哪个:Verizon 住宅(fe)vs Windstream 住宅(bv)——换出口能换挑战形态。
- 滑块 DOM:`<div class="slider"><i class="sliderIcon"></i></div>`,父容器宽 280px。

## 后续方向(未实测)

- 可信事件路线:CDP Input.dispatchMouseEvent(真可信事件)拖滑块——这是 patchright/云浏览器点击能过的原因;纯协议解仍需先过 IP/指纹门拿到 t=fe。
- gist 不吸收进代码库(已判死),本文档即归档。原 gist 快照:作者 Meterel,83 行,核心 20 行。
