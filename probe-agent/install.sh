#!/bin/sh
# Installs the ClearPing probe agent on Linux, as a systemd service, without
# Docker. A probe agent takes readings from this machine for a ClearPing
# dashboard somewhere else; add it there first (Settings, Probe agents), which
# gives the token this needs and the line to run:
#
#   curl -fsSL https://github.com/adamg100/clear-ping/releases/latest/download/install-probe-agent.sh \
#     | sudo CLEARPING_PROBE_AGENT_TOKEN=cpa_… CLEARPING_PROBE_AGENT_LISTEN=100.64.0.7:7380 sh
#
# It keeps itself on the dashboard's version from then on. To update it by hand,
# run it again: without a token it keeps the one already set up.
# Run it with `uninstall` to take it all off again: the service, the program,
# its user, its settings and its certificate.
#
#   curl -fsSL …/install-probe-agent.sh | sudo sh -s -- uninstall
#
#   CLEARPING_PROBE_AGENT_TOKEN    the token from the dashboard
#   CLEARPING_PROBE_AGENT_LISTEN   address:port to listen on (0.0.0.0:7380). On
#                                  a tailnet, the tailnet address keeps it off
#                                  every other interface.
#   CLEARPING_PROBE_AGENT_RELEASE  a release such as v1.9.0, or latest
#   CLEARPING_PROBE_AGENT_AUTO_UPDATE  off to only update it by hand (on). Kept
#                                  when this is run again.
#
# What it does: downloads one program for this machine's architecture to
# /usr/local/bin, makes a system user for it, keeps its settings in
# /etc/clearping-probe-agent/env (readable by root only) and its certificate in
# /var/lib/clearping-probe-agent, and runs it as a service that starts on boot.
# A timer looks once an hour whether the dashboard has been updated, and if so
# runs this script from that release.
# Whatever else it needs and the machine does not have (libatomic, ping,
# traceroute, arping) it installs with apt, dnf, yum, zypper or pacman.

set -eu

REPOSITORY="${CLEARPING_PROBE_AGENT_REPOSITORY:-adamg100/clear-ping}"
RELEASE="${CLEARPING_PROBE_AGENT_RELEASE:-latest}"
NAME=clearping-probe-agent
BIN="/usr/local/bin/$NAME"
ETC="/etc/$NAME"
DATA="/var/lib/$NAME"
UNIT="/etc/systemd/system/$NAME.service"
# Root's own, so that the agent, which is not root, cannot change what root runs.
LIB="/usr/local/lib/$NAME"
UPDATE_UNIT="/etc/systemd/system/$NAME-update.service"
UPDATE_TIMER="/etc/systemd/system/$NAME-update.timer"

say() { printf '%s\n' "$*"; }
fail() { printf 'clearping-probe-agent install: %s\n' "$*" >&2; exit 1; }

# The shared libraries a program needs that this machine does not have.
missing_libraries() {
  command -v ldd >/dev/null 2>&1 || return 0
  ldd "$1" 2>/dev/null | sed -n 's/^[[:space:]]*\([^[:space:]]*\) => not found.*/\1/p'
}

# The package manager on this machine, if it is one this script knows.
package_manager() {
  for pm in apt-get dnf yum zypper pacman; do
    if command -v "$pm" >/dev/null 2>&1; then echo "$pm"; return; fi
  done
}

# What the package for $2 (libatomic, ping, traceroute or arping) is called by
# package manager $1.
package_for() {
  case "$1:$2" in
    apt-get:ping) echo iputils-ping ;;
    apt-get:arping) echo iputils-arping ;;
    apt-get:libatomic | zypper:libatomic) echo libatomic1 ;;
    dnf:libatomic | yum:libatomic) echo libatomic ;;
    pacman:libatomic) echo gcc-libs ;;
    *:traceroute) echo traceroute ;;
    *) echo iputils ;;
  esac
}

install_packages() {
  pm=$1
  shift
  case "$pm" in
    apt-get) apt-get update -qq && DEBIAN_FRONTEND=noninteractive apt-get install -y -qq --no-install-recommends "$@" >/dev/null ;;
    dnf | yum) "$pm" install -y -q "$@" ;;
    zypper) zypper --non-interactive --quiet install "$@" ;;
    pacman) pacman -S --needed --noconfirm "$@" ;;
  esac
}

