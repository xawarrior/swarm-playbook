#!/usr/bin/env python3
"""px-v9-decoder: decode PX (HUMAN) v9/classic sensor traffic into clean named JSON.

Adapted from github.com/sardanioss/unobpx (MIT) - Go original, this is a
Python stdlib port with v9-specific additions:

  1. Capture-file input: feed a dfp-style px-posts.json, a HAR file, or a
     dfp boundary.json directly; no manual payload/uuid extraction.
  2. Pluggable signal dictionary: hashed signal names ("bRdXEyt6XiQ=") are
     mapped to semantic names via an external data file in the dictionary
     track's format (tools/px-v9-dictionary/, see dictionary/FORMAT.md).
     Nothing is hardcoded; a new bundle means a new dictionary file.
  3. Clean named JSON output with honest decode-completeness reporting
     (v9 shuffle-key derivation is unsolved, so long payloads garble after a
     prefix - the tool says exactly where instead of hiding it).

Decode-only, offline, no network access.
"""

import argparse
import base64
import json
import re
import sys
import urllib.parse

XOR_KEY_SENSOR = 0x32  # 50
XOR_KEY_SHUFFLE = 0x0A  # 10
DEFAULT_STS = "1604064986000"  # unobpx fallback; v9 POSTs carry no sts param
UUID_RE = re.compile(
    r"^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-"
    r"[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$"
)
# Canonical dictionary format: owned by the dictionary track
# (tools/px-v9-dictionary/, see its README). A JSON object with appId/bundle
# metadata and an "entries" list of {hash, meaning, evidence, ...}.
DICT_FORMAT = "px-v9-dictionary/entries"


# ---------------------------------------------------------------- transport

def _xor(data, key):
    return bytes(b ^ key for b in data)


def _b64e(s):
    return base64.b64encode(s.encode()).decode()


def _linear_map(value, in_min, in_max, out_min, out_max):
    import math
    return int(math.floor(((value - in_min) / (in_max - in_min))
                          * (out_max - out_min) + out_min))


def compute_indices(key_str, payload_len, uuid):
    """Deterministic shuffle positions (faithful port of unobpx automap)."""
    r = _xor(_b64e(uuid).encode(), XOR_KEY_SHUFFLE)
    n = len(r)
    max_val = -1
    for i in range(len(key_str)):
        row, col = i // n + 1, i % n
        max_val = max(max_val, r[col] * r[row])
    positions = []
    for i in range(len(key_str)):
        row, col = i // n + 1, i % n
        pos = r[col] * r[row]
        if pos >= payload_len:
            pos = _linear_map(pos, 0, max_val, 0, payload_len - 1)
        while pos in positions:
            pos += 1
        positions.append(pos)
    return sorted(positions)


def _b64decode_lenient(s):
    clean = "".join(c for c in s if c.isalnum() or c in "+/=")
    # A data-char count of 1 mod 4 can never decode; drop trailing chars.
    while len(clean) % 4 == 1:
        clean = clean[:-1]
    clean = clean.rstrip("=")
    clean += "=" * ((4 - len(clean) % 4) % 4)
    return base64.b64decode(clean)


def decode_sensor(encoded, uuid, sts=None):
    """Decode one sensor payload. Returns raw bytes (may garble after a
    prefix on v9 traffic when the true shuffle key is unknown)."""
    sts = sts or DEFAULT_STS
    key = _xor(_b64e(sts).encode(), XOR_KEY_SHUFFLE)
    indices = compute_indices(key.decode(), len(encoded) - len(key), uuid)
    chars = list(encoded.encode())
    for pos in sorted((i - 1 for i in indices), reverse=True):
        if 0 <= pos < len(chars):
            del chars[pos]
    b64_payload = bytes(chars).decode(errors="replace")
    try:
        decoded = base64.b64decode(b64_payload)
    except Exception:
        decoded = _b64decode_lenient(b64_payload)
    return _xor(decoded, XOR_KEY_SENSOR)


