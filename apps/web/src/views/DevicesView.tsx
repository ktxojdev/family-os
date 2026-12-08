import React, { useCallback, useEffect, useState } from 'react';
import type {
  ConnectedDevice,
  DevicePairingSession,
  DeviceRole,
  WifiNetworkInfo,
} from '@family-os/shared';
import { useAppState } from '../context/AppStateContext';
import { apiFetch } from '../lib/api';
import { MIcon } from '../components/MaterialIcon';
import { SpotlightCard } from '../components/ReactBits';

const ROLE_META: Record<DeviceRole, { label: string; icon: string }> = {
  wall_display: { label: 'Wall Display', icon: 'tv' },
  tablet: { label: 'Room Tablet', icon: 'tablet_mac' },
  phone: { label: 'Phone Companion', icon: 'smartphone' },
  desktop: { label: 'Desktop Hub', icon: 'desktop_windows' },
};

export const DevicesView: React.FC = () => {
  const { systemInfo, showToast } = useAppState();
  const [devices, setDevices] = useState<ConnectedDevice[]>([]);
  const [pairing, setPairing] = useState<DevicePairingSession | null>(null);
  const [pairingBusy, setPairingBusy] = useState(false);

  // This device identity (persisted in localStorage)
  const [myDeviceId] = useState(() => {
    const existing = localStorage.getItem('familyos_device_id');
    if (existing) return existing;
    const id = `dev-${Math.random().toString(36).slice(2, 10)}`;
    localStorage.setItem('familyos_device_id', id);
    return id;
  });
  const [myName, setMyName] = useState(
    () => localStorage.getItem('familyos_device_name') || 'Kitchen Wall Display'
  );
  const [myRoom, setMyRoom] = useState(
    () => localStorage.getItem('familyos_device_room') || 'Kitchen'
  );
  const [myRole, setMyRole] = useState<DeviceRole>(
    () => (localStorage.getItem('familyos_device_role') as DeviceRole) || 'wall_display'
  );

  // Pair using code (when opening on a phone/tablet)
  const [joinCode, setJoinCode] = useState('');
  const [joinBusy, setJoinBusy] = useState(false);

  // Household intercom / announcement
  const [announceText, setAnnounceText] = useState('');
  const [announceBusy, setAnnounceBusy] = useState(false);

  // Wi-Fi quick status
  const [wifiList, setWifiList] = useState<WifiNetworkInfo[]>([]);
  const [wifiBusy, setWifiBusy] = useState(false);

  const loadDevices = useCallback(async () => {
    try {
      const list = await apiFetch<ConnectedDevice[]>('/api/devices');
      setDevices(list);
    } catch {
      // ignore
    }
  }, []);

  const loadWifi = useCallback(async () => {
    setWifiBusy(true);
    try {
      const list = await apiFetch<WifiNetworkInfo[]>('/api/system/wifi');
      setWifiList(list);
    } catch {
      setWifiList([]);
    } finally {
      setWifiBusy(false);
    }
  }, []);

  useEffect(() => {
    void loadDevices();
    void loadWifi();
    const timer = setInterval(() => void loadDevices(), 12000);
    return () => clearInterval(timer);
  }, [loadDevices, loadWifi]);

  const registerThisDevice = async (e?: React.FormEvent) => {
    e?.preventDefault();
    localStorage.setItem('familyos_device_name', myName.trim() || 'Family Display');
    localStorage.setItem('familyos_device_room', myRoom.trim() || 'Household');
    localStorage.setItem('familyos_device_role', myRole);
    await apiFetch('/api/devices/register', {
      method: 'POST',
      body: JSON.stringify({
        id: myDeviceId,
        name: myName.trim() || 'Family Display',
        room: myRoom.trim() || 'Household',
        deviceType: myRole,
      }),
    });
    showToast('Device updated', `${myName} (${myRoom})`);
    void loadDevices();
  };

  const generatePairing = async () => {
    setPairingBusy(true);
    try {
      const res = await apiFetch<DevicePairingSession>('/api/devices/pair-code', {
        method: 'POST',
      });
      setPairing(res);
    } finally {
      setPairingBusy(false);
    }
  };

  const handleJoinWithCode = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!/^\d{6}$/.test(joinCode.trim())) {
      showToast('Enter a 6-digit pairing code');
      return;
    }
    setJoinBusy(true);
    try {
      await apiFetch('/api/devices/pair-with-code', {
        method: 'POST',
        body: JSON.stringify({
          code: joinCode.trim(),
          deviceId: myDeviceId,
          name: myName.trim() || 'Family Phone',
          room: myRoom.trim() || 'Mobile',
          deviceType: myRole,
        }),
      });
      setJoinCode('');
      showToast('Paired with Household Hub');
      void loadDevices();
    } catch (err) {
      showToast('Pairing failed', err instanceof Error ? err.message : String(err));
    } finally {
      setJoinBusy(false);
    }
  };

  const sendAnnouncement = async (msg: string) => {
    const clean = msg.trim();
    if (!clean) return;
    setAnnounceBusy(true);
    try {
      await apiFetch('/api/devices/announce', {
        method: 'POST',
        body: JSON.stringify({ message: clean, sender: myName }),
      });
      setAnnounceText('');
      showToast('Announcement sent', 'Broadcasted to all connected screens');
    } finally {
      setAnnounceBusy(false);
    }
  };

  const sendDeviceCommand = async (
    targetId: string,
    command:
      | { kind: 'wake' }
      | { kind: 'screensaver'; active: boolean }
      | { kind: 'navigate'; tab: string }
      | { kind: 'chime'; message: string; sender?: string }
  ) => {
    await apiFetch(`/api/devices/${targetId}/command`, {
      method: 'POST',
      body: JSON.stringify({ command }),
    });
    showToast('Command dispatched', `Sent ${command.kind} to device`);
  };

  const activeWifi = wifiList.find((w) => w.active);

  return (
    <div className="space-y-6 pb-8">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl md:text-3xl font-bold tracking-tight">
            Interconnected Devices &amp; Mesh
          </h1>
          <p className="text-sm text-muted-foreground font-secondary mt-0.5">
            Pair phones, room tablets, and wall displays into one synchronized household operating system.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <div className="px-3.5 py-2 rounded-full m3-surface-low border border-border text-xs font-medium flex items-center gap-2">
            <MIcon name="wifi" size={16} className="text-primary" />
            <span>{activeWifi ? activeWifi.ssid : systemInfo?.hostname || 'Home LAN'}</span>
            <button
              onClick={() => void loadWifi()}
              className="text-primary hover:underline ml-1"
              title="Refresh Wi-Fi"
            >
              {wifiBusy ? '...' : 'Scan'}
            </button>
          </div>

          <button
            onClick={() => void sendDeviceCommand('*', { kind: 'wake' })}
            className="h-10 px-4 rounded-full m3-pill-active text-xs font-semibold flex items-center gap-1.5"
          >
            <MIcon name="wb_sunny" size={16} /> Wake All Screens
          </button>
        </div>
      </div>

      {/* Top Grid: Phone Pairing + Household Broadcast */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        {/* Pair Phone / Tablet */}
        <SpotlightCard className="lg:col-span-6 p-6 rounded-[28px] bg-card border border-border space-y-4">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2.5">
              <div className="w-10 h-10 rounded-2xl m3-pill-active flex items-center justify-center">
                <MIcon name="qr_code_2" size={22} />
              </div>
              <div>
                <h2 className="text-base font-bold">Pair a Phone or Tablet</h2>
                <p className="text-xs text-muted-foreground font-secondary">
                  Scan QR or enter a live 6-digit household pairing code
                </p>
              </div>
            </div>
            <button
              onClick={() => void generatePairing()}
              disabled={pairingBusy}
              className="h-10 px-4 rounded-full bg-primary text-primary-foreground text-xs font-semibold flex items-center gap-1.5 shrink-0 whitespace-nowrap"
            >
              <MIcon name="add_link" size={16} />
              {pairingBusy ? 'Generating...' : pairing ? 'New Code' : 'Generate Code'}
            </button>
          </div>

          {pairing ? (
            <div className="flex flex-col sm:flex-row items-center gap-5 p-4 rounded-2xl m3-surface-low border border-border">
              <img
                src={pairing.qrDataUrl}
                alt="Pairing QR"
                className="w-36 h-36 rounded-2xl border border-border bg-white p-1.5 shrink-0"
              />
              <div className="space-y-2 text-center sm:text-left">
                <div className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                  6-Digit Pairing Code
                </div>
                <div className="text-3xl font-bold tracking-[0.22em] text-primary font-mono">
                  {pairing.code}
                </div>
                <div className="text-xs text-muted-foreground font-secondary">
                  Open <code className="text-foreground">{pairing.pairUrl}</code> on your phone camera
                </div>
              </div>
            </div>
          ) : (
            <div className="p-4 rounded-2xl m3-surface-low border border-border flex items-center justify-between gap-3">
              <div className="text-xs text-muted-foreground font-secondary">
                LAN Companion URL:{' '}
                <code className="text-primary font-mono">{systemInfo?.lanUrls[0]}</code>
              </div>
              <button
                onClick={() => void generatePairing()}
                className="text-xs font-semibold text-primary hover:underline shrink-0"
              >
                Create 6-digit code
              </button>
            </div>
          )}

          {/* Join using code */}
          <form onSubmit={handleJoinWithCode} className="flex gap-2 pt-1">
            <input
              value={joinCode}
              onChange={(e) => setJoinCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
              placeholder="Enter 6-digit code..."
              className="flex-1 min-w-0 h-11 px-4 rounded-2xl m3-surface-low border border-border text-sm font-mono tracking-wider focus:outline-none focus:ring-2 focus:ring-primary"
            />
            <button
              type="submit"
              disabled={joinBusy}
              className="h-11 px-5 rounded-2xl m3-surface-high hover:bg-accent text-xs font-semibold shrink-0 whitespace-nowrap"
            >
              {joinBusy ? 'Pairing...' : 'Pair Device'}
            </button>
          </form>
        </SpotlightCard>

        {/* Household Intercom / Broadcast */}
        <SpotlightCard className="lg:col-span-6 p-6 rounded-[28px] bg-card border border-border space-y-4">
          <div className="flex items-center gap-2.5">
            <div className="w-10 h-10 rounded-2xl m3-pill-active flex items-center justify-center">
              <MIcon name="campaign" size={22} />
            </div>
            <div>
              <h2 className="text-base font-bold">Household Broadcast &amp; Intercom</h2>
              <p className="text-xs text-muted-foreground font-secondary">
                Send an instant banner &amp; chime across every connected room display and phone
              </p>
            </div>
          </div>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              void sendAnnouncement(announceText);
            }}
            className="flex gap-2"
          >
            <input
              value={announceText}
              onChange={(e) => setAnnounceText(e.target.value)}
              placeholder="e.g. Dinner is ready in 5 minutes!"
              className="flex-1 h-12 px-4 rounded-2xl m3-surface-low border border-border text-sm focus:outline-none focus:ring-2 focus:ring-primary"
            />
            <button
              type="submit"
              disabled={announceBusy || !announceText.trim()}
              className="h-12 px-5 rounded-2xl bg-primary text-primary-foreground text-xs font-semibold flex items-center gap-1.5 disabled:opacity-40"
            >
              <MIcon name="send" size={16} /> Broadcast
            </button>
          </form>

          <div className="flex flex-wrap gap-2">
            {[
              'Dinner is ready!',
              'Time to leave in 10 minutes',
              'Quiet time / Bedtime routine',
              'Family meeting in the living room',
            ].map((preset) => (
              <button
                key={preset}
                type="button"
                onClick={() => void sendAnnouncement(preset)}
                className="px-3 py-1.5 rounded-full m3-surface-low hover:bg-accent border border-border text-xs font-medium transition"
              >
                {preset}
              </button>
            ))}
          </div>
        </SpotlightCard>
      </div>

      {/* This Device Identity */}
      <form
        onSubmit={registerThisDevice}
        className="p-5 rounded-[28px] bg-card border border-border flex flex-wrap items-end gap-3"
      >
        <div className="flex-1 min-w-[180px]">
          <label className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
            This Device Name
          </label>
          <input
            value={myName}
            onChange={(e) => setMyName(e.target.value)}
            className="mt-1 w-full h-11 px-3.5 rounded-2xl m3-surface-low border border-border text-sm"
          />
        </div>
        <div className="w-44">
          <label className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
            Room
          </label>
          <input
            value={myRoom}
            onChange={(e) => setMyRoom(e.target.value)}
            className="mt-1 w-full h-11 px-3.5 rounded-2xl m3-surface-low border border-border text-sm"
          />
        </div>
        <div className="w-44">
          <label className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
            Role
          </label>
          <select
            value={myRole}
            onChange={(e) => setMyRole(e.target.value as DeviceRole)}
            className="mt-1 w-full h-11 px-3.5 rounded-2xl m3-surface-low border border-border text-sm"
          >
            <option value="wall_display">Wall Display</option>
            <option value="tablet">Room Tablet</option>
            <option value="phone">Phone Companion</option>
            <option value="desktop">Desktop Hub</option>
          </select>
        </div>
        <button
          type="submit"
          className="h-11 px-5 rounded-2xl bg-primary text-primary-foreground text-xs font-semibold flex items-center gap-1.5"
        >
          <MIcon name="save" size={16} /> Save &amp; Sync Identity
        </button>
      </form>

      {/* Connected Devices Mesh */}
      <div className="space-y-3">
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-bold uppercase tracking-wider text-muted-foreground">
            Connected Household Mesh ({devices.length})
          </h2>
          <button
            onClick={() => void sendDeviceCommand('*', { kind: 'screensaver', active: true })}
            className="text-xs font-semibold text-muted-foreground hover:text-foreground flex items-center gap-1"
          >
            <MIcon name="bedtime" size={15} /> Sleep All Screens
          </button>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
          {devices.map((d) => {
            const meta = ROLE_META[d.deviceType] || ROLE_META.wall_display;
            const isSelf = d.id === myDeviceId;
            return (
              <div
                key={d.id}
                className="p-5 rounded-[24px] bg-card border border-border flex flex-col justify-between gap-4"
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-center gap-3">
                    <div className="w-11 h-11 rounded-2xl m3-surface-high flex items-center justify-center text-primary">
                      <MIcon name={meta.icon} size={22} />
                    </div>
                    <div>
                      <div className="text-sm font-bold flex items-center gap-2">
                        <span>{d.name}</span>
                        {isSelf && (
                          <span className="text-[10px] px-2 py-0.5 rounded-full bg-primary/15 text-primary font-semibold">
                            This Screen
                          </span>
                        )}
                      </div>
                      <div className="text-xs text-muted-foreground font-secondary">
                        {d.room} · {meta.label}
                      </div>
                    </div>
                  </div>

                  <span
                    className={`px-2.5 py-1 rounded-full text-[11px] font-semibold flex items-center gap-1.5 ${
                      d.online
                        ? 'bg-emerald-500/15 text-emerald-400'
                        : 'bg-muted text-muted-foreground'
                    }`}
                  >
                    <span
                      className={`w-1.5 h-1.5 rounded-full ${
                        d.online ? 'bg-emerald-400 animate-pulse' : 'bg-muted-foreground'
                      }`}
                    />
                    {d.online ? 'Online' : 'Idle'}
                  </span>
                </div>

                <div className="flex flex-wrap gap-2">
                  <button
                    onClick={() => void sendDeviceCommand(d.id, { kind: 'wake' })}
                    className="h-8 px-3 rounded-full m3-surface-low hover:bg-accent text-xs font-medium flex items-center gap-1"
                  >
                    <MIcon name="wb_sunny" size={14} /> Wake
                  </button>
                  <button
                    onClick={() =>
                      void sendDeviceCommand(d.id, { kind: 'screensaver', active: true })
                    }
                    className="h-8 px-3 rounded-full m3-surface-low hover:bg-accent text-xs font-medium flex items-center gap-1"
                  >
                    <MIcon name="bedtime" size={14} /> Sleep
                  </button>
                  <button
                    onClick={() =>
                      void sendDeviceCommand(d.id, { kind: 'navigate', tab: 'calendar' })
                    }
                    className="h-8 px-3 rounded-full m3-surface-low hover:bg-accent text-xs font-medium flex items-center gap-1"
                  >
                    <MIcon name="calendar_month" size={14} /> Calendar
                  </button>
                  {!isSelf && (
                    <button
                      onClick={async () => {
                        await apiFetch(`/api/devices/${d.id}`, { method: 'DELETE' });
                        void loadDevices();
                      }}
                      className="h-8 w-8 rounded-full hover:bg-destructive/15 text-muted-foreground hover:text-destructive flex items-center justify-center ml-auto"
                      title="Remove device"
                    >
                      <MIcon name="delete" size={15} />
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
};
