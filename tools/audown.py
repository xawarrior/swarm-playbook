#!/usr/bin/env python3
# -*- coding: utf-8 -*-
# 来源: 2026-12-08 | 用途: 万事屋音频下载后端:search/auto/get/dl,多平台(酷我/酷狗/YTMusic/Audius/Archive/Bandcamp/Mixcloud/B站) | 验证: 部分已验证(12-08:YT经VPS+Urban出口、Bandcamp/Mixcloud/酷狗/Audius/Archive已验证; SoundCloud HLS限流,网易云/咪咕仅搜索,QQ不可用)
# 什么时候用: owner说'我要下载歌曲XXX/这个链接'时跑它把音频发回; 年龄限制YT不行,B站封顶192k
# 去哪找: https://raw.githubusercontent.com/xawarrior/swarm-playbook/main/tools/audown.py
"""audown.py — 万事屋「音频平台下载」(wanshiwu.surge.sh/#/t/audown) 的后端小程序。

触发：owner 说「我要下载歌曲 XXX / 这个链接」→ 跑这个程序，把音频文件发回给他。

用法（stdout 永远是一行 JSON；进度去 stderr）：
  audown.py search "歌名 歌手" [--source kuwo|ytmusic|kugou|audius|archive] [--limit 8]
      → {"ok":true,"source":...,"candidates":[{platform,title,artist,duration,url,rid?}]}
  audown.py auto "歌名 歌手" [--source kuwo|ytmusic|kugou|audius]
      → 搜出第一匹配并下载：{"ok":true,"file":...,"title":...,"artist":...,"platform":...,"size":...}
  audown.py get <url> [--name NAME]
      → 识别平台链接并下载（酷我/酷狗/SoundCloud/YouTube(Music)/Audius/Archive.org/Bandcamp/Mixcloud/B站/Spotify）
  audown.py dl <file-url> --name NAME [--ref PAGEURL]
      → 直接（经本站代理）拉文件

平台状态（2026-12-08 万事屋页内如实标注，失败时不要假装可用）：
  已验证：YouTube Music(VPS排队,个别触发机器人验证,年龄限制不行)、Audius、Archive.org、
          Bandcamp、Mixcloud、酷我、酷狗(仅免费歌)、B站音频(免登录约192k封顶)
  部分可用：SoundCloud(progressive直出;HLS曲目走cobalt,限流中)
  仅搜索不下载：网易云、咪咕；QQ音乐不可用；Spotify 经 YouTube Music 匹配(非原文件,需核对)
"""
import json, os, re, sys, time, urllib.parse, urllib.request

GRAB = 'https://geshi-grab.gmwq1a.workers.dev'
AUDIUS_APP = 'geshi-gongfang'
UA = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1'
OUTDIR = os.environ.get('AUDOWN_OUTDIR', '/downloads')


def log(*a):
    print(*a, file=sys.stderr, flush=True)


def out(**kw):
    print(json.dumps(kw, ensure_ascii=False), flush=True)


def fail(msg, **kw):
    out(ok=False, error=str(msg), **kw)
    sys.exit(1)


def http_json(url, timeout=30):
    req = urllib.request.Request(url, headers={'User-Agent': UA, 'Accept': 'application/json'})
    with urllib.request.urlopen(req, timeout=timeout) as r:
        return json.loads(r.read().decode('utf-8', 'replace'))


def safe_name(s, default='audio'):
    s = re.sub(r'[\\/:*?"<>|\r\n]+', '_', (s or '').strip()).strip(' ._') or default
    return s[:120]


def ext_of(url, default='.mp3'):
    m = re.search(r'\.(mp3|m4a|aac|ogg|opus|flac|wav|webm)(?:[?#]|$)', url or '', re.I)
    return ('.' + m.group(1).lower()) if m else default


