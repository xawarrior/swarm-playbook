#!/usr/bin/env python3
# -*- coding: utf-8 -*-
# 来源: 2026-12-06 | 用途: Merlin免费版批量文本流水线(getmerlin.in): JSONL队列→逐条发聊天框→翻译初稿/校对→结果jsonl+md,断点续跑 | 验证: 部分已验证(12-06原版10条端到端全过; 12-09重写后仅用模拟tools跑通发送/收回/断点续跑流程,未复测真实Merlin站点)
# 什么时候用: 需要批量用 Merlin 的免费额度做翻译初稿或校对(约500条/天),需云浏览器租约和已登录的 Merlin 标签页
# 去哪找: https://raw.githubusercontent.com/xawarrior/swarm-playbook/main/tools/merlin_batch.py
"""
Merlin 免费版批量文本流水线 (getmerlin.in)
=================================================
用途: 把一个 JSONL 队列文件里的文本任务(翻译初稿 / 校对 / 自定义)
      逐条发到 Merlin 网页版聊天框, 收集回复, 写入结果文件。

运行环境: 必须在能调用 `tools` CLI 的环境里运行 (由 Instinct 代理驱动
          云端浏览器; 脚本本身不 acquire/release 租约)。

用法:
  python3 merlin_batch.py --lease-id L-xxx --tab-id 1 \
      --queue queue.jsonl --out results.jsonl --md results.md \
      [--spacing 11] [--max-items 0]

队列 JSONL 每行: {"id": "t1", "task": "translate-zh-en", "text": "..."}
  task: translate-zh-en | proofread | custom
  custom 时给 "prompt" 字段作为完整提示词。

安全规则(写死在脚本里):
  * 只点「发送」按钮 (语音输入按钮后面的那个无名按钮), 绝不按 Enter,
    绝不点任何 Upgrade / Pay now / Pro 横幅。
  * 出现 hCaptcha/reCAPTCHA 时放慢: 每 45 秒查一次, 最多等 3 分钟,
    还不消失就整批停止 (状态 captcha)。
  * 出现额度耗尽提示时整批停止 (状态 quota_exhausted)。
  * 每条发送间隔 >= --spacing 秒 (默认 11)。
  * 结果文件即断点: 重跑时自动跳过已有结果的 id。
"""

import argparse, json, os, re, subprocess, sys, time

TOOLS = os.environ.get("TOOLS_BIN", "tools")

# ---------- 提示词模板 (明确要求「直接在聊天里回答, 不要建文档」) ----------
TEMPLATES = {
    "translate-zh-en": (
        "Translate the following Chinese sentence into natural English. "
        "Reply directly in this chat with only the translation: "
        "no document, no file, no explanation, no quotes around it.\n"
        "Sentence: {text}"
    ),
    "proofread": (
        "Proofread the following English text. Reply directly in this chat "
        "with only the corrected text: no document, no file, no list of changes, "
        "no explanation.\n"
        "Text: {text}"
    ),
}

# 额度耗尽 / 限流页面特征 (英文站点; 命中即整批停止)
QUOTA_PATTERNS = [
    r"out of (free )?queries", r"daily (query )?limit", r"used all your",
    r"limit reached", r"upgrade to continue", r"no queries left",
    r"you'?ve reached .*limit", r"come back tomorrow",
]
# 验证码特征
CAPTCHA_PATTERNS = [r"verify you are human", r"hcaptcha", r"recaptcha"]
# 永不点击的横幅文案 (仅用于检测记录, 脚本本就不会去点)
BANNER_PATTERNS = [r"pay now", r"get merlin pro", r"complete your payment"]


def run_tool(args, timeout=90):
    """调用 tools CLI, 返回 (ok, stdout)。"""
    p = subprocess.run([TOOLS] + args, capture_output=True, text=True, timeout=timeout)
    out = (p.stdout or "") + (p.stderr or "")
    return p.returncode == 0, out


def js(lease, tab, script, timeout=60):
    ok, out = run_tool(["cloud_browser", "execute-js", "--lease-id", lease,
                        "--tab-id", str(tab), "--script", script], timeout)
    if not ok:
        return None
    try:
        return json.loads(out)
    except Exception:
        pass
    s = out.strip()
    return s if s else None


def read_ax(lease, tab):
    ok, out = run_tool(["cloud_browser", "read-page", "--lease-id", lease,
                        "--tab-id", str(tab), "--json"])
    if not ok:
        return None
    try:
        return json.loads(out).get("content", "")
    except Exception:
        return None


def parse_composer_refs(ax):
    """从 AX 树里找 输入框 ref 和 发送按钮 ref。
    发送按钮 = 'Start voice dictation' 按钮后面的第一个无名 button。"""
    tb = send = None
    lines = ax.split("\n")
    for i, l in enumerate(lines):
        m = re.search(r"textbox.*\[ref=(n\d+)\]", l)
        if m:
            tb = m.group(1)
        if "Start voice dictation" in l:
            for j in range(i + 1, min(i + 5, len(lines))):
                m2 = re.search(r"^\s*button\s*\[ref=(n\d+)\]", lines[j])
                if m2:
                    send = m2.group(1)
                    break
    return tb, send


