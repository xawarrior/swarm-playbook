#!/usr/bin/env python3
# 来源: 2026-12-06 | 用途: Urban VPN 免费节点一次性代理(82国免注册,输出可直接用的 curl -x 参数) | 验证: 已验证(12-09重测: JP 取到东京节点 103.108.230.50, curl 经它 ipify 返回同IP; 机房IP非住宅)
# 什么时候用: 要某国免费机房出口(区域解锁/换地区测试)且只需一次性用;令牌30分钟,要常驻用 urban_daemon.py
# 去哪找: https://raw.githubusercontent.com/xawarrior/swarm-playbook/main/tools/urban_proxy.py
"""Urban VPN free node proxy, no signup. Usage: python3 urban_proxy.py JP  -> prints curl proxy args.
Tokens last 30 min and are bound to one node; re-run to refresh."""
import json,sys,urllib.request as u
B='https://api-pro.urban-vpn.com/rest/v1';CA='URBAN_VPN_BROWSER_EXTENSION'
def post(url,body,h={}):
    r=u.Request(url,json.dumps(body).encode(),{'content-type':'application/json',**h});return json.load(u.urlopen(r,timeout=20))
v=post(f'{B}/registrations/clientApps/{CA}/users/anonymous',{"clientApp":{"name":CA,"browser":"CHROME"}})['value']
t=post(f'{B}/security/tokens/accs',{"type":"accs","clientApp":{"name":CA}},{'authorization':'Bearer '+v})['value']
r=u.Request('https://stats.urban-vpn.com/api/rest/v2/entrypoints/countries',headers={'X-Client-App':CA,'Authorization':'Bearer '+t,'Accept':'application/json'})
cs=json.load(u.urlopen(r,timeout=20))['countries']['elements']
cc=sys.argv[1].upper()
c=[x for x in cs if x['code']['iso2']==cc][0];s=c['servers']['elements'][0];a=s['address']['primary']
p=post(f'{B}/security/tokens/accs-proxy',{"type":"accs-proxy","clientApp":{"name":CA},"signature":s['signature']},{'authorization':'Bearer '+t})['value']
print(f"curl -x http://{a['host']}:{a['port']} --proxy-user '{p}:1' https://api.ipify.org   # {s['name']} {s['city']}")
