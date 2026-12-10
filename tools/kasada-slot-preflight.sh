#!/usr/bin/env bash
# Kasada 槽位预检 (父 08:20 更正口径后): 只判"死"不判"活"
# 结论依据: 池子实测 6 个槽 (含被判脏的 acct4/acct5) 取 ips.js 全部 788-811KB —
#   ips.js 是挑战包本身, 发给被拦的客户端也是满的。所以拿得到包 ≠ 能过 Kasada。
# 本脚本只能筛掉"连包都拿不到"的死槽 (<1KB), 其余一律 UNKNOWN/ALIVE, 不作可用判据。
# 用法: PROXY_URL='http://USER:PASS@HOST:PORT' ./kasada-slot-preflight.sh [/buy]
set -u
PATH_REQ="${1:-/buy}"
UA='Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/157.0.0.0 Safari/537.36'
PROXY="${PROXY_URL:?need PROXY_URL}"
HOSTPORT=$(printf '%s' "$PROXY" | sed -E 's#^http://[^@]+@##; s#/$##')
AUTH=$(printf '%s' "$PROXY" | sed -E 's#^http://([^@]+)@.*#\1#')
TMP=$(mktemp -d); trap 'rm -rf "$TMP"' EXIT

code=$(curl -s -D "$TMP/h.txt" -o "$TMP/page.html" -w '%{http_code}' --max-time 40 \
  --proxy "http://$HOSTPORT" --proxy-user "$AUTH" \
  -H "user-agent: $UA" -H 'accept: text/html,application/xhtml+xml' \
  -H 'accept-language: en-US,en;q=0.9' \
  "https://www.realestate.com.au$PATH_REQ")
size=$(wc -c < "$TMP/page.html")
echo "nav  status=$code body=${size}B"
[ "$code" = "000" ] && { echo "VERDICT=UNREACHABLE (出口不可达, 死槽)"; exit 0; }
navct=$(grep -i '^x-kpsdk-ct' "$TMP/h.txt" | tr -d '\r' | sed -E 's/^[^:]+:[[:space:]]*//' | tr -d '\n' || true)
echo "nav ct 头: $(printf '%s' "$navct" | cut -c1-40)  (长度 ${#navct})"
CNAMES=$(grep -i '^set-cookie' "$TMP/h.txt" | sed -E 's/^[Ss]et-[Cc]ookie:[[:space:]]*([^=;]+)=.*/\1/' | tr -d '\r' | paste -sd, -)
echo "nav cookies: ${CNAMES:-none}"
# KFC 只做 ADVISORY, 不阻断判定 (父 09:24: n=2 且同小时会话数同时变了, 不足以当门槛; 攒到 4-5 个样本再定因/果)
case ",${CNAMES}," in
  *,KFC,*) echo "ADVISORY=KFC_PRESENT (不阻断; 疑似'本小时已被判'标记, 待攒样本)" ;;
  *) echo "ADVISORY=no_kfc" ;;
esac
# 挑战体里 ips.js 是相对 src (形如 src="/<guid>/<guid>/ips.js?KP_UIDz=...&amp;x-kpsdk-im=..."),
# 必须按相对路径取 + 还原 &amp; (老版本写死 https:// 前缀, 对真挑战体永远 NO_IPS_URL)
ips=$(grep -oE '(/[0-9a-fA-F-]+/[0-9a-fA-F-]+/ips\.js[^"]*)' "$TMP/page.html" | head -1 | sed 's/&amp;/\&/g')
[ -z "$ips" ] && ips=$(grep -oE '(https://www\.realestate\.com\.au/[^"]*ips\.js[^"]*)' "$TMP/page.html" | head -1 | sed 's/&amp;/\&/g')
[ -z "$ips" ] && { echo "VERDICT=NO_IPS_URL (挑战体里没 ips.js 链接)"; exit 0; }
case "$ips" in https://*) ;; *) ips="https://www.realestate.com.au$ips" ;; esac
C=$(grep -i '^set-cookie' "$TMP/h.txt" | sed -E 's/^[Ss]et-[Cc]ookie: ([^;]+);.*/\1/' | paste -sd'; ' -)
for mode in withcookie nocookie; do
  if [ "$mode" = withcookie ]; then CK=(-H "cookie: $C"); else CK=(); fi
  read -r st sz <<EOF
$(curl -s -D "$TMP/ih-$mode.txt" -o "$TMP/ips-$mode.js" -w '%{http_code} %{size_download}' --max-time 60 \
    --proxy "http://$HOSTPORT" --proxy-user "$AUTH" -H "user-agent: $UA" -H 'accept: */*' \
    -H "referer: https://www.realestate.com.au$PATH_REQ" "${CK[@]}" "$ips")
EOF
  cl=$(grep -i '^content-length' "$TMP/ih-$mode.txt" | tr -d '\r' | cut -d' ' -f2 | paste -sd, -)
  ce=$(grep -i '^content-encoding' "$TMP/ih-$mode.txt" | tr -d '\r' | cut -d' ' -f2 | paste -sd, -)
  echo "ips.js [$mode] status=$st bytes=${sz}B content-length=${cl:-none} encoding=${ce:-none}"
done
w=$(wc -c < "$TMP/ips-withcookie.js"); n=$(wc -c < "$TMP/ips-nocookie.js")
if [ "$w" -lt 1024 ] && [ "$n" -lt 1024 ]; then
  echo "VERDICT=DEAD (两种模式都拿不到挑战包)"
elif [ "$w" -ge 512000 ] || [ "$n" -ge 512000 ]; then
  echo "VERDICT=ALIVE (拿到挑战包, 但**不代表能过 Kasada**, 需实弹判 0B vs 带体)"
else
  echo "VERDICT=SUSPECT (包大小异常, 人工看)"
fi
