#!/usr/bin/env bash
set -euo pipefail

# ==============================================================================
# FamilyOS Linux — Bootable x86_64 Appliance ISO Builder (BIOS + UEFI)
# Base: Debian 12 (Bookworm) Minimal + Wayland Cage + Chromium + Node 24
# ==============================================================================

if [[ $EUID -ne 0 ]]; then
  echo "Run as root: sudo bash os/build-iso/build-familyos-iso.sh"
  exit 1
fi

REPO_WIN_OR_LINUX="${1:-$PWD}"
WORK_DIR="/var/cache/familyos-iso-build"
CHROOT_DIR="${WORK_DIR}/chroot"
IMAGE_DIR="${WORK_DIR}/image"
OUT_DIR="${REPO_WIN_OR_LINUX}/dist-os"
ISO_OUT="${OUT_DIR}/FamilyOS-x86_64.iso"

echo "============================================================"
echo "  Building FamilyOS Linux Bootable Appliance ISO (x86_64)"
echo "  Source Repo : ${REPO_WIN_OR_LINUX}"
echo "  Output ISO  : ${ISO_OUT}"
echo "============================================================"

echo "[1/8] Installing host ISO build tools & QEMU..."
export DEBIAN_FRONTEND=noninteractive
apt-get update -qq
apt-get install -y -qq \
  debootstrap \
  squashfs-tools \
  xorriso \
  grub-pc-bin \
  grub-efi-amd64-bin \
  grub-common \
  mtools \
  dosfstools \
  rsync \
  curl \
  qemu-system-x86 \
  qemu-utils

# Clean any leftover mountpoints from a previous interrupted build
for mnt in dev/pts dev proc sys; do
  if mountpoint -q "${CHROOT_DIR}/${mnt}" 2>/dev/null; then
    umount -lf "${CHROOT_DIR}/${mnt}" || true
  fi
done
rm -rf "${WORK_DIR}"
mkdir -p "${CHROOT_DIR}" "${IMAGE_DIR}/live" "${IMAGE_DIR}/boot/grub" "${OUT_DIR}"

echo "[2/8] Bootstrapping Debian 12 (Bookworm) minimal rootfs..."
debootstrap --arch=amd64 --variant=minbase bookworm "${CHROOT_DIR}" http://deb.debian.org/debian

echo "familyos" > "${CHROOT_DIR}/etc/hostname"
cat > "${CHROOT_DIR}/etc/hosts" <<EOF
127.0.0.1 localhost
127.0.1.1 familyos
EOF

cat > "${CHROOT_DIR}/etc/apt/sources.list" <<EOF
deb http://deb.debian.org/debian bookworm main contrib non-free non-free-firmware
deb http://deb.debian.org/debian bookworm-updates main contrib non-free non-free-firmware
deb http://security.debian.org/debian-security bookworm-security main contrib non-free non-free-firmware
EOF

echo "[3/8] Copying compiled FamilyOS application into chroot (/opt/family-os)..."
mkdir -p "${CHROOT_DIR}/opt/family-os/packages/shared" \
         "${CHROOT_DIR}/opt/family-os/apps/server" \
         "${CHROOT_DIR}/opt/family-os/apps/web"

cp "${REPO_WIN_OR_LINUX}/package.json" "${CHROOT_DIR}/opt/family-os/"
cp "${REPO_WIN_OR_LINUX}/packages/shared/package.json" "${CHROOT_DIR}/opt/family-os/packages/shared/"
rsync -a "${REPO_WIN_OR_LINUX}/packages/shared/dist/" "${CHROOT_DIR}/opt/family-os/packages/shared/dist/"
cp "${REPO_WIN_OR_LINUX}/apps/server/package.json" "${CHROOT_DIR}/opt/family-os/apps/server/"
rsync -a "${REPO_WIN_OR_LINUX}/apps/server/dist/" "${CHROOT_DIR}/opt/family-os/apps/server/dist/"
rsync -a "${REPO_WIN_OR_LINUX}/apps/web/dist/" "${CHROOT_DIR}/opt/family-os/apps/web/dist/"

# Mount virtual filesystems for chroot configuration
mount --bind /dev "${CHROOT_DIR}/dev"
mount --bind /dev/pts "${CHROOT_DIR}/dev/pts"
mount -t proc proc "${CHROOT_DIR}/proc"
mount -t sysfs sysfs "${CHROOT_DIR}/sys"
cp /etc/resolv.conf "${CHROOT_DIR}/etc/resolv.conf"

