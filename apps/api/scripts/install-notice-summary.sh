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
exec /usr/bin/flock -n run.lock "$HOME/.local/share/koin-stage-qa/bun" ./runner.mjs "$@"
RUN
chmod 700 "$stage/run"
crontab -l > "$stage/current"
awk '!/# koin-notice-summary$/' "$stage/current" > "$stage/next"
echo '*/5 * * * * $HOME/.local/share/koin-notice-summary/run > $HOME/.local/share/koin-notice-summary/last-run.log 2>&1 # koin-notice-summary' >> "$stage/next"
mv -fT "$stage/runner.mjs" "$base/runner.mjs"
mv -fT "$stage/run" "$base/run"
if ! cmp -s "$stage/current" "$stage/next"; then
  crontab -l | cmp - "$stage/current"
  crontab "$stage/next"
fi