# ------------------------------------------------------------------- OB

def compute_ob_xor_key(tag):
    """init.js Gf(): e=(31e+c)%2147483647 per char; key=((e%900)+100)%128."""
    e = 0
    for ch in tag:
        e = (31 * e + ord(ch)) % 2147483647
    return ((e % 900) + 100) % 128


def decode_ob(ob, xor_key):
    ob += "=" * ((4 - len(ob) % 4) % 4)
    raw = base64.b64decode(ob)
    return _xor(raw, xor_key).decode(errors="replace")


def parse_ob_commands(decoded):
    cmds = {}
    if "|" not in decoded:
        return cmds
    for raw in decoded.split("~~~~"):
        parts = raw.split("|")
        if parts:
            cmds[parts[0]] = parts[1:]
    return cmds


# -------------------------------------------------------------- dictionary

def load_dictionary(path):
    """Load a dictionary-track file (tools/px-v9-dictionary/ format:
    top-level appId/bundle metadata + entries list of {hash, meaning, ...}).
    Returns (signals_map, meta) where signals_map is hash -> {"name": meaning}."""
    with open(path, encoding="utf-8") as f:
        doc = json.load(f)
    entries = doc.get("entries")
    if not isinstance(entries, list):
        raise SystemExit(
            f"dictionary {path}: expected the px-v9-dictionary format with an "
            "'entries' list (see tools/px-v9-dictionary/README.md)")
    signals = {}
    for e in entries:
        if isinstance(e, dict) and e.get("hash"):
            signals[e["hash"]] = {"name": e.get("meaning")}
    meta = {k: v for k, v in doc.items() if k != "entries"}
    return signals, meta


def _signal_name(signals, hashed):
    entry = signals.get(hashed)
    if isinstance(entry, dict):
        return entry.get("name")
    return None


# ------------------------------------------------------------------ batch

def _garble_onset(raw):
    """First byte offset where decoded content stops looking like text."""
    try:
        raw.decode("utf-8")
        return None
    except UnicodeDecodeError as e:
        return e.start


def map_events(events, signals):
    """Map a classic [{t,d}] batch through the dictionary."""
    out, unmapped = [], set()
    stats = {"fieldsTotal": 0, "fieldsNamed": 0, "signalsTotal": 0, "signalsNamed": 0}
    for i, ev in enumerate(events):
        if not isinstance(ev, dict) or "t" not in ev:
            out.append({"index": i, "raw": ev})
            continue
        t_hash = ev.get("t")
        t_name = _signal_name(signals, t_hash)
        stats["signalsTotal"] += 1
        if t_name:
            stats["signalsNamed"] += 1
        else:
            unmapped.add(t_hash)
        fields = []
        d = ev.get("d")
        if isinstance(d, dict):
            for k, v in d.items():
                name = _signal_name(signals, k)
                stats["fieldsTotal"] += 1
                if name:
                    stats["fieldsNamed"] += 1
                else:
                    unmapped.add(k)
                fields.append({"hash": k, "name": name, "value": v})
        else:
            fields.append({"hash": None, "name": None, "value": d})
        out.append({"index": i,
                    "signal": {"hash": t_hash, "name": t_name},
                    "fields": fields})
    return out, sorted(h for h in unmapped if h), stats


def _xor_str_codes(s, key):
    return bytes(ord(c) ^ key for c in s)