def page_flags(lease, tab):
    """检测验证码 / 横幅 / 回复数, 一次 JS 全拿。"""
    return js(lease, tab, r"""
(() => {
  const html = document.documentElement.innerHTML.toLowerCase();
  const text = (document.body.innerText || "").toLowerCase();
  const captcha = !!document.querySelector(
    'iframe[src*="hcaptcha"], iframe[src*="recaptcha"], .h-captcha, #hcaptcha, [class*="hcaptcha"]'
  ) || /verify you are human/.test(text);
  const replies = document.querySelectorAll(".chat-reply-markdown").length;
  const banner = /pay now|get merlin pro|complete your payment/.test(text);
  return JSON.stringify({captcha, replies, banner});
})()""")


def reply_state(lease, tab):
    """最后一条回复的状态: 长度/是否在生成(shimmer)。"""
    r = js(lease, tab, r"""
(() => {
  const replies = [...document.querySelectorAll(".chat-reply-markdown")];
  if (!replies.length) return JSON.stringify({n: 0, len: 0, busy: false});
  const last = replies[replies.length - 1];
  const art = last.closest("article") || last.parentElement;
  const busy = !!art.querySelector("[class*=animate-text-shimmer]");
  return JSON.stringify({n: replies.length, len: (last.innerText || "").length, busy});
})()""")
    if isinstance(r, str):
        try:
            return json.loads(r)
        except Exception:
            return None
    return r


def last_reply_text(lease, tab):
    r = js(lease, tab, r"""
(() => {
  const replies = [...document.querySelectorAll(".chat-reply-markdown")];
  if (!replies.length) return "";
  return replies[replies.length - 1].innerText || "";
})()""")
    return r if isinstance(r, str) else ""


def page_text(lease, tab):
    ok, out = run_tool(["cloud_browser", "read-page", "--lease-id", lease,
                        "--tab-id", str(tab), "--format", "text"])
    return out if ok else ""


def wait_captcha_clear(lease, tab, log, max_wait=180):
    """验证码出现时放慢: 每 45 秒查一次, 最多 3 分钟。"""
    waited = 0
    while waited < max_wait:
        log(f"captcha detected, waiting 45s ({waited}/{max_wait}s)")
        time.sleep(45)
        waited += 45
        fl = page_flags(lease, tab)
        if fl and not fl.get("captcha"):
            log("captcha cleared")
            return True
    return False


def quota_hit(text):
    t = text.lower()
    return any(re.search(p, t) for p in QUOTA_PATTERNS)


def build_prompt(item):
    task = item.get("task", "custom")
    if task == "custom":
        return item["prompt"]
    text = re.sub(r"\s+", " ", item["text"]).strip()
    return TEMPLATES[task].format(text=text)


