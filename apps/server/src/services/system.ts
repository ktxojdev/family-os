import { execFile } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import QRCode from 'qrcode';
import type { SystemInfo } from '@family-os/shared';
import { getDataDir } from '../db/crypto.js';
import { getDb, getDbPath, getRawSetting, setRawSetting } from '../db/database.js';
import { broadcastInvalidate } from '../ws.js';

const execFileAsync = promisify(execFile);

export function isLinuxApplianceMode(): boolean {
  return process.platform === 'linux' && process.env.FAMILY_OS_APPLIANCE !== 'false';
}

export function getLanUrls(port = 3000): string[] {
  const nets = os.networkInterfaces();
  const urls: string[] = [];
  for (const entries of Object.values(nets)) {
    for (const net of entries ?? []) {
      if (net.family === 'IPv4' && !net.internal) {
        urls.push(`http://${net.address}:${port}`);
      }
    }
  }
  if (urls.length === 0) {
    urls.push(`http://localhost:${port}`);
  }
  return urls;
}

export async function getSystemInfo(uiPort = 3000): Promise<SystemInfo> {
  const publicUrl = (getRawSetting('public_url') || process.env.PUBLIC_URL || '').trim().replace(/\/$/, '');
  const lanUrls = publicUrl ? [publicUrl, ...getLanUrls(uiPort)] : getLanUrls(uiPort);
  const primaryUrl = lanUrls[0];
  const pairingQrDataUrl = await QRCode.toDataURL(primaryUrl, {
    margin: 1,
    width: 240,
    color: { dark: '#0b1220', light: '#ffffff' },
  });

  const dbPath = getDbPath();
  const dbSizeBytes = fs.existsSync(dbPath) ? fs.statSync(dbPath).size : 0;
  const mediaCount = (
    getDb().prepare('SELECT COUNT(*) as c FROM media_items').get() as { c: number }
  ).c;

  const brightnessPercent = Number(getRawSetting('display_brightness') ?? '100');
  const screenRotation = (getRawSetting('screen_rotation') ?? 'normal') as SystemInfo['screenRotation'];

  return {
    platform: `${os.platform()}-${os.arch()}`,
    isLinuxAppliance: isLinuxApplianceMode(),
    hostname: os.hostname(),
    lanUrls,
    pairingQrDataUrl,
    uptimeSeconds: Math.round(os.uptime()),
    dbSizeBytes,
    mediaCount,
    brightnessPercent: Number.isFinite(brightnessPercent) ? brightnessPercent : 100,
    screenRotation,
  };
}

export async function setDisplayBrightness(percent: number): Promise<number> {
  const clamped = Math.max(5, Math.min(100, Math.round(percent)));
  setRawSetting('display_brightness', String(clamped));

  if (process.platform === 'linux') {
    try {
      await execFileAsync('brightnessctl', ['set', `${clamped}%`]);
    } catch {
      try {
        await execFileAsync('ddcutil', ['setvcp', '10', String(clamped)]);
      } catch {
        // Software dimming fallback remains active via settings
      }
    }
  }

  broadcastInvalidate(['system', 'settings']);
  return clamped;
}

export async function setScreenRotation(
  rotation: 'normal' | 'left' | 'right' | 'inverted'
): Promise<void> {
  setRawSetting('screen_rotation', rotation);
  if (process.platform === 'linux') {
    const transformMap: Record<typeof rotation, string> = {
      normal: 'normal',
      right: '90',
      inverted: '180',
      left: '270',
    };
    try {
      const { stdout } = await execFileAsync('wlr-randr', []);
      const firstOutput = stdout.split('\n')[0]?.split(/\s+/)[0];
      if (firstOutput) {
        await execFileAsync('wlr-randr', [
          '--output',
          firstOutput,
          '--transform',
          transformMap[rotation],
        ]);
      }
    } catch {
      // Non-Wayland or desktop session
    }
  }
  broadcastInvalidate(['system']);
}

export async function scanWifiNetworks(): Promise<
  { ssid: string; signal: number; security: string; active: boolean }[]
