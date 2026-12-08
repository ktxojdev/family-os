import React, { useEffect, useState } from 'react';
import { format, parseISO } from 'date-fns';
import { AssistantOverlay } from './components/AssistantOverlay';
import { ConfettiBurst } from './components/ConfettiBurst';
import { JulesCursor, type JulesCursorStep } from './components/JulesCursor';
import { MIcon, SmartGlyph } from './components/MaterialIcon';
import { EventEditorModal, ScreensaverOverlay, VisualTimerModal } from './components/Overlays';
import { SetupWizard } from './components/SetupWizard';
import { WallpaperLayer } from './components/WallpaperLayer';
import { AppStateProvider, type NavTab, useAppState } from './context/AppStateContext';
import { apiFetch } from './lib/api';
import { CalendarView } from './views/CalendarView';
import { DevicesView } from './views/DevicesView';
import { HubView } from './views/HubView';
import { ListsView } from './views/ListsView';
import { MagicImportView } from './views/MagicImportView';
import { MealsView } from './views/MealsView';
import { PhotoFrameManagerView } from './views/PhotoFrameManagerView';
import { RecipesView } from './views/RecipesView';
import { RewardsView } from './views/RewardsView';
import { SettingsView } from './views/SettingsView';
import { TasksBoardView } from './views/TasksBoardView';

const RAIL_ITEMS: { id: NavTab; label: string; icon: string }[] = [
  { id: 'hub', label: 'Hub', icon: 'space_dashboard' },
  { id: 'calendar', label: 'Calendar', icon: 'calendar_month' },
  { id: 'tasks', label: 'Tasks', icon: 'task_alt' },
  { id: 'lists', label: 'Lists', icon: 'checklist' },
  { id: 'rewards', label: 'Rewards', icon: 'stars' },
  { id: 'meals', label: 'Meals', icon: 'restaurant_menu' },
  { id: 'recipes', label: 'Recipes', icon: 'menu_book' },
  { id: 'photos', label: 'Photos', icon: 'photo_library' },
  { id: 'devices', label: 'Devices', icon: 'devices' },
  { id: 'sidekick', label: 'Import', icon: 'auto_awesome' },
];

