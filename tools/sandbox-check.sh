#!/usr/bin/env bash
# sandbox-check.sh - 沙箱开工体检。依赖: bash, awk, df, /proc。无需 root(root 时多清几项)。
# 用法: sandbox-check.sh [--json] [--no-clean] [--path DIR] [--need-mb N]
# 退出码: 0=能开工 1=勉强 2=别开工
# 阈值默认按总量百分比: 内存 warn<35% fail<15% of MemTotal; 磁盘 warn<15% fail<7% of 分区总量
#   (小内存/小盘机器不会误报, 大机器自动放宽)。百分比可用 MEM_WARN_PCT MEM_FAIL_PCT DISK_WARN_PCT DISK_FAIL_PCT 调。
# 阈值也可用环境变量给绝对MB覆盖(给了就优先用绝对值): MEM_WARN_MB MEM_FAIL_MB DISK_WARN_MB DISK_FAIL_MB LOAD_WARN LOAD_FAIL
#   --need-mb N : 本次任务预计需要的内存(MB)，可用内存低于它直接"别开工"
# 清理范围(只动这些): 包管理器缓存(apt/pip/npm)、~/.cache/{pip,huggingface/tmp}外的不碰、
#   TMPDIR和/tmp下"属于当前用户、超过 TMP_AGE_MIN 分钟没改动"的普通文件、
#   root时 drop_caches。绝不杀进程(僵尸只给其父进程发 SIGCHLD 让它回收), 绝不删上述之外的文件。
set -u
JSON=0; CLEAN=1; CPATH="/"; NEED=0
while [ $# -gt 0 ]; do case "$1" in
  --json) JSON=1;; --no-clean) CLEAN=0;; --path) CPATH="${2:-/}"; shift;; --need-mb) NEED="${2:-0}"; shift;;
  -h|--help) sed -n '2,10p' "$0"; exit 0;; *) echo "unknown arg: $1" >&2; exit 64;; esac; shift; done
MEM_WARN_PCT=${MEM_WARN_PCT:-35}; MEM_FAIL_PCT=${MEM_FAIL_PCT:-15}
DISK_WARN_PCT=${DISK_WARN_PCT:-15}; DISK_FAIL_PCT=${DISK_FAIL_PCT:-7}
LOAD_WARN=${LOAD_WARN:-1.0}; LOAD_FAIL=${LOAD_FAIL:-2.0}
TMP_AGE_MIN=${TMP_AGE_MIN:-60}
MEMINFO=${SANDBOX_MEMINFO:-/proc/meminfo}   # 测试用: 可指向伪造文件
ACTIONS=()

mem_avail(){ awk '/^MemAvailable:/{print int($2/1024)}' "$MEMINFO"; }
mem_total(){ awk '/^MemTotal:/{print int($2/1024)}' "$MEMINFO"; }
swap_total(){ awk '/^SwapTotal:/{print int($2/1024)}' "$MEMINFO"; }
swap_free(){ awk '/^SwapFree:/{print int($2/1024)}' "$MEMINFO"; }
disk_free(){ df -Pm "$CPATH" 2>/dev/null | awk 'NR==2{print $4}'; }
disk_total(){ df -Pm "$CPATH" 2>/dev/null | awk 'NR==2{print $2}'; }
cores(){ nproc 2>/dev/null || grep -c ^processor /proc/cpuinfo; }
load1(){ awk '{print $1}' /proc/loadavg; }
zombies(){ ps -eo stat= 2>/dev/null | grep -c '^Z'; }

