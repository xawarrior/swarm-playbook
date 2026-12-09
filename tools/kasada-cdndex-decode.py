#!/usr/bin/env python3
# Kasada cdndex 错误报告解码器（c 线, 2026-12-10）
# 格式: JSON {"data": base64} -> period-9 XOR。密钥用 URL 锚定（报告含目标 URL）+ 频率法兜底。
# 用法: python3 kasada-cdndex-decode.py <report.bin> [url-anchor]
import json, base64, sys
FREQ = b'etaoinshrdlucmfwygpbvkxqjz ETAOINSHRDLU0123456789{}",:[]'
def crack(raw, anchor=None, period=9):
    keys = [0]*period
    for k in range(period):
        col = raw[k::period]
        keys[k] = max(range(256), key=lambda x: sum(1 for b in col if (b ^ x) in FREQ))
    if anchor:
        dec = bytes(raw[i] ^ keys[i % period] for i in range(len(raw)))
        # 锚可能被频率法解错一两个字符, 用模糊定位
        probe = anchor[:6]
        idx = dec.find(probe)
        if idx < 0:
            # 找最像的位置: 暴力对齐打分
            best, idx = -1, -1
            for i in range(min(len(raw) - len(anchor), 400)):
                s = sum(1 for j in range(len(anchor)) if raw[i+j] ^ keys[(i+j) % period] == anchor[j])
                if s > best: best, idx = s, i
        start = idx
        for j, ch in enumerate(anchor):
            keys[(start + j) % period] = raw[start + j] ^ ch
    return bytes(raw[i] ^ keys[i % period] for i in range(len(raw)))
def main():
    d = json.load(open(sys.argv[1]))
    raw = base64.b64decode(d['data'])
    anchor = (sys.argv[2] if len(sys.argv) > 2 else 'https://www.realestate.com.au').encode()
    dec = crack(raw, anchor)
    try:
        print(json.dumps(json.loads(dec), indent=1, ensure_ascii=False)[:200000])
    except Exception:
        sys.stdout.buffer.write(dec)
if __name__ == '__main__': main()
