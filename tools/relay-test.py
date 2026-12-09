# 来源: 2026-12-04 | 用途: Cloudflare WebSocket中转链路自测(仅标准库): 根地址应404/对密钥隧道取出口IP/错密钥应拒 | 验证: 部分已验证(12-04原版在旧中转上三项全对; 旧中转已删,12-09参数化重写后用本地模拟WS服务器验证三项逻辑,未对真实中转复测)
# 什么时候用: 搭好 CF 中转(WS隧道)后让沙箱或手机上的灵光自测是否通; 用环境变量传 RELAY_HOST/RELAY_KEY,脚本里不写密钥
# 去哪找: https://raw.githubusercontent.com/xawarrior/swarm-playbook/main/tools/relay-test.py
# CF 中转测试脚本，仅标准库，Python3 直接跑：python3 relay-test.py
# 测三项：1 根地址 404  2 对密钥隧道取 ifconfig.me  3 错密钥被拒
import socket, ssl, os, base64, struct, sys, time

# 参数用环境变量传(不在脚本里写死密钥): RELAY_HOST=中转域名 RELAY_KEY=路径密钥 [RELAY_PORT=443] [RELAY_TLS=0 表示明文,仅本地自测用]
HOST = os.environ.get("RELAY_HOST") or sys.exit("先设置 RELAY_HOST 和 RELAY_KEY 环境变量")
KEY = os.environ.get("RELAY_KEY") or sys.exit("先设置 RELAY_KEY 环境变量")
PORT = int(os.environ.get("RELAY_PORT", "443"))
TLS = os.environ.get("RELAY_TLS", "1") != "0"

def conn():
    s = socket.create_connection((HOST, PORT), timeout=15)
    return ssl.create_default_context().wrap_socket(s, server_hostname=HOST) if TLS else s

def ws_open(path):
    s = conn()
    k = base64.b64encode(os.urandom(16)).decode()
    s.sendall(("GET %s HTTP/1.1\r\nHost: %s\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n"
               "Sec-WebSocket-Key: %s\r\nSec-WebSocket-Version: 13\r\n\r\n" % (path, HOST, k)).encode())
    buf = b""
    while b"\r\n\r\n" not in buf:
        d = s.recv(4096)
        if not d: break
        buf += d
    head, _, rest = buf.partition(b"\r\n\r\n")
    return s, head.decode(errors="replace").split("\r\n")[0], rest

def ws_send(s, data):
    n = len(data); mask = os.urandom(4)
    h = b"\x82"
    if n < 126: h += bytes([0x80 | n])
    elif n < 65536: h += bytes([0x80 | 126]) + struct.pack(">H", n)
    else: h += bytes([0x80 | 127]) + struct.pack(">Q", n)
    s.sendall(h + mask + bytes(b ^ mask[i % 4] for i, b in enumerate(data)))

def ws_recv_all(s, first=b"", timeout=8):
    s.settimeout(timeout); buf = first; out = b""
    try:
        while True:
            while len(buf) < 2:
                d = s.recv(65536)
                if not d: return out
                buf += d
            op = buf[0] & 0xF; n = buf[1] & 0x7F; i = 2
            if n == 126:
                while len(buf) < 4: buf += s.recv(65536)
                n = struct.unpack(">H", buf[2:4])[0]; i = 4
            elif n == 127:
                while len(buf) < 10: buf += s.recv(65536)
                n = struct.unpack(">Q", buf[2:10])[0]; i = 10
            while len(buf) < i + n:
                d = s.recv(65536)
                if not d: return out
                buf += d
            if op == 8: return out
            out += buf[i:i + n]; buf = buf[i + n:]
    except Exception:
        return out

print("== 1 根地址（应 404）")
s = conn()
s.sendall(("GET / HTTP/1.1\r\nHost: %s\r\nConnection: close\r\n\r\n" % HOST).encode())
print(s.recv(200).decode(errors="replace").split("\r\n")[0])

print("== 2 对密钥隧道 -> ifconfig.me:80（应 101，再回 200）")
t = time.time()
s, st, rest = ws_open("/%s/ifconfig.me:80" % KEY)
print("握手:", st, "%.2fs" % (time.time() - t))
if "101" in st:
    ws_send(s, b"GET /ip HTTP/1.1\r\nHost: ifconfig.me\r\nConnection: close\r\n\r\n")
    r = ws_recv_all(s, rest).decode(errors="replace")
    print(r.split("\r\n")[0]); print("出口IP:", r.strip().split("\n")[-1])

print("== 3 错密钥（应被拒 404）")
s, st, _ = ws_open("/wrongkey/ifconfig.me:80")
print(st)