cleanup_mounts() {
  for mnt in dev/pts dev proc sys; do
    if mountpoint -q "${CHROOT_DIR}/${mnt}" 2>/dev/null; then
      umount -lf "${CHROOT_DIR}/${mnt}" || true
    fi
  done
}
trap cleanup_mounts EXIT

echo "[4/8] Installing Linux kernel, Wayland Cage, Chromium, Plymouth, NetworkManager, and Node 24 inside OS..."
chroot "${CHROOT_DIR}" /bin/bash -euo pipefail <<'CHROOT_EOF'
export DEBIAN_FRONTEND=noninteractive
apt-get update -qq
apt-get install -y -qq --no-install-recommends \
  linux-image-amd64 \
  live-boot \
  systemd-sysv \
  dbus \
  polkitd \
  network-manager \
  ca-certificates \
  curl \
  gnupg \
  sudo \
  cage \
  xwayland \
  seatd \
  open-vm-tools \
  chromium \
  wlr-randr \
  brightnessctl \
  ddcutil \
  mesa-vulkan-drivers \
  libgl1-mesa-dri \
  libglx-mesa0 \
  plymouth \
  plymouth-themes \
  fonts-dejavu-core \
  fonts-noto-color-emoji \
  iproute2 \
  net-tools

# Install Node.js 24 LTS
curl -fsSL https://deb.nodesource.com/setup_24.x | bash -
apt-get install -y -qq nodejs

# Install production server dependencies natively for linux-x64
cd /opt/family-os
npm install --omit=dev --workspace=@family-os/shared --workspace=@family-os/server --no-audit --no-fund

# Create kiosk user 'familyos' (password: familyos for TTY2 maintenance)
id -u familyos >/dev/null 2>&1 || useradd -m -s /bin/bash familyos
echo "familyos:familyos" | chpasswd
echo "root:familyos" | chpasswd
usermod -aG sudo,video,render,input,netdev,audio familyos || true
echo "familyos ALL=(ALL) NOPASSWD:ALL" > /etc/sudoers.d/familyos

mkdir -p /var/lib/family-os
chown -R familyos:familyos /var/lib/family-os /opt/family-os

# Allow NetworkManager Wi-Fi control from FamilyOS Settings UI
mkdir -p /etc/polkit-1/rules.d
cat > /etc/polkit-1/rules.d/50-familyos-wifi.rules <<'POLKIT'
polkit.addRule(function(action, subject) {
  if (action.id.indexOf("org.freedesktop.NetworkManager.") === 0 && subject.user === "familyos") {
    return polkit.Result.YES;
  }
});
POLKIT

# Configure minimalist Plymouth boot splash theme
mkdir -p /usr/share/plymouth/themes/familyos
cat > /usr/share/plymouth/themes/familyos/familyos.plymouth <<'PLY'
[Plymouth Theme]
Name=FamilyOS
Description=FamilyOS Minimalist Appliance Boot Splash
ModuleName=script

[script]
ImageDir=/usr/share/plymouth/themes/familyos
ScriptFile=/usr/share/plymouth/themes/familyos/familyos.script
PLY

cat > /usr/share/plymouth/themes/familyos/familyos.script <<'PLYSCRIPT'
Window.SetBackgroundTopColor(0.04, 0.05, 0.07);
Window.SetBackgroundBottomColor(0.06, 0.08, 0.11);

title_img = Image.Text("FamilyOS", 0.96, 0.97, 0.99, 1, "DejaVu Sans Bold 34");
subtitle_img = Image.Text("Starting your home display...", 0.58, 0.64, 0.72, 1, "DejaVu Sans 13");

title_sprite = Sprite(title_img);
title_sprite.SetX(Window.GetWidth() / 2 - title_img.GetWidth() / 2);
title_sprite.SetY(Window.GetHeight() / 2 - title_img.GetHeight() / 2 - 12);

sub_sprite = Sprite(subtitle_img);
sub_sprite.SetX(Window.GetWidth() / 2 - subtitle_img.GetWidth() / 2);
sub_sprite.SetY(Window.GetHeight() / 2 + 26);
PLYSCRIPT

plymouth-set-default-theme -R familyos || true

# Systemd service for FamilyOS Engine on port 3000
cat > /etc/systemd/system/family-os.service <<'SVC'
[Unit]
Description=FamilyOS Home Command Center Engine
After=network-online.target NetworkManager.service
Wants=network-online.target

