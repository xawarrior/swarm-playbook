# 红灯字段清单（build 28aa13fd / 1273.429）——合成批次必须换真的 27 字段

来源：dictionary-28aa13fd.draft 启发复核。jq=window, js=navigator, jr=document（从 js.platform/jr.body/jq.outerWidth 赋值现场反推）。

## 自动化直探（5，全真 Chrome 下全 false）
| 字段 | 赋值现场 | 含义 |
|---|---|---|
| Azt5eUZXdEk= | !!jr.__webdriver_script_fn | webdriver 注入痕 |
| EmooaFQDI1o= | !!jq._phantom\|\|!!jq.callPhantom | PhantomJS |
| bHAWcioVGEk= | !!jq._Selenium_IDE_Recorder | Selenium IDE |
| BFg+GkI2OyE= | !!jq.geb | Geb（JVM webdriver DSL） |
| eW1DLzwDTxo= | jq[iE(130)] 形态 | 待解（字符串表） |

## 环境布尔（22，真 Chrome 157 值见 04 批真值）
- !!jq.Buffer（Node 探测！我们 VM 沙箱红线——kasada 线同理要查）
- !!js.brave（Brave 探测）
- !!jq.AudioWorklet / !!jq.AudioTrack（能力存在性）
- !!js.serial（Web Serial）
- !!(js.doNotTrack||null===js.doNotTrack||...)（DNT 三态公式）
- !!jq.fmget_targets（表单脚本注入痕）
- !!jq[iE(389/771/772/773/822/823/857/561/885)]（字符串表待解，形态=存在性布尔）
- R389PQIQNAY= !!t[1][Dy]（UA-CH 相关）

## 生成器规程
模板换真时：红灯 5 字段恒 false；环境布尔按 04 批真 Chrome 157 观测值照抄；
UA/平台/lang 族跟随模板机型的真值；任何"我们环境没有真 Chrome 对应物"的字段，
宁可带 04 批真值+真 ts/uuid 也不要合成新值。