def download(furl, name, ref=None):
    """经本站代理（或本站接口直链）拉文件到 OUTDIR，返回文件路径。"""
    if furl.startswith(GRAB + '/'):
        href = furl + (('&' if '?' in furl else '?') + 'name=' + urllib.parse.quote(name) if name else '')
    else:
        href = (GRAB + '/api/proxy?url=' + urllib.parse.quote(furl, safe='')
                + '&name=' + urllib.parse.quote(name or 'audio.mp3')
                + (('&ref=' + urllib.parse.quote(ref, safe='')) if ref else ''))
    path = os.path.join(OUTDIR, safe_name(name))
    log('下载:', href[:200])
    req = urllib.request.Request(href, headers={'User-Agent': UA})
    with urllib.request.urlopen(req, timeout=300) as r, open(path, 'wb') as f:
        ct = r.headers.get('Content-Type', '')
        while True:
            chunk = r.read(1 << 16)
            if not chunk:
                break
            f.write(chunk)
    size = os.path.getsize(path)
    head = open(path, 'rb').read(16)
    real_ext = None
    if head[:3] == b'ID3' or head[:2] in (b'\xff\xfb', b'\xff\xf3'):
        real_ext = '.mp3'
    elif head[4:8] == b'ftyp':
        real_ext = '.m4a'
    elif head[:4] == b'OggS':
        real_ext = '.ogg'
    elif head[:4] == b'RIFF':
        real_ext = '.wav'
    elif head[:4] == b'fLaC':
        real_ext = '.flac'
    if size < 50 * 1024 or ('text/html' in ct) or not real_ext:
        snippet = head[:60]
        os.remove(path)
        fail('拉到的不是有效音频（%d 字节, %s, %r）' % (size, ct, snippet))
    # 按真实格式修正扩展名（VPS 取回的可能是 opus/ogg 而不是 .m4a）
    if not path.lower().endswith(real_ext):
        newpath = re.sub(r'\.[a-z0-9]{2,4}$', '', path, flags=re.I) + real_ext
        os.rename(path, newpath)
        path = newpath
    return path, size


def ensure_playable(path):
    """ogg/opus 在 iPhone 上不好播，转 m4a AAC 192k；其它格式原样返回"""
    if not path.lower().endswith(('.ogg', '.opus')):
        return path
    out_path = re.sub(r'\.[a-z0-9]{2,4}$', '', path, flags=re.I) + '.m4a'
    import subprocess
    r = subprocess.run(['ffmpeg', '-y', '-v', 'error', '-i', path, '-c:a', 'aac', '-b:a', '192k', out_path])
    if r.returncode == 0 and os.path.exists(out_path) and os.path.getsize(out_path) > 50 * 1024:
        os.remove(path)
        return out_path
    return path


def vps_job(page_url, platform):
    """YouTube Music / Bandcamp / Mixcloud / 酷狗：VPS yt-dlp 排队取件 → 本站文件地址"""
    j = http_json(GRAB + '/api/audio/vps/submit?url=' + urllib.parse.quote(page_url, safe=''))
    if not j or not j.get('ok'):
        fail((j or {}).get('error') or '下载服务没接任务', platform=platform)
    jid = j['id']
    unknown = 0
    for _ in range(110):
        time.sleep(2.5)
        try:
            j2 = http_json(GRAB + '/api/audio/vps/job?id=' + urllib.parse.quote(jid, safe=''), timeout=20)
        except Exception:
            continue
        st = j2.get('state')
        if st == 'failed':
            fail(j2.get('error') or '云端下载失败', platform=platform)
        if st == 'done':
            return j2
        if st == 'unknown':
            unknown += 1
            if unknown >= 3:
                fail('云端任务丢失（下载服务可能重启了），请重试', platform=platform)
        else:
            unknown = 0
        log(platform, '云端下载中:', st, j2.get('progress') or '')
    fail('云端下载超时（>4 分钟），请重试', platform=platform)


def dur_from_text(t):
    m = re.match(r'(\d+):(\d{2})', t or '')
    return int(m.group(1)) * 60 + int(m.group(2)) if m else None


# ---------------- search ----------------

