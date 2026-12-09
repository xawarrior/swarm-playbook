#!/usr/bin/env python3
"""px-v9-generator — PX (HUMAN) v9 sensor POST 批次生成器。Python 3 标准库，零依赖，纯离线。

输入：事件参数（语义名：pageUrl / navigator.platform / …）+ 字典文件
     （tools/px-v9-dictionary/ 格式）+ 可选指纹模板（tools/px-v9-templates/）。
输出：合法格式的 collector POST form 字段（payload/appId/tag/uuid/ft/seq/en/rsc
     全套 + 编码链 XOR 0x32 → base64 → UUID 位置矩阵排序散布）。

编码链照 tools/px-v9-shuffle-key.md 的伪代码实现，与其字节级往返验证同源：
默认 sts 常量 "1604064986000"（v9 硬编码，POST 不带 sts 参数）。

诚实边界：
- 未映射语义的信号字段按字典 observedValue 的类型取模板值（0/false/null/""），
  标在输出的 templateFields 里；真实值由模板道/采集道补。
- bi/pc/pxhd 三个 form 字段语义未逆（见 px-v9-endpoints.md），默认不发送；
  采集补齐后经 --extra-form 注入。
- 哨兵：每批生成后立即用 px-v9-decoder 回解，解不出合法 JSON 或字段集漂移
  直接报错退出（默认常量失效的早期警报，见 shuffle-key.md 的哨兵建议）。
"""

import argparse
import base64
import importlib.util
import json
import math
import sys
import time
import uuid as uuid_mod
from pathlib import Path

XOR_KEY_SENSOR = 0x32      # 传输 XOR，十年未变
XOR_KEY_SHUFFLE = 10       # shuffle key / 位置矩阵的 XOR
DEFAULT_STS = "1604064986000"  # v9 硬编码默认 sts（px-v9-shuffle-key.md）

# ---------------------------------------------------------------- 编码链


def _xor(data, key):
    return bytes(b ^ key for b in data)


def _b64e(s):
    return base64.b64encode(s.encode()).decode()


