# FamilyOS — Self-Hosted Household Command Center & Kiosk OS

A zero-subscription (`$0/month`), local-first family calendar, chore & star reward tracker, weekly meal planner, smart grocery engine, ambient photo/video frame, and AI Sidekick built for both **desktop/phone Proof-of-Concept** and **24/7 wall-mounted touchscreen appliances** (GMKtec Mini PC + 24" Touchscreen or Raspberry Pi 5).

## Quick Start on Windows ($0 Proof of Concept)

```powershell
cd family-os
npm run dev
```

- **Wall / Desktop UI:** `http://localhost:3000`
- **Phone Companion App:** Open **Settings** on `http://localhost:3000` and scan the live QR code on your home Wi-Fi, then tap **Add to Home Screen**.
- **Single-Port Production / Fullscreen Kiosk Mode:**
  ```powershell
  npm run build
  npm start
  ```
  Or double-click `launch-kiosk-windows.cmd` to launch directly into borderless fullscreen kiosk mode.

## Moving to Your GMKtec Mini PC + 24" Touchscreen (Zero Rewrites)

1. Install **Debian 12/13 Minimal** or **Ubuntu Server 24.04** on the Mini PC.
2. Copy this `family-os` folder (including your `data/family-os.db` SQLite database if migrating your PoC data!).
3. Run:
   ```bash
   sudo bash os/linux-kiosk/install-appliance.sh
   sudo reboot
   ```
4. The Mini PC boots directly into the Wayland (`cage`) single-app touchscreen OS with hardware brightness, screen rotation, and Wi-Fi controls active inside Settings.