def search(source, q, limit=8):
    src = (source or 'kuwo').lower()
    if src == 'kuwo':
        j = http_json(GRAB + '/api/audio/kuwo/search?q=' + urllib.parse.quote(q))
        items = [{'platform': 'kuwo', 'title': t.get('title'), 'artist': t.get('artist'),
                  'duration': t.get('duration'), 'rid': t.get('rid'),
                  'url': 'https://www.kuwo.cn/play_detail/' + str(t.get('rid'))} for t in (j.get('list') or [])]
    elif src == 'kugou':
        j = http_json(GRAB + '/api/audio/kugou/search?q=' + urllib.parse.quote(q))
        items = [{'platform': 'kugou', 'title': t.get('title'), 'artist': t.get('artist'),
                  'duration': t.get('duration'), 'free': t.get('free'),
                  'url': 'https://www.kugou.com/?hash=' + str(t.get('hash'))} for t in (j.get('list') or [])]
    elif src == 'ytmusic':
        j = http_json(GRAB + '/api/youtubei/search?q=' + urllib.parse.quote(q))
        items = [{'platform': 'ytmusic', 'title': c.get('title'), 'artist': c.get('artist'),
                  'duration': dur_from_text(c.get('duration_text')),
                  'url': 'https://music.youtube.com/watch?v=' + c.get('videoId', '')}
                 for c in (j.get('results') or []) if c.get('videoId')]
    elif src == 'audius':
        j = http_json('https://api.audius.co/v1/tracks/search?query=' + urllib.parse.quote(q)
                      + '&app_name=' + AUDIUS_APP)
        items = [{'platform': 'audius', 'title': t.get('title'), 'artist': (t.get('user') or {}).get('name'),
                  'duration': t.get('duration'), 'url': t.get('permalink')} for t in (j.get('data') or [])]
    elif src == 'archive':
        j = http_json('https://archive.org/advancedsearch.php?q='
                      + urllib.parse.quote(q + ' AND mediatype:audio')
                      + '&fl[]=identifier&fl[]=title&fl[]=creator&rows=15&output=json')
        items = [{'platform': 'archive', 'title': d.get('title'), 'artist': d.get('creator'),
                  'url': 'https://archive.org/details/' + d.get('identifier', '')}
                 for d in ((j.get('response') or {}).get('docs') or [])]
    else:
        fail('unknown source: ' + src)
    return items[:limit]


# ---------------- get by url ----------------

