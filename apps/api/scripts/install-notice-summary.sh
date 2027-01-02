#!/usr/bin/env bash
# Run on Rocky Desktop with the bundled runner; provision only this writer's executor.token separately.
set -euo pipefail
umask 077
base="$HOME/.local/share/koin-notice-summary"
[[ $# == 1 && -f $1 && -x $HOME/.local/share/koin-stage-qa/bun && -x $HOME/.local/bin/omp ]]
[[ -s $base/executor.token && ! -L $base/executor.token && -O $base/executor.token && $(stat -c %a "$base/executor.token") == 600 ]]
[[ -w $HOME/.local/share/butlerdash/textfile ]]
exec 9>"$base/run.lock"
flock -w 60 9
stage=$(mktemp -d "$base/install.XXXXXXXX")
trap 'rm -rf -- "$stage"' EXIT
install -m600 "$1" "$stage/runner.mjs"
cat > "$stage/run" <<'RUN'
#!/usr/bin/env bash
set -euo pipefail
umask 077
export PATH="$HOME/.local/bin:/usr/local/bin:/usr/bin:/bin"
cd "$HOME/.local/share/koin-notice-summary"
if [[ ${1:-} == --status ]]; then exec "$HOME/.local/share/koin-stage-qa/bun" ./runner.mjs "$@"; fi
# 18:30 발행은 먼저 시작한 개별 요약이 끝나기를 기다린다.
case ${1:-} in
  --notices) exec 9>run.lock; /usr/bin/flock -n 9 || exit 0 ;;
  --backfill) exec 9>backfill.lock; /usr/bin/flock -n 9 ;;
  *) exec 9>run.lock; /usr/bin/flock 9 ;;
esac
exec "$HOME/.local/share/koin-stage-qa/bun" ./runner.mjs "$@"
RUN
chmod 700 "$stage/run"
read_crontab() {
  local output=$1
  if ! LC_ALL=C crontab -l > "$output" 2> "$stage/cron-error"; then
    if [[ $(<"$stage/cron-error") != "no crontab for $(id -un)" ]]; then
      cat "$stage/cron-error" >&2
      return 1
    fi
    : > "$output"
  fi
}
read_crontab "$stage/current"
awk '!/# koin-notice-summary$/' "$stage/current" > "$stage/next"
# Rocky Desktop runs crond in KST. Do not change the timezone of other jobs in this crontab.
[[ $(date +%z) == +0900 ]]
echo '* * * * * $HOME/.local/share/koin-notice-summary/run --notices >> $HOME/.local/share/koin-notice-summary/updates.log 2>&1 # koin-notice-summary' >> "$stage/next"
echo '30 18 * * * $HOME/.local/share/koin-notice-summary/run --daily > $HOME/.local/share/koin-notice-summary/last-run.log 2>&1 # koin-notice-summary' >> "$stage/next"
echo '1 0 * * * $HOME/.local/share/koin-notice-summary/run --metrics > $HOME/.local/share/koin-notice-summary/metrics.log 2>&1 # koin-notice-summary' >> "$stage/next"
mv -fT "$stage/runner.mjs" "$base/runner.mjs"
mv -fT "$stage/run" "$base/run"
if ! cmp -s "$stage/current" "$stage/next"; then
  read_crontab "$stage/check"
  cmp "$stage/check" "$stage/current"
  crontab "$stage/next"
fi
