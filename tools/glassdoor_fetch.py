#!/usr/bin/env python3
# 来源: 2026-12-09 | 用途: 用本地 FlareSolverr 取 cf_clearance + curl_cffi 纯 HTTP 抓 glassdoor 公开页 | 验证: 已验证(3次冷启动全成, 19/28/27s)
# 什么时候用: 目标站是 Cloudflare Bot Management(如 glassdoor)且不想开云浏览器时; 需本机 FlareSolverr 跑在 127.0.0.1:8191
# 去哪找: https://raw.githubusercontent.com/xawarrior/swarm-playbook/main/tools/glassdoor_fetch.py
"""Public Glassdoor fetch using a locally running FlareSolverr and HTTP replay.
No stored credentials; no user browser; no paid solver. Bounded one-time bootstrap.
"""
import argparse,json,re,sys
from pathlib import Path
from curl_cffi import requests

def challenged(r):
    return r.headers.get('cf-mitigated') == 'challenge' or r.status_code in (403,429)

def main():
    p=argparse.ArgumentParser()
    p.add_argument('url',nargs='?',default='https://www.glassdoor.com/Job/jobs.htm?sc.keyword=software%20engineer')
    p.add_argument('--solver',default='http://127.0.0.1:8191/v1')
    p.add_argument('--output',default='glassdoor.html')
    a=p.parse_args()
    if not a.url.startswith('https://www.glassdoor.com/'):
        p.error('This tested recipe is restricted to www.glassdoor.com')
    with requests.Session(impersonate='chrome',trust_env=False) as client:
        result=client.post(a.solver,json={'cmd':'request.get','url':'https://www.glassdoor.com/','maxTimeout':45000},timeout=65).json()
        sol=result.get('solution',{})
        cookies=[c for c in sol.get('cookies',[]) if c['name'] in ('cf_clearance','__cf_bm')]
        if result.get('status')!='ok' or not any(c['name']=='cf_clearance' for c in cookies):
            raise RuntimeError('Local bootstrap did not provide cf_clearance. Stop, do not loop.')
        headers={'User-Agent':sol['userAgent'],'Cookie':'; '.join(c['name']+'='+c['value'] for c in cookies)}
        r=client.get(a.url,headers=headers,timeout=30)
        if challenged(r):
            raise RuntimeError('HTTP replay was challenged. Stop, do not retry repeatedly.')
        Path(a.output).write_text(r.text,encoding='utf-8')
        title=re.search(r'<title[^>]*>(.*?)</title>',r.text,re.S|re.I)
        print(json.dumps({'status':r.status_code,'title':title.group(1) if title else None,'bytes':len(r.content),'output':a.output},ensure_ascii=False))
if __name__=='__main__':main()