[ "$(id -u)" -eq 0 ] || fail "run it as root, with sudo"
[ "$(uname -s)" = Linux ] || fail "this installs on Linux; elsewhere, run the Docker image"
command -v systemctl >/dev/null 2>&1 || fail "this needs systemd; without it, run the Docker image"

# Everything this script put on the machine, taken off again. The certificate
# goes too, so installed again it is a new probe agent to the dashboard, whose
# certificate has to be trusted afresh.
if [ "${1:-}" = uninstall ]; then
  systemctl disable --now "$NAME-update.timer" >/dev/null 2>&1 || true
  systemctl disable --now "$NAME" >/dev/null 2>&1 || true
  rm -f "$UNIT" "$UPDATE_UNIT" "$UPDATE_TIMER"
  systemctl daemon-reload
  rm -f "$BIN"
  rm -rf "$ETC" "$DATA" "$LIB"
  if id -u "$NAME" >/dev/null 2>&1; then
    if command -v userdel >/dev/null 2>&1; then userdel "$NAME"; else deluser "$NAME"; fi
  fi
  say "The probe agent is uninstalled. Remove it in ClearPing too (Settings, Probe agents) if it is still listed."
  exit 0
fi
[ -z "${1:-}" ] || fail "unknown option $1: run it with nothing to install or update, or with uninstall"

case "$(uname -m)" in
  x86_64 | amd64) ARCH=amd64 ;;
  aarch64 | arm64) ARCH=arm64 ;;
  *) fail "no build for $(uname -m); the Docker image may have one" ;;
esac

# The settings already here, if this is an update.
OLD_TOKEN=""
OLD_LISTEN=""
OLD_AUTO_UPDATE=""
if [ -f "$ETC/env" ]; then
  OLD_TOKEN=$(sed -n 's/^CLEARPING_PROBE_AGENT_TOKEN=//p' "$ETC/env")
  OLD_LISTEN=$(sed -n 's/^CLEARPING_PROBE_AGENT_LISTEN=//p' "$ETC/env")
  OLD_AUTO_UPDATE=$(sed -n 's/^CLEARPING_PROBE_AGENT_AUTO_UPDATE=//p' "$ETC/env")
fi
TOKEN="${CLEARPING_PROBE_AGENT_TOKEN:-$OLD_TOKEN}"
LISTEN="${CLEARPING_PROBE_AGENT_LISTEN:-${OLD_LISTEN:-0.0.0.0:7380}}"
AUTO_UPDATE="${CLEARPING_PROBE_AGENT_AUTO_UPDATE:-${OLD_AUTO_UPDATE:-on}}"
case "$AUTO_UPDATE" in
  on | off) ;;
  *) fail "CLEARPING_PROBE_AGENT_AUTO_UPDATE is on or off" ;;
esac
# It goes into a script root runs.
case "$REPOSITORY" in
  *[!A-Za-z0-9._/-]*) fail "$REPOSITORY is not a GitHub repository" ;;
esac
[ -n "$TOKEN" ] || fail "set CLEARPING_PROBE_AGENT_TOKEN to the token the dashboard gave when the probe agent was added"
case "$TOKEN" in
  *[!A-Za-z0-9_-]*) fail "that token has characters no ClearPing token has; copy it again" ;;
esac

if [ "$RELEASE" = latest ]; then
  URL="https://github.com/$REPOSITORY/releases/latest/download/$NAME-linux-$ARCH"
else
  URL="https://github.com/$REPOSITORY/releases/download/$RELEASE/$NAME-linux-$ARCH"
fi

TMP=$(mktemp)
trap 'rm -f "$TMP"' EXIT
say "Downloading $URL"
if command -v curl >/dev/null 2>&1; then
  curl -fsSL "$URL" -o "$TMP" || fail "could not download it"
elif command -v wget >/dev/null 2>&1; then
  wget -qO "$TMP" "$URL" || fail "could not download it"
else
  fail "this needs curl or wget"
fi
chmod 0755 "$TMP"

# What it needs from this machine: libatomic for Node.js, which the program is
# built on (a minimal Debian or Ubuntu comes without it), ping and traceroute
# for its readings, and arping for ARP monitors. Whatever is already here is
# left as it is.
NEEDED=""
case "$(missing_libraries "$TMP")" in *libatomic*) NEEDED=libatomic ;; esac
for tool in ping traceroute arping; do
  command -v "$tool" >/dev/null 2>&1 || NEEDED="$NEEDED $tool"
