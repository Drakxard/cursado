#!/bin/sh
set -eu
umask 077
state="${XDG_DATA_HOME:-$HOME/.local/share}/Cursado"
version="$state/versions/@SHA256@"
mkdir -p "$state/versions"
if [ ! -f "$version/.complete" ] || [ "$(cat "$version/.complete")" != '@SHA256@' ]; then
  staging=$(mktemp -d "$state/versions/.install-XXXXXXXX")
  trap 'rm -rf -- "$staging"' EXIT HUP INT TERM
  line=$(awk '/^__CURSADO_ARCHIVE__$/{print NR + 1; exit}' "$0")
  tail -n +"$line" "$0" > "$staging/payload.tar.gz"
  printf '%s  %s\n' '@SHA256@' "$staging/payload.tar.gz" | sha256sum -c - >/dev/null
  mkdir "$staging/package"
  tar -xzf "$staging/payload.tar.gz" -C "$staging/package" --no-same-owner
  "$staging/package/runtime/node" "$staging/package/launcher/main.mjs" --check
  printf '%s' '@SHA256@' > "$staging/package/.complete"
  printf '%s' '{"protocol":1,"platform":"linux-x64","version":"@VERSION@","sequence":@SEQUENCE@,"sha256":"@SHA256@"}' > "$staging/package/release.json"
  if [ ! -d "$version" ]; then
    mv -T "$staging/package" "$version" 2>/dev/null || test -f "$version/.complete"
  fi
  rm -rf -- "$staging"
  trap - EXIT HUP INT TERM
fi
exec "$version/runtime/node" "$version/launcher/main.mjs" "$@"
__CURSADO_ARCHIVE__
