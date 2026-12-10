#!/usr/bin/env bash
# Kasada 槽位预检: 冷 nav -> 取 ips.js URL -> GET -> 报告字节数
# 判定: 挑战体 600-700B + ips.js > 100KB = 可用; ips.js 0B/<1KB = 脏槽 (第三档, 别浪费会话)
# 用法: PROXY_URL='http://USER:PASS@HOST:PORT' ./kasada-slot-preflight.sh [/buy]
set -u
PATH_REQ="${1:-/buy}"
UA='Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/157.0.0.0 Safari/537.36'
PROXY="${PROXY_URL:?need PROXY_URL}"
HOSTPORT=$(printf '%s' "$PROXY" | sed -E 's#^http://[^@]+@##; s#/$##')
AUTH=$(printf '%s' "$PROXY" | sed -E 's#^http://([^@]+)@.*#\1#')
TMP=$(mktemp -d)
trap 'rm -rf "$TMP"' EXIT
code=$(curl -s -o "$TMP/page.html" -w '%{http_code}' --max-time 40 \
  --proxy "http://$HOSTPORT" --proxy-user "$AUTH" \
  -H "user-agent: $UA" -H 'accept: text/html,application/xhtml+xml' \
  -H 'accept-language: en-US,en;q=0.9' \
  "https://www.realestate.com.au$PATH_REQ")
size=$(wc -c < "$TMP/page.html")
echo "nav  status=$code body=${size}B"
if [ "$code" != "429" ] && [ "$code" != "200" ]; then echo "VERDICT=BAD_EXIT"; exit 0; fi
ips=$(grep -o 'https://www\.realestate\.com\.au/[a-z0-9-]*/[a-z0-9-]*/ips\.js[^"'"'"' ]*' "$TMP/page.html" | head -1)
if [ -z "$ips" ]; then echo "ips.js URL 未在挑战体中找到"; echo "VERDICT=UNKNOWN"; exit 0; fi
icode=$(curl -s -o "$TMP/ips.js" -w '%{http_code}' --max-time 60 \
  --proxy "http://$HOSTPORT" --proxy-user "$AUTH" -H "user-agent: $UA" -H 'accept: */*' "$ips")
isize=$(wc -c < "$TMP/ips.js")
echo "ips.js status=$icode bytes=${isize}B"
if [ "$icode" = "200" ] && [ "$isize" -gt 100000 ]; then echo "VERDICT=GOOD"
elif [ "$isize" -lt 1024 ]; then echo "VERDICT=EMPTY_IPS (第三档脏槽, 弃用)"
else echo "VERDICT=SUSPECT"; fi
