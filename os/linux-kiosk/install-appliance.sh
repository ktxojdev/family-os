#!/usr/bin/env bash
set -euo pipefail

# ==============================================================================
# FamilyOS — Turnkey Linux Appliance OS Installer
# Target Hardware: GMKtec G5S / N100 Mini PC (x86_64) or Raspberry Pi 5 (arm64)
# OS Base: Debian 12/13 Lite or Ubuntu Server 24.04 Minimal (no desktop needed)
# ==============================================================================

if [[ $EUID -ne 0 ]]; then
  echo "Please run as root: sudo bash os/linux-kiosk/install-appliance.sh"
  exit 1
fi

KIOSK_USER="${SUDO_USER:-$USER}"
REPO_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"

echo "[1/6] Installing Wayland kiosk compositor (cage), Chromium, Node.js 24, and hardware tools..."
apt-get update
apt-get install -y \
  cage \
  chromium \
  wlr-randr \
  brightnessctl \
  ddcutil \
  network-manager \
  fonts-noto-color-emoji \
  fonts-inter \
  curl \
  ca-certificates \
  unclutter

if ! command -v node >/dev/null 2>&1 || [[ "$(node -v | cut -d. -f1 | tr -d 'v')" -lt 22 ]]; then
  curl -fsSL https://deb.nodesource.com/setup_24.x | bash -
  apt-get install -y nodejs
fi

echo "[2/6] Building FamilyOS production bundle..."
sudo -u "$KIOSK_USER" bash -c "cd '$REPO_DIR' && npm install && npm run build"

echo "[3/6] Granting hardware permissions (Wi-Fi nmcli, I2C ddcutil backlight, video)..."
usermod -aG video,render,input,netdev,i2c "$KIOSK_USER" || true

cat >/etc/polkit-1/localauthority/50-local.d/family-os-wifi.pkla <<EOF
[Allow FamilyOS Kiosk User Wi-Fi Control]
Identity=unix-user:${KIOSK_USER}
Action=org.freedesktop.NetworkManager.*
ResultAny=yes
ResultInactive=yes
ResultActive=yes
EOF

echo "[4/6] Installing systemd service for FamilyOS Server on port 3000..."
cat >/etc/systemd/system/family-os.service <<EOF
[Unit]
Description=FamilyOS Household Command Center Engine
After=network-online.target
Wants=network-online.target

[Service]
Type=simple
User=${KIOSK_USER}
WorkingDirectory=${REPO_DIR}/apps/server
Environment=NODE_ENV=production
Environment=PORT=3000
Environment=PUBLIC_UI_PORT=3000
Environment=FAMILY_OS_APPLIANCE=true
Environment=FAMILY_OS_DATA_DIR=${REPO_DIR}/data
ExecStart=/usr/bin/node dist/index.js
Restart=always
RestartSec=3

[Install]
WantedBy=multi-user.target
EOF

echo "[5/6] Configuring TTY1 auto-login into Wayland Cage Kiosk..."
mkdir -p /etc/systemd/system/getty@tty1.service.d
cat >/etc/systemd/system/getty@tty1.service.d/autologin.conf <<EOF
[Service]
ExecStart=
ExecStart=-/sbin/agetty --autologin ${KIOSK_USER} --noclear %I \$TERM
EOF

KIOSK_LAUNCHER="/home/${KIOSK_USER}/.family-os-kiosk.sh"
cat >"$KIOSK_LAUNCHER" <<'EOF'
#!/usr/bin/env bash
until curl -sf http://127.0.0.1:3000/api/health >/dev/null; do
  sleep 1
done

exec cage -s -- chromium \
  --kiosk \
  --noerrdialogs \
  --disable-infobars \
  --no-first-run \
  --check-for-update-interval=31536000 \
  --enable-features=OverlayScrollbar,TouchpadOverscrollHistoryNavigation \
  --touch-events=enabled \
  --autoplay-policy=no-user-gesture-required \
  http://127.0.0.1:3000
EOF
chmod +x "$KIOSK_LAUNCHER"
chown "$KIOSK_USER:$KIOSK_USER" "$KIOSK_LAUNCHER"

PROFILE_FILE="/home/${KIOSK_USER}/.bash_profile"
if ! grep -q "family-os-kiosk" "$PROFILE_FILE" 2>/dev/null; then
  cat >>"$PROFILE_FILE" <<EOF

if [[ -z "\${DISPLAY:-}" && -z "\${WAYLAND_DISPLAY:-}" && "\$(tty)" == "/dev/tty1" ]]; then
  exec "$KIOSK_LAUNCHER"
fi
EOF
  chown "$KIOSK_USER:$KIOSK_USER" "$PROFILE_FILE"
fi

echo "[6/6] Enabling services..."
systemctl daemon-reload
systemctl enable --now family-os.service

echo ""
echo "=================================================================="
echo " FamilyOS Appliance Installation Complete!"
echo " Reboot now ('sudo reboot') to boot straight into the touchscreen OS."
echo "=================================================================="