> {
  if (process.platform === 'win32') {
    try {
      let activeSsid = '';
      try {
        const { stdout: ifaceOut } = await execFileAsync('netsh', ['wlan', 'show', 'interfaces']);
        const match = ifaceOut.match(/^\s*SSID\s*:\s*(.+)$/m);
        if (match) activeSsid = match[1].trim();
      } catch {
        // Ignore if no wireless interface
      }
      const { stdout } = await execFileAsync('netsh', ['wlan', 'show', 'networks', 'mode=bssid']);
      const blocks = stdout.split(/\r?\n(?=SSID\s+\d+\s*:)/);
      const seen = new Set<string>();
      const results: { ssid: string; signal: number; security: string; active: boolean }[] = [];
      for (const block of blocks) {
        const ssidMatch = block.match(/^SSID\s+\d+\s*:\s*(.*)$/m);
        const ssid = ssidMatch?.[1]?.trim();
        if (!ssid || seen.has(ssid)) continue;
        seen.add(ssid);
        const authMatch = block.match(/^\s*Authentication\s*:\s*(.+)$/m);
        const sigMatch = block.match(/^\s*Signal\s*:\s*(\d+)%/m);
        results.push({
          ssid,
          signal: sigMatch ? Number(sigMatch[1]) : 0,
          security: authMatch?.[1]?.trim() || 'Open',
          active: activeSsid !== '' && ssid === activeSsid,
        });
      }
      return results.sort((a, b) => Number(b.active) - Number(a.active) || b.signal - a.signal);
    } catch {
      return [];
    }
  }
  if (process.platform !== 'linux') {
    return [];
  }
  try {
    const { stdout } = await execFileAsync('nmcli', [
      '-t',
      '-f',
      'ACTIVE,SSID,SIGNAL,SECURITY',
      'dev',
      'wifi',
      'list',
    ]);
    const seen = new Set<string>();
    const results: { ssid: string; signal: number; security: string; active: boolean }[] = [];
    for (const line of stdout.split('\n')) {
      if (!line.trim()) continue;
      const [activeStr, ssid, signalStr, security] = line.split(':');
      if (!ssid || seen.has(ssid)) continue;
      seen.add(ssid);
      results.push({
        ssid,
        signal: Number(signalStr) || 0,
        security: security || 'Open',
        active: activeStr === 'yes',
      });
    }
    return results.sort((a, b) => Number(b.active) - Number(a.active) || b.signal - a.signal);
  } catch {
    return [];
  }
}

export async function connectWifiNetwork(ssid: string, password?: string): Promise<void> {
  if (process.platform === 'win32') {
    if (!password) {
      await execFileAsync('netsh', ['wlan', 'connect', `name=${ssid}`, `ssid=${ssid}`]);
      return;
    }
    const os = await import('node:os');
    const fs = await import('node:fs');
    const path = await import('node:path');
    const escapedSsid = ssid.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
    const escapedPass = password.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
    const xml = `<?xml version="1.0"?>
<WLANProfile xmlns="http://www.microsoft.com/networking/WLAN/profile/v1">
  <name>${escapedSsid}</name>
  <SSIDConfig><SSID><name>${escapedSsid}</name></SSID></SSIDConfig>
  <connectionType>ESS</connectionType>
  <connectionMode>auto</connectionMode>
  <MSM><security>
    <authEncryption><authentication>WPA2PSK</authentication><encryption>AES</encryption><useOneX>false</useOneX></authEncryption>
    <sharedKey><keyType>passPhrase</keyType><protected>false</protected><keyMaterial>${escapedPass}</keyMaterial></sharedKey>
  </security></MSM>
</WLANProfile>`;
    const tmpFile = path.join(os.tmpdir(), `familyos-wifi-${Date.now()}.xml`);
    fs.writeFileSync(tmpFile, xml, 'utf8');
    try {
      await execFileAsync('netsh', ['wlan', 'add', 'profile', `filename=${tmpFile}`, 'user=current']);
      await execFileAsync('netsh', ['wlan', 'connect', `name=${ssid}`, `ssid=${ssid}`]);
    } finally {
      try {
        fs.unlinkSync(tmpFile);
      } catch {
        // ignore cleanup error
      }
    }
    return;
  }
  if (process.platform !== 'linux') {
    throw new Error('Wi-Fi switching is only supported on Linux Appliance OS or Windows');
  }
  const args = ['dev', 'wifi', 'connect', ssid];
  if (password) {
    args.push('password', password);
  }
  await execFileAsync('nmcli', args);
}

export function createDatabaseBackupFile(): string {
  const backupDir = path.join(getDataDir(), 'backups');
  fs.mkdirSync(backupDir, { recursive: true });
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const backupPath = path.join(backupDir, `family-os-backup-${stamp}.db`);
  const escaped = backupPath.replace(/'/g, "''");
  getDb().exec(`VACUUM INTO '${escaped}'`);
  return backupPath;
}