def decode_btoa_record(content):
    """Decode one btoa batch record. Tries plain JSON, bare UUID, then the
    XOR(0x32)-wrapped classic batch (raw char codes or base64 body)."""
    c = content.strip()
    if c.startswith("{") or c.startswith("["):
        try:
            return {"kind": "inline-json", "data": json.loads(c)}
        except json.JSONDecodeError:
            pass
    if UUID_RE.match(c):
        return {"kind": "uuid", "data": c}
    candidates = [_xor_str_codes(content, XOR_KEY_SENSOR)]
    try:
        candidates.append(_xor(base64.b64decode(c), XOR_KEY_SENSOR))
    except Exception:
        pass
    for raw in candidates:
        try:
            text = raw.decode("utf-8")
        except UnicodeDecodeError:
            text = raw.decode("utf-8", errors="replace")
        if text.lstrip().startswith(("[", "{")):
            try:
                data = json.loads(text)
                return {"kind": "xor32-classic-batch", "data": data,
                        "decodeComplete": True}
            except json.JSONDecodeError:
                onset = _garble_onset(raw)
                salvaged, note = _salvage_td_prefix(text, onset)
                if salvaged is not None:
                    return {"kind": "xor32-classic-batch", "data": salvaged,
                            "decodeComplete": False, "partial": True,
                            "salvageNote": note + " (source record itself may "
                                                 "be truncated at capture)"}
                return {"kind": "xor32-classic-batch", "data": None,
                        "decodeComplete": False,
                        "cleanPrefixBytes": onset if onset is not None else len(raw),
                        "prefix": text[: (onset or min(len(text), 500))]}
    return {"kind": "unknown", "data": content[:200]}


def _salvage_td_prefix(text, onset):
    """Salvage complete {t,d} events from a partially decoded batch.
    Returns (events, note) or (None, reason)."""
    if not text.lstrip().startswith("["):
        return None, "not a batch opening"
    limit = onset if onset is not None else len(text)
    prefix = text[:limit]
    cut = prefix.rfind("}}")
    while cut > 0:
        candidate = prefix[:cut + 2] + "]"
        try:
            data = json.loads(candidate)
        except json.JSONDecodeError:
            cut = prefix.rfind("}}", 0, cut)
            continue
        if isinstance(data, list) and all(isinstance(x, dict) and "t" in x for x in data):
            return data, (f"salvaged {len(data)} complete event(s) from the "
                          f"clean prefix; the rest of the batch needs the "
                          f"v9 shuffle key (unsolved)")
        return None, "prefix is not a {t,d} batch"
    # Field-level fallback: no event closes in the prefix (e.g. the capture
    # truncated mid-event). Salvage the complete fields of the open event.
    cut = prefix.rfind(",")
    while cut > 0:
        candidate = prefix[:cut] + "}}]"
        try:
            data = json.loads(candidate)
        except json.JSONDecodeError:
            cut = prefix.rfind(",", 0, cut)
            continue
        if (isinstance(data, list) and data
                and all(isinstance(x, dict) and "t" in x for x in data)):
            return data, ("no event completes inside the prefix; salvaged "
                          f"{sum(len(x.get('d', {})) for x in data if isinstance(x.get('d'), dict))} "
                          "complete field(s) of the open event(s); the rest "
                          "needs the v9 shuffle key (unsolved)")
        return None, "prefix is not a {t,d} batch"
    return None, "no complete event in prefix"


