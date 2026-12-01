#!/bin/sh
# tinted installer for macOS (and Linux).
#
#   curl -fsSL https://djp7.pythonanywhere.com/tinted/install.sh | sh
#   curl -fsSL https://raw.githubusercontent.com/dpatel7-dev/tinted/main/install.sh | sh
#
# What it does - no sudo, no administrator password, nothing outside your home folder:
#   1. downloads tinted into ~/.tinted/app
#   2. uses your Node.js if it is v18 or newer; otherwise downloads a private
#      copy into ~/.tinted/node (your system is left alone)
#   3. creates the `tinted` command in ~/.local/bin and, if that folder is not
#      on your PATH yet, adds one line to your shell's startup file
#   4. on a Mac, puts Tinted in ~/Applications (so it's in Launchpad and Spotlight)
#
# Wine itself comes later, when you press Get Wine in tinted (also into ~/.tinted).
#
# Uninstall:  rm -rf ~/.tinted ~/.local/bin/tinted ~/Applications/Tinted.app "$HOME/Applications/Tinted Apps"
#             (this deletes your Windows apps and everything they saved too)

set -eu

REPO="${TINTED_REPO:-dpatel7-dev/tinted}"
BRANCH="${TINTED_BRANCH:-main}"
ROOT="${TINTED_INSTALL_DIR:-$HOME/.tinted}"
BIN_DIR="${TINTED_BIN_DIR:-$HOME/.local/bin}"
ARCHIVE_URL="${TINTED_ARCHIVE_URL:-https://github.com/$REPO/archive/refs/heads/$BRANCH.tar.gz}"
NODE_DIST="${TINTED_NODE_DIST:-https://nodejs.org/dist/latest-v24.x}"
INSTALL_URL="https://raw.githubusercontent.com/$REPO/$BRANCH/install.sh"

if [ -t 1 ]; then
  B=$(printf '\033[1m'); D=$(printf '\033[2m'); G=$(printf '\033[32m'); R=$(printf '\033[31m'); C=$(printf '\033[36m'); N=$(printf '\033[0m')
else
  B=''; D=''; G=''; R=''; C=''; N=''
fi

say() { printf '%s\n' "  $*"; }
step() { printf '%s\n' "  ${C}>${N} $*"; }
fail() { printf '\n%s\n\n' "  ${R}Install failed:${N} $*" >&2; exit 1; }
need() { command -v "$1" >/dev/null 2>&1 || fail "this installer needs \`$1\`, which isn't installed."; }

node_ok() {
  "$1" -e 'process.exit(parseInt(process.versions.node, 10) >= 18 ? 0 : 1)' >/dev/null 2>&1
}

install_node() {
  case "$ARCH" in
    x86_64 | amd64) narch=x64 ;;
    arm64 | aarch64) narch=arm64 ;;
    armv7l) narch=armv7l ;;
    *) fail "there's no ready-made Node.js for this processor ($ARCH). Install Node.js 18+ yourself, then run this again." ;;
  esac
  if [ "$OS" = linux ] && (ldd --version 2>&1 || true) | grep -qi musl; then
    fail "this looks like Alpine Linux. Install Node first (apk add nodejs), then run this again."
  fi

  step "Node.js 18+ not found - downloading a private copy ${D}(stays inside $ROOT/node)${N}"
  sums=$(curl -fsSL "$NODE_DIST/SHASUMS256.txt") || fail "couldn't reach nodejs.org. Check your internet connection."
  line=$(printf '%s\n' "$sums" | grep -E "  node-v[0-9.]+-$OS-$narch\.tar\.gz\$" | head -n 1) || true
  [ -n "$line" ] || fail "nodejs.org has no download for $OS-$narch. Install Node.js 18+ yourself, then run this again."
  want=${line%% *}
  file=${line##* }

  curl -fL --progress-bar "$NODE_DIST/$file" -o "$TMP/node.tar.gz" || fail "the Node.js download didn't finish. Please try again."
  got=''
  if command -v sha256sum >/dev/null 2>&1; then
    got=$(sha256sum "$TMP/node.tar.gz" | cut -d ' ' -f 1)
  elif command -v shasum >/dev/null 2>&1; then
    got=$(shasum -a 256 "$TMP/node.tar.gz" | cut -d ' ' -f 1)
  fi
  if [ -n "$got" ] && [ "$got" != "$want" ]; then
    fail "the Node.js download was damaged (checksum mismatch). Please try again."
  fi

  mkdir -p "$TMP/node"
  tar -xzf "$TMP/node.tar.gz" -C "$TMP/node" --strip-components=1 || fail "couldn't unpack Node.js."
  node_ok "$TMP/node/bin/node" || fail "the downloaded Node.js doesn't run on this machine."
  mkdir -p "$ROOT"
  rm -rf "$ROOT/node"
  mv "$TMP/node" "$ROOT/node"
}

add_to_path() {
  PATH_NOTE=''
  case ":$PATH:" in *":$BIN_DIR:"*) return 0 ;; esac
  if [ "${TINTED_NO_MODIFY_PATH:-}" = 1 ]; then
    PATH_NOTE=manual
    return 0
  fi
  case "$(basename "${SHELL:-sh}")" in
    zsh) rc="${ZDOTDIR:-$HOME}/.zshrc"; line="export PATH=\"$BIN_DIR:\$PATH\"" ;;
    bash)
      if [ "$OS" = darwin ]; then rc="$HOME/.bash_profile"; else rc="$HOME/.bashrc"; fi
      line="export PATH=\"$BIN_DIR:\$PATH\""
      ;;
    fish) rc="$HOME/.config/fish/config.fish"; line="fish_add_path \"$BIN_DIR\"" ;;
    *) rc="$HOME/.profile"; line="export PATH=\"$BIN_DIR:\$PATH\"" ;;
  esac
  mkdir -p "$(dirname "$rc")"
  if ! grep -Fq "$line" "$rc" 2>/dev/null; then
    printf '\n# Added by the tinted installer\n%s\n' "$line" >>"$rc"
  fi
  PATH_NOTE="$rc"
}