[Service]
Type=simple
User=familyos
WorkingDirectory=/opt/family-os/apps/server
Environment=NODE_ENV=production
Environment=PORT=3000
Environment=PUBLIC_UI_PORT=3000
Environment=FAMILY_OS_APPLIANCE=true
Environment=FAMILY_OS_DATA_DIR=/var/lib/family-os
ExecStart=/usr/bin/node dist/index.js
Restart=always
RestartSec=2

[Install]
WantedBy=multi-user.target
SVC

systemctl enable NetworkManager.service
systemctl enable seatd.service || true
systemctl enable family-os.service

# Auto-login familyos on TTY1 directly into Wayland Cage Kiosk
mkdir -p /etc/systemd/system/getty@tty1.service.d
cat > /etc/systemd/system/getty@tty1.service.d/autologin.conf <<'AUTO'
[Service]
ExecStart=
ExecStart=-/sbin/agetty --autologin familyos --noclear %I $TERM
AUTO

cat > /home/familyos/.familyos-kiosk.sh <<'KIOSK'
#!/usr/bin/env bash
export XDG_RUNTIME_DIR="/run/user/$(id -u)"
mkdir -p "$XDG_RUNTIME_DIR"
chmod 700 "$XDG_RUNTIME_DIR"
export WLR_LIBINPUT_NO_DEVICES=1
export WLR_NO_HARDWARE_CURSORS=1

for _ in $(seq 1 40); do
  if curl -sf http://127.0.0.1:3000/api/health >/dev/null 2>&1; then
    break
  fi
  sleep 0.5
done

exec cage -s -- chromium \
  --kiosk \
  --no-sandbox \
  --noerrdialogs \
  --disable-infobars \
  --no-first-run \
  --disable-session-crashed-bubble \
  --check-for-update-interval=31536000 \
  --ozone-platform-hint=auto \
  --enable-features=OverlayScrollbar \
  --disable-dev-shm-usage \
  --touch-events=enabled \
  --autoplay-policy=no-user-gesture-required \
  http://127.0.0.1:3000
KIOSK
chmod +x /home/familyos/.familyos-kiosk.sh

rm -f /etc/motd
touch /home/familyos/.hushlogin

cat > /home/familyos/.bash_profile <<'PROF'
if [[ -z "${DISPLAY:-}" && -z "${WAYLAND_DISPLAY:-}" && "$(tty)" == "/dev/tty1" ]]; then
  while true; do
    /home/familyos/.familyos-kiosk.sh || true
    sleep 1
  done
fi
PROF

chown -R familyos:familyos /home/familyos

# Clean apt caches to keep ISO compact
apt-get clean
rm -rf /var/lib/apt/lists/* /tmp/* /var/tmp/*
CHROOT_EOF

echo "[5/8] Unmounting chroot filesystems..."
cleanup_mounts
trap - EXIT

echo "[6/8] Copying kernel & initrd and compressing SquashFS root filesystem..."
cp "${CHROOT_DIR}"/boot/vmlinuz-* "${IMAGE_DIR}/live/vmlinuz"
cp "${CHROOT_DIR}"/boot/initrd.img-* "${IMAGE_DIR}/live/initrd"

mksquashfs "${CHROOT_DIR}" "${IMAGE_DIR}/live/filesystem.squashfs" \
  -comp zstd -Xcompression-level 6 -noappend -e boot

echo "[7/8] Configuring GRUB bootloader (BIOS + UEFI)..."
cat > "${IMAGE_DIR}/boot/grub/grub.cfg" <<'GRUB'
set default="0"
set timeout=2

menuentry "FamilyOS — Home Command Center" {
    linux /live/vmlinuz boot=live components quiet splash vt.global_cursor_default=0
    initrd /live/initrd
}

menuentry "FamilyOS (Safe Graphics / Debug Console)" {
    linux /live/vmlinuz boot=live components nomodeset
    initrd /live/initrd
}
GRUB

echo "[8/8] Packaging hybrid bootable ISO via grub-mkrescue..."
grub-mkrescue -o "${ISO_OUT}" "${IMAGE_DIR}" -- -volid "FAMILYOS"

ls -lh "${ISO_OUT}"
echo "============================================================"
echo "  SUCCESS! Bootable OS Image Ready:"
echo "  ${ISO_OUT}"
echo "============================================================"