def process_decoded(text_or_raw, signals):
    """Structure a decoded payload body: v9 mixed batch or classic [{t,d}]."""
    if isinstance(text_or_raw, bytes):
        raw = text_or_raw
        onset = _garble_onset(raw)
        text = raw.decode("utf-8", errors="replace")
    else:
        raw = text_or_raw.encode()
        onset = None
        text = text_or_raw
    result = {"decodeComplete": onset is None,
              "cleanPrefixBytes": onset if onset is not None else len(raw)}
    try:
        data = json.loads(text)
    except json.JSONDecodeError as e:
        # v9 reality: only a clean prefix decodes. If the text opens a
        # classic [{"t":...}] batch, salvage every complete event in the
        # prefix instead of falling back to raw text.
        salvaged, salvage_note = _salvage_td_prefix(text, onset)
        if salvaged is not None:
            result["batchType"] = "classic-td"
            result["partial"] = True
            result["salvageNote"] = salvage_note
            result["jsonError"] = f"{e.msg} at char {e.pos}"
            events, unmapped, stats = map_events(salvaged, signals)
            result["events"] = events
            result["coverage"] = stats
            result["unmapped"] = unmapped
            return result
        if text.lstrip().startswith('[{"t"'):
            result["batchType"] = "classic-td"
            result["partial"] = True
            result["events"] = []
            result["coverage"] = {"fieldsTotal": 0, "fieldsNamed": 0,
                                  "signalsTotal": 0, "signalsNamed": 0}
            result["unmapped"] = []
            result["salvageNote"] = ("batch opens as a classic {t,d} batch but "
                                     "no event completes inside the clean "
                                     "prefix; v9 shuffle key (unsolved) needed "
                                     "for the rest")
            result["jsonError"] = f"{e.msg} at char {e.pos}"
            result["prefixText"] = text[: (onset or min(len(text), 2000))]
            return result
        result.update({"batchType": "raw",
                       "jsonError": f"{e.msg} at char {e.pos}",
                       "text": text})
        return result
    if isinstance(data, dict) and isinstance(data.get("r"), list):
        result["batchType"] = "v9-mixed"
        records, all_events, all_unmapped = [], [], set()
        agg = {"fieldsTotal": 0, "fieldsNamed": 0, "signalsTotal": 0, "signalsNamed": 0}
        for ri, rec in enumerate(data["r"]):
            if not (isinstance(rec, list) and rec):
                records.append({"index": ri, "kind": "malformed", "raw": rec})
                continue
            if rec[0] == "json":
                body = None
                try:
                    body = json.loads(rec[2]) if len(rec) > 2 else None
                except (json.JSONDecodeError, IndexError):
                    body = rec[2] if len(rec) > 2 else None
                records.append({"index": ri, "kind": "typed-json", "data": body})
            elif rec[0] == "btoa" and len(rec) > 1:
                dec = decode_btoa_record(rec[1])
                entry = {"index": ri, **dec}
                if dec["kind"] == "xor32-classic-batch" and isinstance(dec.get("data"), list):
                    events, unmapped, stats = map_events(dec["data"], signals)
                    entry["events"] = events
                    all_unmapped.update(unmapped)
                    for k in agg:
                        agg[k] += stats[k]
                records.append(entry)
            else:
                records.append({"index": ri, "kind": str(rec[0]), "raw": rec[1:]})
        result["records"] = records
        result["coverage"] = agg
        result["unmapped"] = sorted(all_unmapped)
        return result
    if isinstance(data, list):
        result["batchType"] = "classic-td"
        events, unmapped, stats = map_events(data, signals)
        result["events"] = events
        result["coverage"] = stats
        result["unmapped"] = unmapped
        return result
    result.update({"batchType": "json", "data": data})
    return result


# ----------------------------------------------------------------- inputs

def _form_params(post_data):
    """Split a form body without '+' -> space decoding: PX payloads contain
    literal '+' (base64 alphabet) and are NOT urlencoded. Verified on the dfp
    bootbarn capture: treating '+' as space corrupts the payload ~282 bytes in."""
    if not isinstance(post_data, str):
        return {}
    params = {}
    for pair in post_data.split("&"):
        if not pair:
            continue
        name, _, value = pair.partition("=")
        params[urllib.parse.unquote(name)] = urllib.parse.unquote(value)
    return params


def iter_capture_requests(doc):
    """Yield (label, url, params) from px-posts.json or HAR captures."""
    if isinstance(doc, dict) and "log" in doc:  # HAR
        for i, entry in enumerate(doc["log"].get("entries", [])):
            req = entry.get("request", {})
            url = req.get("url", "")
            pd = req.get("postData", {})
            params = {}
            if isinstance(pd.get("params"), list):
                params = {p["name"]: p.get("value", "") for p in pd["params"]}
            elif isinstance(pd.get("text"), str):
                params = _form_params(pd["text"])
            yield i, url, params
    elif isinstance(doc, list):  # dfp px-posts.json
        for i, entry in enumerate(doc):
            if not isinstance(entry, dict) or "postData" not in entry:
                continue
            yield i, entry.get("url", ""), _form_params(entry["postData"])
    else:
        raise SystemExit("unrecognized capture format: expected a list "
                         "(px-posts.json) or a HAR object with .log.entries")


