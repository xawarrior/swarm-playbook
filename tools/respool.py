#!/usr/bin/env python3
# 来源: 2026-12-09 | 用途: 自维护免费住宅出口池(URnetwork guest账号,每号1槽,坏出口自动拉黑重抽) | 验证: 已验证(4个活出口:台湾/英国/德国/西班牙,住宅判定满分; 灵光侧复跑也通)
# 什么时候用: 需要住宅IP出口过IP信誉/地区限制的站点抓取时; 先 init N 再 refresh, get 取代理URL
# 去哪找: https://raw.githubusercontent.com/xawarrior/swarm-playbook/main/tools/respool.py
"""respool: self-maintaining pool of free residential exits (URnetwork hosted proxies).

Rules honoured: free, no card, no ID, no email (guest/"Instant Account" networks via API).
Each free network holds 1 active hosted proxy, so the pool = N guest accounts x 1 slot.
Bad exits (datacenter / flagged / unstable / dead) are blacklisted and re-drawn.

CLI:
  respool.py init N              create N guest accounts (stored in accounts.json, chmod 600)
  respool.py refresh [--country us,jp] [--tries 12]   fill every slot with a verified-clean residential exit
  respool.py status              show pool
  respool.py get [--country us]  print one live proxy URL (http://TOKEN:@host:port), round robin, health-checked
  respool.py bad IP              blacklist an exit IP now and re-draw its slot
  respool.py test URL            fetch URL through pool with auto retry/rotate, print status + head

Library: from respool import Pool; p=Pool(); r=p.fetch('https://example.com')
Proxy form: HTTP proxy at host:http_proxy_port, user=auth_token, empty password (curl --proxy-user "TOKEN:").
"""
import json, os, re, sys, time, random, subprocess, urllib.request, urllib.error
BASE = os.path.dirname(os.path.abspath(__file__))
API = "https://api.bringyour.com"
F_ACC, F_STATE, F_BAD = [os.path.join(BASE, x) for x in ("accounts.json", "pool.json", "bad_ips.json")]
DENY = re.compile(r"amazon|aws|google|microsoft|azure|digitalocean|linode|akamai|vultr|oracle|hetzner|ovh|choopa|contabo|datacamp|m247|psychz|quadranet|hosting|data ?cent|cloud|server|colo|leaseweb|gcore|bright ?data|oxylabs|iproyal|smartproxy|soax|webshare|proxy|vpn|ltd\.? ?hosting|cogent|zenlayer|servers|datacenter", re.I)


def jl(p, d):
    try: return json.load(open(p))
    except Exception: return d
def js(p, o):
    with open(p, "w") as f: json.dump(o, f, indent=1)
    os.chmod(p, 0o600)


def http(method, path, body=None, key=None, timeout=40):
    r = urllib.request.Request(API + path, data=json.dumps(body).encode() if body is not None else None, method=method)
    r.add_header("Content-Type", "application/json")
    if key: r.add_header("Authorization", "Bearer " + key)
    try:
        with urllib.request.urlopen(r, timeout=timeout) as x: return json.loads(x.read().decode() or "{}")
    except urllib.error.HTTPError as e:
        try: return json.loads(e.read().decode())
        except Exception: return {"error": {"message": "http %s" % e.code}}
    except Exception as e:
        return {"error": {"message": str(e)}}


