#!/usr/bin/env python3
"""px-v9-harness — v9 生成器离线验证台。Python 3 标准库，零依赖，纯离线，一键：

    python3 run_tests.py            # 全量：往返 + 结构 diff + 哨兵
    python3 run_tests.py --json     # 机器可读报告（CI 用）

三项检查：
  (a) roundtrip  生成器编码 → px-v9-decoder 回解 → 参数字段逐值与输入相等
  (b) structure  生成批次 vs 真抓包 fixture：字段集/字段序/类型/值域逐项 diff
  (c) sentinel   篡改后的批次必须被哨兵明确拦下（默认常量漂移报警链路可用）

出口码：0 全绿；1 有失败项（差异清单上 stdout/stderr）；2 环境错误（缺文件等）。
"""

import argparse
import importlib.util
import json
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
TOOLS = HERE.parent


def _load(name, path):
    spec = importlib.util.spec_from_file_location(name, path)
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod


def load_stack():
    gen = _load("px_v9_generator", TOOLS / "px-v9-generator" / "px_v9_generator.py")
    dec = _load("px_v9_decoder", TOOLS / "px-v9-decoder" / "px_v9_decoder.py")
    dictionary = json.loads(
        (TOOLS / "px-v9-dictionary" / "dictionary.PXJeSgWPZK.json").read_text())
    fixture = json.loads((HERE / "samples" / "bootbarn-post1.expected.json").read_text())
    return gen, dec, dictionary, fixture


SAMPLE_PARAMS = {
    "pageUrl": "https://www.bootbarn.com/on/demandware.store/Sites-bootbarn_us-Site/default/PX-Show?url=aHR0cHM6Ly93d3cuYm9vdGJhcm4uY29tL29uL2RlbWFuZHdhcmUuc3RvcmUvU2l0ZXMtYm9vdGJhcm5fdXMtU2l0ZQ%3d%3d&frame=1793449295822",
    "platform": "Linux x86_64",
    "pxCounters": {"PX12738": 10, "PX12739": 0, "PX12740": 0, "PX12741": -1},
    "tsStart": 1793449296689, "tsEnd": 1793449296698,
    "uuid": "9e02dcd0-d525-11f1-a700-779d2a35cf85",  # 固定，可复现
}
SAMPLE_META = {"appId": "PXJeSgWPZK", "tag": "T3E1cgkaJgBLdw==",
               "uuid": SAMPLE_PARAMS["uuid"]}


# ---------------------------------------------------------------- (a) 往返

def check_roundtrip(gen, dec, dictionary):
    batch, report = gen.build_batch(dict(SAMPLE_PARAMS), dictionary)
    fields = gen.build_post(batch, dict(SAMPLE_META))
    params = dict(fields)
    raw = dec.decode_sensor(params["payload"], params["uuid"])
    back = json.loads(raw.decode())
    diffs = []
    if back[0]["t"] != dictionary["batchTag"]:
        diffs.append("batchTag: %r != %r" % (back[0]["t"], dictionary["batchTag"]))
    for f in report["paramFields"]:
        h, name = f["hash"], f["name"]
        slot = gen.KNOWN_SLOTS[name]
        if back[0]["d"].get(h) != SAMPLE_PARAMS[slot]:
            diffs.append("%s (%s): %r != %r"
                         % (h, name, back[0]["d"].get(h), SAMPLE_PARAMS[slot]))
    # 编码链字节级锚点：同输入必须复现真抓包 payload（密钥道的往返验证同款）
    anchor = None
    anchor_path = HERE / "samples" / "bootbarn-post1.payload.txt"
    if anchor_path.exists():
        want = anchor_path.read_text().strip()
        if params["payload"] != want:
            anchor = "payload 与真抓包逐字节不等（前 40: %s…）" % params["payload"][:40]
    return {"name": "roundtrip",
            "pass": not diffs and anchor is None,
            "diffs": diffs + ([anchor] if anchor else []),
            "detail": {"paramFields": len(report["paramFields"]),
                       "templateFields": len(report["templateFields"]),
                       "byteAnchor": anchor is None and anchor_path.exists()}}


# ---------------------------------------------------------------- (b) 结构 diff

def _domain_ok(v, spec):
    t = spec["type"]
    if t == "bool":
        return isinstance(v, bool)
    if t == "int":
        return isinstance(v, int) and not isinstance(v, bool) \
            and (spec.get("min") is None or v >= spec["min"])
    if t == "null":
        return v is None
    if t == "string":
        if not isinstance(v, str):
            return False
        p = spec.get("pattern")
        if p == "url":
            return v.startswith("http")
        if p == "uuid":
            return len(v) == 36 and v.count("-") == 4
        return True
    if t == "object":
        return isinstance(v, dict)
    return False