done
if [ -n "$NEEDED" ]; then
  PM=$(package_manager)
  if [ -z "$PM" ]; then
    say "No package manager this script knows; install these yourself:$NEEDED"
  else
    PACKAGES=""
    for thing in $NEEDED; do
      package=$(package_for "$PM" "$thing")
      case " $PACKAGES " in *" $package "*) ;; *) PACKAGES="$PACKAGES $package" ;; esac
    done
    say "Installing$PACKAGES"
    # shellcheck disable=SC2086 # one word per package
    install_packages "$PM" $PACKAGES || say "Could not install$PACKAGES; install them yourself"
  fi
fi

MISSING=$(missing_libraries "$TMP")
VERSION=$("$TMP" --version) || fail "the download does not run on this machine${MISSING:+; it is missing $(echo $MISSING)}"
if [ "$RELEASE" != latest ]; then
  case "$VERSION" in
    "$NAME ${RELEASE#v} "*) ;;
    *) fail "asked for $RELEASE and got $VERSION" ;;
  esac
fi
say "Got $VERSION"

if ! id -u "$NAME" >/dev/null 2>&1; then
  if command -v useradd >/dev/null 2>&1; then
    useradd --system --no-create-home --home-dir "$DATA" --shell /usr/sbin/nologin "$NAME"
  else
    adduser -S -D -H -h "$DATA" -s /sbin/nologin "$NAME"
  fi
fi

install -d -m 0750 -o "$NAME" -g "$NAME" "$DATA"
install -d -m 0755 "$ETC" "$LIB"
# Stopped before the program is replaced: a running file cannot be written over.
# The one there is kept until the new one is seen to run.
systemctl stop "$NAME" 2>/dev/null || true
rm -rf "$LIB/previous"
if [ -f "$BIN" ] && [ -f "$UNIT" ]; then
  mkdir "$LIB/previous"
  cp -p "$BIN" "$LIB/previous/program"
  cp -p "$UNIT" "$LIB/previous/unit"
fi
install -m 0755 "$TMP" "$BIN"

# Read by systemd as root, before it starts the agent as its own user. Whatever
# else was put in it by hand (CLEARPING_LOG_READINGS, say) stays.
umask 077
{
  echo "CLEARPING_PROBE_AGENT_TOKEN=$TOKEN"
  echo "CLEARPING_PROBE_AGENT_LISTEN=$LISTEN"
  echo "CLEARPING_PROBE_AGENT_DATA=$DATA"
  echo "CLEARPING_PROBE_AGENT_AUTO_UPDATE=$AUTO_UPDATE"
  if [ -f "$ETC/env" ]; then
    sed '/^CLEARPING_PROBE_AGENT_\(TOKEN\|LISTEN\|DATA\|AUTO_UPDATE\)=/d' "$ETC/env"
  fi
} > "$ETC/env.new"
mv "$ETC/env.new" "$ETC/env"
umask 022

cat > "$UNIT" <<EOF
[Unit]
Description=ClearPing probe agent
Documentation=https://github.com/$REPOSITORY/blob/main/docs/probe-agents.md
# On a tailnet, the address it listens on only exists once Tailscale is up.
After=network-online.target tailscaled.service
Wants=network-online.target

[Service]
Type=simple
User=$NAME
Group=$NAME
EnvironmentFile=$ETC/env
ExecStart=$BIN
Restart=always
RestartSec=5
# Ping and traceroute send ICMP, which takes this one privilege and no other.
AmbientCapabilities=CAP_NET_RAW
CapabilityBoundingSet=CAP_NET_RAW
NoNewPrivileges=yes
ProtectSystem=strict
ProtectHome=yes
PrivateTmp=yes
PrivateDevices=yes
ProtectKernelTunables=yes
ProtectKernelModules=yes
ProtectControlGroups=yes
ReadWritePaths=$DATA

[Install]
WantedBy=multi-user.target
EOF

# Keeps the agent on the dashboard's version. What the agent leaves in its data
# folder is only ever read as a number: the program comes from this repository's
# releases, and is never an older one than what is here. Moved into place, since
# this may be running from the one it replaces.
cat > "$LIB/update.new" <<EOF
#!/bin/sh
# Written by the ClearPing probe agent's install script, which replaces it.
set -eu
NAME="$NAME"
BIN="$BIN"
ENV="$ETC/env"
SAID="$DATA/dashboard-version"
FAILED="$LIB/failed"
RELEASES="https://github.com/$REPOSITORY/releases/download"
export CLEARPING_PROBE_AGENT_REPOSITORY="$REPOSITORY"
EOF
cat >> "$LIB/update.new" <<'EOF'