clean(){
  local before_d; before_d=$(disk_free)
  # 1 包管理器缓存
  if [ "$(id -u)" = 0 ]; then
    command -v apt-get >/dev/null && apt-get clean >/dev/null 2>&1 && ACTIONS+=("apt-get clean")
    sync; echo 3 > /proc/sys/vm/drop_caches 2>/dev/null && ACTIONS+=("drop_caches")
  fi
  command -v pip >/dev/null && pip cache purge >/dev/null 2>&1 && ACTIONS+=("pip cache purge")
  command -v npm >/dev/null && npm cache clean --force >/dev/null 2>&1 && ACTIONS+=("npm cache clean")
  # 2 临时文件: 仅普通文件, 属于自己, 够老, 不跟符号链接, 不碰被占用的(用 fuser/lsof 若有)
  local d n=0 f
  for d in "${TMPDIR:-/tmp}" /tmp; do
    [ -d "$d" ] || continue
    while IFS= read -r -d '' f; do
      if command -v fuser >/dev/null && fuser "$f" >/dev/null 2>&1; then continue; fi
      rm -f -- "$f" && n=$((n+1))
    done < <(find "$d" -xdev -type f -user "$(id -un)" -mmin +"$TMP_AGE_MIN" -print0 2>/dev/null)
    [ "$d" = /tmp ] && break
  done
  [ $n -gt 0 ] && ACTIONS+=("removed $n old temp files")
  # 3 僵尸: 不能杀(已死), 通知父进程回收; 不动父进程本身
  local z p
  for z in $(ps -eo pid=,stat= | awk '$2 ~ /^Z/{print $1}'); do
    p=$(ps -o ppid= -p "$z" 2>/dev/null | tr -d ' ')
    [ -n "$p" ] && [ "$p" -gt 1 ] && kill -CHLD "$p" 2>/dev/null && ACTIONS+=("SIGCHLD to parent $p of zombie $z")
  done
  local after_d; after_d=$(disk_free)
  ACTIONS+=("disk freed: $((after_d-before_d)) MB")
}

level(){ # value warn fail  (低=坏)
  awk -v v="$1" -v w="$2" -v f="$3" 'BEGIN{print (v<f)?"fail":((v<w)?"warn":"ok")}'; }
levelhi(){ # 高=坏
  awk -v v="$1" -v w="$2" -v f="$3" 'BEGIN{print (v>f)?"fail":((v>w)?"warn":"ok")}'; }

measure(){
  MA=$(mem_avail); MT=$(mem_total); ST=$(swap_total); SF=$(swap_free); DF=$(disk_free); DT=$(disk_total)
  # 环境变量给了绝对MB就优先, 否则按总量百分比算默认阈值
  MEM_WARN_MB=${MEM_WARN_MB:-$((MT*MEM_WARN_PCT/100))}; MEM_FAIL_MB=${MEM_FAIL_MB:-$((MT*MEM_FAIL_PCT/100))}
  DISK_WARN_MB=${DISK_WARN_MB:-$((DT*DISK_WARN_PCT/100))}; DISK_FAIL_MB=${DISK_FAIL_MB:-$((DT*DISK_FAIL_PCT/100))}
  C=$(cores); L=$(load1); LP=$(awk -v l="$L" -v c="$C" 'BEGIN{printf "%.2f", l/c}'); Z=$(zombies)
  LV_MEM=$(level "$MA" "$MEM_WARN_MB" "$MEM_FAIL_MB")
  [ "$NEED" -gt 0 ] && [ "$MA" -lt "$NEED" ] && LV_MEM=fail
  LV_DISK=$(level "$DF" "$DISK_WARN_MB" "$DISK_FAIL_MB")
  LV_LOAD=$(levelhi "$LP" "$LOAD_WARN" "$LOAD_FAIL")
  LV_SWAP=ok; [ "$ST" -eq 0 ] && [ "$MT" -lt 4000 ] && LV_SWAP=warn
  [ "$ST" -gt 0 ] && [ "$SF" -lt $((ST/4)) ] && LV_SWAP=warn
  LV_Z=ok; [ "$Z" -gt 5 ] && LV_Z=warn
  REASONS=()
  [ $LV_MEM != ok ] && REASONS+=("$LV_MEM|内存可用 ${MA}MB (总 ${MT}MB, 阈值 警告<${MEM_WARN_MB} 拒绝<${MEM_FAIL_MB}$([ "$NEED" -gt 0 ] && echo ", 任务需 ${NEED}MB"))")
  [ $LV_DISK != ok ] && REASONS+=("$LV_DISK|磁盘($CPATH)剩余 ${DF}MB (阈值 警告<${DISK_WARN_MB} 拒绝<${DISK_FAIL_MB})")
  [ $LV_LOAD != ok ] && REASONS+=("$LV_LOAD|CPU负载 ${L} / ${C}核 = ${LP}/核 (阈值 警告>${LOAD_WARN} 拒绝>${LOAD_FAIL})")
  [ $LV_SWAP != ok ] && REASONS+=("$LV_SWAP|交换分区 ${ST}MB 总/${SF}MB 空闲, 小内存机器建议有swap")
  [ $LV_Z != ok ] && REASONS+=("$LV_Z|僵尸进程 ${Z} 个")
  VERDICT=GO; SCORE=100
  for lv in $LV_MEM $LV_DISK $LV_LOAD $LV_SWAP $LV_Z; do
    [ $lv = warn ] && SCORE=$((SCORE-15)); [ $lv = fail ] && SCORE=$((SCORE-40)); done
  [ $SCORE -lt 0 ] && SCORE=0
  case " $LV_MEM $LV_DISK $LV_LOAD $LV_SWAP $LV_Z " in
    *" fail "*) VERDICT=NO-GO;; *" warn "*) VERDICT=MARGINAL;; esac
}

