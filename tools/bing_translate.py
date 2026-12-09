#!/usr/bin/env python3
# 来源: 2026-12-06 | 用途: 必应(Edge)翻译接口封装: 文本/SRT批量翻译,免key,仅标准库,可双语字幕 | 验证: 已验证(12-06交付时SRT/长文/stdin实测; 12-09重测SRT en→zh-Hans、stdin fr→en 都通; 非官方接口,无配额承诺)
# 什么时候用: 要免费批量翻译字幕或长文(Google挂了的备用线),python3 bing_translate.py in.srt -t zh-Hans
# 去哪找: https://raw.githubusercontent.com/xawarrior/swarm-playbook/main/tools/bing_translate.py
"""Batch translate a text or SRT file with the Bing edge translate endpoint.

No API key. Python 3 standard library only.
  python3 bing_translate.py in.txt -t zh-Hans            -> in.zh-Hans.txt
  python3 bing_translate.py in.srt -t zh-Hans -f en      -> in.zh-Hans.srt  (cue numbers and timestamps kept)
  python3 bing_translate.py in.srt -t zh-Hans --bilingual -> each cue: translation line, then original line
  echo "hello" | python3 bing_translate.py - -t zh-Hans    -> stdout

Endpoint: POST https://edge.microsoft.com/translate/translatetext?from=en&to=zh-Hans
Body: JSON array of strings. Reply: one result per string, same order. Omit -f to auto-detect.
Codes: zh-Hans zh-Hant en ja ko ms id th vi es fr de ru ar pt it (aliases zh-CN, zh-TW accepted).

Caveats: unofficial, undocumented endpoint (it is the one the Edge browser uses). No stated quota, it can
change or block without notice. Keep chunks at or under 1800 characters (default) and add a short pause.
Exit codes: 0 ok, 2 bad usage, 3 endpoint failed after retries (partial output is not written).
"""
import argparse, json, re, sys, time, urllib.request, urllib.parse, urllib.error

URL = 'https://edge.microsoft.com/translate/translatetext'
ALIAS = {'zh-CN': 'zh-Hans', 'zh-cn': 'zh-Hans', 'zh': 'zh-Hans', 'zh-TW': 'zh-Hant', 'zh-tw': 'zh-Hant'}


def code(c):
    return ALIAS.get(c, c)


def call(items, tl, sl=None, retries=4):
    q = {'to': code(tl)}
    if sl and sl != 'auto':
        q['from'] = code(sl)
    url = URL + '?' + urllib.parse.urlencode(q)
    body = json.dumps(items, ensure_ascii=False).encode('utf-8')
    last = None
    for i in range(retries):
        try:
            req = urllib.request.Request(url, data=body, headers={'Content-Type': 'application/json'})
            with urllib.request.urlopen(req, timeout=30) as r:
                d = json.loads(r.read().decode('utf-8'))
            out = [x['translations'][0]['text'] for x in d]
            if len(out) != len(items):
                raise ValueError('result count %d != %d' % (len(out), len(items)))
            return out
        except (urllib.error.URLError, ValueError, KeyError, IndexError, TimeoutError) as e:
            last = e
            time.sleep(1.5 * (2 ** i))
    raise RuntimeError('Bing endpoint failed after %d tries: %s' % (retries, last))


def batches(items, limit):
    """Group strings into requests of at most `limit` characters in total (a single longer string is split by sentence)."""
    cur, n = [], 0
    for s in items:
        if len(s) > limit:
            if cur:
                yield cur; cur, n = [], 0
            yield ('split', s)
            continue
        if cur and n + len(s) > limit:
            yield cur; cur, n = [], 0
        cur.append(s); n += len(s)
    if cur:
        yield cur


def split_long(s, limit):
    parts, cur = [], ''
    for piece in re.split(r'(?<=[。！？!?；;.\n])', s):
        if cur and len(cur) + len(piece) > limit:
            parts.append(cur); cur = ''
        while len(piece) > limit:
            parts.append(piece[:limit]); piece = piece[limit:]
        cur += piece
    if cur:
        parts.append(cur)
    return parts


def translate_list(items, tl, sl, limit, pause):
    """Translate each string separately, keep order. Empty strings pass through."""
    idx = [i for i, s in enumerate(items) if s.strip()]
    res = list(items)
    work = [items[i] for i in idx]
    out, pos = [], 0
    for b in batches(work, limit):
        if isinstance(b, tuple):
            out.append(''.join(call(split_long(b[1], limit), tl, sl)))
        else:
            out.extend(call(b, tl, sl))
        time.sleep(pause)
    for i, t in zip(idx, out):
        res[i] = t
    return res


def do_srt(text, tl, sl, limit, pause, bilingual):
    blocks = re.split(r'\n\s*\n', text.replace('\r\n', '\n').strip())
    parsed = []
    for b in blocks:
        lines = b.split('\n')
        if len(lines) >= 3 and '-->' in lines[1]:
            parsed.append((lines[0], lines[1], ' '.join(l.strip() for l in lines[2:])))
        elif len(lines) >= 2 and '-->' in lines[0]:
            parsed.append(('', lines[0], ' '.join(l.strip() for l in lines[1:])))
    if not parsed:
        raise RuntimeError('no SRT cues found')
    tr = translate_list([p[2] for p in parsed], tl, sl, limit, pause)
    out = []
    for (num, ts, orig), t in zip(parsed, tr):
        body = t + ('\n' + orig if bilingual else '')
        out.append('\n'.join(x for x in (num, ts, body) if x != ''))
    return '\n\n'.join(out) + '\n'


def do_text(text, tl, sl, limit, pause):
    paras = re.split(r'(\n\s*\n)', text)
    items = paras[0::2]
    tr = translate_list(items, tl, sl, limit, pause)
    seps = paras[1::2]
    out = ''
    for i, t in enumerate(tr):
        out += t + (seps[i] if i < len(seps) else '')
    return out


def main():
    ap = argparse.ArgumentParser(description='Batch translate text/SRT with the Bing edge endpoint (no key).')
    ap.add_argument('input', help='file path or - for stdin')
    ap.add_argument('-t', '--to', required=True)
    ap.add_argument('-f', '--from', dest='sl', default='auto')
    ap.add_argument('-o', '--output')
    ap.add_argument('--limit', type=int, default=1800, help='max characters per request (default 1800)')
    ap.add_argument('--pause', type=float, default=0.3, help='seconds between requests')
    ap.add_argument('--bilingual', action='store_true', help='SRT only: keep the original line under the translation')
    a = ap.parse_args()
    text = sys.stdin.read() if a.input == '-' else open(a.input, encoding='utf-8-sig').read()
    is_srt = a.input.lower().endswith('.srt') or ('-->' in text and re.search(r'\d\d:\d\d:\d\d[,.]\d\d\d', text))
    try:
        out = do_srt(text, a.to, a.sl, a.limit, a.pause, a.bilingual) if is_srt else do_text(text, a.to, a.sl, a.limit, a.pause)
    except RuntimeError as e:
        print('error:', e, file=sys.stderr); sys.exit(3)
    if a.output:
        dest = a.output
    elif a.input == '-':
        sys.stdout.write(out); return
    else:
        m = re.match(r'(.*?)(\.[^./]+)?$', a.input)
        dest = '%s.%s%s' % (m.group(1), code(a.to), m.group(2) or '.txt')
    open(dest, 'w', encoding='utf-8').write(out)
    print('wrote', dest, file=sys.stderr)


if __name__ == '__main__':
    main()
