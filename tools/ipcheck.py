#!/usr/bin/env python3
# 来源: 2026-12-09 | 用途: 批量IPv4信誉自查(Spamhaus DNSBL+Scamalytics等,输出CSV) | 验证: 已验证(首批8个IP实跑出结果,池内4个住宅出口Scamalytics 0-11)
# 什么时候用: 换出口/建池后要检查IP是否干净、是否被标机房/黑名单时
# 去哪找: https://raw.githubusercontent.com/xawarrior/swarm-playbook/main/tools/ipcheck.py
"""Batch IPv4 reputation diagnostics. See README.md for limits and interpretation."""
import argparse
import csv
import hashlib
import html
import ipaddress
import json
import re
import sys
import time
import urllib.error
import urllib.request
from datetime import datetime, timezone
from pathlib import Path

import dns.exception
import dns.resolver

VERSION = '1.0.0'
ZEN_CODES = {'127.0.0.2': 'SBL', '127.0.0.3': 'CSS', '127.0.0.4': 'XBL/CBL',
             '127.0.0.9': 'DROP', '127.0.0.10': 'PBL/ISP', '127.0.0.11': 'PBL/Spamhaus'}
ERROR_CODES = {'127.255.255.252': 'DNSBL name error',
               '127.255.255.254': 'public/open resolver refused',
               '127.255.255.255': 'query limit/policy refusal'}


def now():
    return datetime.now(timezone.utc).isoformat()


def dump(path, obj):
    path.write_text(json.dumps(obj, ensure_ascii=False, indent=2), encoding='utf-8')


class Client:
    def __init__(self, interval=5):
        self.interval = max(5, interval)
        self.last = {}
        self.stopped = set()

    def get(self, url, service):
        if service in self.stopped:
            return {'status': 'skipped', 'error': 'earlier HTTP refusal/rate limit; no retry', 'url': url}, ''
        delay = self.interval if service == 'scamalytics' else 1.5
        time.sleep(max(0, delay - (time.monotonic() - self.last.get(service, -100000))))
        self.last[service] = time.monotonic()
        meta = {'url': url, 'checked_at': now()}
        try:
            req = urllib.request.Request(url, headers={'User-Agent': f'IPReputationSelfCheck/{VERSION}'})
            with urllib.request.urlopen(req, timeout=20) as response:
                body = response.read(2_000_001)
                if len(body) > 2_000_000:
                    raise ValueError('response exceeds 2 MB')
                meta.update(status='ok', http_status=response.status, final_url=response.url,
                            sha256=hashlib.sha256(body).hexdigest())
                return meta, body.decode('utf-8', errors='replace')
        except urllib.error.HTTPError as exc:
            if exc.code in (403, 429):
                self.stopped.add(service)
            meta.update(status='unavailable', http_status=exc.code, error=str(exc))
        except Exception as exc:
            meta.update(status='unavailable', error=f'{type(exc).__name__}: {exc}')
        return meta, ''


def parse_scam(text, ip):
    # Only an explicit score from the requested IP's original page counts.
    heading = re.search(r'<h1\b[^>]*>(.*?)</h1>', text, re.I | re.S)
    title = html.unescape(re.sub('<[^>]+>', '', heading.group(1))) if heading else ''
    if not re.search(r'(?<![\d.])' + re.escape(ip) + r'(?![\d.])', title):
        return {'status': 'unverified', 'error': 'requested IP not confirmed in page H1'}
    scores = re.findall(r'Fraud\s+Score\s*:\s*(\d{1,3})\b', html.unescape(text), re.I)
    if not scores or len(set(scores)) != 1 or not 0 <= int(scores[0]) <= 100:
        return {'status': 'unverified', 'error': 'explicit unique 0-100 Fraud Score missing'}
    risks = re.findall(r'"risk"\s*:\s*"([a-z]+)"', text, re.I)
    plain = html.unescape(re.sub('<[^>]+>', ' ', text))
    return {'status': 'ok', 'score': int(scores[0]), 'provider_risk': risks[0] if risks else None,
            'network_inferred': bool(re.search(r'no visibility into the web traffic directly from', plain, re.I))}


def dns_query(resolver, name, kind='A'):
    result = {'name': name, 'type': kind, 'checked_at': now()}
    try:
        answer = resolver.resolve(name, kind, search=False)
        result.update(status='answer', values=sorted({str(x).rstrip('.') for x in answer}))
    except dns.resolver.NXDOMAIN:
        result.update(status='nxdomain', values=[])
    except dns.resolver.NoAnswer:
        result.update(status='noanswer', values=[])
    except Exception as exc:
        result.update(status='error', values=[], error=f'{type(exc).__name__}: {exc}')
    return result


