@echo off
title FamilyOS Linux — Live VM Launcher
cd /d "%~dp0"
echo Launching FamilyOS-x86_64.iso inside hardware-accelerated QEMU KVM (WSLg)...
wsl -d Ubuntu -u root -- bash -c "sed 's/\x0d$//' ./os/build-iso/boot-vm.sh > /tmp/boot-vm.sh && bash /tmp/boot-vm.sh"
pause
