#!/usr/bin/env bash
set -euo pipefail

REPO_DIR="${1:-$PWD}"
ISO_PATH="${REPO_DIR}/dist-os/FamilyOS-x86_64.iso"

if [[ ! -f "${ISO_PATH}" ]]; then
  echo "ISO not found at ${ISO_PATH}. Build it first with build-familyos-iso.sh."
  exit 1
fi

KVM_FLAGS=()
if [[ -w /dev/kvm ]]; then
  KVM_FLAGS=(-enable-kvm -cpu host)
else
  KVM_FLAGS=(-cpu max)
fi

echo "Booting FamilyOS Linux VM from ${ISO_PATH}..."
echo "Tip: VM FamilyOS UI is ALSO reachable on Windows at http://localhost:3080"

exec qemu-system-x86_64 \
  "${KVM_FLAGS[@]}" \
  -name "FamilyOS Linux Appliance VM" \
  -m 4096 \
  -smp 4 \
  -cdrom "${ISO_PATH}" \
  -boot d \
  -vga virtio \
  -display gtk,show-menubar=off \
  -device virtio-mouse-pci \
  -device virtio-keyboard-pci \
  -netdev user,id=net0,hostfwd=tcp::3080-:3000 \
  -device virtio-net-pci,netdev=net0