def resolver_health(resolver):
    positive = dns_query(resolver, '2.0.0.127.zen.spamhaus.org')
    negative = dns_query(resolver, '1.0.0.127.zen.spamhaus.org')
    valid = (positive['status'] == 'answer' and
             {'127.0.0.2', '127.0.0.4', '127.0.0.10'}.issubset(positive['values']) and
             all(x in ZEN_CODES for x in positive['values']) and negative['status'] == 'nxdomain')
    return {'valid': valid, 'positive_control': positive, 'negative_control': negative,
            'nameservers': [str(x) for x in resolver.nameservers]}


def interpret_zen(raw, healthy):
    values = raw.get('values', [])
    if any(x.startswith('127.255.255.') for x in values):
        return {'status': 'unverified', 'reason': '; '.join(ERROR_CODES.get(x, x) for x in values)}
    if not healthy:
        return {'status': 'unverified', 'reason': 'resolver controls failed; no clean/listed conclusion'}
    if raw['status'] == 'nxdomain':
        return {'status': 'not_listed', 'labels': []}
    if raw['status'] != 'answer' or not values or any(x not in ZEN_CODES for x in values):
        return {'status': 'unverified', 'reason': 'unexpected/empty/failed DNS response'}
    labels = [ZEN_CODES[x] for x in values]
    return {'status': 'listed', 'labels': labels,
            'pbl_only': all(x in ('127.0.0.10', '127.0.0.11') for x in values)}


def verdict(row):
    scam, zen = row['scamalytics'], row['zen']
    cautions = []
    if zen['status'] == 'listed':
        cautions.append('PBL 邮件直投策略限制，不等于欺诈' if zen['pbl_only'] else 'ZEN 滥用名单命中')
    if scam['status'] == 'ok':
        score = scam['score']
        band = '较高' if score >= 60 else '中等' if score >= 20 else '较低'
        cautions.append(f'Scamalytics 风险{band}({score}/100)')
    missing = [name for name, data in [('Scamalytics', scam), ('ZEN', zen), ('ip-api', row['ip_api'])]
               if data['status'] not in ('ok', 'listed', 'not_listed')]
    if row['rdns']['status'] not in ('answer', 'nxdomain', 'noanswer'):
        missing.append('rDNS')
    if missing:
        cautions.append('证据不全:' + ','.join(missing))
    cautions.append('IPQS 缺失')
    return '; '.join(cautions)


def metadata(client, ip):
    url = f'http://ip-api.com/json/{ip}?fields=status,message,query,as,asname,isp,org,mobile,proxy,hosting'
    fetch, text = client.get(url, 'ip-api')
    result = dict(fetch)
    if fetch['status'] == 'ok':
        try:
            data = json.loads(text)
            if data.get('status') != 'success' or data.get('query') != ip:
                raise ValueError('provider failure or IP mismatch: ' + str(data.get('message')))
            result['data'] = data
            result['type'] = ','.join(x for x, flag in [('hosting', data.get('hosting')), ('proxy', data.get('proxy')),
                                                       ('mobile', data.get('mobile'))] if flag) or '未标记 hosting/proxy/mobile，非住宅证明'
        except Exception as exc:
            result.update(status='unverified', error=str(exc))
    return result, text


def table_rows(rows):
    for r in rows:
        api = r['ip_api']; data = api.get('data', {})
        scam = r['scamalytics']; zen = r['zen']
        yield [r['ip'], data.get('as', '缺'), data.get('org') or data.get('isp', '缺'), api.get('type', '缺'),
               (str(scam['score']) + (' (网络推断)' if scam.get('network_inferred') else '')) if scam['status'] == 'ok' else '未验证',
               zen['status'] + ':' + (','.join(zen.get('labels', [])) or zen.get('reason', '')),
               ','.join(r['rdns'].get('values', [])) or r['rdns']['status'], r['verdict']]


