# webcrack（已收编 2026-12-10）
反混淆 obfuscator.io / unminify / 解 webpack bundle。上游 j4k0xb/webcrack ★3102 MIT，活跃。

## 安装
npm i webcrack

## 验证记录（hello-world PASS）
用 javascript-obfuscator（stringArray+rotate+deadCodeInjection）混淆 3 行样例，
webcrack 还原出原始函数结构与字符串（"hello-"+name → toUpperCase 完整复原）。
用法：const {webcrack}=require('webcrack'); (await webcrack(code)).code
对拆 Kasada ips.js / Akamai sensor 这类混淆产物是直接工具。