def resolve_url(url):
    """返回 {file_url, name, ref, platform, title, artist} —— file_url 可能还要经代理拉"""
    u = url.strip()
    m = re.search(r'kuwo\.cn/play_detail/(\d+)', u) or (re.match(r'^\d{5,}$', u) and re.match(r'^(.*)$', u))
    if m and ('kuwo' in u or u.isdigit()):
        rid = m.group(1)
        j = http_json(GRAB + '/api/audio/kuwo/url?rid=' + urllib.parse.quote(rid))
        if not j or not j.get('ok'):
            fail((j or {}).get('error') or '酷我取地址失败', platform='kuwo')
        return {'platform': 'kuwo', 'title': 'kuwo-' + rid, 'file_url': j['url'],
                'name': 'kuwo-' + rid + '.mp3', 'ref': 'https://www.kuwo.cn/play_detail/' + rid}
    if 'kugou.com' in u or re.match(r'^[0-9a-fA-F]{32}$', u):
        j = vps_job(u if 'http' in u else 'https://www.kugou.com/?hash=' + u, '酷狗')
        name = (j.get('title') or 'kugou')
        return {'platform': 'kugou', 'title': j.get('title'), 'file_url': GRAB + j['download'],
                'name': name + ext_of(j['download'], '.mp3')}
    if 'soundcloud.com' in u:
        try:
            j = http_json(GRAB + '/api/audio/soundcloud?url=' + urllib.parse.quote(u, safe=''))
            if not j or not j.get('ok'):
                raise RuntimeError((j or {}).get('error') or 'SoundCloud 解析失败')
            if j.get('playlist'):
                fail('这是歌单（%d 首），请逐首给单曲链接' % len(j.get('list') or []), platform='soundcloud',
                     tracks=[{'title': t.get('title'), 'url': t.get('url')} for t in (j.get('list') or [])[:20]])
            fname = ((j.get('artist') + ' - ') if j.get('artist') else '') + (j.get('title') or 'soundcloud') + '.mp3'
            return {'platform': 'soundcloud', 'title': j.get('title'), 'artist': j.get('artist'),
                    'file_url': (GRAB + j['download']) if j.get('hls') else j['url'], 'name': fname, 'ref': u}
        except Exception as e:
            log('自有解析没通，转 cobalt:', e)
            d = cobalt_audio(u)
            return {'platform': 'soundcloud', 'title': re.sub(r'\.(mp3|m4a)$', '', d['filename'] or 'soundcloud'),
                    'file_url': d['url'], 'name': re.sub(r'\.(mp4|webm)$', '.mp3', d['filename'] or 'audio.mp3'), 'ref': u}
    if re.search(r'(music\.)?youtube\.com|youtu\.be', u) or re.match(r'^[A-Za-z0-9_-]{11}$', u):
        m2 = re.search(r'(?:youtube\.com/(?:watch\?[^#]*v=|shorts/|embed/|live/|v/)|youtu\.be/)([A-Za-z0-9_-]{11})', u)
        vid = m2.group(1) if m2 else u
        j = vps_job('https://music.youtube.com/watch?v=' + vid, 'YouTube Music')
        name = (j.get('title') or 'ytmusic-' + vid)
        return {'platform': 'ytmusic', 'title': j.get('title'), 'file_url': GRAB + j['download'],
                'name': name + ext_of(j['download'], '.m4a')}
    if 'audius.co' in u:
        j = http_json('https://api.audius.co/v1/resolve?url=' + urllib.parse.quote(u, safe='')
                      + '&app_name=' + AUDIUS_APP)
        t = j.get('data')
        t = t[0] if isinstance(t, list) and t else t
        if not t or not t.get('id'):
            fail('没解析到 Audius 曲目（只支持单曲链接）', platform='audius')
        name = (((t.get('user') or {}).get('name') + ' - ') if (t.get('user') or {}).get('name') else '') + (t.get('title') or t['id'])
        return {'platform': 'audius', 'title': t.get('title'), 'artist': (t.get('user') or {}).get('name'),
                'file_url': 'https://api.audius.co/v1/tracks/' + t['id'] + '/stream?app_name=' + AUDIUS_APP,
                'name': name + '.mp3', 'ref': u}
    if 'archive.org' in u:
        m3 = re.search(r'archive\.org/(?:details|download)/([^/?#]+)', u)
        if not m3:
            fail('没认出 Archive.org 条目链接', platform='archive')
        meta = http_json('https://archive.org/metadata/' + urllib.parse.quote(m3.group(1)))
        files = [f for f in (meta.get('files') or [])
                 if re.search(r'\.(mp3|ogg|flac|m4a|wav)$', f.get('name', ''), re.I)]
        if not files:
            fail('条目里没有音频文件', platform='archive')
        files.sort(key=lambda f: -int(f.get('size') or 0))
        best = files[0]
        return {'platform': 'archive', 'title': (meta.get('metadata') or {}).get('title') or best['name'],
                'file_url': 'https://archive.org/download/' + m3.group(1) + '/' + urllib.parse.quote(best['name']),
                'name': best['name'], 'ref': u,
                'alts': ['https://archive.org/download/' + m3.group(1) + '/' + urllib.parse.quote(f['name']) for f in files[1:4]]}
    if re.search(r'bilibili\.com|b23\.tv|bili', u):
        j = http_json(GRAB + '/api/audio/bili?url=' + urllib.parse.quote(u, safe=''))
        if not j or not j.get('ok'):
            fail((j or {}).get('error') or (j or {}).get('message') or 'B站解析失败', platform='bilibili')
        return {'platform': 'bilibili', 'title': j.get('title'),
                'file_url': j['url'], 'name': safe_name(j.get('title') or 'bilibili') + '.m4a', 'ref': j.get('ref') or u}
    if 'spotify.com' in u:
        j = http_json(GRAB + '/api/audio/spotify/meta?url=' + urllib.parse.quote(u, safe=''))
        if not j or not j.get('ok'):
            fail((j or {}).get('error') or 'Spotify 曲目信息读取失败', platform='spotify')
        tracks = j.get('tracks') or []
        if not tracks:
            fail('Spotify 条目里没有曲目', platform='spotify')
        t = tracks[0]
        if len(tracks) > 1:
            log('Spotify %s：%d 首，下载第 1 首；其余需逐首确认' % (j.get('kind'), len(tracks)))
        cands = search('ytmusic', (t.get('title') or '') + ' ' + (t.get('artist') or ''))
        if not cands:
            fail('YouTube Music 没搜到匹配', platform='spotify', track=t)
        best = pick_best(cands, t.get('duration'))
        log('Spotify 匹配到:', best['title'], '-', best.get('artist'))
        r = resolve_url(best['url'])
        r['name'] = safe_name((t.get('artist') or '') + ' - ' + (t.get('title') or '')) + ext_of(r['file_url'], '.m4a')
        return r
    if 'bandcamp.com' in u or 'mixcloud.com' in u:
        plat = 'Bandcamp' if 'bandcamp' in u else 'Mixcloud'
        j = vps_job(u, plat)
        name = (j.get('title') or plat)
        return {'platform': plat.lower(), 'title': j.get('title'), 'file_url': GRAB + j['download'],
                'name': name + ext_of(j['download'], '.mp3')}
    fail('没认出链接的平台：' + u)