def check_structure(gen, dictionary, fixture):
    batch, report = gen.build_batch(dict(SAMPLE_PARAMS), dictionary)
    d = batch[0]["d"]
    want = fixture["fields"]
    diffs = []
    got_hashes = list(d.keys())
    want_hashes = [f["hash"] for f in want]
    if got_hashes != want_hashes:
        diffs.append("字段集/字段序：missing=%s extra=%s orderMatch=%s"
                     % ([h for h in want_hashes if h not in got_hashes],
                        [h for h in got_hashes if h not in want_hashes],
                        got_hashes == want_hashes))
    for f in want:
        h = f["hash"]
        if h not in d:
            continue
        if not _domain_ok(d[h], f):
            diffs.append("%s (%s): 值 %r 不符合值域 %s"
                         % (h, f.get("meaning"), d[h], f))
    # form 字段序（真抓包：payload,appId,tag,uuid,ft,seq,en,bi,pc,pxhd,rsc；
    # 生成器诚实省略未逆的 bi/pc/pxhd——已知的结构差异，单列为 known-gap）
    fields = gen.build_post(batch, dict(SAMPLE_META))
    got_order = [k for k, _ in fields]
    known_gap = [k for k in fixture["formFieldOrder"] if k not in got_order]
    unexpected = [k for k in got_order if k not in fixture["formFieldOrder"]]
    if unexpected:
        diffs.append("form 字段多出真抓包没有的：%s" % unexpected)
    return {"name": "structure",
            "pass": not diffs,
            "diffs": diffs,
            "knownGaps": {"formFieldsOmitted": known_gap},
            "detail": {"fieldsChecked": len(want)}}


# ---------------------------------------------------------------- (c) 哨兵

def check_sentinel(gen, dictionary):
    batch, _ = gen.build_batch(dict(SAMPLE_PARAMS), dictionary)
    fields = dict(gen.build_post(batch, dict(SAMPLE_META)))
    cases = []

    # 篡改 payload 头部（破坏 JSON 结构区，模拟默认常量漂移后的乱码批次）
    # → 哨兵必须炸。注意只改中部字符串值是打不穿的：key 字符按位置移除、
    # 内容不校验（错 sts 编码的批次回解依然合法——这是本格式的固有属性）。
    bad = list(fields.items())
    bad[0] = ("payload", fields["payload"][:10] + "AAAA" + fields["payload"][14:])
    try:
        gen.sentinel_check(bad, dictionary)
        cases.append("篡改 payload 未触发哨兵")
    except SystemExit as e:
        if "SENTINEL" not in str(e):
            cases.append("哨兵报错信息不含 SENTINEL 标记：%s" % e)
    except Exception as e:
        cases.append("哨兵抛了非 SystemExit：%r" % e)

    # 截断批次（字段集漂移）→ 哨兵必须炸
    trunc_payload = gen.encode_sensor(
        json.dumps([{"t": batch[0]["t"], "d": {}}]), SAMPLE_META["uuid"])
    bad2 = [(k, trunc_payload if k == "payload" else v) for k, v in fields.items()]
    try:
        gen.sentinel_check(bad2, dictionary)
        cases.append("字段集漂移批次未触发哨兵")
    except SystemExit:
        pass

    return {"name": "sentinel", "pass": not cases, "diffs": cases,
            "detail": {"cases": 2}}


# ---------------------------------------------------------------- main

def main():
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("--json", action="store_true", help="机器可读报告")
    a = ap.parse_args()
    try:
        gen, dec, dictionary, fixture = load_stack()
    except Exception as e:
        print("环境错误：%s" % e, file=sys.stderr)
        raise SystemExit(2)
    results = [check_roundtrip(gen, dec, dictionary),
               check_structure(gen, dictionary, fixture),
               check_sentinel(gen, dictionary)]
    ok = all(r["pass"] for r in results)
    if a.json:
        print(json.dumps({"pass": ok, "checks": results},
                         ensure_ascii=False, indent=1))
    else:
        for r in results:
            mark = "PASS" if r["pass"] else "FAIL"
            print("[%s] %s %s" % (mark, r["name"], r.get("detail", "")))
            for d in r["diffs"]:
                print("   -", d)
            for k, v in (r.get("knownGaps") or {}).items():
                print("   (known-gap) %s: %s" % (k, v))
        print("== %s ==" % ("ALL GREEN" if ok else "FAILURES"))
    raise SystemExit(0 if ok else 1)


if __name__ == "__main__":
    main()
