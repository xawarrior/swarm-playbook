#!/usr/bin/env python3
"""Kasada HAR diff：真浏览器采集（HAR 1.2）vs 我们沙箱链（chain-real-sanitized.json）对照。
用法：python3 tools/kasada-har-diff.py real-session.har [samples/kasada/2026-12-09/chain-real-sanitized.json]
输出：/tl 请求头集合+顺序对照、受保护请求头对照、x-kpsdk 响应头时间线、载荷大小对照。
"""
import json, sys, base64
from pathlib import Path

def load_har(path):
    har = json.loads(Path(path).read_text())
    out = []
    for e in har['log']['entries']:
        req, resp = e['request'], e['response']
        body = resp.get('content', {}).get('text', '')
        if resp.get('content', {}).get('encoding') == 'base64':
            try: body = base64.b64decode(body)
            except Exception: pass
        post = req.get('postData', {}).get('text')
        if req.get('postData', {}).get('encoding') == 'base64' and post:
            post = base64.b64decode(post)
        out.append({
            'url': req['url'], 'method': req['method'],
            'req_headers': [(h['name'], h['value']) for h in req['headers']],
            'post': post, 'status': resp['status'],
            'resp_headers': [(h['name'], h['value']) for h in resp['headers']],
            'body': body, 'ts': e.get('startedDateTime'),
        })
    return out

def hdr_pairs(entry, prefix='x-kpsdk'):
    return [(k, v) for k, v in entry['req_headers'] if k.lower().startswith(prefix)]

def show_req(label, e):
    print(f'\n=== {label}: {e["method"]} {e["url"][:100]}')
    print('  请求头顺序:')
    for k, v in e['req_headers']:
        mark = ' <<<' if k.lower().startswith('x-kpsdk') else ''
        val = v if len(str(v)) <= 80 else str(v)[:60] + f'...({len(str(v))}ch)'
        print(f'    {k}: {val}{mark}')
    if e['post'] is not None:
        raw = e['post'] if isinstance(e['post'], bytes) else str(e['post']).encode()
        print(f'  请求体: {len(raw)}B, 头16字节: {raw[:16].hex()}')

def main():
    real = load_har(sys.argv[1])
    print(f'真浏览器会话: {len(real)} 个请求')
    kpsdk_resp = []
    for e in real:
        for k, v in e['resp_headers']:
            if k.lower().startswith('x-kpsdk'):
                kpsdk_resp.append((e['ts'], e['method'], e['url'][-40:], e['status'], k, v[:40]))
    print('\n--- x-kpsdk 响应头时间线 ---')
    for t, m, u, st, k, v in kpsdk_resp:
        print(f'  {t} {m} ...{u} [{st}] {k}={v}')
    tls = [e for e in real if '/tl' in e['url'] and e['method'] == 'POST']
    for e in tls: show_req('真浏览器 /tl', e)
    protected = [e for e in real if '/149e9513' not in e['url'] and e['status'] in (200, 429)
                 and any(k.lower().startswith('x-kpsdk') for k, _ in e['req_headers'])]
    for e in protected[:3]: show_req(f'真浏览器受保护请求 [{e["status"]}]', e)
    cds = [(e['url'][:60], v) for e in real for k, v in e['req_headers'] if k.lower() == 'x-kpsdk-cd']
    print(f'\n--- 真实 cd 样本 {len(cds)} 枚（写入 real-cd-samples.json 喂 kasada-cd-verify.mjs）---')
    samples = []
    for e in real:
        h = dict((k.lower(), v) for k, v in e['req_headers'])
        if 'x-kpsdk-cd' in h:
            rh = dict((k.lower(), v) for k, v in e['resp_headers'])
            samples.append({'url': e['url'], 'cd': h['x-kpsdk-cd'], 'ct': h.get('x-kpsdk-ct', ''),
                            'r': rh.get('x-kpsdk-r', ''), 'fc': rh.get('x-kpsdk-fc', ''),
                            'domain': 'www.realestate.com.au'})
            print(f"  {e['method']} {e['url'][:70]} -> cd {h['x-kpsdk-cd'][:80]}...")
    if samples:
        out = Path('samples/kasada/real-cd-samples.json')
        out.write_text(json.dumps(samples, indent=1, ensure_ascii=False))
        print(f'  已写 {out}')
    if len(sys.argv) > 2 and Path(sys.argv[2]).exists():
        ours = json.loads(Path(sys.argv[2]).read_text())
        print(f'\n--- 我方沙箱链 {len(ours)} 个请求（对照用）---')
        for r in ours:
            print(f"  {r['method']} ...{r['url'][-46:]} [{r['status']}] {r['len']}B")

if __name__ == '__main__':
    main()