# ------------------------------------------------------------------ output

def emit_skeleton(observed_hashes, source, out_path):
    """Write unmapped hashes as a dictionary-track-format skeleton:
    entries with meaning=null for the dictionary track to fill."""
    doc = {
        "appId": None,
        "bundle": None,
        "bundleSha256": None,
        "captureSource": source,
        "note": "px-v9-decoder --emit-skeleton: hashes observed in decodes "
                "that the loaded dictionary did not map; meanings to be "
                "filled by the dictionary track (tools/px-v9-dictionary/)",
        "total": len(observed_hashes),
        "entries": [{"hash": h, "meaning": None, "evidence": None,
                     "observedValue": None, "note": None}
                    for h in sorted(observed_hashes)],
    }
    with open(out_path, "w", encoding="utf-8") as f:
        json.dump(doc, f, indent=2, ensure_ascii=False)
    return len(observed_hashes)


def _read_arg(value):
    if value and value.startswith("@"):
        with open(value[1:], encoding="utf-8") as f:
            return f.read().strip()
    return value


def main(argv=None):
    ap = argparse.ArgumentParser(
        prog="px_v9_decoder",
        description="Decode PX v9/classic sensor traffic to clean named JSON.")
    sub = ap.add_subparsers(dest="cmd", required=True)

    def common(p):
        p.add_argument("--dict", dest="dictionary",
                       help="px-signal-dictionary/1 JSON file for name mapping")
        p.add_argument("--out", help="write JSON output here instead of stdout")
        p.add_argument("--emit-skeleton", metavar="PATH",
                       help="write a dictionary skeleton of all unmapped hashes seen")

    p = sub.add_parser("capture", help="decode every sensor POST in a capture "
                                       "file (px-posts.json or HAR)")
    p.add_argument("file")
    p.add_argument("--sts", help="override sts (shuffle key input); default is "
                                 f"the {DEFAULT_STS} fallback")
    common(p)

    p = sub.add_parser("payload", help="decode one sensor payload")
    p.add_argument("payload", help="encoded payload, or @file to read from file")
    p.add_argument("--uuid", required=True)
    p.add_argument("--sts")
    common(p)

    p = sub.add_parser("boundary", help="decode a dfp boundary.json batch file")
    p.add_argument("file")
    common(p)

    p = sub.add_parser("ob", help="decode an OB collector response field")
    p.add_argument("ob", help="base64 ob string, or @file")
    g = p.add_mutually_exclusive_group(required=True)
    g.add_argument("--tag", help="PX tag string (derives the XOR key)")
    g.add_argument("--key", type=int, help="explicit XOR key (0-127)")

    p = sub.add_parser("xorkey", help="compute the OB XOR key from a PX tag")
    p.add_argument("tag")

    args = ap.parse_args(argv)

    if args.cmd == "xorkey":
        key = compute_ob_xor_key(args.tag)
        print(json.dumps({"tag": args.tag, "xorKey": key,
                          "xorKeyHex": hex(key)}, indent=2))
        return 0

    if args.cmd == "ob":
        ob = _read_arg(args.ob)
        key = compute_ob_xor_key(args.tag) if args.tag else args.key
        decoded = decode_ob(ob, key)
        cmds = parse_ob_commands(decoded)
        cookies = {v[0]: v[2] for v in cmds.values()
                   if len(v) >= 4 and v[0].startswith("_px")}
        _dump({"ob": {"xorKey": key, "decodedBytes": len(decoded),
                      "commands": cmds, "cookies": cookies, "raw": decoded}},
              getattr(args, "out", None))
        return 0

    signals, dmeta, dpath = {}, None, None
    if getattr(args, "dictionary", None):
        signals, dmeta = load_dictionary(args.dictionary)
        dpath = args.dictionary

    results, observed_unmapped = [], set()

    if args.cmd in ("capture", "payload"):
        if args.cmd == "capture":
            with open(args.file, encoding="utf-8") as f:
                doc = json.load(f)
            requests = list(iter_capture_requests(doc))
            source = args.file
        else:
            requests = [(0, "cli", {"payload": _read_arg(args.payload),
                                    "uuid": args.uuid})]
            source = "cli"
        skipped = 0
        for i, url, params in requests:
            payload = params.get("payload")
            uuid = params.get("uuid")
            if not payload or not uuid:
                skipped += 1
                continue
            sts = getattr(args, "sts", None) or params.get("sts")
            try:
                raw = decode_sensor(payload, uuid, sts)
            except Exception as e:
                results.append({
                    "input": {"entry": i, "url": url,
                              "appId": params.get("appId"),
                              "uuid": uuid},
                    "batchType": "undecodable",
                    "decodeComplete": False,
                    "error": f"{type(e).__name__}: {e}",
                    "note": "transport decode failed - on v9 traffic this "
                            "usually means the shuffle key derivation "
                            "(unsolved) removed wrong positions"})
                continue
            structured = process_decoded(raw, signals)
            observed_unmapped.update(structured.get("unmapped", []))
            structured["input"] = {"entry": i, "url": url,
                                   "appId": params.get("appId"),
                                   "uuid": uuid,
                                   "pxhd": params.get("pxhd"),
                                   "tag": params.get("tag")}
            structured["transport"] = {
                "encoding": "xor32+base64+interleave",
                "sts": sts or DEFAULT_STS,
                "stsSource": ("capture" if params.get("sts") else
                              "override" if getattr(args, "sts", None)
                              else "default-fallback"),
            }
            if structured["transport"]["stsSource"] == "default-fallback":
                structured["transport"]["warning"] = (
                    "no sts in request (normal for v9); used the unobpx default "
                    "fallback. v9 shuffle-key derivation is unsolved - expect "
                    "garbling after a clean prefix; see cleanPrefixBytes.")
            results.append(structured)
        if args.cmd == "capture":
            summary = {"source": source, "requests": len(requests),
                       "decoded": len(results),
                       "skippedNoPayload": skipped}
            output = {"tool": "px-v9-decoder/1.0", "summary": summary,
                      "dictionary": _dict_info(dpath, dmeta, signals),
                      "results": results}
        else:
            output = results[0]
            output["dictionary"] = _dict_info(dpath, dmeta, signals)

    elif args.cmd == "boundary":
        with open(args.file, encoding="utf-8") as f:
            doc = json.load(f)
        structured = process_decoded(json.dumps({"r": doc.get("r", [])}), signals)
        observed_unmapped.update(structured.get("unmapped", []))
        structured["input"] = {"file": args.file}
        structured["dictionary"] = _dict_info(dpath, dmeta, signals)
        output = structured
    else:  # pragma: no cover
        ap.error("unknown command")

    if getattr(args, "emit_skeleton", None):
        n = emit_skeleton(observed_unmapped,
                          getattr(args, "file", "cli"), args.emit_skeleton)
        output.setdefault("skeleton", {})["written"] = \
            f"{args.emit_skeleton} ({n} unmapped hashes)"

    _dump(output, getattr(args, "out", None))
    return 0


def _dict_info(dpath, dmeta, signals):
    if not dpath:
        return {"loaded": False,
                "note": "no --dict given; signal names stay hashed"}
    return {"loaded": True, "path": dpath, "format": DICT_FORMAT,
            "meta": dmeta, "entries": len(signals),
            "namedEntries": sum(1 for v in signals.values()
                                if isinstance(v, dict) and v.get("name"))}


def _dump(obj, out):
    text = json.dumps(obj, indent=2, ensure_ascii=False)
    if out:
        with open(out, "w", encoding="utf-8") as f:
            f.write(text + "\n")
    else:
        print(text)


if __name__ == "__main__":
    sys.exit(main())
