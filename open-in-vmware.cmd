@echo off
title FamilyOS — Open in VMware Workstation Pro
cd /d "%~dp0"
set "VMWARE_EXE=C:\Program Files\VMware\VMware Workstation\vmware.exe"
if not exist "%VMWARE_EXE%" set "VMWARE_EXE=C:\Program Files (x86)\VMware\VMware Workstation\vmware.exe"
if not exist "%VMWARE_EXE%" (
  echo VMware Workstation Pro was not found.
  echo Please complete the VMware installation first, then run this script again.
  pause
  exit /b 1
)
start "" "%VMWARE_EXE%" "%~dp0vmware-vm\FamilyOS.vmx"