def cobalt_audio(url):
    last = None
    try:
        j = http_json_post(GRAB + '/api/cobalt', {'url': url, 'downloadMode': 'audio', 'audioFormat': 'mp3'})
        if j and j.get('status') in ('tunnel', 'redirect', 'stream', 'picker'):
            return {'url': j.get('url'), 'filename': j.get('filename') or 'audio.mp3'}
        last = (j or {}).get('error') or 'unknown'
    except Exception as e:
        last = str(e)
    for host in ['https://co.otomir23.me']:
        try:
            j = http_json_post(host + '/', {'url': url, 'downloadMode': 'audio', 'audioFormat': 'mp3'})
            if j and j.get('status') in ('tunnel', 'redirect', 'stream', 'picker'):
                return {'url': j.get('url'), 'filename': j.get('filename') or 'audio.mp3'}
            last = ((j or {}).get('error') or {}).get('code') or 'unknown'
        except Exception as e:
            last = str(e)
    fail('下载引擎暂时不可用：' + str(last))


def http_json_post(url, payload, timeout=60):
    data = json.dumps(payload).encode()
    req = urllib.request.Request(url, data=data, headers={
        'User-Agent': UA, 'Accept': 'application/json', 'Content-Type': 'application/json'})
    with urllib.request.urlopen(req, timeout=timeout) as r:
        return json.loads(r.read().decode('utf-8', 'replace'))


def pick_best(cands, duration=None):
    if duration:
        best, bd = None, 1e9
        for c in cands:
            if c.get('duration'):
                d = abs(c['duration'] - duration)
                if d < bd:
                    best, bd = c, d
        if best:
            return best
    return cands[0]


def main():
    args = sys.argv[1:]
    if not args:
        fail('usage: search|auto|get|dl ...')
    cmd = args[0]
    os.makedirs(OUTDIR, exist_ok=True)

    def opt(flag, default=None):
        if flag in args:
            i = args.index(flag)
            return args[i + 1] if i + 1 < len(args) else default
        return default

    if cmd == 'search':
        q = args[1]
        src = opt('--source', 'kuwo')
        limit = int(opt('--limit', '8'))
        out(ok=True, source=src, query=q, candidates=search(src, q, limit))
        return

    if cmd == 'get':
        url = args[1]
        r = resolve_url(url)
        name = opt('--name') or r['name']
        path, size = download(r['file_url'], name, r.get('ref'))
        path = ensure_playable(path)
        out(ok=True, file=path, size=os.path.getsize(path), platform=r.get('platform'),
            title=r.get('title'), artist=r.get('artist'))
        return

    if cmd == 'dl':
        url = args[1]
        name = opt('--name', 'audio.mp3')
        path, size = download(url, name, opt('--ref'))
        out(ok=True, file=path, size=size)
        return

    if cmd == 'auto':
        q = args[1]
        sources = [opt('--source')] if opt('--source') else ['ytmusic', 'kuwo', 'kugou', 'audius']
        errors = []
        for src in sources:
            try:
                cands = search(src, q)
            except Exception as e:
                errors.append('%s 搜索失败: %s' % (src, e))
                continue
            if not cands:
                errors.append('%s 没搜到' % src)
                continue
            # 伴奏/KTV 版本靠后（搜「晴天」酷我第一是 KTV 伴奏）
            vocal = [c for c in cands if not re.search(r'伴奏|卡拉|karaoke|instrumental|KTV', (c.get('title') or ''), re.I)]
            if vocal:
                cands = vocal
            # 跳过明确付费的酷狗曲目
            if src == 'kugou':
                free = [c for c in cands if c.get('free')]
                if not free:
                    errors.append('酷狗只搜到付费歌（不提供）')
                    continue
                cands = free
            c = cands[0]
            try:
                r = resolve_url(c['url'])
                name = safe_name(((c.get('artist') + ' - ') if c.get('artist') else '') + (c.get('title') or r['name']))
                name += ext_of(r['file_url'], '.mp3')
                path, size = download(r['file_url'], name, r.get('ref'))
                path = ensure_playable(path)
                out(ok=True, file=path, size=os.path.getsize(path), platform=r.get('platform') or src,
                    title=r.get('title') or c.get('title'), artist=r.get('artist') or c.get('artist'),
                    source_url=c['url'])
                return
            except SystemExit:
                raise
            except Exception as e:
                errors.append('%s 下载失败: %s' % (src, e))
        fail('所有来源都失败了', tried=errors)
        return

    fail('unknown command: ' + cmd)


if __name__ == '__main__':
    try:
        main()
    except SystemExit:
        raise
    except Exception as e:
        fail(str(e))
