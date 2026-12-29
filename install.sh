#!/bin/sh
# Installs t3code-quadrant (Quadrant for short), an unofficial interface for T3 Code, on this Mac. It is not made by T3 Tools, Inc.
#
#   curl -fsSL https://raw.githubusercontent.com/ozenalp22/t3code-quadrant/main/install.sh | sh
#   curl -fsSL https://raw.githubusercontent.com/ozenalp22/t3code-quadrant/main/install.sh | sh -s -- --no-auto
#
# It writes to ~/.quadrant, and adds one launch agent that keeps Quadrant matched to your T3 Code version.
# --no-auto leaves the launch agent out. To remove everything: ~/.quadrant/quadrant uninstall
set -eu

main() {
  auto=on
  [ "${1:-}" != "--no-auto" ] || auto=off
  home="${QUADRANT_HOME:-$HOME/.quadrant}"
  source="${QUADRANT_SOURCE:-https://raw.githubusercontent.com/ozenalp22/t3code-quadrant/main}"

  if [ "$(uname -s)" != Darwin ]; then
    echo "This installer is for macOS. On Windows and Linux, see the README for the download." >&2
    exit 1
  fi

  mkdir -p "$home"
  curl -fsSL "$source/updater/quadrant.mjs" -o "$home/quadrant.mjs.new"
  mv "$home/quadrant.mjs.new" "$home/quadrant.mjs"

  # Runs the updater on the runtime inside whichever T3 Code is installed, or on Node.
  cat > "$home/quadrant" <<'EOF'
#!/bin/sh
here="$(cd "$(dirname "$0")" && pwd)"
for app in "/Applications/T3 Code"*.app "$HOME/Applications/T3 Code"*.app; do
  name="$(basename "$app" .app)"
  if [ -x "$app/Contents/MacOS/$name" ]; then
    ELECTRON_RUN_AS_NODE=1 "$app/Contents/MacOS/$name" -e 0 >/dev/null 2>&1 || continue
    ELECTRON_RUN_AS_NODE=1 exec "$app/Contents/MacOS/$name" "$here/quadrant.mjs" "$@"
  fi
done
for node in "$(command -v node || true)" /opt/homebrew/bin/node /usr/local/bin/node; do
  if [ -x "$node" ]; then exec "$node" "$here/quadrant.mjs" "$@"; fi
done
echo "T3 Code is not in your Applications folder." >&2
exit 1
EOF
  chmod +x "$home/quadrant"

  "$home/quadrant" update
  if [ ! -f "$home/frontend/index.html" ]; then exit 1; fi
  if [ "$auto" = on ]; then "$home/quadrant" auto on; fi

  printf '%s' "$home/frontend" | pbcopy 2>/dev/null || true
  cat <<EOF

One step is left, once:

  1. In T3 Code, choose View > Use Custom Frontend...
  2. Paste this folder. It is already on your clipboard.

     $home/frontend

  3. Choose Trust and Use.
EOF
}

main "$@"
