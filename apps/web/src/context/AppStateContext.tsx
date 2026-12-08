import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import type {
  CalendarAccount,
  CalendarEvent,
  Chore,
  ChoreApprovalItem,
  CountdownEvent,
  HomeAssistantEntity,
  HouseholdSettings,
  MagicImportRecord,
  MealPlanEntry,
  MediaItem,
  Profile,
  Recipe,
  Reward,
  RewardRedemption,
  Routine,
  ScheduleConflict,
  StarLedgerEntry,
  StickyNote,
  SystemInfo,
  TaskList,
  WeatherSummary,
  WsMessage,
} from '@family-os/shared';
import { addDays, subDays } from 'date-fns';
import { hexToHslString } from '../components/WallpaperLayer';
import { apiFetch, formatLocalDateKey } from '../lib/api';

export type NavTab =
  | 'hub'
  | 'calendar'
  | 'tasks'
  | 'lists'
  | 'rewards'
  | 'meals'
  | 'recipes'
  | 'photos'
  | 'devices'
  | 'sidekick'
  | 'settings';

export interface ActiveTimerState {
  title: string;
  icon: string;
  totalSeconds: number;
}

interface AppStateContextValue {
  activeTab: NavTab;
  setActiveTab: (tab: NavTab) => void;
  selectedProfileId: string | null;
  setSelectedProfileId: (id: string | null) => void;
  profiles: Profile[];
  accounts: CalendarAccount[];
  events: CalendarEvent[];
  conflicts: ScheduleConflict[];
  routines: Routine[];
  chores: Chore[];
  choreApprovals: ChoreApprovalItem[];
  rewards: Reward[];
  redemptions: RewardRedemption[];
  starLedger: StarLedgerEntry[];
  recipes: Recipe[];
  meals: MealPlanEntry[];
  lists: TaskList[];
  notes: StickyNote[];
  countdowns: CountdownEvent[];
  media: MediaItem[];
  magicImports: MagicImportRecord[];
  weather: WeatherSummary | null;
  haEntities: HomeAssistantEntity[];
  settings: HouseholdSettings | null;
  systemInfo: SystemInfo | null;
  wsConnected: boolean;
  screensaverOpen: boolean;
  setScreensaverOpen: (open: boolean) => void;
  activeTimer: ActiveTimerState | null;
  setActiveTimer: (timer: ActiveTimerState | null) => void;
  editingEvent: Partial<CalendarEvent> | null;
  setEditingEvent: (ev: Partial<CalendarEvent> | null) => void;
  calendarWindowCenter: Date;
  setCalendarWindowCenter: (d: Date) => void;
  confettiKey: number;
  triggerConfetti: () => void;
  setupWizardOpen: boolean;
  setSetupWizardOpen: (open: boolean) => void;
  refreshScopes: (scopes: string[]) => Promise<void>;
  toast: { title: string; message?: string } | null;
  showToast: (title: string, message?: string) => void;
}

const AppStateContext = createContext<AppStateContextValue | null>(null);