def write_results(output, report):
    headers = ['IP', 'ASN', '组织', 'ip-api 标记类型', 'Scamalytics 分', 'Spamhaus ZEN', 'rDNS', '综合判定']
    rows = list(table_rows(report['rows']))
    dump(output / 'results.json', report)
    with (output / 'results.csv').open('w', newline='', encoding='utf-8-sig') as f:
        safe = lambda value: "'" + str(value) if str(value).startswith(('=', '+', '-', '@', '\t', '\r')) else value
        writer = csv.writer(f); writer.writerow(headers); writer.writerows([[safe(v) for v in row] for row in rows])
    escape = lambda x: str(x).replace('|', '\\|').replace('\n', ' ')
    lines = ['# IP 信誉首批结果', '', 'UTC: ' + report['finished_at'], '',
             'ZEN 解析器健康校验: ' + str(report['zen_health']['valid']), '',
             '| ' + ' | '.join(headers) + ' |', '|' + '|'.join(['---'] * len(headers)) + '|']
    lines += ['| ' + ' | '.join(map(escape, row)) + ' |' for row in rows]
    lines += ['', '分段是本工具启发式，不是 Scamalytics 官方风险等级。IPQS 按委派上下文标缺，未请求。',
              '缺失不是 0 分；ZEN 不在名单不等于干净；PBL 不等于欺诈；本表不预测特定网站是否放行。',
              'Scamalytics 可能按网络整体推断，详见 JSON network_inferred。ip-api 免费接口为 HTTP，非加密。', '',
              '## 原始来源', '']
    for row in report['rows']:
        lines += [f"- {row['ip']}: {row['scamalytics']['url']} ; {row['ip_api']['url']} ; DNS {row['zen_raw']['name']}"]
    (output / 'results.md').write_text('\n'.join(lines) + '\n', encoding='utf-8')


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('ips', nargs='*')
    parser.add_argument('--input', type=Path, help='IPv4 file: one per line, # comments accepted')
    parser.add_argument('--output-dir', type=Path, default=Path('ip-results-' + datetime.now().strftime('%Y%m%d-%H%M%S')))
    parser.add_argument('--interval', type=float, default=5, help='Scamalytics minimum spacing, clamped to >=5 seconds')
    parser.add_argument('--resolver', action='append', help='dedicated recursive DNS IPv4/IPv6; default OS resolver')
    args = parser.parse_args()
    raw = list(args.ips)
    if args.input:
        raw += [line.split('#', 1)[0].strip() for line in args.input.read_text().splitlines()]
    ips = []
    for item in filter(None, raw):
        try:
            ip = ipaddress.ip_address(item)
            if ip.version != 4 or not ip.is_global:
                raise ValueError('only public IPv4 supported')
        except ValueError as exc:
            parser.error(f'{item}: {exc}')
        if str(ip) not in ips:
            ips.append(str(ip))
    if not ips:
        parser.error('supply public IPv4 addresses or --input')
    output = args.output_dir
    output.mkdir(parents=True, exist_ok=False)
    evidence = output / 'evidence'; evidence.mkdir()
    resolver = dns.resolver.Resolver(); resolver.timeout = 3; resolver.lifetime = 6
    if args.resolver:
        resolver.nameservers = [str(ipaddress.ip_address(x)) for x in args.resolver]
    health = resolver_health(resolver)
    client = Client(args.interval)
    report = {'version': VERSION, 'started_at': now(), 'zen_health': health, 'rows': [],
              'ipqs': {'status': 'not_checked', 'reason': 'delegated context: web Cloudflare 403, intentionally missing'},
              'thresholds': {'lower': '0-19', 'medium': '20-59', 'higher': '60-100', 'source': 'local heuristic, not provider bands'}}
    for ip in ips:
        print(f'Checking {ip}', file=sys.stderr, flush=True)
        api, api_text = metadata(client, ip)
        url = f'https://scamalytics.com/ip/{ip}'
        fetch, page = client.get(url, 'scamalytics')
        scam = {**fetch, **parse_scam(page, ip)} if fetch['status'] == 'ok' else fetch
        if page:
            (evidence / f'{ip}.scamalytics.html').write_text(page, encoding='utf-8')
        if api_text:
            (evidence / f'{ip}.ip-api.json').write_text(api_text, encoding='utf-8')
        name = '.'.join(reversed(ip.split('.'))) + '.zen.spamhaus.org'
        raw_zen = dns_query(resolver, name)
        row = {'ip': ip, 'checked_at': now(), 'ip_api': api, 'scamalytics': scam,
               'zen_raw': raw_zen, 'zen': interpret_zen(raw_zen, health['valid']),
               'rdns': dns_query(resolver, ipaddress.ip_address(ip).reverse_pointer, 'PTR')}
        row['verdict'] = verdict(row)
        report['rows'].append(row)
        report['finished_at'] = now()
        write_results(output, report)  # checkpoint after every completed IP
    print(str(output.resolve()))


if __name__ == '__main__':
    main()