measure
FIRST_VERDICT=$VERDICT
if [ $CLEAN -eq 1 ] && [ $VERDICT != GO ]; then clean; measure; fi
RC=0; [ $VERDICT = MARGINAL ] && RC=1; [ $VERDICT = NO-GO ] && RC=2

jesc(){ printf '%s' "$1" | sed 's/\\/\\\\/g; s/"/\\"/g'; }
if [ $JSON -eq 1 ]; then
  printf '{"verdict":"%s","score":%d,"verdict_before_cleanup":"%s","cleaned":%s,' "$VERDICT" "$SCORE" "$FIRST_VERDICT" "$([ ${#ACTIONS[@]} -gt 0 ] && echo true || echo false)"
  printf '"mem_avail_mb":%s,"mem_total_mb":%s,"swap_total_mb":%s,"swap_free_mb":%s,"disk_free_mb":%s,"cores":%s,"load1":%s,"load_per_core":%s,"zombies":%s,' "$MA" "$MT" "$ST" "$SF" "$DF" "$C" "$L" "$LP" "$Z"
  printf '"levels":{"mem":"%s","disk":"%s","load":"%s","swap":"%s","zombies":"%s"},"reasons":[' $LV_MEM $LV_DISK $LV_LOAD $LV_SWAP $LV_Z
  s=""; for r in "${REASONS[@]:-}"; do [ -n "$r" ] && { printf '%s"%s"' "$s" "$(jesc "$r")"; s=,; }; done
  printf '],"actions":['
  s=""; for a in "${ACTIONS[@]:-}"; do [ -n "$a" ] && { printf '%s"%s"' "$s" "$(jesc "$a")"; s=,; }; done
  printf ']}\n'
else
  case $VERDICT in GO) T="能开工";; MARGINAL) T="勉强(小心开工)";; *) T="别开工";; esac
  echo "== 沙箱体检: $T  (评分 $SCORE/100, 清理前: $FIRST_VERDICT) =="
  echo "内存 ${MA}/${MT}MB可用 | 磁盘 ${DF}MB空闲 | 负载 ${L} (${C}核) | swap ${ST}MB | 僵尸 ${Z}"
  for r in "${REASONS[@]:-}"; do [ -n "$r" ] && echo " - [${r%%|*}] ${r#*|}"; done
  [ ${#ACTIONS[@]} -gt 0 ] && { echo "已执行清理:"; for a in "${ACTIONS[@]}"; do echo " * $a"; done; }
fi
exit $RC