export const AppStateProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const rawTab = new URLSearchParams(window.location.search).get('tab') as NavTab | null;
  const [activeTab, setActiveTab] = useState<NavTab>(rawTab || 'hub');
  const [selectedProfileId, setSelectedProfileId] = useState<string | null>(null);

  const [profiles, setProfiles] = useState<Profile[]>([]);
  const [accounts, setAccounts] = useState<CalendarAccount[]>([]);
  const [events, setEvents] = useState<CalendarEvent[]>([]);
  const [conflicts, setConflicts] = useState<ScheduleConflict[]>([]);
  const [routines, setRoutines] = useState<Routine[]>([]);
  const [chores, setChores] = useState<Chore[]>([]);
  const [choreApprovals, setChoreApprovals] = useState<ChoreApprovalItem[]>([]);
  const [rewards, setRewards] = useState<Reward[]>([]);
  const [redemptions, setRedemptions] = useState<RewardRedemption[]>([]);
  const [starLedger, setStarLedger] = useState<StarLedgerEntry[]>([]);
  const [recipes, setRecipes] = useState<Recipe[]>([]);
  const [meals, setMeals] = useState<MealPlanEntry[]>([]);
  const [lists, setLists] = useState<TaskList[]>([]);
  const [notes, setNotes] = useState<StickyNote[]>([]);
  const [countdowns, setCountdowns] = useState<CountdownEvent[]>([]);
  const [media, setMedia] = useState<MediaItem[]>([]);
  const [magicImports, setMagicImports] = useState<MagicImportRecord[]>([]);
  const [weather, setWeather] = useState<WeatherSummary | null>(null);
  const [haEntities, setHaEntities] = useState<HomeAssistantEntity[]>([]);
  const [settings, setSettings] = useState<HouseholdSettings | null>(null);
  const [systemInfo, setSystemInfo] = useState<SystemInfo | null>(null);

  const [wsConnected, setWsConnected] = useState(false);
  const [screensaverOpen, setScreensaverOpen] = useState(false);
  const [activeTimer, setActiveTimer] = useState<ActiveTimerState | null>(null);
  const [editingEvent, setEditingEvent] = useState<Partial<CalendarEvent> | null>(null);
  const [calendarWindowCenter, setCalendarWindowCenter] = useState<Date>(() => new Date());
  const [confettiKey, setConfettiKey] = useState(0);
  const [setupWizardOpen, setSetupWizardOpen] = useState(false);
  const [toast, setToast] = useState<{ title: string; message?: string } | null>(null);

  const centerRef = useRef(calendarWindowCenter);
  centerRef.current = calendarWindowCenter;

  const triggerConfetti = useCallback(() => {
    setConfettiKey((k) => k + 1);
  }, []);

  const showToast = useCallback((title: string, message?: string) => {
    setToast({ title, message });
    setTimeout(() => {
      setToast((prev) => (prev?.title === title ? null : prev));
    }, 3600);
  }, []);

  const fetchEventsForWindow = useCallback(async (center: Date) => {
    const start = subDays(center, 50).toISOString();
    const end = addDays(center, 100).toISOString();
    const [evs, confs] = await Promise.all([
      apiFetch<CalendarEvent[]>(
        `/api/events?start=${encodeURIComponent(start)}&end=${encodeURIComponent(end)}`
      ),
      apiFetch<ScheduleConflict[]>('/api/events/conflicts'),
    ]);
    setEvents(evs);
    setConflicts(confs);
  }, []);

  const refreshScopes = useCallback(
    async (scopes: string[]) => {
      const has = (s: string) => scopes.includes('all') || scopes.includes(s);
      const todayKey = formatLocalDateKey();
      const tasks: Promise<unknown>[] = [];

      if (has('settings')) {
        tasks.push(
          apiFetch<HouseholdSettings>('/api/settings').then((s) => {
            setSettings(s);
            if (s.homeAssistantUrl && s.hasHomeAssistantToken) {
              return apiFetch<HomeAssistantEntity[]>('/api/ha/entities')
                .then(setHaEntities)
                .catch(() => setHaEntities([]));
            }
          })
        );
      }
      if (has('profiles')) tasks.push(apiFetch<Profile[]>('/api/profiles').then(setProfiles));
      if (has('calendars'))
        tasks.push(apiFetch<CalendarAccount[]>('/api/calendars/accounts').then(setAccounts));
      if (has('events')) tasks.push(fetchEventsForWindow(centerRef.current));
      if (has('routines'))
        tasks.push(apiFetch<Routine[]>(`/api/routines?date=${todayKey}`).then(setRoutines));
      if (has('chores'))
        tasks.push(apiFetch<Chore[]>(`/api/chores?date=${todayKey}`).then(setChores));
      if (has('approvals')) {
        tasks.push(
          apiFetch<ChoreApprovalItem[]>('/api/chores/approvals').then(setChoreApprovals),
          apiFetch<RewardRedemption[]>('/api/rewards/redemptions').then(setRedemptions)
        );
      }
      if (has('stars'))
        tasks.push(apiFetch<StarLedgerEntry[]>('/api/stars/ledger').then(setStarLedger));
      if (has('rewards')) tasks.push(apiFetch<Reward[]>('/api/rewards').then(setRewards));
      if (has('recipes')) tasks.push(apiFetch<Recipe[]>('/api/recipes').then(setRecipes));
      if (has('meals')) {
        const mealStart = formatLocalDateKey(subDays(new Date(), 14));
        const mealEnd = formatLocalDateKey(addDays(new Date(), 30));
        tasks.push(
          apiFetch<MealPlanEntry[]>(`/api/meals?start=${mealStart}&end=${mealEnd}`).then(setMeals)
        );
      }
      if (has('lists')) tasks.push(apiFetch<TaskList[]>('/api/lists').then(setLists));
      if (has('notes')) tasks.push(apiFetch<StickyNote[]>('/api/notes').then(setNotes));
      if (has('countdowns'))
        tasks.push(apiFetch<CountdownEvent[]>('/api/countdowns').then(setCountdowns));
      if (has('media')) tasks.push(apiFetch<MediaItem[]>('/api/media').then(setMedia));
      if (has('magic_imports'))
        tasks.push(apiFetch<MagicImportRecord[]>('/api/magic-import').then(setMagicImports));
      if (has('weather')) {
        tasks.push(
          apiFetch<WeatherSummary>('/api/weather')
            .then(setWeather)
            .catch(() => undefined)
        );
      }
      if (has('system')) {
        tasks.push(
          apiFetch<SystemInfo>('/api/system/info')
            .then(setSystemInfo)
            .catch(() => undefined)
        );
      }
      if (has('ha')) {
        tasks.push(
          apiFetch<HomeAssistantEntity[]>('/api/ha/entities')
            .then(setHaEntities)
            .catch(() => undefined)
        );
      }

      await Promise.allSettled(tasks);
    },
    [fetchEventsForWindow]
  );

  useEffect(() => {
    void refreshScopes(['all']);
  }, [refreshScopes]);

  // Register & heartbeat this screen in the interconnected household device mesh
  useEffect(() => {
    let deviceId = localStorage.getItem('familyos_device_id');
    if (!deviceId) {
      deviceId = `dev-${Math.random().toString(36).slice(2, 10)}`;
      localStorage.setItem('familyos_device_id', deviceId);
    }
    const ping = () => {
      const name = localStorage.getItem('familyos_device_name') || 'Household Display';
      const room = localStorage.getItem('familyos_device_room') || 'Living Room';
      const deviceType = localStorage.getItem('familyos_device_role') || 'wall_display';
      void apiFetch('/api/devices/register', {
        method: 'POST',
        body: JSON.stringify({ id: deviceId, name, room, deviceType }),
      }).catch(() => undefined);
    };
    ping();
    const timer = setInterval(ping, 45_000);
    return () => clearInterval(timer);
  }, []);

  useEffect(() => {
    void fetchEventsForWindow(calendarWindowCenter);
  }, [calendarWindowCenter, fetchEventsForWindow]);

  useEffect(() => {
    let closedIntentionally = false;
    let socket: WebSocket | null = null;
    let retryTimeout: number | undefined;

    const connect = () => {
      const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      socket = new WebSocket(`${proto}//${window.location.host}/ws`);
      socket.onopen = () => setWsConnected(true);
      socket.onclose = () => {
        setWsConnected(false);
        if (!closedIntentionally) {
          retryTimeout = window.setTimeout(connect, 2500);
        }
      };
      socket.onmessage = (ev) => {
        try {
          const msg = JSON.parse(ev.data) as WsMessage;
          if (msg.type === 'invalidate') {
            void refreshScopes(msg.scopes);
          } else if (msg.type === 'screensaver') {
            setScreensaverOpen(msg.active);
          } else if (msg.type === 'toast') {
            showToast(msg.title, msg.message);
          } else if (msg.type === 'announcement') {
            showToast(`Announcement · ${msg.sender}`, msg.message);
          } else if (msg.type === 'device_command') {
            const myId = localStorage.getItem('familyos_device_id');
            if (msg.targetDeviceId === '*' || msg.targetDeviceId === myId) {
              if (msg.command.kind === 'wake') {
                setScreensaverOpen(false);
              } else if (msg.command.kind === 'screensaver') {
                setScreensaverOpen(msg.command.active);
              } else if (msg.command.kind === 'navigate') {
                setActiveTab(msg.command.tab as NavTab);
              } else if (msg.command.kind === 'chime') {
                showToast(msg.command.sender || 'Household Hub', msg.command.message);
              }
            }
          }
        } catch {
          // Ignore malformed WS frames
        }
      };
    };

    connect();
    return () => {
      closedIntentionally = true;
      if (retryTimeout) clearTimeout(retryTimeout);
      socket?.close();
    };
  }, [refreshScopes, showToast]);

  useEffect(() => {
    const applyTheme = () => {
      const mode = settings?.themeMode || 'dark';
      let isDark = mode === 'dark';
      if (mode === 'auto' && settings) {
        const hour = new Date().getHours();
        isDark = hour < settings.dayStartHour || hour >= settings.nightStartHour;
      }
      const root = document.documentElement;
      root.classList.toggle('dark', isDark);
      root.setAttribute('data-seed', settings?.colorSeed || 'blue');

      // Custom Primary Accent Hex override
      const primaryHsl =
        settings?.colorSeed === 'custom' && settings?.customPrimaryHex
          ? hexToHslString(settings.customPrimaryHex)
          : null;
      if (primaryHsl) {
        root.style.setProperty('--primary', `${primaryHsl.h} ${primaryHsl.s}% ${isDark ? Math.max(62, primaryHsl.l) : Math.min(48, primaryHsl.l)}%`);
        root.style.setProperty('--ring', `${primaryHsl.h} ${primaryHsl.s}% ${primaryHsl.l}%`);
        root.style.setProperty('--m3-secondary-container', `${primaryHsl.h} ${Math.min(75, primaryHsl.s)}% ${isDark ? 24 : 88}%`);
        root.style.setProperty('--m3-on-secondary-container', `${primaryHsl.h} ${Math.min(85, primaryHsl.s)}% ${isDark ? 90 : 18}%`);
      } else {
        root.style.removeProperty('--primary');
        root.style.removeProperty('--ring');
        root.style.removeProperty('--m3-secondary-container');
        root.style.removeProperty('--m3-on-secondary-container');
      }

      // Custom Surface Hex override
      const surfHsl = settings?.customSurfaceHex ? hexToHslString(settings.customSurfaceHex) : null;
      if (surfHsl) {
        root.style.setProperty('--background', `${surfHsl.h} ${surfHsl.s}% ${surfHsl.l}%`);
        root.style.setProperty('--card', `${surfHsl.h} ${surfHsl.s}% ${Math.min(98, surfHsl.l + (isDark ? 4 : 3))}%`);
      } else {
        root.style.removeProperty('--background');
        root.style.removeProperty('--card');
      }
    };
    applyTheme();
    const timer = window.setInterval(applyTheme, 60_000);
    return () => clearInterval(timer);
  }, [settings]);

  useEffect(() => {
    const idleSec = settings?.screensaverIdleSeconds ?? 300;
    if (idleSec <= 0 || screensaverOpen || activeTimer) return;

    let timeoutId: number;
    const resetTimer = () => {
      window.clearTimeout(timeoutId);
      timeoutId = window.setTimeout(() => {
        setScreensaverOpen(true);
      }, idleSec * 1000);
    };

    const events = ['pointerdown', 'pointermove', 'keydown', 'wheel', 'touchstart'];
    events.forEach((e) => window.addEventListener(e, resetTimer, { passive: true }));
    resetTimer();

    return () => {
      window.clearTimeout(timeoutId);
      events.forEach((e) => window.removeEventListener(e, resetTimer));
    };
  }, [settings?.screensaverIdleSeconds, screensaverOpen, activeTimer]);

  return (
    <AppStateContext.Provider
      value={{
        activeTab,
        setActiveTab,
        selectedProfileId,
        setSelectedProfileId,
        profiles,
        accounts,
        events,
        conflicts,
        routines,
        chores,
        choreApprovals,
        rewards,
        redemptions,
        starLedger,
        recipes,
        meals,
        lists,
        notes,
        countdowns,
        media,
        magicImports,
        weather,
        haEntities,
        settings,
        systemInfo,
        wsConnected,
        screensaverOpen,
        setScreensaverOpen,
        activeTimer,
        setActiveTimer,
        editingEvent,
        setEditingEvent,
        calendarWindowCenter,
        setCalendarWindowCenter,
        confettiKey,
        triggerConfetti,
        setupWizardOpen,
        setSetupWizardOpen,
        refreshScopes,
        toast,
        showToast,
      }}
    >
      {children}
    </AppStateContext.Provider>
  );
};

export function useAppState(): AppStateContextValue {
  const ctx = useContext(AppStateContext);
  if (!ctx) throw new Error('useAppState must be used within AppStateProvider');
  return ctx;
}