grep -qx 'CLEARPING_PROBE_AGENT_AUTO_UPDATE=on' "$ENV" || exit 0
[ -f "$SAID" ] || exit 0

is_release() { printf '%s\n' "$1" | grep -Eqx '[0-9]{1,5}\.[0-9]{1,5}\.[0-9]{1,5}'; }
WANTED=$(head -c 32 "$SAID" | head -n 1)
HAVE=$("$BIN" --version | sed -n "s/^$NAME \([0-9.]*\) .*/\1/p")
is_release "$WANTED" && is_release "$HAVE" || exit 0
[ "$WANTED" != "$HAVE" ] || exit 0
[ "$(printf '%s\n%s\n' "$HAVE" "$WANTED" | sort -V | tail -n 1)" = "$WANTED" ] || exit 0
# One that did not start here is not tried again; the next one is.
if [ "$(cat "$FAILED" 2>/dev/null || true)" = "$WANTED" ]; then exit 0; fi

echo "The dashboard is on $WANTED and this is $HAVE: updating"
SCRIPT=$(mktemp)
trap 'rm -f "$SCRIPT"' EXIT
URL="$RELEASES/v$WANTED/install-probe-agent.sh"
if command -v curl >/dev/null 2>&1; then
  curl -fsSL --proto '=https' "$URL" -o "$SCRIPT"
else
  wget -qO "$SCRIPT" "$URL"
fi
STATUS=0
CLEARPING_PROBE_AGENT_RELEASE="v$WANTED" sh "$SCRIPT" || STATUS=$?
# 3 is the install script's word for a version that did not start and was put back.
if [ "$STATUS" -eq 3 ]; then echo "$WANTED" > "$FAILED"; fi
exit "$STATUS"
EOF
chmod 0755 "$LIB/update.new"
mv "$LIB/update.new" "$LIB/update"

cat > "$UPDATE_UNIT" <<EOF
[Unit]
Description=Update the ClearPing probe agent to its dashboard's version
After=network-online.target
Wants=network-online.target

[Service]
Type=oneshot
ExecStart=$LIB/update
TimeoutStartSec=15min
EOF

cat > "$UPDATE_TIMER" <<EOF
[Unit]
Description=Look for a new version of the ClearPing probe agent

[Timer]
OnCalendar=hourly
RandomizedDelaySec=15min

[Install]
WantedBy=timers.target
EOF

systemctl daemon-reload
systemctl enable --now "$NAME-update.timer" >/dev/null 2>&1 || say "Warning: the update timer did not start, so update it by running this again."
systemctl enable "$NAME" >/dev/null 2>&1
systemctl restart "$NAME"

for tool in ping traceroute; do
  command -v "$tool" >/dev/null 2>&1 || say "Warning: $tool is not installed, so probes that use it will fail. Install it (Debian and Ubuntu: apt install iputils-ping traceroute)."
done
# Only ARP monitors need it, so it is mentioned, not warned about.
command -v arping >/dev/null 2>&1 || say "arping is not installed, so ARP monitors cannot be measured from here. To use them: apt install iputils-arping."

sleep 2
if systemctl is-active --quiet "$NAME"; then
  rm -rf "$LIB/previous" "$LIB/failed"
  say "The probe agent is running, listening on $LISTEN."
  journalctl -u "$NAME" -n 20 --no-pager 2>/dev/null | grep -o 'Certificate fingerprint.*' | tail -1 || true
  if [ -n "$OLD_TOKEN" ]; then
    say "It is updated. ClearPing connects to it again by itself."
  else
    say "Now press Connect for it in ClearPing, and check the fingerprint it shows matches the one above."
  fi
  if [ "$AUTO_UPDATE" = on ]; then say "It updates itself when ClearPing is updated, within about an hour."; fi
else
  say "It did not start. What it said:"
  journalctl -u "$NAME" -n 20 --no-pager 2>/dev/null || true
  if [ -d "$LIB/previous" ]; then
    systemctl stop "$NAME" 2>/dev/null || true
    install -m 0755 "$LIB/previous/program" "$BIN"
    cp "$LIB/previous/unit" "$UNIT"
    rm -rf "$LIB/previous"
    systemctl daemon-reload
    systemctl restart "$NAME"
    say "The version from before was put back."
    exit 3
  fi
  exit 1
fi
