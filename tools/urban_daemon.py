#!/usr/bin/env python3
# 来源: 2026-12-06 | 用途: Urban VPN 8国固定本地端口常驻代理(JP8801 SG8802 MY8803 TW8804 HK8805 KR8806 US8807 GB8808),25分钟自动续令牌,JWT死了自动重注册,状态写 ~/.urban_vpn/status.json | 验证: 已验证(12-09重测: 8国全up,出口IP与12-06记录完全一致; 续期3轮后复测出口不变,HTTP/HTTPS都通; 机房IP)
# 什么时候用: 需要多国免费出口常驻、脚本里直接 curl -x http://127.0.0.1:端口 时; 守护跟沙箱走,新沙箱重跑 python3 urban_daemon.py
# 去哪找: https://raw.githubusercontent.com/xawarrior/swarm-playbook/main/tools/urban_daemon.py
"""Urban VPN always-on multi-country local proxy with automatic token refresh.

Free Urban VPN API route (reverse-engineered from the official Chrome
extension v5.15.1). No signup, no card. One local port per country; each port
is a plain HTTP/HTTPS (CONNECT) proxy that forwards through one Urban VPN
node. Proxy tokens last 30 minutes; this daemon renews them before expiry,
re-registers anonymously if the JWT dies, and writes status to a JSON file.

Usage:
    python3 urban_daemon.py                 # run in foreground
    nohup python3 urban_daemon.py &         # background

Then:  curl -x http://127.0.0.1:8801 https://api.ipify.org   # Japan
Status: cat ~/.urban_vpn/status.json

Env overrides:
    URBAN_COUNTRIES="JP:8801,SG:8802,US:8807"   country:port list
    URBAN_RENEW_SECONDS=1500                    token renewal interval (default 25 min)
    URBAN_STATUS_FILE=/path/status.json
"""
import base64, json, os, socket, threading, time, urllib.request, urllib.error

API = 'https://api-pro.urban-vpn.com/rest/v1'
STATS = 'https://stats.urban-vpn.com/api/rest/v2/entrypoints/countries'
CA = 'URBAN_VPN_BROWSER_EXTENSION'
HOME = os.path.expanduser('~/.urban_vpn')
STATUS_FILE = os.environ.get('URBAN_STATUS_FILE', os.path.join(HOME, 'status.json'))
RENEW = int(os.environ.get('URBAN_RENEW_SECONDS', '1500'))
DEFAULT_COUNTRIES = [('JP', 8801), ('SG', 8802), ('MY', 8803), ('TW', 8804),
                     ('HK', 8805), ('KR', 8806), ('US', 8807), ('GB', 8808)]


def countries_from_env():
    spec = os.environ.get('URBAN_COUNTRIES')
    if not spec:
        return list(DEFAULT_COUNTRIES)
    out = []
    for part in spec.split(','):
        cc, port = part.strip().split(':')
        out.append((cc.upper(), int(port)))
    return out


def post(url, body, bearer=None, timeout=20):
    h = {'content-type': 'application/json'}
    if bearer:
        h['authorization'] = 'Bearer ' + bearer
    r = urllib.request.Request(url, json.dumps(body).encode(), h)
    return json.load(urllib.request.urlopen(r, timeout=timeout))


class Auth:
    """Anonymous registration + accs JWT, with re-register on auth failure."""
    def __init__(self):
        self.lock = threading.Lock()
        self.jwt = None
        self.register()

    def register(self):
        with self.lock:
            v = post(f'{API}/registrations/clientApps/{CA}/users/anonymous',
                     {"clientApp": {"name": CA, "browser": "CHROME"}})['value']
            self.jwt = post(f'{API}/security/tokens/accs',
                            {"type": "accs", "clientApp": {"name": CA}},
                            bearer=v)['value']
            self.registered_at = time.time()

    def proxy_token(self, signature):
        for attempt in range(2):
            try:
                return post(f'{API}/security/tokens/accs-proxy',
                            {"type": "accs-proxy", "clientApp": {"name": CA},
                             "signature": signature},
                            bearer=self.jwt)['value']
            except urllib.error.HTTPError as e:
                if e.code in (401, 403) and attempt == 0:
                    self.register()
                    continue
                raise


def fetch_servers(jwt):
    r = urllib.request.Request(STATS, headers={
        'X-Client-App': CA, 'Authorization': 'Bearer ' + jwt,
        'Accept': 'application/json'})
    cs = json.load(urllib.request.urlopen(r, timeout=20))['countries']['elements']
    return {c['code']['iso2']: c['servers']['elements'] for c in cs}


def check_exit(host, port, token, timeout=15):
    """Return exit IP via the upstream HTTP proxy, or raise."""
    auth = base64.b64encode(f'{token}:1'.encode()).decode()
    conn = socket.create_connection((host, port), timeout=timeout)
    req = ('GET http://ip-api.com/json/?fields=query,country,city HTTP/1.1\r\n'
           f'Host: ip-api.com\r\nProxy-Authorization: Basic {auth}\r\n'
           'Connection: close\r\n\r\n')
    conn.sendall(req.encode())
    data = b''
    while True:
        chunk = conn.recv(65536)
        if not chunk:
            break
        data += chunk
    conn.close()
    body = data.split(b'\r\n\r\n', 1)[1]
    # handle chunked encoding loosely
    try:
        return json.loads(body.decode(errors='replace'))
    except Exception:
        txt = body.decode(errors='replace')
        start = txt.find('{')
        return json.loads(txt[start:])


