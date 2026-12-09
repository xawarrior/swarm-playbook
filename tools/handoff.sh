#!/usr/bin/env bash
# handoff.sh — 成品自动回收：扫描产物目录 -> 生成清单 -> 打包 tar.gz -> 落到交接目录
#
# 用法:
#   handoff.sh <任务名> [--src 产物目录] [--dest 交接根目录或任务交接目录]
#
# 默认:
#   --src  ./output            （也可用环境变量 HANDOFF_SRC 覆盖）
#   --dest ~/handoff/<任务名>  （也可用环境变量 HANDOFF_DEST 覆盖；若给的是根目录请自行带上任务名）
#
# 行为:
#   1. 扫描 --src 下所有文件，生成 MANIFEST.md（文件名/大小/类型/一行说明）。
#   2. 与上次状态比对：有新增/修改/删除才重新打包；无变化直接退出（幂等，不重复打包）。
#   3. 打包为 <任务名>-<时间戳>.tar.gz（内含 MANIFEST.md），并刷新 <任务名>-latest.tar.gz。
#   4. 空目录：生成空清单，不打包，不报错。
#
# 自包含：只依赖 bash + coreutils + find + tar (+ file/sha1sum/numfmt 有则用，没有自动降级)。

set -euo pipefail

die() { printf 'handoff: %s\n' "$*" >&2; exit 1; }
usage() { sed -n '2,20p' "$0"; exit "${1:-1}"; }

TASK=""; SRC=""; DEST=""
while [ $# -gt 0 ]; do
  case "$1" in
    --src)  SRC="${2:?--src needs a value}"; shift 2;;
    --dest) DEST="${2:?--dest needs a value}"; shift 2;;
    -h|--help) usage 0;;
    -*) die "unknown option: $1";;
    *) [ -z "$TASK" ] && { TASK="$1"; shift; } || die "unexpected arg: $1";;
  esac
done
[ -n "$TASK" ] || { printf 'handoff: missing 任务名\n\n' >&2; usage; }

SRC="${SRC:-${HANDOFF_SRC:-./output}}"
DEST="${DEST:-${HANDOFF_DEST:-$HOME/handoff/$TASK}}"
[ -d "$SRC" ] || die "产物目录不存在: $SRC"

STATE_DIR="$DEST/.state"
LISTING="$STATE_DIR/listing.txt"
LISTING_PREV="$STATE_DIR/listing.prev"
MANIFEST="$DEST/MANIFEST.md"
mkdir -p "$STATE_DIR"

human_size() { # bytes -> human readable
  if command -v numfmt >/dev/null 2>&1; then numfmt --to=iec --suffix=B "$1" 2>/dev/null || printf '%sB' "$1";
  else printf '%sB' "$1"; fi
}

file_type() { # path -> short type label
  if command -v file >/dev/null 2>&1; then
    file -b --mime-type "$1" 2>/dev/null || printf 'unknown'
  else
    case "${1##*.}" in
      "$1") printf 'unknown';;
      *)    printf '.%s' "${1##*.}";;
    esac
  fi
}

one_line_desc() { # path, mime -> one-line description
  local f="$1" mime="$2" line
  case "$mime" in
    text/*|application/json|application/xml|application/javascript|application/x-sh|inode/x-empty)
      line=$(grep -m1 -v '^[[:space:]]*$' "$f" 2>/dev/null | head -c 120 | tr -d '\r' || true)
      if [ -n "$line" ]; then printf '%s' "$line"; else printf '(空文本文件)'; fi
      ;;
    image/*)    printf '图片 (%s)' "${mime#image/}";;
    audio/*)    printf '音频 (%s)' "${mime#audio/}";;
    video/*)    printf '视频 (%s)' "${mime#video/}";;
    application/pdf) printf 'PDF 文档';;
    application/gzip|application/x-tar|application/zip) printf '压缩包 (%s)' "$mime";;
    *) printf '%s 文件' "$mime";;
  esac
}

# ---- 1. 扫描，生成状态列表（path \t size \t sha1）----
: > "$LISTING"
while IFS= read -r -d '' f; do
  rel="${f#"$SRC"/}"
  size=$(stat -c %s "$f" 2>/dev/null || stat -f %z "$f")
  if command -v sha1sum >/dev/null 2>&1; then
    hash=$(sha1sum "$f" | awk '{print $1}')
  else
    hash="$size-$(stat -c %Y "$f" 2>/dev/null || echo 0)"   # 降级：size+mtime
  fi
  printf '%s\t%s\t%s\n' "$rel" "$size" "$hash" >> "$LISTING"
done < <(find "$SRC" -type f -print0 | sort -z)

COUNT=$(wc -l < "$LISTING" | tr -d ' ')

# ---- 2. 生成 MANIFEST.md ----
{
  printf '# 产物清单：%s\n\n' "$TASK"
  printf -- '- 来源目录：%s\n' "$SRC"
  printf -- '- 生成时间：%s\n' "$(date '+%Y-%m-%d %H:%M:%S %z')"
  printf -- '- 文件总数：%s\n\n' "$COUNT"
  if [ "$COUNT" -gt 0 ]; then
    printf '| 文件 | 大小 | 类型 | 说明 |\n|---|---|---|---|\n'
    while IFS=$'\t' read -r rel size _hash; do
      mime=$(file_type "$SRC/$rel")
      desc=$(one_line_desc "$SRC/$rel" "$mime" | tr '|' '/')
      printf '| %s | %s | %s | %s |\n' "$rel" "$(human_size "$size")" "$mime" "$desc"
    done < "$LISTING"
  else
    printf '（暂无产物）\n'
  fi
} > "$MANIFEST"

# ---- 3. 空目录：不打包，正常退出 ----
if [ "$COUNT" -eq 0 ]; then
  printf 'handoff: %s 没有产物，清单已写入 %s，跳过打包。\n' "$SRC" "$MANIFEST"
  exit 0
fi

# ---- 4. 幂等：无变化则不重复打包 ----
if [ -f "$LISTING_PREV" ] && cmp -s "$LISTING" "$LISTING_PREV" && [ -f "$DEST/$TASK-latest.tar.gz" ]; then
  printf 'handoff: 产物无变化（%s 个文件），沿用 %s，不重复打包。\n' "$COUNT" "$DEST/$TASK-latest.tar.gz"
  exit 0
fi

# ---- 5. 打包 ----
TS=$(date '+%Y%m%d-%H%M%S')
PKG="$DEST/$TASK-$TS.tar.gz"
tar -czf "$PKG" -C "$SRC" . -C "$DEST" MANIFEST.md
cp "$PKG" "$DEST/$TASK-latest.tar.gz"
cp "$LISTING" "$LISTING_PREV"

printf 'handoff: 完成。%s 个文件 -> %s\n' "$COUNT" "$PKG"
printf 'handoff: 最新包（固定名）: %s\n' "$DEST/$TASK-latest.tar.gz"
printf 'handoff: 清单: %s\n' "$MANIFEST"