main() {
  OS=$(uname -s)
  ARCH=$(uname -m)
  case "$OS" in
    Darwin) OS=darwin ;;
    Linux) OS=linux ;;
    MINGW* | MSYS* | CYGWIN*)
      fail "this is Windows already, so Windows apps run as they are. tinted is for Macs."
      ;;
    *) fail "sorry, $OS isn't supported yet." ;;
  esac
  need curl
  need tar

  printf '\n%s\n\n' "  ${B}Installing tinted${N} ${D}from github.com/$REPO${N}"

  TMP=$(mktemp -d 2>/dev/null || mktemp -d -t tinted)
  trap 'rm -rf "$TMP"' EXIT
  trap 'exit 130' INT TERM

  step "Downloading tinted"
  curl -fsSL "$ARCHIVE_URL" -o "$TMP/app.tar.gz" ||
    fail "couldn't download $ARCHIVE_URL
  Is the repository public, and is your internet working?"
  mkdir -p "$TMP/app"
  tar -xzf "$TMP/app.tar.gz" -C "$TMP/app" --strip-components=1 || fail "couldn't unpack the download."
  [ -f "$TMP/app/bin/tinted.js" ] || fail "the download doesn't look like tinted."

  if [ -x "$ROOT/node/bin/node" ] && node_ok "$ROOT/node/bin/node"; then
    step "Using tinted's private Node.js"
  elif command -v node >/dev/null 2>&1 && node_ok node; then
    step "Using your Node.js ${D}($(node -v))${N}"
  else
    install_node
  fi

  mkdir -p "$ROOT"
  rm -rf "$ROOT/app.old"
  if [ -d "$ROOT/app" ]; then mv "$ROOT/app" "$ROOT/app.old"; fi
  mv "$TMP/app" "$ROOT/app"
  rm -rf "$ROOT/app.old"

  # Prefer a folder this terminal already looks in, so `tinted` works right away
  # without opening a new window.
  if [ -z "${TINTED_BIN_DIR:-}" ]; then
    for d in "$HOME/.local/bin" "$HOME/bin" /opt/homebrew/bin /usr/local/bin; do
      case ":$PATH:" in
        *":$d:"*) if [ -d "$d" ] && [ -w "$d" ]; then BIN_DIR="$d"; break; fi ;;
      esac
    done
  fi

  mkdir -p "$BIN_DIR"
  printf '%s\n' "$BIN_DIR/tinted" >"$ROOT/launcher"
  NODE_FOUND=$(command -v node 2>/dev/null || true)
  cat >"$BIN_DIR/tinted" <<EOF
#!/bin/sh
# tinted launcher - written by install.sh. Safe to delete; re-run the installer to get it back.
ROOT="$ROOT"
if [ -x "\$ROOT/node/bin/node" ]; then
  exec "\$ROOT/node/bin/node" "\$ROOT/app/bin/tinted.js" "\$@"
fi
# opened from Finder or Launchpad, PATH is short: look where Node usually is too
for n in "$NODE_FOUND" /opt/homebrew/bin/node /usr/local/bin/node; do
  if [ -n "\$n" ] && [ -x "\$n" ]; then exec "\$n" "\$ROOT/app/bin/tinted.js" "\$@"; fi
done
if command -v node >/dev/null 2>&1; then
  exec node "\$ROOT/app/bin/tinted.js" "\$@"
fi
echo "tinted can't find Node.js any more. Re-run the installer to fix it:" >&2
echo "  curl -fsSL $INSTALL_URL | sh" >&2
exit 127
EOF
  chmod +x "$BIN_DIR/tinted"

  version=$("$BIN_DIR/tinted" --version 2>/dev/null) || fail "tinted was installed but won't start. Try running: $BIN_DIR/tinted --version"
  if [ "$OS" = darwin ]; then
    step "Putting Tinted in your Applications folder ${D}(~/Applications, so Launchpad and Spotlight find it)${N}"
    "$BIN_DIR/tinted" mac-app >/dev/null 2>&1 || say "${D}(that didn't work; tinted makes it the first time it opens instead)${N}"
  elif ! command -v wine >/dev/null 2>&1; then
    say "${D}tinted uses your own Wine on Linux. Install it, like: sudo apt install wine${N}"
  fi
  add_to_path

  printf '\n%s\n' "  ${G}Done.${N} ${B}$version${N} is installed."
  if [ -z "$PATH_NOTE" ]; then
    printf '\n%s\n\n' "  Open it:  ${B}tinted${N}   ${D}(or Tinted in Launchpad), then press Get Wine${N}"
  elif [ "$PATH_NOTE" = manual ]; then
    printf '\n%s\n%s\n\n' "  Add $BIN_DIR to your PATH, then run:  ${B}tinted${N}" "  (or run it directly: $BIN_DIR/tinted)"
  else
    printf '\n%s\n' "  ${B}One more step.${N} This window doesn't know the new ${B}tinted${N} command yet. Do ONE of these:"
    printf '\n%s\n%s\n' "    ${C}a)${N} Close this window, open a new terminal window, and type:  ${B}tinted${N}" "    ${C}b)${N} Or paste this line here and press Enter:"
    printf '\n%s\n' "         ${B}export PATH=\"$BIN_DIR:\$PATH\" && tinted${N}"
    printf '\n%s\n\n' "  ${D}(new windows will find it by themselves: $BIN_DIR was added to your PATH in $PATH_NOTE)${N}"
  fi
}

main "$@"