class CountryProxy(threading.Thread):
    def __init__(self, auth, cc, port, servers):
        super().__init__(daemon=True)
        self.auth, self.cc, self.port = auth, cc, port
        self.servers = servers
        self.node_idx = 0
        self.token = None
        self.node = None
        self.lock = threading.Lock()
        self.status = {'country': cc, 'port': port, 'state': 'starting',
                       'renewals': 0, 'errors': []}
        self.stop_flag = False

    def current(self):
        with self.lock:
            return self.node, self.token

    def connect_once(self):
        servers = self.servers.get(self.cc, [])
        if not servers:
            raise RuntimeError(f'no nodes for {self.cc}')
        last = None
        for i in range(len(servers)):
            s = servers[(self.node_idx + i) % len(servers)]
            a = s['address']['primary']
            try:
                tok = self.auth.proxy_token(s['signature'])
                exit_info = check_exit(a['host'], a['port'], tok)
                with self.lock:
                    self.node = {'host': a['host'], 'port': a['port'],
                                 'name': s.get('name'), 'city': s.get('city')}
                    self.token = tok
                    self.node_idx = (self.node_idx + i) % len(servers)
                return exit_info
            except Exception as e:
                last = e
                continue
        raise last

    def run(self):
        while not self.stop_flag:
            try:
                exit_info = self.connect_once()
                with self.lock:
                    self.status.update({
                        'state': 'up',
                        'node': self.node,
                        'exit_ip': exit_info.get('query'),
                        'exit_country': exit_info.get('country'),
                        'exit_city': exit_info.get('city'),
                        'last_renew': time.strftime('%Y-%m-%dT%H:%M:%S%z'),
                        'renewals': self.status['renewals'] + 1,
                    })
                write_status()
                time.sleep(RENEW)
            except Exception as e:
                with self.lock:
                    self.status['state'] = 'error'
                    self.status['errors'] = (self.status['errors'] + [
                        f"{time.strftime('%H:%M:%S')} {type(e).__name__}: {e}"])[-5:]
                write_status()
                time.sleep(20)

    def serve_client(self, client):
        node, token = self.current()
        if not node or not token:
            client.close()
            return
        try:
            client.settimeout(30)
            first = b''
            while b'\r\n\r\n' not in first:
                chunk = client.recv(65536)
                if not chunk:
                    client.close(); return
                first += chunk
            head, _, rest = first.partition(b'\r\n\r\n')
            lines = head.split(b'\r\n')
            auth = base64.b64encode(f'{token}:1'.encode()).decode()
            up = socket.create_connection((node['host'], node['port']), timeout=20)
            keep = [l for l in lines[1:]
                    if not l.lower().startswith((b'proxy-authorization', b'proxy-connection'))]
            out = b'\r\n'.join([lines[0]] + keep +
                               [f'Proxy-Authorization: Basic {auth}'.encode(),
                                b'Proxy-Connection: close', b'Connection: close']) + b'\r\n\r\n' + rest
            up.sendall(out)
            if lines[0].upper().startswith(b'CONNECT'):
                resp = b''
                while b'\r\n\r\n' not in resp:
                    chunk = up.recv(65536)
                    if not chunk:
                        client.close(); up.close(); return
                    resp += chunk
                client.sendall(b'HTTP/1.1 200 Connection Established\r\n\r\n')
                # relay both ways
                def pump(a, b):
                    try:
                        while True:
                            d = a.recv(65536)
                            if not d:
                                break
                            b.sendall(d)
                    except Exception:
                        pass
                    finally:
                        try: b.shutdown(socket.SHUT_WR)
                        except Exception: pass
                t = threading.Thread(target=pump, args=(client, up), daemon=True)
                t.start()
                pump(up, client)
            else:
                while True:
                    d = up.recv(65536)
                    if not d:
                        break
                    client.sendall(d)
            up.close()
        except Exception:
            pass
        finally:
            try: client.close()
            except Exception: pass


STATUS_LOCK = threading.Lock()
PROXIES = []


def write_status():
    with STATUS_LOCK:
        os.makedirs(HOME, exist_ok=True)
        data = {
            'updated': time.strftime('%Y-%m-%dT%H:%M:%S%z'),
            'renew_seconds': RENEW,
            'countries': [p.status for p in PROXIES],
        }
        tmp = STATUS_FILE + '.tmp'
        with open(tmp, 'w') as f:
            json.dump(data, f, indent=1)
        os.replace(tmp, STATUS_FILE)


def main():
    auth = Auth()
    servers = fetch_servers(auth.jwt)
    for cc, port in countries_from_env():
        p = CountryProxy(auth, cc, port, servers)
        PROXIES.append(p)
        p.start()
    # listeners
    socks = []
    for p in PROXIES:
        s = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
        s.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
        s.bind(('127.0.0.1', p.port))
        s.listen(50)
        socks.append((s, p))
    write_status()
    print('listening: ' + ', '.join(f'{p.cc}=127.0.0.1:{p.port}' for p in PROXIES), flush=True)
    while True:
        for s, p in socks:
            s.settimeout(0.5)
            try:
                client, _ = s.accept()
                threading.Thread(target=p.serve_client, args=(client,), daemon=True).start()
            except socket.timeout:
                pass


if __name__ == '__main__':
    main()
