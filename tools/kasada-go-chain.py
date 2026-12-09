#!/usr/bin/env python3
"""kasada-full-reverse Go solver 全链实弹（realestate inline-challenge 变体）。
solve-api 在本 bash 调用内拉起/收尾（后台进程活不过调用边界）。"""
import json, subprocess, time, sys, os
from pathlib import Path
from curl_cffi import requests

OUT = Path('/tmp/kasada-mvp')
API = 'http://127.0.0.1:8088'
TARGET = 'https://www.realestate.com.au/buy'
ORIGIN = 'https://www.realestate.com.au'

# 0. 起 API
env = dict(os.environ, KASADA_BIN='/tmp/kasada-bin', CT_OFF='1')
api = subprocess.Popen(['/tmp/solve-api'], env=env, stdout=open('/tmp/kasada-mvp/api.log', 'w'), stderr=subprocess.STDOUT)
for _ in range(30):
    try:
        if requests.get(API + '/health', timeout=1).status_code == 200: break
    except Exception: time.sleep(0.5)
else:
    print('!! api 起不来'); print(open('/tmp/kasada-mvp/api.log').read()[:500]); sys.exit(1)
print('[api] up')

try:
    devices = requests.get(API + '/devices', timeout=5).json()
    print('[devices]', [d.get('tag') for d in devices])
    dev = next((d for d in devices if d.get('tag') == 'edge'), devices[0])
    UA = dev['userAgent']
    print('[device]', dev.get('tag'), UA[:70])

    # 出口 geo → tz
    try:
        geo = requests.get('http://ip-api.com/json', timeout=5).json()
        tz = geo.get('timezone', 'UTC'); print('[geo]', geo.get('query'), geo.get('country'), tz)
    except Exception:
        tz = 'UTC'

    s = requests.Session(impersonate='chrome131')
    s.headers.update({'User-Agent': UA, 'Accept-Language': 'en-US,en;q=0.9'})
    for k, v in (dev.get('clientHints') or {}).items(): s.headers[k] = v

    # 1. probe
    r = s.get(TARGET, timeout=30)
    print('[probe]', r.status_code, len(r.content), 'B | ct:', (r.headers.get('x-kpsdk-ct') or '')[:24])
    fp_body = r.text
    import re
    m = re.search(r'src="(/[^"]*/ips\.js[^"]*)"', fp_body.replace('&amp;', '&'))
    if not m: print('!! 无 ips.js 链接'); sys.exit(2)
    ips_url = ORIGIN + m.group(1) + '&x-kpsdk-v=j-1.2.917'

    # 2. ips.js
    r = s.get(ips_url, headers={'Referer': TARGET}, timeout=30)
    ips_body = r.text
    ct_tok = r.headers.get('x-kpsdk-ct', '')
    print('[ips.js]', r.status_code, len(ips_body), 'B | ct:', ct_tok[:24])

    # 3. solve
    solve_req = {'device': dev.get('tag'), 'fpUrl': TARGET, 'fpBody': fp_body,
                 'ipsUrl': ips_url, 'ipsBody': ips_body, 'ctToken': ct_tok,
                 'pageUrl': TARGET, 'tz': tz}
    (OUT / 'solve-req.json').write_text(json.dumps({k: (v[:80] if isinstance(v, str) and len(v) > 80 else v) for k, v in solve_req.items()}))
    r = requests.post(API + '/solve', json=solve_req, timeout=60)
    print('[solve]', r.status_code, r.text[:200])
    if r.status_code != 200: sys.exit(3)
    solved = r.json()
    (OUT / 'solved.json').write_text(json.dumps({k: (v[:60] + '...' if isinstance(v, str) and len(v) > 60 else v) for k, v in solved.items()}, indent=1))
    payload = __import__('base64').b64decode(solved['payload'])
    print('[payload]', len(payload), 'B, head:', payload[:4].hex())

    # 4. /tl
    tl_headers = solved['headers']
    tl_headers['Content-Type'] = 'application/octet-stream'
    tl_headers['Referer'] = TARGET
    r = s.post(solved['tlUrl'], data=payload, headers=tl_headers, timeout=30)
    print('[tl]', r.status_code, len(r.content), 'B | r:', r.headers.get('x-kpsdk-r'), '| cr:', r.headers.get('x-kpsdk-cr'), '| ct:', (r.headers.get('x-kpsdk-ct') or '')[:24], '| st:', r.headers.get('x-kpsdk-st'), '| body:', r.text[:60])
    ct2, st = r.headers.get('x-kpsdk-ct', ''), r.headers.get('x-kpsdk-st', '')

    # 5. /mfc（带 h 状态前缀——文档:不送 h 头就 304）
    base = ips_url.rsplit('/ips.js', 1)[0]
    r = s.get(base + '/mfc', headers={'Referer': TARGET, 'x-kpsdk-h': '01'}, timeout=30)
    h_hdr, fc_hdr = r.headers.get('x-kpsdk-h', ''), r.headers.get('x-kpsdk-fc', '')
    print('[mfc]', r.status_code, '| h:', h_hdr[:30], '| fc:', (fc_hdr or '')[:30])

    # 6. /cd
    cd_req = {'ct': ct2, 'st': st, 'h': h_hdr, 'fc': fc_hdr,
              'version': solved['headers'].get('x-kpsdk-v', ''), 'host': 'www.realestate.com.au'}
    r = requests.post(API + '/cd', json=cd_req, timeout=30)
    print('[cd]', r.status_code, r.text[:150])
    cd = r.json() if r.status_code == 200 else {}

    # 7. 受保护请求（先纯 cookie 导航，再带四头——真实浏览器导航只带 cookie）
    r = s.get(TARGET, timeout=30)
    print('[protected:cookie-only]', r.status_code, len(r.content), 'B')
    if cd.get('x-kpsdk-ct'):
        hdrs = {'Referer': TARGET}
        for k in ('x-kpsdk-ct', 'x-kpsdk-cd', 'x-kpsdk-v', 'x-kpsdk-h'):
            if cd.get(k): hdrs[k] = cd[k]
        r = s.get(TARGET, headers=hdrs, timeout=30)
        print('[protected:4hdr]', r.status_code, len(r.content), 'B')
        (OUT / 'protected-go.html').write_text(r.text)
finally:
    api.terminate()
print('done')