def process_item(lease, tab, item, spacing, state, log):
    rid = item["id"]
    prompt = build_prompt(item)
    t0 = time.time()

    # 1) 开新聊天 (用 navigate, 不点页面上的任何东西)
    ok, out = run_tool(["cloud_browser", "navigate", "--lease-id", lease,
                        "--tab-id", str(tab), "--url", "https://www.getmerlin.in/chat"])
    if not ok:
        return {"id": rid, "status": "error", "error": "navigate failed: " + out[-200:]}
    time.sleep(2)

    # 2) 验证码检查
    fl = page_flags(lease, tab)
    if fl is None:
        return {"id": rid, "status": "error", "error": "page_flags failed"}
    if fl.get("captcha"):
        if not wait_captcha_clear(lease, tab, log):
            return {"id": rid, "status": "captcha", "error": "captcha still present after 3min, aborting batch"}
        fl = page_flags(lease, tab) or {}

    # 3) 读 AX 树找输入框和发送按钮
    ax = read_ax(lease, tab)
    if not ax:
        return {"id": rid, "status": "error", "error": "read-page failed"}
    tb, send = parse_composer_refs(ax)
    if not tb or not send:
        return {"id": rid, "status": "error", "error": "composer refs not found"}

    base = (fl or {}).get("replies", 0)

    # 4) 发送间隔控制 (以上一次发送时间为准)
    last_send = state.get("last_send_ts", 0)
    gap = time.time() - last_send
    if gap < spacing:
        time.sleep(spacing - gap)

    # 5) 填提示词 + 点发送 (绝不按 Enter)
    ok, out = run_tool(["cloud_browser", "form-input", "--lease-id", lease,
                        "--ref", tb, "--value", prompt])
    if not ok:
        return {"id": rid, "status": "error", "error": "form-input failed: " + out[-200:]}
    ok, out = run_tool(["cloud_browser", "click", "--lease-id", lease, "--ref", send])
    state["last_send_ts"] = time.time()
    if not ok:
        # ref 失效就重读一次再试
        ax = read_ax(lease, tab)
        tb2, send2 = parse_composer_refs(ax or "")
        if send2:
            ok, out = run_tool(["cloud_browser", "click", "--lease-id", lease, "--ref", send2])
            state["last_send_ts"] = time.time()
        if not ok:
            return {"id": rid, "status": "error", "error": "send click failed: " + out[-200:]}

    # 6) 等回复: 新回复出现 + shimmer 消失 + 长度连续 3 次不变
    reply = ""
    stable = 0
    prev_len = -1
    deadline = time.time() + 120
    time.sleep(3)
    while time.time() < deadline:
        st = reply_state(lease, tab)
        if st is None:
            time.sleep(2)
            continue
        if st.get("n", 0) > base and not st.get("busy") and st.get("len", 0) > 0:
            if st["len"] == prev_len:
                stable += 1
                if stable >= 2:
                    break
            else:
                stable = 0
            prev_len = st["len"]
        time.sleep(2)
    reply = last_reply_text(lease, tab)
    secs = round(time.time() - t0, 1)

    # 7) 额度 / 验证码 / craft 检测 (整页文本)
    ptext = page_text(lease, tab)
    if quota_hit(ptext):
        return {"id": rid, "status": "quota_exhausted", "reply": reply,
                "seconds": secs, "error": "quota/limit message on page, aborting batch"}
    craft = ("document panel" in reply.lower()) or ("showing craft" in ptext.lower())
    craft_text = ""
    if craft:
        m = re.search(r"Iframe \[.*?\]\n(.*?)$", ptext, re.S)
        if m:
            craft_text = m.group(1).strip()[:8000]

    if not reply and not craft_text:
        return {"id": rid, "status": "error", "seconds": secs,
                "error": "empty reply after 120s"}
    return {"id": rid, "task": item.get("task"), "input": item.get("text", ""),
            "reply": reply, "craft": craft, "craft_text": craft_text,
            "seconds": secs, "status": "ok"}


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--lease-id", required=True)
    ap.add_argument("--tab-id", type=int, default=1)
    ap.add_argument("--queue", required=True)
    ap.add_argument("--out", required=True)
    ap.add_argument("--md", default="")
    ap.add_argument("--state", default="")
    ap.add_argument("--spacing", type=float, default=11.0)
    ap.add_argument("--max-items", type=int, default=0, help="0 = no limit")
    a = ap.parse_args()

    def log(msg):
        print(f"[{time.strftime('%H:%M:%S')}] {msg}", flush=True)

    items = [json.loads(l) for l in open(a.queue, encoding="utf-8") if l.strip()]
    done = set()
    if os.path.exists(a.out):
        for l in open(a.out, encoding="utf-8"):
            try:
                done.add(json.loads(l)["id"])
            except Exception:
                pass
    state = {"last_send_ts": 0}
    if a.state and os.path.exists(a.state):
        try:
            state.update(json.load(open(a.state)))
        except Exception:
            pass
    # 断点恢复时, 距上次发送不足 spacing 也要等 (state 文件可能跨进程)
    if state.get("last_send_ts", 0) < time.time() - 3600:
        state["last_send_ts"] = 0

    results = []
    abort = None
    n_run = 0
    fout = open(a.out, "a", encoding="utf-8")
    for item in items:
        if item["id"] in done:
            log(f"skip {item['id']} (already done)")
            continue
        if a.max_items and n_run >= a.max_items:
            break
        log(f"sending {item['id']} ({item.get('task')})")
        r = process_item(a.lease_id, a.tab_id, item, a.spacing, state, log)
        results.append(r)
        fout.write(json.dumps(r, ensure_ascii=False) + "\n")
        fout.flush()
        if a.state:
            json.dump(state, open(a.state, "w"))
        n_run += 1
        log(f"{r['id']}: {r['status']} in {r.get('seconds','?')}s")
        if r["status"] in ("quota_exhausted", "captcha"):
            abort = r["status"]
            log(f"ABORT: {abort}")
            break
    fout.close()

    if a.md:
        ok_n = sum(1 for r in results if r["status"] == "ok")
        lines = ["# Merlin 批量运行结果", "",
                 f"- 运行时间: {time.strftime('%Y-%m-%d %H:%M:%S')}",
                 f"- 本次处理: {len(results)} 条 (成功 {ok_n})",
                 f"- 中断原因: {abort or '无'}", ""]
        for r in results:
            lines += [f"## {r['id']} [{r.get('task','?')}] — {r['status']}",
                      f"- 输入: {r.get('input','')[:200]}",
                      f"- 耗时: {r.get('seconds','?')}s, craft: {r.get('craft', False)}",
                      "", "**回复:**", "", r.get("reply") or r.get("craft_text", ""), ""]
        open(a.md, "w", encoding="utf-8").write("\n".join(lines))
    print(json.dumps({"processed": len(results),
                      "ok": sum(1 for r in results if r["status"] == "ok"),
                      "abort": abort}, ensure_ascii=False))


if __name__ == "__main__":
    main()