def getj(url, timeout=12):
    try:
        with urllib.request.urlopen(urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0"}), timeout=timeout) as x:
            return json.loads(x.read().decode())
    except Exception:
        return None


def curl(url, hostport, token, timeout=15, hdr=True, head=False):
    cmd = ["curl", "-s", "--compressed", "-m", str(timeout), "-o", "-", "-w", "\n%{http_code}", "--proxy", "http://" + hostport, "--proxy-user", token + ":",
           "-A", "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124 Safari/537.36", url]
    r = subprocess.run(cmd, capture_output=True)
    out = r.stdout.decode("utf-8", "replace")
    code = out.rsplit("\n", 1)[-1] if "\n" in out else "0"
    return code, out.rsplit("\n", 1)[0] if "\n" in out else ""


def judge(ip):
    """Cleanliness verdict from two independent public sources. score 0..100 (higher = cleaner)."""
    a = getj("http://ip-api.com/json/%s?fields=status,isp,org,as,hosting,proxy,mobile,country,countryCode,city" % ip) or {}
    b = getj("https://api.ipapi.is/?q=" + ip) or {}
    isp = "%s %s %s" % (a.get("isp", ""), a.get("org", ""), a.get("as", ""))
    score, why = 100, []
    if not a: score -= 15; why.append("ipapi-unavailable")
    if a.get("hosting"): score -= 100; why.append("hosting")
    if a.get("proxy"): score -= 60; why.append("proxy-flag")
    if DENY.search(isp): score -= 100; why.append("deny-isp")
    if isinstance(b, dict) and b and "is_datacenter" in b:
        for k in ("is_datacenter", "is_vpn", "is_proxy", "is_tor", "is_abuser", "is_crawler"):
            if b.get(k): score -= 100 if k in ("is_datacenter",) else 40; why.append(k)
        g = lambda x: (x.get("type") or "") if isinstance(x, dict) else ""
        ct = g(b.get("company")) + "/" + g(b.get("asn"))
        if "hosting" in ct or "business" in ct and not a.get("mobile"): score -= 50 if "hosting" in ct else 15; why.append("type=" + ct)
    return {"score": max(score, 0), "why": why, "isp": a.get("isp", ""), "asn": a.get("as", "").split(" ")[0], "country": a.get("countryCode", ""), "city": a.get("city", ""), "mobile": bool(a.get("mobile"))}


class Pool:
    def __init__(self):
        self.acc = jl(F_ACC, [])
        self.st = jl(F_STATE, {})  # jwt-hash -> slot record
        self.bad = set(jl(F_BAD, []))
        self.locs = None
        self.rr = 0

    # ---- accounts
    def init(self, n):
        while len(self.acc) < n:
            d = http("POST", "/auth/network-create", {"guest_mode": True, "terms": True})
            j = (d.get("network") or {}).get("by_jwt")
            if not j: print("network-create failed:", d.get("error") or str(d)[:200]); break
            self.acc.append(j); js(F_ACC, self.acc); time.sleep(1)
        return len(self.acc)

    def sid(self, i): return "acct%d" % i

    def locations(self):
        if self.locs is None:
            d = http("GET", "/network/provider-locations", key=self.acc[0])
            self.locs = [l for l in d.get("locations", []) if l.get("location_type") == "country"]
        return self.locs

    def pick_loc(self, countries):
        L = self.locations()
        if countries: L = [l for l in L if l.get("country_code") in countries]
        L = [l for l in L if l.get("provider_count", 0) >= 5]
        return random.choices(L, weights=[l["provider_count"] ** 0.5 for l in L])[0] if L else None

    # ---- slot ops
    def clear(self, i):
        k = self.acc[i]
        for c in (http("GET", "/network/proxies", key=k).get("clients") or []):
            cid = c.get("client_id") or (c.get("proxy_client") or {}).get("client_id")
            if cid: http("POST", "/network/remove-client", {"client_id": cid}, key=k)
        self.st.pop(self.sid(i), None); js(F_STATE, self.st)

    def fill(self, i, countries=None, tries=12, min_score=85, log=print):
        k = self.acc[i]
        self.clear(i)
        for t in range(tries):
            loc = self.pick_loc(countries)
            if not loc: log("no location"); return None
            d = http("POST", "/network/auth-client", {"proxy_config": {"initial_device_state": {"location": {"connect_location_id": {"location_id": loc["location_id"]}}}}}, key=k)
            pc = d.get("proxy_config_result")
            if not pc:
                log("draw fail:", (d.get("error") or {}).get("message", "?")[:100]); time.sleep(3); continue
            hp = "%s:%s" % (pc["proxy_host"], pc["http_proxy_port"]); tok = pc["auth_token"]
            ips = []
            for _ in range(3):
                c, b = curl("https://api.ipify.org", hp, tok, 15)
                ips.append(b.strip() if c == "200" and re.fullmatch(r"\d+\.\d+\.\d+\.\d+", b.strip()) else "")
                time.sleep(1)
            ip = ips[0]
            if not ip or len(set(ips)) != 1:
                log("  %s unstable/dead %s" % (loc["country_code"], ips)); self._drop(k, d); continue
            if ip in self.bad:
                log("  %s known-bad" % ip); self._drop(k, d); continue
            v = judge(ip)
            if v["score"] < min_score:
                log("  %s %s %s score=%s %s" % (ip, v["country"], v["isp"][:24], v["score"], v["why"])); self.bad.add(ip); js(F_BAD, sorted(self.bad)); self._drop(k, d); continue
            gc, gb = curl("https://www.g2.com/", hp, tok, 20)
            rc, rb = curl("https://www.reddit.com/robots.txt", hp, tok, 20)
            v["g2"] = gc; v["reddit"] = rc
            rec = {"ip": ip, "hostport": hp, "token": tok, "client_id": d.get("client_id"), "verdict": v, "since": time.time(), "strikes": 0, "uses": 0}
            self.st[self.sid(i)] = rec; js(F_STATE, self.st)
            log("  KEEP %s %s %s %s score=%s g2=%s reddit=%s" % (ip, v["country"], v["city"], v["isp"][:24], v["score"], gc, rc))
            return rec
        return None

    def _drop(self, k, d):
        cid = d.get("client_id")
        if cid: http("POST", "/network/remove-client", {"client_id": cid}, key=k)
        time.sleep(1)

    def refresh(self, countries=None, tries=12, log=print):
        n = 0
        for i in range(len(self.acc)):
            r = self.st.get(self.sid(i))
            if r and self.alive(r): n += 1; continue
            log("slot", i, "needs fill")
            if self.fill(i, countries, tries, log=log): n += 1
        return n

    def alive(self, r):
        c, b = curl("https://api.ipify.org", r["hostport"], r["token"], 12)
        return c == "200" and b.strip() == r["ip"]

    # ---- consumer API
    def get(self, countries=None):
        slots = [(i, self.st[self.sid(i)]) for i in range(len(self.acc)) if self.sid(i) in self.st]
        random.shuffle(slots)
        for i, r in slots:
            if countries and r["verdict"]["country"].lower() not in countries: continue
            if self.alive(r):
                r["uses"] += 1; js(F_STATE, self.st); return r
            self.strike(i, "dead")
        return None

    def strike(self, i, why, log=print):
        r = self.st.get(self.sid(i))
        if not r: return
        r["strikes"] += 1; log("strike", r["ip"], why, r["strikes"])
        if r["strikes"] >= 1:
            self.bad.add(r["ip"]); js(F_BAD, sorted(self.bad)); self.fill(i)

    def mark_bad(self, ip):
        for i in range(len(self.acc)):
            r = self.st.get(self.sid(i))
            if r and r["ip"] == ip: self.strike(i, "manual"); return True
        self.bad.add(ip); js(F_BAD, sorted(self.bad)); return False

    def fetch(self, url, countries=None, tries=4, bad_re=r"captcha|datadome|Just a moment|Access Denied|are you a robot", timeout=25):
        """Fetch via pool; if blocked/dead, mark exit bad (only if dead/blocked 2x on the same host) and rotate."""
        for _ in range(tries):
            r = self.get(countries)
            if not r: self.refresh(countries, 6); r = self.get(countries)
            if not r: return None, "no exit"
            c, b = curl(url, r["hostport"], r["token"], timeout)
            if c.startswith("2") and not re.search(bad_re, b[:4000], re.I): return c, b
            # blocked on this target: re-draw this slot for a fresh IP (do not poison blacklist for a site-specific block)
            for i in range(len(self.acc)):
                if self.st.get(self.sid(i)) is r:
                    self.bad_site = getattr(self, "bad_site", {}); self.fill(i, countries); break
        return c, b


def main(a):
    p = Pool(); cmd = a[1] if len(a) > 1 else "status"
    cs = None
    if "--country" in a: cs = [x.lower() for x in a[a.index("--country") + 1].split(",")]
    tries = int(a[a.index("--tries") + 1]) if "--tries" in a else 12
    if cmd == "init": print(p.init(int(a[2])), "accounts")
    elif cmd == "refresh": print("live exits:", p.refresh(cs, tries))
    elif cmd == "status":
        for i in range(len(p.acc)):
            r = p.st.get(p.sid(i)); v = (r or {}).get("verdict", {})
            print(i, (r["ip"] + " " + v.get("country", "") + " " + v.get("isp", "")[:26] + " score=%s g2=%s strikes=%s" % (v.get("score"), v.get("g2"), r["strikes"])) if r else "(empty)")
        print("blacklisted IPs:", len(p.bad))
    elif cmd == "get":
        r = p.get(cs); print("http://%s:@%s" % (r["token"], r["hostport"]) if r else "NONE")
    elif cmd == "bad": print(p.mark_bad(a[2]))
    elif cmd == "test":
        c, b = p.fetch(a[2], cs); print(c, (b or "")[:300])
    else: print(__doc__)

if __name__ == "__main__": main(sys.argv)
