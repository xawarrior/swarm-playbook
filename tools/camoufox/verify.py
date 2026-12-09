# python3 verify.py —— 需先 pip install camoufox && python3 -m camoufox fetch
from camoufox.sync_api import Camoufox
with Camoufox(headless=True) as b:
    p = b.new_page()
    p.goto("about:blank")
    print("webdriver:", p.evaluate("navigator.webdriver"))
    print("ua:", p.evaluate("navigator.userAgent"))
