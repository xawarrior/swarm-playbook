# Camoufox（已收编 2026-12-10）
反检测 Firefox（C++ 层改指纹），python 接口。上游 daijro/camoufox ★14317 MPL-2.0，2026-12-04 活跃。
与 rebrowser 互补：Firefox 内核 vs Chromium 补丁。

## 安装
pip install camoufox
python3 -m camoufox fetch   # 拉定制 Firefox + fpgen 指纹模型（~几百 MB，入 ~/.cache/camoufox）

## 接口要点
from camoufox.sync_api import Camoufox
with Camoufox(headless=True) as b: ...   # playwright 同款 API
- 默认会伪装成另一 OS/GPU 的身份，触发 canvas/WebGL 随机化 LeakWarning；
  要 stock 行为传 canvas_noise=False，确认故意则 i_know_what_im_doing=True。
- 指纹数据来自 scrapfly fingerprint-generator 模型，fetch 时自动下载。

## 验证记录（hello-world PASS）
headless 启动 v158.0.1-beta.41，navigator.webdriver === false，
UA 伪装为 Windows 上的 Firefox 158。脚本 verify.py。