const Shell: React.FC = () => {
  const {
    activeTab,
    setActiveTab,
    profiles,
    selectedProfileId,
    setSelectedProfileId,
    weather,
    haEntities,
    settings,
    systemInfo,
    wsConnected,
    setScreensaverOpen,
    setActiveTimer,
    confettiKey,
    setupWizardOpen,
    setSetupWizardOpen,
    toast,
  } = useAppState();

  const [now, setNow] = useState(() => new Date());
  const [weatherOpen, setWeatherOpen] = useState(false);
  const [qrOpen, setQrOpen] = useState(false);
  const [haOpen, setHaOpen] = useState(false);
  const [assistantOpen, setAssistantOpen] = useState(false);
  const [julesCursorSteps, setJulesCursorSteps] = useState<JulesCursorStep[]>([]);

  useEffect(() => {
    const t = setInterval(() => setNow(new Date()), 15_000);
    return () => clearInterval(t);
  }, []);

  // Global Ctrl+K / Cmd+K shortcut for Full-OS AI Assistant
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setAssistantOpen((v) => !v);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const toggleFullscreen = () => {
    if (!document.fullscreenElement) {
      void document.documentElement.requestFullscreen().catch(() => undefined);
    } else {
      void document.exitFullscreen().catch(() => undefined);
    }
  };

  const quickToggleTheme = async () => {
    const next = document.documentElement.classList.contains('dark') ? 'light' : 'dark';
    document.documentElement.classList.toggle('dark', next === 'dark');
    await apiFetch('/api/settings', {
      method: 'PUT',
      body: JSON.stringify({ themeMode: next }),
    });
  };

  const hour = now.getHours();
  const isNightHours =
    settings && (hour < settings.dayStartHour || hour >= settings.nightStartHour);
  const hwBrightness = systemInfo?.brightnessPercent ?? 100;
  const effectiveBrightness = isNightHours
    ? Math.min(hwBrightness, 100 - (settings?.nightDimPercent ?? 0) * 0.5)
    : hwBrightness;
  const dimOpacity = Math.max(0, Math.min(0.75, (100 - effectiveBrightness) / 115));

  const timePattern = settings?.timeFormat === '24h' ? 'HH:mm' : 'h:mm a';
  const showOobe = setupWizardOpen || (settings !== null && !settings.setupCompleted);
  const hasWallpaper = Boolean(settings && settings.wallpaperType !== 'none' && settings.wallpaperValue);

  return (
    <div className="h-screen w-screen overflow-hidden bg-background text-foreground flex select-none relative">
      {/* Live Wallpaper Layer behind Glassmorphic OS Shell */}
      <WallpaperLayer />

      {/* Software Night/Brightness Dimmer */}
      {dimOpacity > 0.02 && (
        <div
          className="fixed inset-0 z-40 bg-black pointer-events-none transition-opacity duration-700"
          style={{ opacity: dimOpacity }}
        />
      )}

      {/* ================================================================= */}
      {/* AUTHENTIC MATERIAL DESIGN 3 NAVIGATION RAIL (80px, 56x32 pill!)   */}
      {/* ================================================================= */}
      <aside className={`relative z-10 hidden md:flex w-[80px] shrink-0 border-r border-border/70 flex-col items-center justify-between py-3 px-2 ${hasWallpaper ? 'bg-card/75 backdrop-blur-xl' : 'm3-surface-low'}`}>
        <div className="flex flex-col items-center gap-1.5 w-full overflow-y-auto no-scrollbar">
          {/* Brand Logo Button */}
          <button
            onClick={() => setActiveTab('hub')}
            className="w-12 h-12 rounded-2xl m3-pill-active font-extrabold text-lg flex items-center justify-center mb-1.5 shrink-0 shadow-sm hover:scale-105 transition"
            title={settings?.householdName || 'FamilyOS'}
          >
            <MIcon name="home" filled size={24} />
          </button>

          {RAIL_ITEMS.map((item) => {
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                data-jules-target={`nav-${item.id}`}
                onClick={() => setActiveTab(item.id)}
                className="w-full flex flex-col items-center justify-center gap-1 py-0.5 group"
              >
                <div
                  className={`w-14 h-8 rounded-full flex items-center justify-center transition-all duration-200 ${
                    active
                      ? 'm3-pill-active shadow-sm'
                      : 'text-muted-foreground group-hover:bg-muted/80 group-hover:text-foreground'
                  }`}
                >
                  <MIcon name={item.icon} filled={active} size={21} />
                </div>
                <span
                  className={`text-[11px] leading-none tracking-tight ${
                    active ? 'font-bold text-foreground' : 'font-medium text-muted-foreground'
                  }`}
                >
                  {item.label}
                </span>
              </button>
            );
          })}
        </div>

        {/* Bottom Sleep & Settings M3 Rail Items */}
        <div className="flex flex-col items-center gap-1.5 w-full pt-2 border-t border-border/60 shrink-0">
          <button
            data-jules-target="nav-sleep"
            onClick={() => setScreensaverOpen(true)}
            className="w-full flex flex-col items-center gap-1 group"
          >
            <div className="w-14 h-8 rounded-full flex items-center justify-center text-muted-foreground group-hover:bg-muted/80 group-hover:text-foreground transition">
              <MIcon name="bedtime" size={21} />
            </div>
            <span className="text-[11px] font-medium text-muted-foreground leading-none">Sleep</span>
          </button>
          <button
            data-jules-target="nav-settings"
            onClick={() => setActiveTab('settings')}
            className="w-full flex flex-col items-center gap-1 group"
          >
            <div
              className={`w-14 h-8 rounded-full flex items-center justify-center transition ${
                activeTab === 'settings'
                  ? 'm3-pill-active shadow-sm'
                  : 'text-muted-foreground group-hover:bg-muted/80 group-hover:text-foreground'
              }`}
            >
              <MIcon name="settings" filled={activeTab === 'settings'} size={21} />
            </div>
            <span
              className={`text-[11px] leading-none ${
                activeTab === 'settings'
                  ? 'font-bold text-foreground'
                  : 'font-medium text-muted-foreground'
              }`}
            >
              Settings
            </span>
          </button>
        </div>
      </aside>

      {/* ================================================================= */}
      {/* CENTER APPLIANCE VIEWPORT                                         */}
      {/* ================================================================= */}
      <div className={`relative z-10 flex-1 min-w-0 h-full flex flex-col overflow-hidden ${hasWallpaper ? 'bg-transparent' : ''}`}>
        {/* Top M3 Appliance Status Bar */}
        <header className={`h-16 px-4 md:px-6 shrink-0 flex items-center justify-between gap-4 border-b border-border/60 backdrop-blur-xl ${hasWallpaper ? 'bg-card/55' : 'bg-background/85'}`}>
          <div className="flex items-center gap-3 md:gap-5 min-w-0">
            <div className="flex items-baseline gap-2.5 truncate">
              <span className="text-lg md:text-2xl font-extrabold tracking-tight">
                {format(now, 'EEE, MMM d')}
              </span>
              <span className="text-lg md:text-2xl font-medium text-muted-foreground tabular-nums">
                {format(now, timePattern)}
              </span>
            </div>

            {weather && (
              <button
                onClick={() => setWeatherOpen((v) => !v)}
                className="h-10 px-3.5 rounded-full m3-surface-container hover:bg-accent border border-border/60 flex items-center gap-1.5 text-sm font-bold transition shrink-0"
              >
                <MIcon name="partly_cloudy_day" filled size={20} className="text-primary" />
                <span>{weather.temperature}°</span>
              </button>
            )}
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {/* M3 Filter Chip Member Strip */}
            <div className="hidden sm:flex items-center gap-1 m3-surface-container border border-border/60 rounded-full p-1">
              <button
                onClick={() => setSelectedProfileId(null)}
                className={`h-8 px-3.5 rounded-full text-xs font-bold transition ${
                  selectedProfileId === null
                    ? 'm3-pill-active shadow-sm'
                    : 'text-muted-foreground hover:text-foreground'
                }`}
              >
                All
              </button>
              {profiles.map((p) => {
                const active = selectedProfileId === p.id;
                return (
                  <button
                    key={p.id}
                    onClick={() => setSelectedProfileId(active ? null : p.id)}
                    title={p.name}
                    className={`h-8 px-2.5 rounded-full text-xs font-semibold flex items-center gap-1.5 transition ${
                      active ? 'm3-pill-active shadow-sm' : 'hover:bg-card/60'
                    }`}
                  >
                    <span
                      className="w-5 h-5 rounded-full flex items-center justify-center text-white shrink-0"
                      style={{ backgroundColor: p.color }}
                    >
                      <SmartGlyph value={p.avatar} size={13} />
                    </span>
                    <span className="hidden lg:inline">{p.name}</span>
                  </button>
                );
              })}
            </div>

            <button
              data-jules-target="topbar-jules"
              onClick={() => setAssistantOpen(true)}
              className="h-10 px-3.5 rounded-full m3-pill-active border border-primary/30 flex items-center gap-1.5 text-xs font-bold shadow-sm hover:brightness-110 transition"
              title="Ask Jules (Ctrl+K)"
            >
              <MIcon name="auto_awesome" filled size={18} />
              <span className="hidden md:inline">Ask Jules</span>
            </button>

            <button
              data-jules-target="topbar-setup"
              onClick={() => setSetupWizardOpen(true)}
              className="hidden lg:flex h-10 px-3.5 rounded-full m3-surface-container hover:bg-accent border border-border/60 items-center gap-1.5 text-xs font-bold"
              title="Launch FamilyOS Setup Guide"
            >
              <MIcon name="tune" size={17} />
              <span className="hidden xl:inline">Setup</span>
            </button>

            <button
              onClick={quickToggleTheme}
              className="w-10 h-10 rounded-full m3-surface-container hover:bg-accent border border-border/60 flex items-center justify-center"
              title="Toggle Dark / Warm Daylight Theme"
            >
              <MIcon name="light_mode" size={20} className="hidden dark:inline-flex" />
              <MIcon name="dark_mode" size={20} className="inline-flex dark:hidden" />
            </button>

            <span
              title={wsConnected ? 'Real-Time Sync Connected' : 'Reconnecting...'}
              className={`w-2.5 h-2.5 rounded-full ${
                wsConnected ? 'bg-emerald-400' : 'bg-amber-400 animate-pulse'
              }`}
            />
          </div>
        </header>

        {/* Active Screen */}
        <main className="flex-1 min-h-0 p-3 md:p-4 pb-20 md:pb-4 overflow-hidden">
          <div key={activeTab} className="h-full animate-view-enter">
            {activeTab === 'hub' && <HubView />}
            {activeTab === 'calendar' && <CalendarView />}
            {activeTab === 'tasks' && <TasksBoardView />}
            {activeTab === 'lists' && <ListsView />}
            {activeTab === 'rewards' && <RewardsView />}
            {activeTab === 'meals' && <MealsView />}
            {activeTab === 'recipes' && <RecipesView />}
            {activeTab === 'photos' && (
              <div className="h-full overflow-y-auto pr-1">
                <PhotoFrameManagerView />
              </div>
            )}
            {activeTab === 'devices' && (
              <div className="h-full overflow-y-auto pr-1">
                <DevicesView />
              </div>
            )}
            {activeTab === 'sidekick' && (
              <div className="h-full overflow-y-auto pr-1">
                <MagicImportView />
              </div>
            )}
            {activeTab === 'settings' && (
              <div className="h-full overflow-y-auto pr-1">
                <SettingsView />
              </div>
            )}
          </div>
        </main>
      </div>

      {/* ================================================================= */}
      {/* RIGHT-EDGE M3 / COZYLA QUICK-LAUNCH DOCK (68px)                   */}
      {/* ================================================================= */}
      <aside className={`relative z-10 hidden xl:flex w-[68px] shrink-0 border-l border-border/70 flex-col items-center justify-center gap-3 py-4 ${hasWallpaper ? 'bg-card/65 backdrop-blur-xl' : 'm3-surface-low'}`}>
        {[
          {
            icon: 'auto_awesome',
            target: 'dock-jules',
            title: 'Jules AI Assistant (Ctrl+K)',
            cls: 'm3-pill-active',
            onClick: () => setAssistantOpen(true),
          },
          {
            icon: 'timer',
            target: 'dock-timer',
            title: 'Visual Countdown Timer',
            cls: 'bg-sky-500/15 text-sky-500 dark:text-sky-400',
            onClick: () => setActiveTimer({ title: 'Quick Timer', icon: 'ms:timer', totalSeconds: 300 }),
          },
          {
            icon: 'photo_frame',
            target: 'dock-frame',
            title: 'Ambient Photo Frame',
            cls: 'bg-emerald-500/15 text-emerald-500 dark:text-emerald-400',
            onClick: () => setScreensaverOpen(true),
          },
          {
            icon: 'lightbulb',
            target: 'dock-ha',
            title: 'Smart Home Controls',
            cls: 'bg-amber-500/15 text-amber-500 dark:text-amber-400',
            onClick: () => setHaOpen(true),
          },
          {
            icon: 'qr_code_2',
            target: 'dock-qr',
            title: 'Pair Phone / Tablet',
            cls: 'm3-surface-high text-foreground',
            onClick: () => setQrOpen(true),
          },
          {
            icon: 'fullscreen',
            target: 'dock-fullscreen',
            title: 'Fullscreen Kiosk Mode',
            cls: 'm3-surface-high text-foreground',
            onClick: toggleFullscreen,
          },
        ].map((btn) => (
          <button
            key={btn.icon}
            data-jules-target={btn.target}
            onClick={btn.onClick}
            title={btn.title}
            className={`w-12 h-12 rounded-2xl flex items-center justify-center transition-transform duration-200 hover:scale-110 active:scale-95 shadow-sm ${btn.cls}`}
          >
            <MIcon name={btn.icon} filled size={22} />
          </button>
        ))}
      </aside>

      {/* Mobile M3 Navigation Bar */}
      <nav className="md:hidden fixed bottom-0 inset-x-0 z-30 m3-surface-low/95 backdrop-blur-md border-t border-border grid grid-cols-6 px-1 py-1.5">
        {(
          [
            { id: 'hub', label: 'Hub', icon: 'space_dashboard' },
            { id: 'calendar', label: 'Cal', icon: 'calendar_month' },
            { id: 'tasks', label: 'Tasks', icon: 'task_alt' },
            { id: 'lists', label: 'Lists', icon: 'checklist' },
            { id: 'meals', label: 'Meals', icon: 'restaurant_menu' },
            { id: 'settings', label: 'More', icon: 'settings' },
          ] as const
        ).map((item) => {
          const active = activeTab === item.id;
          return (
            <button
              key={item.id}
              onClick={() => setActiveTab(item.id)}
              className="flex flex-col items-center justify-center gap-0.5 py-1"
            >
              <div
                className={`w-12 h-7 rounded-full flex items-center justify-center ${
                  active ? 'm3-pill-active' : 'text-muted-foreground'
                }`}
              >
                <MIcon name={item.icon} filled={active} size={20} />
              </div>
              <span className={`text-[10px] ${active ? 'font-bold' : 'text-muted-foreground'}`}>
                {item.label}
              </span>
            </button>
          );
        })}
      </nav>

      {/* Weather Popover Dialog */}
      {weatherOpen && weather && (
        <div
          onClick={() => setWeatherOpen(false)}
          className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-2xl bg-card border border-border rounded-[28px] p-6 space-y-5 shadow-2xl"
          >
            <div className="flex items-center justify-between">
              <div>
                <h3 className="text-xl font-bold">{weather.locationName}</h3>
                <p className="text-sm text-muted-foreground">
                  {weather.temperature}° · {weather.conditionLabel} · Feels like {weather.feelsLike}° · Humidity {weather.humidity}%
                </p>
              </div>
              <button
                onClick={() => setWeatherOpen(false)}
                className="w-10 h-10 rounded-full m3-surface-container flex items-center justify-center"
              >
                <MIcon name="close" size={20} />
              </button>
            </div>
            <div>
              <div className="text-xs font-bold uppercase tracking-wider text-muted-foreground mb-2">
                Next 12 Hours
              </div>
              <div className="flex gap-2 overflow-x-auto pb-1">
                {weather.hourly.map((h) => (
                  <div key={h.time} className="min-w-[64px] p-2.5 rounded-2xl m3-surface-low text-center">
                    <div className="text-[11px] text-muted-foreground">
                      {format(parseISO(h.time), 'ha').toLowerCase()}
                    </div>
                    <div className="text-base font-bold mt-1">{h.temp}°</div>
                  </div>
                ))}
              </div>
            </div>
            <div className="grid grid-cols-7 gap-2">
              {weather.daily.map((d) => (
                <div key={d.date} className="p-2.5 rounded-2xl m3-surface-low text-center">
                  <div className="text-xs font-semibold">{format(parseISO(d.date), 'EEE')}</div>
                  <div className="text-sm font-bold mt-1">
                    {d.high}° <span className="text-muted-foreground font-normal">{d.low}°</span>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* QR Pair Dialog */}
      {qrOpen && systemInfo && (
        <div
          onClick={() => setQrOpen(false)}
          className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-sm bg-card border border-border rounded-[28px] p-6 text-center space-y-4 shadow-2xl"
          >
            <h3 className="text-lg font-bold">Pair Phone or Tablet</h3>
            <img
              src={systemInfo.pairingQrDataUrl}
              alt="QR"
              className="w-48 h-48 mx-auto rounded-2xl border border-border"
            />
            <code className="block text-xs font-mono text-primary">{systemInfo.lanUrls[0]}</code>
            <p className="text-xs text-muted-foreground">
              Scan on home Wi-Fi, then tap &ldquo;Add to Home Screen&rdquo;.
            </p>
          </div>
        </div>
      )}

      {/* Smart Home Popover */}
      {haOpen && (
        <div
          onClick={() => setHaOpen(false)}
          className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md bg-card border border-border rounded-[28px] p-6 space-y-4 shadow-2xl"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-lg font-bold flex items-center gap-2">
                <MIcon name="lightbulb" filled size={22} className="text-amber-400" /> Smart Home
              </h3>
              <button onClick={() => setHaOpen(false)}>
                <MIcon name="close" size={20} />
              </button>
            </div>
            {haEntities.length === 0 ? (
              <div className="text-center py-6 space-y-3">
                <p className="text-xs text-muted-foreground">
                  Connect Home Assistant in Settings to control lights, locks, and thermostats here.
                </p>
                <button
                  onClick={() => {
                    setHaOpen(false);
                    setActiveTab('settings');
                  }}
                  className="h-10 px-5 rounded-full bg-primary text-primary-foreground text-xs font-bold"
                >
                  Open Settings
                </button>
              </div>
            ) : (
              <div className="grid grid-cols-2 gap-2.5 max-h-[60vh] overflow-y-auto">
                {haEntities.slice(0, 12).map((ent) => {
                  const isOn = ent.state === 'on' || ent.state === 'unlocked';
                  return (
                    <button
                      key={ent.entityId}
                      onClick={() =>
                        apiFetch('/api/ha/service', {
                          method: 'POST',
                          body: JSON.stringify({
                            domain: ent.domain,
                            service: isOn ? 'turn_off' : 'turn_on',
                            entityId: ent.entityId,
                          }),
                        })
                      }
                      className={`p-3.5 rounded-2xl border text-left transition ${
                        isOn
                          ? 'bg-amber-400/20 border-amber-400/50'
                          : 'm3-surface-low border-border'
                      }`}
                    >
                      <div className="text-xs font-bold truncate">{ent.friendlyName}</div>
                      <div className="text-[11px] text-muted-foreground capitalize mt-0.5">
                        {ent.state}
                      </div>
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Out-of-Box Tablet Setup Wizard */}
      {showOobe && <SetupWizard onComplete={() => setSetupWizardOpen(false)} />}

      {/* Full-OS Jules AI Assistant Overlay */}
      <AssistantOverlay
        open={assistantOpen}
        onClose={() => setAssistantOpen(false)}
        onRunCursorSteps={(steps) => setJulesCursorSteps(steps)}
        onOpenSetup={() => setSetupWizardOpen(true)}
        onOpenPairing={() => setQrOpen(true)}
      />

      {/* Animated Jules Ghost Cursor */}
      <JulesCursor steps={julesCursorSteps} onDone={() => setJulesCursorSteps([])} />

      {/* Global Overlays */}
      <ScreensaverOverlay />
      <VisualTimerModal />
      <EventEditorModal />
      <ConfettiBurst burstKey={confettiKey} />

      {/* M3 Snackbar Toast */}
      {toast && (
        <div className="fixed bottom-20 md:bottom-6 left-1/2 -translate-x-1/2 z-50 px-5 py-3 rounded-2xl bg-foreground text-background shadow-2xl text-xs font-semibold flex items-center gap-2">
          <span>{toast.title}</span>
          {toast.message && <span className="opacity-75 font-normal">· {toast.message}</span>}
        </div>
      )}
    </div>
  );
};

export const App: React.FC = () => (
  <AppStateProvider>
    <Shell />
  </AppStateProvider>
);
export default App;