def compute_positions(key_str, payload_len, uuid):
    """与 px-v9-decoder.compute_indices 同式；返回排序后的 1 基插入位置。"""
    r = _xor(_b64e(uuid).encode(), XOR_KEY_SHUFFLE)
    n = len(r)
    max_val = max(r[i % n] * r[i // n + 1] for i in range(len(key_str)))
    positions = []
    for i in range(len(key_str)):
        pos = r[i % n] * r[i // n + 1]
        if pos >= payload_len:
            pos = int(math.floor(pos / max_val * (payload_len - 1)))
        while pos in positions:
            pos += 1
        positions.append(pos)
    return sorted(positions)


def encode_sensor(plain_text, uuid, sts=DEFAULT_STS):
    """明文 JSON → v9 payload（XOR 0x32 → base64 → 排序散布 shuffle key）。

    与密钥道在 dfp bootbarn 抓包上的字节级往返验证同算法：
    位置排序后，shuffle key 字符按序散布，base64 字符填充其余槽位。"""
    key = _xor(_b64e(sts).encode(), XOR_KEY_SHUFFLE).decode()
    x = _xor(plain_text.encode(), XOR_KEY_SENSOR)
    b64 = base64.b64encode(x).decode()
    positions = compute_positions(key, len(b64), uuid)
    final = [None] * (len(b64) + len(key))
    for i, pos in enumerate(positions):
        final[pos - 1] = key[i]
    it = iter(b64)
    return "".join(c if c is not None else next(it) for c in final)


# ---------------------------------------------------------------- 批次构造

# 语义槽 → 参数来源。meaning 为 None 的字段走类型模板。
KNOWN_SLOTS = {
    "pageUrl": "pageUrl",
    "navigator.platform": "platform",
    "uuid": "uuid",
    "timestamp.epochMs.start": "tsStart",
    "timestamp.epochMs.end": "tsEnd",
    "pxCounters": "pxCounters",
}


def _type_default(observed):
    """未映射字段按观测值类型给模板值。"""
    if isinstance(observed, bool):
        return observed  # 布尔沿用观测值（自动化标志等，改成别的值反而是编造）
    if isinstance(observed, (int, float)):
        return 0
    if observed is None:
        return None
    if isinstance(observed, str):
        return ""
    if isinstance(observed, dict):
        return {k: 0 for k in observed}
    if isinstance(observed, list):
        return []
    return None


def build_batch(params, dictionary, template=None):
    """构造 [{t, d}] 经典批次。

    params: 语义名参数（pageUrl/platform/uuid/tsStart/tsEnd/pxCounters…）。
    dictionary: px-v9-dictionary 格式（entries 保序 = 抓包字段序）。
    template: 可选模板（tools/px-v9-templates/），先模板后 params 覆盖。

    返回 (batch, report)；report 记录哪些字段是参数值、哪些是模板占位。"""
    merged = dict(template or {})
    merged.update(params)
    entries = dictionary["entries"]
    d = {}
    report = {"paramFields": [], "templateFields": [], "missingParams": []}
    for e in entries:
        h = e["hash"]
        meaning = e.get("meaning")
        slot = KNOWN_SLOTS.get(meaning)
        if slot and slot in merged:
            d[h] = merged[slot]
            report["paramFields"].append({"hash": h, "name": meaning})
        elif slot:
            report["missingParams"].append({"hash": h, "name": meaning})
            d[h] = _type_default(e.get("observedValue"))
            report["templateFields"].append({"hash": h, "name": meaning,
                                             "reason": "param-missing"})
        else:
            d[h] = _type_default(e.get("observedValue"))
            report["templateFields"].append({"hash": h, "name": None,
                                             "reason": "unmapped"})
    batch = [{"t": dictionary["batchTag"], "d": d}]
    return batch, report


def new_uuid():
    """v1 UUID（抓包形态：9e02dcd0-d525-11f1-…）。"""
    return str(uuid_mod.uuid1())


def build_post(batch, meta):
    """组装 collector POST 的 form 字段（按真抓包字段序）。

    meta: appId, tag, uuid, ft(默认 428), seq(默认 0), rsc(默认 1),
          可选 extraForm(dict，注入 bi/pc/pxhd 等已补齐字段)。
    en 恒为 NTA（base64("50")，传输 XOR key 的回声，抓包实证）。
    """
    u = meta["uuid"]
    payload = encode_sensor(json.dumps(batch, separators=(",", ":")), u,
                            meta.get("sts", DEFAULT_STS))
    fields = [
        ("payload", payload),
        ("appId", meta["appId"]),
        ("tag", meta["tag"]),
        ("uuid", u),
        ("ft", str(meta.get("ft", 428))),
        ("seq", str(meta.get("seq", 0))),
        ("en", "NTA"),
    ]
    for k, v in (meta.get("extraForm") or {}).items():
        fields.append((k, str(v)))
    fields.append(("rsc", str(meta.get("rsc", 1))))
    return fields


def encode_form(fields):
    """application/x-www-form-urlencoded。浏览器 FormData 同款编码
    （quote_via=quote：本字段集无空格，%20 与 '+' 之争不出现）。"""
    from urllib.parse import quote
    return "&".join("%s=%s" % (k, quote(v, safe="")) for k, v in fields)


# ---------------------------------------------------------------- 哨兵/自验


def _load_decoder(decoder_path):
    spec = importlib.util.spec_from_file_location("px_v9_decoder", decoder_path)
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod


def _default_decoder_path():
    return str(Path(__file__).resolve().parent.parent
               / "px-v9-decoder" / "px_v9_decoder.py")


def sentinel_check(fields, dictionary, decoder_path=None):
    """生成即回解：解不出合法 JSON、字段集或 t 漂移 → 报错（SystemExit 2）。

    这是 shuffle-key.md 建议的哨兵：默认 sts 常量一旦失效（SDK 更新改派生），
    第一时间在这里炸，而不是把坏批次发出去。"""
    dec = _load_decoder(decoder_path or _default_decoder_path())
    params = dict(fields)
    raw = dec.decode_sensor(params["payload"], params["uuid"])
    try:
        batch = json.loads(raw.decode())
    except Exception as exc:
        raise SystemExit(
            "SENTINEL: 回解失败（默认 sts 常量可能已漂移，回查该 bundle 的 OB "
            "响应有没有下发真 sts）：%s" % exc)
    errs = []
    if not isinstance(batch, list) or not batch:
        errs.append("批次不是非空数组")
    else:
        got_t = batch[0].get("t")
        if got_t != dictionary["batchTag"]:
            errs.append("batchTag 漂移：%r != %r" % (got_t, dictionary["batchTag"]))
        want = [e["hash"] for e in dictionary["entries"]]
        got = list(batch[0].get("d", {}).keys())
        if got != want:
            errs.append("字段集/字段序漂移：%s" %
                        {"missing": [h for h in want if h not in got],
                         "extra": [h for h in got if h not in want]})
    if errs:
        raise SystemExit("SENTINEL: 结构校验失败：%s" % "; ".join(errs))
    return batch[0]["d"]


# ---------------------------------------------------------------- CLI


def cmd_generate(a):
    dictionary = json.loads(Path(a.dict).read_text())
    params = json.loads(Path(a.params).read_text()) if a.params else {}
    template = json.loads(Path(a.template).read_text()) if a.template else None
    u = params.get("uuid") or new_uuid()
    now = int(time.time() * 1000)
    params.setdefault("tsStart", now)
    params.setdefault("tsEnd", now + 9)  # 抓包实测首批 9ms
    params["uuid"] = u
    batch, report = build_batch(params, dictionary, template)
    meta = {"appId": dictionary["appId"], "tag": a.tag, "uuid": u,
            "seq": a.seq, "sts": a.sts or DEFAULT_STS,
            "extraForm": json.loads(a.extra_form) if a.extra_form else None}
    fields = build_post(batch, meta)
    if not a.no_sentinel:
        sentinel_check(fields, dictionary, a.decoder)
    out = {"url": "https://collector-%s.px-cloud.net/api/v2/collector"
                  % dictionary["appId"].lower(),
           "method": "POST",
           "contentType": "application/x-www-form-urlencoded",
           "fields": fields, "body": encode_form(fields), "report": report}
    text = json.dumps(out, ensure_ascii=False, indent=1)
    if a.out:
        Path(a.out).write_text(text)
    else:
        print(text)


def cmd_selftest(a):
    """离线闭环：生成 → 解码器回解 → 逐字段与输入相等。"""
    dictionary = json.loads(Path(a.dict).read_text())
    params = {"pageUrl": "https://example.com/selftest?url=aHR0cHM&frame=1",
              "platform": "Linux x86_64",
              "pxCounters": {"PX12738": 10, "PX12739": 0, "PX12740": 0,
                             "PX12741": -1},
              "tsStart": 1793449296689, "tsEnd": 1793449296698}
    u = "9e02dcd0-d525-11f1-a700-779d2a35cf85"  # 固定 uuid，结果可复现
    params["uuid"] = u
    batch, report = build_batch(params, dictionary)
    meta = {"appId": dictionary["appId"], "tag": a.tag, "uuid": u}
    fields = build_post(batch, meta)
    got_d = sentinel_check(fields, dictionary, a.decoder)
    fails = []
    for f in report["paramFields"]:
        h, name = f["hash"], f["name"]
        slot = KNOWN_SLOTS[name]
        if got_d[h] != params[slot]:
            fails.append("%s (%s): %r != %r" % (h, name, got_d[h], params[slot]))
    if fails:
        print("SELFTEST FAIL"); [print(" -", f) for f in fails]
        raise SystemExit(1)
    print("SELFTEST OK: %d 参数字段回解逐值相等，%d 模板字段类型就位"
          % (len(report["paramFields"]), len(report["templateFields"])))


def main():
    p = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    sub = p.add_subparsers(dest="cmd", required=True)
    for name, fn in (("generate", cmd_generate), ("selftest", cmd_selftest)):
        s = sub.add_parser(name)
        s.add_argument("--dict", required=True, help="px-v9-dictionary 格式字典")
        s.add_argument("--params", help="语义名参数 JSON（generate）")
        s.add_argument("--template", help="指纹模板 JSON（tools/px-v9-templates/）")
        s.add_argument("--tag", default="T3E1cgkaJgBLdw==",
                       help="POST tag（抓包值；新部署从 OB/init.js 取）")
        s.add_argument("--sts", default=None, help="默认常量级外的真 sts（正常不需要）")
        s.add_argument("--seq", type=int, default=0)
        s.add_argument("--extra-form", help='JSON：注入 bi/pc/pxhd 等已补齐字段')
        s.add_argument("--decoder", default=None, help="px_v9_decoder.py 路径")
        s.add_argument("--no-sentinel", action="store_true")
        s.add_argument("--out", help="输出文件（默认 stdout）")
        s.set_defaults(fn=fn)
    a = p.parse_args()
    a.fn(a)


if __name__ == "__main__":
    main()
