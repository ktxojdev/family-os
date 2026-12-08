import React, { useEffect, useState } from 'react';
import type {
  DevicePairingSession,
  HouseholdSettings,
  ProfileRole,
  WifiNetworkInfo,
} from '@family-os/shared';
import { useAppState } from '../context/AppStateContext';
import { apiFetch } from '../lib/api';
import { IconPickerGrid, MIcon, SmartGlyph } from './MaterialIcon';
import { AuroraBackground, BlurText, SpotlightCard } from './ReactBits';

const SEED_OPTIONS: {
  id: HouseholdSettings['colorSeed'];
  label: string;
  swatch: string;
}[] = [
  { id: 'blue', label: 'Blue', swatch: '#38bdf8' },
  { id: 'sage', label: 'Teal', swatch: '#34d399' },
  { id: 'violet', label: 'Violet', swatch: '#a78bfa' },
  { id: 'terracotta', label: 'Coral', swatch: '#fb923c' },
];

const MEMBER_COLORS = ['#fb7185', '#38bdf8', '#a78bfa', '#34d399', '#fbbf24', '#fb923c', '#2dd4bf', '#f472b6'];

export const SetupWizard: React.FC<{ onComplete: () => void }> = ({ onComplete }) => {
  const { profiles, settings, systemInfo, showToast } = useAppState();
  const [step, setStep] = useState(0);

  // Step 1: Household & Appearance
  const [householdName, setHouseholdName] = useState(settings?.householdName || 'Our Home');
  const [themeMode, setThemeMode] = useState<HouseholdSettings['themeMode']>(
    settings?.themeMode || 'dark'
  );
  const [colorSeed, setColorSeed] = useState<HouseholdSettings['colorSeed']>(
    settings?.colorSeed || 'blue'
  );

  // Step 2: Family Member Builder
  const [memberName, setMemberName] = useState('');
  const [memberRole, setMemberRole] = useState<ProfileRole>('parent');
  const [memberIcon, setMemberIcon] = useState('ms:face');
  const [memberColor, setMemberColor] = useState(MEMBER_COLORS[0]);

  // Step 3: Home Location & Weather
  const [cityQuery, setCityQuery] = useState('');
  const [cityUnit, setCityUnit] = useState<'fahrenheit' | 'celsius'>(
    settings?.weatherUnit || 'fahrenheit'
  );
  const [cityResults, setCityResults] = useState<
    { name: string; admin1?: string; country?: string; latitude: number; longitude: number }[]
  >([]);
  const [selectedCityLabel, setSelectedCityLabel] = useState(settings?.weatherCity || 'Houston, TX');

  // Step 4: Quick Calendar Link
  const [icsName, setIcsName] = useState('');
  const [icsUrl, setIcsUrl] = useState('');
  const [icsBusy, setIcsBusy] = useState(false);

  // Step 1: Wi-Fi & Network
  const [wifiList, setWifiList] = useState<WifiNetworkInfo[]>([]);
  const [wifiBusy, setWifiBusy] = useState(false);
  const [selectedSsid, setSelectedSsid] = useState('');
  const [wifiPass, setWifiPass] = useState('');
  const [wifiConnecting, setWifiConnecting] = useState(false);

  // Step 5: Live Pairing Session
  const [pairingSession, setPairingSession] = useState<DevicePairingSession | null>(null);

  const scanWifi = async () => {
    setWifiBusy(true);
    try {
      const list = await apiFetch<WifiNetworkInfo[]>('/api/system/wifi');
      setWifiList(list);
    } catch {
      setWifiList([]);
    } finally {
      setWifiBusy(false);
    }
  };

  const connectWifi = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedSsid) return;
    setWifiConnecting(true);
    try {
      await apiFetch('/api/system/wifi/connect', {
        method: 'POST',
        body: JSON.stringify({ ssid: selectedSsid, password: wifiPass || undefined }),
      });
      showToast('Connected to Wi-Fi', selectedSsid);
      setWifiPass('');
      void scanWifi();
    } catch (err) {
      showToast('Wi-Fi connection failed', err instanceof Error ? err.message : String(err));
    } finally {
      setWifiConnecting(false);
    }
  };

  useEffect(() => {
    if (step === 1 && wifiList.length === 0) {
      void scanWifi();
    }
    if (step === 5 && !pairingSession) {
      void apiFetch<DevicePairingSession>('/api/devices/pair-code', { method: 'POST' })
        .then(setPairingSession)
        .catch(() => undefined);
    }
  }, [step, wifiList.length, pairingSession]);

  const applyLiveAppearance = async (
    nextTheme: HouseholdSettings['themeMode'],
    nextSeed: HouseholdSettings['colorSeed']
  ) => {
    setThemeMode(nextTheme);
    setColorSeed(nextSeed);
    document.documentElement.setAttribute('data-seed', nextSeed);
    if (nextTheme !== 'auto') {
      document.documentElement.classList.toggle('dark', nextTheme === 'dark');
    }
    await apiFetch('/api/settings', {
      method: 'PUT',
      body: JSON.stringify({ themeMode: nextTheme, colorSeed: nextSeed }),
    });
  };

  const handleAddMember = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!memberName.trim()) return;
    await apiFetch('/api/profiles', {
      method: 'POST',
      body: JSON.stringify({
        name: memberName.trim(),
        role: memberRole,
        avatar: memberIcon,
        color: memberColor,
      }),
    });
    setMemberName('');
    setMemberColor(MEMBER_COLORS[(profiles.length + 1) % MEMBER_COLORS.length]);
    showToast('Member added', memberName.trim());
  };

  const handleSearchCity = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!cityQuery.trim()) return;
    const res = await apiFetch<typeof cityResults>(
      `/api/weather/search?q=${encodeURIComponent(cityQuery)}`
    );
    setCityResults(res);
  };

  const handlePickCity = async (c: (typeof cityResults)[number]) => {
    const label = [c.name, c.admin1, c.country].filter(Boolean).join(', ');
    setSelectedCityLabel(label);
    setCityResults([]);
    setCityQuery('');
    await apiFetch('/api/settings', {
      method: 'PUT',
      body: JSON.stringify({
        weatherLat: c.latitude,
        weatherLon: c.longitude,
        weatherCity: label,
        weatherUnit: cityUnit,
      }),
    });
    showToast('Location updated', label);
  };

  const handleConnectIcs = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!icsUrl.trim()) return;
    setIcsBusy(true);
    try {
      const res = await apiFetch<{ syncedEvents: number }>('/api/calendars/accounts/ics', {
        method: 'POST',
        body: JSON.stringify({ displayName: icsName || 'Shared Calendar', url: icsUrl.trim() }),
      });
      setIcsName('');
      setIcsUrl('');
      showToast('Calendar connected', `${res.syncedEvents} events synced`);
    } catch (err) {
      showToast('Could not connect calendar', err instanceof Error ? err.message : String(err));
    } finally {
      setIcsBusy(false);
    }
  };

  const finishSetup = async () => {
    await apiFetch('/api/settings', {
      method: 'PUT',
      body: JSON.stringify({
        householdName: householdName.trim() || 'Our Home',
        themeMode,
        colorSeed,
        weatherUnit: cityUnit,
        setupCompleted: true,
      }),
    });
    onComplete();
  };

  const STEPS = [
    { label: 'Welcome', icon: 'home' },
    { label: 'Wi-Fi', icon: 'wifi' },
    { label: 'Family', icon: 'groups' },
    { label: 'Weather', icon: 'partly_cloudy_day' },
    { label: 'Calendars', icon: 'calendar_month' },
    { label: 'Devices', icon: 'devices' },
  ];

  return (
    <div className="fixed inset-0 z-50 bg-background text-foreground flex flex-col items-center justify-center p-4 md:p-8 overflow-hidden">
      <AuroraBackground />

      <div className="relative z-10 w-full max-w-4xl max-h-[92vh] bg-card/92 backdrop-blur-2xl border border-border rounded-[32px] shadow-2xl flex flex-col overflow-hidden">
        {/* Clean M3 Header Bar */}
        <div className="px-6 py-4 border-b border-border/70 flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-3 shrink-0">
            <div className="w-10 h-10 rounded-2xl m3-pill-active flex items-center justify-center shrink-0">
              <MIcon name="home" filled size={22} />
            </div>
            <div>
              <div className="text-sm font-bold tracking-tight leading-tight">FamilyOS</div>
              <div className="text-xs text-muted-foreground font-secondary">
                Step {step + 1} of {STEPS.length} · {STEPS[step].label}
              </div>
            </div>
          </div>

          {/* Responsive Compact Stepper */}
          <div className="hidden md:flex items-center gap-1 overflow-x-auto no-scrollbar">
            {STEPS.map((s, idx) => (
              <button
                key={s.label}
                onClick={() => setStep(idx)}
                className={`h-9 px-3 rounded-full text-xs font-semibold flex items-center gap-1.5 shrink-0 transition ${
                  idx === step
                    ? 'm3-pill-active'
                    : idx < step
                    ? 'bg-emerald-500/15 text-emerald-500 dark:text-emerald-400'
                    : 'text-muted-foreground hover:bg-muted'
                }`}
              >
                <MIcon name={idx < step ? 'check_circle' : s.icon} filled={idx <= step} size={17} />
                <span>{s.label}</span>
              </button>
            ))}
          </div>

          <button
            onClick={finishSetup}
            className="text-xs font-semibold text-muted-foreground hover:text-foreground px-3 py-1.5 rounded-full hover:bg-muted shrink-0"
          >
            Skip
          </button>
        </div>

        {/* Step Content Area */}
        <div className="flex-1 overflow-y-auto p-6 md:p-8">
          {/* STEP 0: WELCOME & APPEARANCE */}
          {step === 0 && (
            <div className="space-y-6 max-w-2xl mx-auto">
              <div className="space-y-2">
                <BlurText
                  text="Welcome to FamilyOS."
                  className="text-3xl md:text-4xl font-bold tracking-tight"
                />
                <p className="text-sm text-muted-foreground font-secondary leading-relaxed">
                  Bring your family&apos;s schedules, routines, meal plans, and favorite memories together in one calm, connected home display.
                </p>
              </div>

              <div className="space-y-2">
                <label className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                  Household Name
                </label>
                <input
                  type="text"
                  value={householdName}
                  onChange={(e) => setHouseholdName(e.target.value)}
                  placeholder="e.g. The Murad Home"
                  className="w-full h-14 px-5 rounded-2xl m3-surface-container border border-border text-base font-medium focus:outline-none focus:ring-2 focus:ring-primary"
                />
              </div>

              <div className="space-y-2.5">
                <label className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                  Display Appearance
                </label>
                <div className="grid grid-cols-3 gap-3">
                  {(
                    [
                      { id: 'dark', label: 'Dark', icon: 'dark_mode' },
                      { id: 'light', label: 'Light', icon: 'light_mode' },
                      { id: 'auto', label: 'Auto Day & Night', icon: 'contrast' },
                    ] as const
                  ).map((opt) => (
                    <SpotlightCard
                      key={opt.id}
                      onClick={() => void applyLiveAppearance(opt.id, colorSeed)}
                      className={`p-4 rounded-[24px] border cursor-pointer transition text-center ${
                        themeMode === opt.id
                          ? 'm3-pill-active border-primary'
                          : 'm3-surface-low border-border hover:border-foreground/30'
                      }`}
                    >
                      <div className="flex justify-center">
                        <MIcon name={opt.icon} filled={themeMode === opt.id} size={28} />
                      </div>
                      <div className="text-xs font-semibold mt-2">{opt.label}</div>
                    </SpotlightCard>
                  ))}
                </div>
              </div>

              <div className="space-y-2.5">
                <label className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                  Accent Palette
                </label>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                  {SEED_OPTIONS.map((seed) => (
                    <button
                      key={seed.id}
                      type="button"
                      onClick={() => void applyLiveAppearance(themeMode, seed.id)}
                      className={`h-14 px-4 rounded-2xl border flex items-center gap-3 transition ${
                        colorSeed === seed.id
                          ? 'm3-pill-active border-primary'
                          : 'm3-surface-low border-border hover:bg-muted'
                      }`}
                    >
                      <span
                        className="w-5 h-5 rounded-full shrink-0 shadow-sm"
                        style={{ backgroundColor: seed.swatch }}
                      />
                      <span className="text-xs font-semibold">{seed.label}</span>
                    </button>
                  ))}
                </div>
              </div>
            </div>
          )}

          {/* STEP 1: WI-FI & NETWORK */}
          {step === 1 && (
            <div className="space-y-6 max-w-2xl mx-auto">
              <div className="flex items-start justify-between gap-4">
                <div>
                  <BlurText text="Connect to your home Wi-Fi." className="text-2xl md:text-3xl font-bold" />
                  <p className="text-sm text-muted-foreground font-secondary mt-1">
                    Choose a wireless network so calendars, weather, Jules AI, and phone companions stay synced across your household.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => void scanWifi()}
                  disabled={wifiBusy}
                  className="h-10 px-4 rounded-full m3-surface-low hover:bg-muted border border-border text-xs font-semibold flex items-center gap-1.5 shrink-0"
                >
                  <MIcon name="refresh" size={16} className={wifiBusy ? 'animate-spin' : ''} />
                  {wifiBusy ? 'Scanning...' : 'Scan Wi-Fi'}
                </button>
              </div>

              <div className="space-y-2 max-h-60 overflow-y-auto pr-1">
                {wifiList.length === 0 ? (
                  <div className="p-5 rounded-2xl m3-surface-low border border-border flex items-center justify-between gap-3">
                    <div className="flex items-center gap-3">
                      <MIcon name="lan" size={22} className="text-primary" />
                      <div>
                        <div className="text-sm font-semibold">
                          Connected via {systemInfo?.hostname || 'Home Network'}
                        </div>
                        <div className="text-xs text-muted-foreground font-secondary">
                          {systemInfo?.lanUrls[0] || 'Ethernet / Host bridge active'}
                        </div>
                      </div>
                    </div>
                    <span className="px-3 py-1 rounded-full bg-emerald-500/15 text-emerald-400 text-xs font-semibold">
                      Online
                    </span>
                  </div>
                ) : (
                  wifiList.map((net) => (
                    <button
                      key={net.ssid}
                      type="button"
                      onClick={() => setSelectedSsid(net.ssid)}
                      className={`w-full p-3.5 rounded-2xl border flex items-center justify-between transition ${
                        selectedSsid === net.ssid || net.active
                          ? 'm3-pill-active border-primary'
                          : 'm3-surface-low border-border hover:bg-muted'
                      }`}
                    >
                      <div className="flex items-center gap-3">
                        <MIcon
                          name={net.signal > 65 ? 'wifi' : net.signal > 35 ? 'wifi_2_bar' : 'wifi_1_bar'}
                          size={20}
                        />
                        <div className="text-left">
                          <div className="text-sm font-semibold">{net.ssid}</div>
                          <div className="text-[11px] text-muted-foreground font-secondary">
                            {net.security} · {net.signal}% signal
                          </div>
                        </div>
                      </div>
                      {net.active ? (
                        <span className="px-2.5 py-1 rounded-full bg-emerald-500/15 text-emerald-400 text-[11px] font-semibold">
                          Connected
                        </span>
                      ) : (
                        <MIcon name="lock" size={16} className="text-muted-foreground" />
                      )}
                    </button>
                  ))
                )}
              </div>

              {selectedSsid && (
                <form
                  onSubmit={connectWifi}
                  className="p-4 rounded-2xl m3-surface-low border border-border flex flex-wrap items-center gap-3"
                >
                  <div className="text-xs font-semibold text-primary shrink-0">
                    {selectedSsid}
                  </div>
                  <input
                    type="password"
                    value={wifiPass}
                    onChange={(e) => setWifiPass(e.target.value)}
                    placeholder="Wi-Fi Password (optional if saved)"
                    className="flex-1 min-w-[180px] h-11 px-4 rounded-2xl bg-card border border-border text-sm"
                  />
                  <button
                    type="submit"
                    disabled={wifiConnecting}
                    className="h-11 px-5 rounded-2xl bg-primary text-primary-foreground text-xs font-semibold"
                  >
                    {wifiConnecting ? 'Connecting...' : 'Connect'}
                  </button>
                </form>
              )}
            </div>
          )}

          {/* STEP 2: FAMILY PROFILES */}
          {step === 2 && (
            <div className="space-y-6">
              <div>
                <BlurText
                  text="Add your family members."
                  className="text-2xl md:text-3xl font-bold tracking-tight"
                />
                <p className="text-sm text-muted-foreground font-secondary mt-1">
                  Everyone gets their own color-coded profile across your calendar, daily routines, and rewards.
                </p>
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
                <form
                  onSubmit={handleAddMember}
                  className="lg:col-span-7 p-5 rounded-[24px] m3-surface-low border border-border space-y-4"
                >
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <input
                      type="text"
                      placeholder="First name"
                      value={memberName}
                      onChange={(e) => setMemberName(e.target.value)}
                      className="sm:col-span-2 h-12 px-4 rounded-2xl bg-card border border-border text-sm font-medium"
                    />
                    <select
                      value={memberRole}
                      onChange={(e) => setMemberRole(e.target.value as ProfileRole)}
                      className="h-12 px-3 rounded-2xl bg-card border border-border text-sm font-medium"
                    >
                      <option value="parent">Parent</option>
                      <option value="child">Child</option>
                      <option value="member">Member</option>
                    </select>
                  </div>

                  <div>
                    <div className="text-xs font-medium text-muted-foreground mb-2">
                      Profile Icon
                    </div>
                    <IconPickerGrid value={memberIcon} onChange={setMemberIcon} category="profile" />
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                    <div className="flex gap-2">
                      {MEMBER_COLORS.map((c) => (
                        <button
                          key={c}
                          type="button"
                          onClick={() => setMemberColor(c)}
                          className={`w-8 h-8 rounded-full transition ${
                            memberColor === c ? 'ring-2 ring-offset-2 ring-foreground scale-110' : ''
                          }`}
                          style={{ backgroundColor: c }}
                        />
                      ))}
                    </div>
                    <button
                      type="submit"
                      className="h-11 px-5 rounded-full bg-primary text-primary-foreground text-xs font-semibold flex items-center gap-1.5"
                    >
                      <MIcon name="person_add" size={18} /> Add Member
                    </button>
                  </div>
                </form>

                <div className="lg:col-span-5 space-y-2.5">
                  <div className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                    Household ({profiles.length})
                  </div>
                  {profiles.map((p) => (
                    <div
                      key={p.id}
                      className="p-3.5 rounded-2xl bg-card border border-border flex items-center justify-between"
                    >
                      <div className="flex items-center gap-3">
                        <label
                          className="relative w-11 h-11 rounded-full flex items-center justify-center text-white overflow-hidden cursor-pointer group shrink-0"
                          style={{ backgroundColor: p.color }}
                          title="Upload photo"
                        >
                          <SmartGlyph value={p.avatar} size={22} />
                          <div className="absolute inset-0 bg-black/55 opacity-0 group-hover:opacity-100 flex items-center justify-center transition">
                            <MIcon name="photo_camera" size={16} />
                          </div>
                          <input
                            type="file"
                            accept="image/*"
                            className="hidden"
                            onChange={async (e) => {
                              const file = e.target.files?.[0];
                              if (!file) return;
                              const form = new FormData();
                              form.append('avatar', file);
                              await apiFetch(`/api/profiles/${p.id}/avatar`, {
                                method: 'POST',
                                body: form,
                              });
                              showToast(`Photo updated for ${p.name}`);
                            }}
                          />
                        </label>
                        <div>
                          <div className="text-sm font-semibold">{p.name}</div>
                          <div className="text-xs text-muted-foreground capitalize font-secondary">
                            {p.role}
                          </div>
                        </div>
                      </div>
                      {profiles.length > 1 && (
                        <button
                          onClick={() => apiFetch(`/api/profiles/${p.id}`, { method: 'DELETE' })}
                          className="w-9 h-9 rounded-full hover:bg-muted flex items-center justify-center text-muted-foreground hover:text-destructive"
                        >
                          <MIcon name="delete" size={18} />
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}

          {/* STEP 3: WEATHER LOCATION */}
          {step === 3 && (
            <div className="space-y-6 max-w-xl mx-auto">
              <div>
                <BlurText text="Set your home location." className="text-2xl md:text-3xl font-bold" />
                <p className="text-sm text-muted-foreground font-secondary mt-1">
                  Used for your live local forecast and daily weather updates. Currently set to{' '}
                  <strong>{selectedCityLabel}</strong>.
                </p>
              </div>

              <div className="flex gap-2 p-1 rounded-full m3-surface-container border border-border w-fit">
                {(['fahrenheit', 'celsius'] as const).map((u) => (
                  <button
                    key={u}
                    type="button"
                    onClick={async () => {
                      setCityUnit(u);
                      await apiFetch('/api/settings', {
                        method: 'PUT',
                        body: JSON.stringify({ weatherUnit: u }),
                      });
                    }}
                    className={`h-9 px-5 rounded-full text-xs font-semibold transition ${
                      cityUnit === u ? 'm3-pill-active' : 'text-muted-foreground'
                    }`}
                  >
                    {u === 'fahrenheit' ? 'Fahrenheit (°F)' : 'Celsius (°C)'}
                  </button>
                ))}
              </div>

              <form onSubmit={handleSearchCity} className="flex gap-2">
                <input
                  type="text"
                  placeholder="Search city or postal code"
                  value={cityQuery}
                  onChange={(e) => setCityQuery(e.target.value)}
                  className="flex-1 h-12 px-4 rounded-2xl m3-surface-container border border-border text-sm"
                />
                <button
                  type="submit"
                  className="h-12 px-6 rounded-2xl bg-primary text-primary-foreground text-xs font-semibold"
                >
                  Search
                </button>
              </form>

              {cityResults.length > 0 && (
                <div className="space-y-2">
                  {cityResults.map((c, idx) => (
                    <button
                      key={idx}
                      onClick={() => handlePickCity(c)}
                      className="w-full p-4 rounded-2xl m3-surface-low hover:m3-pill-active border border-border text-left flex items-center justify-between transition"
                    >
                      <span className="text-sm font-medium">
                        {[c.name, c.admin1, c.country].filter(Boolean).join(', ')}
                      </span>
                      <MIcon name="arrow_forward" size={18} />
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* STEP 4: CALENDARS */}
          {step === 4 && (
            <div className="space-y-6 max-w-2xl mx-auto">
              <div>
                <BlurText text="Connect your calendars." className="text-2xl md:text-3xl font-bold" />
                <p className="text-sm text-muted-foreground font-secondary mt-1">
                  Sync with Google Calendar, Apple iCloud, Outlook, or paste a shared calendar link. You can add or manage accounts anytime in Settings.
                </p>
              </div>

              <form
                onSubmit={handleConnectIcs}
                className="p-5 rounded-[24px] m3-surface-low border border-border space-y-3"
              >
                <div className="text-xs font-semibold uppercase tracking-wider text-primary flex items-center gap-1.5">
                  <MIcon name="link" size={16} /> Shared Calendar Link (.ics / WebCal)
                </div>
                <input
                  type="text"
                  placeholder="Calendar name (e.g. School Schedule, Sports)"
                  value={icsName}
                  onChange={(e) => setIcsName(e.target.value)}
                  className="w-full h-12 px-4 rounded-2xl bg-card border border-border text-sm"
                />
                <div className="flex gap-2">
                  <input
                    type="text"
                    placeholder="https://... or webcal://..."
                    value={icsUrl}
                    onChange={(e) => setIcsUrl(e.target.value)}
                    className="flex-1 h-12 px-4 rounded-2xl bg-card border border-border text-xs font-mono"
                  />
                  <button
                    type="submit"
                    disabled={icsBusy}
                    className="h-12 px-5 rounded-2xl bg-primary text-primary-foreground text-xs font-semibold"
                  >
                    {icsBusy ? 'Syncing...' : 'Connect'}
                  </button>
                </div>
              </form>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                {[
                  { name: 'Google Calendar', desc: 'Two-way sync', icon: 'event' },
                  { name: 'Apple iCloud', desc: 'Two-way CalDAV', icon: 'cloud_sync' },
                  { name: 'Outlook & 365', desc: 'Two-way sync', icon: 'mail' },
                ].map((p) => (
                  <div
                    key={p.name}
                    className="p-4 rounded-2xl m3-surface-low border border-border flex items-start gap-3"
                  >
                    <MIcon name={p.icon} filled size={22} className="text-primary mt-0.5" />
                    <div>
                      <div className="text-xs font-semibold">{p.name}</div>
                      <div className="text-[11px] text-muted-foreground font-secondary mt-0.5">
                        {p.desc} in Settings
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* STEP 5: COMPANION DEVICES */}
          {step === 5 && (
            <div className="space-y-6">
              <div>
                <BlurText
                  text="Connect your phone & displays."
                  className="text-2xl md:text-3xl font-bold"
                />
                <p className="text-sm text-muted-foreground font-secondary mt-1">
                  Manage schedules, add groceries on the go, and broadcast intercom announcements from any device on your home Wi-Fi.
                </p>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-12 gap-5">
                <div className="md:col-span-5 p-6 rounded-[28px] m3-surface-low border border-border flex flex-col items-center text-center justify-center gap-3">
                  {(pairingSession?.qrDataUrl || systemInfo?.pairingQrDataUrl) && (
                    <img
                      src={pairingSession?.qrDataUrl || systemInfo?.pairingQrDataUrl}
                      alt="Phone Pairing QR"
                      className="w-40 h-40 rounded-2xl border border-border bg-white p-1.5"
                    />
                  )}
                  {pairingSession?.code && (
                    <div className="px-4 py-1.5 rounded-full bg-primary/15 text-primary text-lg font-bold tracking-[0.25em] font-mono">
                      {pairingSession.code}
                    </div>
                  )}
                  <div className="text-sm font-semibold">Scan or Enter 6-Digit Pairing Code</div>
                  <code className="px-3 py-1 rounded-full bg-card border border-border text-xs font-mono text-primary">
                    {pairingSession?.pairUrl || systemInfo?.lanUrls[0]}
                  </code>
                </div>

                <div className="md:col-span-7 space-y-3">
                  <div className="p-4 rounded-2xl m3-surface-low border border-border flex gap-3.5">
                    <div className="w-10 h-10 rounded-2xl m3-pill-active flex items-center justify-center shrink-0">
                      <MIcon name="smartphone" filled size={20} />
                    </div>
                    <div>
                      <div className="text-sm font-semibold">Phone Companion App</div>
                      <p className="text-xs text-muted-foreground font-secondary mt-0.5">
                        Scan the QR code on iPhone or Android, then tap <strong>Add to Home Screen</strong> for instant access to lists, calendars, and photo uploads.
                      </p>
                    </div>
                  </div>

                  <div className="p-4 rounded-2xl m3-surface-low border border-border flex gap-3.5">
                    <div className="w-10 h-10 rounded-2xl m3-pill-active flex items-center justify-center shrink-0">
                      <MIcon name="tablet_mac" filled size={20} />
                    </div>
                    <div>
                      <div className="text-sm font-semibold">Wall Displays &amp; Tablets</div>
                      <p className="text-xs text-muted-foreground font-secondary mt-0.5">
                        Press the fullscreen button on the right dock to lock this display into wall mode, or pair additional room tablets using the same address.
                      </p>
                    </div>
                  </div>

                  <div className="p-4 rounded-2xl m3-surface-low border border-border flex gap-3.5">
                    <div className="w-10 h-10 rounded-2xl m3-pill-active flex items-center justify-center shrink-0">
                      <MIcon name="photo_frame" filled size={20} />
                    </div>
                    <div>
                      <div className="text-sm font-semibold">Ambient Photo Frame</div>
                      <p className="text-xs text-muted-foreground font-secondary mt-0.5">
                        Your display automatically transitions into a digital photo frame with time and weather whenever the room is idle.
                      </p>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Bottom M3 Navigation Footer */}
        <div className="px-6 md:px-8 py-4 border-t border-border/70 flex items-center justify-between shrink-0 m3-surface-low">
          <button
            type="button"
            disabled={step === 0}
            onClick={() => setStep((s) => Math.max(0, s - 1))}
            className="h-12 px-5 rounded-full text-sm font-semibold hover:bg-muted disabled:opacity-30 flex items-center gap-1.5"
          >
            <MIcon name="arrow_back" size={18} /> Back
          </button>

          {step < STEPS.length - 1 ? (
            <button
              type="button"
              onClick={() => setStep((s) => Math.min(STEPS.length - 1, s + 1))}
              className="h-12 px-7 rounded-full bg-primary text-primary-foreground text-sm font-semibold flex items-center gap-2 shadow-md hover:brightness-110 transition"
            >
              Continue <MIcon name="arrow_forward" size={18} />
            </button>
          ) : (
            <button
              type="button"
              onClick={finishSetup}
              className="h-12 px-8 rounded-full bg-primary text-primary-foreground text-sm font-semibold flex items-center gap-2 shadow-lg hover:brightness-110 transition"
            >
              Get Started <MIcon name="check" size={18} />
            </button>
          )}
        </div>
      </div>
    </div>
  );
};
