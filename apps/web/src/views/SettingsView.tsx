import React, { useEffect, useState } from 'react';
import {
  Calendar,
  Cpu,
  Download,
  Globe,
  Home,
  Lock,
  Monitor,
  RefreshCw,
  Smartphone,
  Sparkles,
  Trash2,
  Users,
  Wifi,
} from 'lucide-react';
import { useAppState } from '../context/AppStateContext';
import { apiFetch } from '../lib/api';
import { IconPickerGrid, MIcon, SmartGlyph } from '../components/MaterialIcon';
import { WALLPAPER_PRESETS } from '../components/WallpaperLayer';

export const SettingsView: React.FC = () => {
  const { profiles, accounts, media, settings, systemInfo, haEntities, setSetupWizardOpen, showToast } =
    useAppState();

  const [settingsTab, setSettingsTab] = useState<'home' | 'family' | 'calendars' | 'plus' | 'advanced'>('home');

  // Household & Display
  const [householdName, setHouseholdName] = useState('');
  const [themeMode, setThemeMode] = useState<'dark' | 'light' | 'auto'>('dark');
  const [timeFormat, setTimeFormat] = useState<'12h' | '24h'>('12h');
  const [idleSec, setIdleSec] = useState(300);
  const [nightDim, setNightDim] = useState(65);
  const [dayStart, setDayStart] = useState(7);
  const [nightStart, setNightStart] = useState(22);

  // Profiles
  const [newProfileName, setNewProfileName] = useState('');
  const [newProfileAvatar, setNewProfileAvatar] = useState('ms:face');
  const [newProfileColor, setNewProfileColor] = useState('#38bdf8');
  const [newProfileRole, setNewProfileRole] = useState<'parent' | 'child' | 'member'>('member');

  // Calendar Providers
  const [icsName, setIcsName] = useState('');
  const [icsUrl, setIcsUrl] = useState('');
  const [caldavServer, setCaldavServer] = useState('https://caldav.icloud.com');
  const [caldavUser, setCaldavUser] = useState('');
  const [caldavPass, setCaldavPass] = useState('');
  const [discoveredCaldav, setDiscoveredCaldav] = useState<
    { displayName: string; url: string; color?: string }[]
  >([]);
  const [discovering, setDiscovering] = useState(false);

  const [googleClientId, setGoogleClientId] = useState('');
  const [googleClientSecret, setGoogleClientSecret] = useState('');
  const [outlookClientId, setOutlookClientId] = useState('');
  const [outlookTenantId, setOutlookTenantId] = useState('common');
  const [outlookClientSecret, setOutlookClientSecret] = useState('');

  // Weather Search
  const [cityQuery, setCityQuery] = useState('');
  const [cityResults, setCityResults] = useState<
    { name: string; admin1?: string; country?: string; latitude: number; longitude: number }[]
  >([]);

  // AI & IMAP
  const [aiProvider, setAiProvider] = useState<
    'jules_cloud' | 'none' | 'ollama' | 'gemini' | 'openai'
  >('jules_cloud');
  const [ollamaUrl, setOllamaUrl] = useState('http://127.0.0.1:11434');
  const [ollamaModel, setOllamaModel] = useState('llama3.2');
  const [detectedModels, setDetectedModels] = useState<string[]>([]);
  const [geminiModel, setGeminiModel] = useState('gemini-2.5-flash');
  const [geminiKey, setGeminiKey] = useState('');
  const [openaiBaseUrl, setOpenaiBaseUrl] = useState('https://api.openai.com/v1');
  const [openaiModel, setOpenaiModel] = useState('gpt-4o-mini');
  const [openaiKey, setOpenaiKey] = useState('');

  // Home Assistant
  const [haUrl, setHaUrl] = useState('');
  const [haToken, setHaToken] = useState('');

  // IMAP Email Magic Import
  const [imapHost, setImapHost] = useState('');
  const [imapPort, setImapPort] = useState(993);
  const [imapUser, setImapUser] = useState('');
  const [imapPass, setImapPass] = useState('');
  const [imapEnabled, setImapEnabled] = useState(false);

  // Parent PIN
  const [currentPin, setCurrentPin] = useState('');
  const [newPin, setNewPin] = useState('');

  // Plus License Activation
  const [licenseInput, setLicenseInput] = useState('');

  // Custom Wallpaper Studio
  const [wallpaperUrlInput, setWallpaperUrlInput] = useState('');
  const [draggingWallpaper, setDraggingWallpaper] = useState(false);

  // Linux Wi-Fi (when running on Mini PC / Raspberry Pi)
  const [wifiList, setWifiList] = useState<
    { ssid: string; signal: number; security: string; active: boolean }[]
  >([]);
  const [wifiPassword, setWifiPassword] = useState('');
  const [selectedSsid, setSelectedSsid] = useState('');

  useEffect(() => {
    if (!settings) return;
    setHouseholdName(settings.householdName);
    setThemeMode(settings.themeMode);
    setTimeFormat(settings.timeFormat);
    setIdleSec(settings.screensaverIdleSeconds);
    setNightDim(settings.nightDimPercent);
    setDayStart(settings.dayStartHour);
    setNightStart(settings.nightStartHour);
    setGoogleClientId(settings.googleClientId);
    setOutlookClientId(settings.outlookClientId);
    setOutlookTenantId(settings.outlookTenantId);
    setAiProvider(settings.aiProvider);
    setOllamaUrl(settings.ollamaUrl);
    setOllamaModel(settings.ollamaModel);
    setGeminiModel(settings.geminiModel);
    setOpenaiBaseUrl(settings.openaiBaseUrl);
    setOpenaiModel(settings.openaiModel);
    setHaUrl(settings.homeAssistantUrl);
    setImapHost(settings.imapHost);
    setImapPort(settings.imapPort);
    setImapUser(settings.imapUser);
    setImapEnabled(settings.imapEnabled);
  }, [settings]);

  const saveGeneralSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    await apiFetch('/api/settings', {
      method: 'PUT',
      body: JSON.stringify({
        householdName,
        themeMode,
        timeFormat,
        screensaverIdleSeconds: idleSec,
        nightDimPercent: nightDim,
        dayStartHour: dayStart,
        nightStartHour: nightStart,
      }),
    });
    showToast('Household & Display settings saved');
  };

  const addProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newProfileName.trim()) return;
    await apiFetch('/api/profiles', {
      method: 'POST',
      body: JSON.stringify({
        name: newProfileName.trim(),
        avatar: newProfileAvatar || '🙂',
        color: newProfileColor,
        role: newProfileRole,
      }),
    });
    setNewProfileName('');
    showToast('Family profile added');
  };

  const connectIcs = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!icsUrl.trim()) return;
    try {
      const res = await apiFetch<{ syncedEvents: number }>('/api/calendars/accounts/ics', {
        method: 'POST',
        body: JSON.stringify({ displayName: icsName || 'ICS Feed', url: icsUrl.trim() }),
      });
      setIcsName('');
      setIcsUrl('');
      showToast('ICS Calendar Connected', `Synced ${res.syncedEvents} event(s)`);
    } catch (err) {
      showToast('ICS Error', err instanceof Error ? err.message : String(err));
    }
  };

  const handleDiscoverCaldav = async () => {
    setDiscovering(true);
    try {
      const res = await apiFetch<{
        calendars: { displayName: string; url: string; color?: string }[];
      }>('/api/calendars/accounts/caldav/discover', {
        method: 'POST',
        body: JSON.stringify({
          serverUrl: caldavServer,
          username: caldavUser,
          password: caldavPass,
        }),
      });
      setDiscoveredCaldav(res.calendars);
      showToast(`Found ${res.calendars.length} CalDAV calendar(s)`);
    } catch (err) {
      showToast('CalDAV Discovery Failed', err instanceof Error ? err.message : String(err));
    } finally {
      setDiscovering(false);
    }
  };

  const connectCaldavCalendar = async (cal: {
    displayName: string;
    url: string;
    color?: string;
  }) => {
    try {
      const res = await apiFetch<{ syncedEvents: number }>('/api/calendars/accounts/caldav', {
        method: 'POST',
        body: JSON.stringify({
          serverUrl: caldavServer,
          username: caldavUser,
          password: caldavPass,
          calendarUrl: cal.url,
          displayName: cal.displayName,
          color: cal.color || '#f472b6',
        }),
      });
      showToast(`Connected ${cal.displayName}`, `Synced ${res.syncedEvents} event(s)`);
    } catch (err) {
      showToast('Connect Failed', err instanceof Error ? err.message : String(err));
    }
  };

  const saveOAuthAndRedirect = async (provider: 'google' | 'outlook') => {
    await apiFetch('/api/settings', {
      method: 'PUT',
      body: JSON.stringify({
        googleClientId,
        googleClientSecret: googleClientSecret || undefined,
        outlookClientId,
        outlookTenantId,
        outlookClientSecret: outlookClientSecret || undefined,
      }),
    });
    window.location.href = `/api/calendars/oauth/${provider}/start`;
  };

  const searchCity = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!cityQuery.trim()) return;
    const res = await apiFetch<typeof cityResults>(
      `/api/weather/search?q=${encodeURIComponent(cityQuery)}`
    );
    setCityResults(res);
  };

  const selectCity = async (c: (typeof cityResults)[number]) => {
    const label = [c.name, c.admin1, c.country].filter(Boolean).join(', ');
    await apiFetch('/api/settings', {
      method: 'PUT',
      body: JSON.stringify({
        weatherLat: c.latitude,
        weatherLon: c.longitude,
        weatherCity: label,
      }),
    });
    setCityResults([]);
    setCityQuery('');
    showToast('Weather location updated', label);
  };

  const saveAiConfig = async (e: React.FormEvent) => {
    e.preventDefault();
    await apiFetch('/api/settings', {
      method: 'PUT',
      body: JSON.stringify({
        aiProvider,
        ollamaUrl,
        ollamaModel,
        geminiModel,
        geminiApiKey: geminiKey || undefined,
        openaiBaseUrl,
        openaiModel,
        openaiApiKey: openaiKey || undefined,
        imapHost,
        imapPort,
        imapUser,
        imapPass: imapPass || undefined,
        imapEnabled,
      }),
    });
    setGeminiKey('');
    setOpenaiKey('');
    setImapPass('');
    showToast('AI Sidekick & Email settings saved');
  };

  const detectOllama = async () => {
    try {
      const res = await apiFetch<{ models: string[] }>(
        `/api/ai/ollama-models?url=${encodeURIComponent(ollamaUrl)}`
      );
      setDetectedModels(res.models);
      if (res.models[0]) setOllamaModel(res.models[0]);
      showToast(`Detected ${res.models.length} local Ollama model(s)`);
    } catch (err) {
      showToast('Ollama not detected', err instanceof Error ? err.message : String(err));
    }
  };

  const saveHomeAssistant = async (e: React.FormEvent) => {
    e.preventDefault();
    await apiFetch('/api/settings', {
      method: 'PUT',
      body: JSON.stringify({
        homeAssistantUrl: haUrl.trim(),
        homeAssistantToken: haToken.trim() || undefined,
      }),
    });
    setHaToken('');
    showToast('Home Assistant configuration saved');
  };

  const togglePinnedEntity = async (entityId: string) => {
    const cur = settings?.homeAssistantPinnedEntities ?? [];
    const next = cur.includes(entityId) ? cur.filter((x) => x !== entityId) : [...cur, entityId];
    await apiFetch('/api/settings', {
      method: 'PUT',
      body: JSON.stringify({ homeAssistantPinnedEntities: next }),
    });
  };

  const redirectOrigin = window.location.origin;

  return (
    <div className="space-y-5 pb-12">
      {/* Clean M3 Settings Category Tabs */}
      <div className="sticky top-0 z-20 -mx-1 px-1 py-2 bg-background/85 backdrop-blur-xl border-b border-border/50 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl md:text-2xl font-bold tracking-tight">Settings</h1>
          <p className="text-xs text-muted-foreground font-secondary">
            Simple, straightforward controls for your household display
          </p>
        </div>
        <div className="flex flex-wrap gap-1.5 p-1 rounded-full m3-surface-container border border-border/60">
          {(
            [
              { id: 'home', label: 'Home & Display', icon: 'home' },
              { id: 'family', label: 'Family', icon: 'groups' },
              { id: 'calendars', label: 'Calendars', icon: 'calendar_month' },
              { id: 'plus', label: 'Plus & Support', icon: 'workspace_premium' },
              { id: 'advanced', label: 'Advanced', icon: 'tune' },
            ] as const
          ).map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setSettingsTab(t.id)}
              className={`h-9 px-3.5 rounded-full text-xs font-semibold flex items-center gap-1.5 transition ${
                settingsTab === t.id
                  ? 'm3-pill-active shadow-sm'
                  : 'text-muted-foreground hover:text-foreground hover:bg-card/60'
              }`}
            >
              <MIcon name={t.icon} size={16} filled={settingsTab === t.id} />
              <span>{t.label}</span>
            </button>
          ))}
        </div>
      </div>

      {/* 1. MOBILE COMPANION PAIRING & APPLIANCE STATUS */}
      {settingsTab === 'home' && (
      <div className="space-y-6 animate-view-enter">
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        <div className="lg:col-span-6 bg-card border border-border rounded-2xl p-5 flex flex-col sm:flex-row items-center gap-5">
          {systemInfo?.pairingQrDataUrl && (
            <img
              src={systemInfo.pairingQrDataUrl}
              alt="Scan to pair phone"
              className="w-36 h-36 rounded-2xl border border-border shrink-0"
            />
          )}
          <div className="space-y-2 text-center sm:text-left">
            <div className="text-sm font-semibold flex items-center justify-center sm:justify-start gap-2">
              <Smartphone className="w-4 h-4 text-sky-400" /> Instant Phone Companion Pairing
            </div>
            <p className="text-xs text-muted-foreground leading-relaxed">
              Scan with your phone camera on home Wi-Fi, then tap{' '}
              <strong>Add to Home Screen</strong> to install the companion app.
            </p>
            <div className="flex flex-wrap gap-1.5 justify-center sm:justify-start">
              {systemInfo?.lanUrls.map((u) => (
                <code
                  key={u}
                  className="px-2.5 py-1 rounded-lg bg-muted text-xs font-mono text-sky-400"
                >
                  {u}
                </code>
              ))}
            </div>
          </div>
        </div>

        <div className="lg:col-span-6 bg-card border border-border rounded-3xl p-5 flex flex-col justify-between gap-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="min-w-0">
              <div className="text-sm font-bold flex items-center gap-2">
                <Monitor className="w-4 h-4 text-emerald-400 shrink-0" /> Display &amp; System
              </div>
              <div className="text-xs text-muted-foreground mt-0.5 truncate">
                Host: {systemInfo?.hostname} ({systemInfo?.platform}) ·{' '}
                {Math.round((systemInfo?.dbSizeBytes ?? 0) / 1024)} KB
              </div>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => setSetupWizardOpen(true)}
                className="h-10 px-4 rounded-full m3-pill-active text-xs font-bold flex items-center gap-1.5 whitespace-nowrap"
              >
                <MIcon name="auto_fix_high" size={16} /> Setup Guide
              </button>
              <a
                href="/api/system/backup"
                className="h-10 px-4 rounded-full bg-muted hover:bg-accent border border-border text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap"
              >
                <Download className="w-3.5 h-3.5" /> Backup
              </a>
            </div>
          </div>

          <div className="space-y-2">
            <div className="flex items-center justify-between text-xs">
              <span>Screen Brightness</span>
              <span>{systemInfo?.brightnessPercent ?? 100}%</span>
            </div>
            <input
              type="range"
              min={15}
              max={100}
              defaultValue={systemInfo?.brightnessPercent ?? 100}
              onMouseUp={(e) =>
                apiFetch('/api/system/brightness', {
                  method: 'POST',
                  body: JSON.stringify({ percent: Number((e.target as HTMLInputElement).value) }),
                })
              }
              onTouchEnd={(e) =>
                apiFetch('/api/system/brightness', {
                  method: 'POST',
                  body: JSON.stringify({ percent: Number((e.target as HTMLInputElement).value) }),
                })
              }
              className="w-full accent-sky-400"
            />
          </div>
        </div>
      </div>

      {/* 2. WALLPAPER & CUSTOM THEME STUDIO */}
      <div className="bg-card border border-border rounded-3xl p-5 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-base font-bold flex items-center gap-2">
            <MIcon name="wallpaper" filled size={20} className="text-primary" /> Wallpapers &amp; Custom Themes
          </h3>
          <button
            type="button"
            onClick={() =>
              apiFetch('/api/settings', {
                method: 'PUT',
                body: JSON.stringify({
                  colorSeed: 'blue',
                  customPrimaryHex: '',
                  customSurfaceHex: '',
                  wallpaperType: 'none',
                  wallpaperValue: '',
                }),
              }).then(() => showToast('Reset to default theme'))
            }
            className="h-9 px-3.5 rounded-full bg-muted hover:bg-accent text-xs font-semibold"
          >
            Reset Theme
          </button>
        </div>

        {/* Curated & Photo Wallpapers */}
        <div className="space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
              Display Wallpaper
            </div>
            <label className="h-9 px-3.5 rounded-full m3-surface-container hover:bg-accent border border-border text-xs font-semibold flex items-center gap-1.5 cursor-pointer whitespace-nowrap">
              <MIcon name="upload" size={16} /> Upload Custom Image
              <input
                type="file"
                accept="image/*"
                className="hidden"
                onChange={async (e) => {
                  const file = e.target.files?.[0];
                  if (!file) return;
                  const form = new FormData();
                  form.append('files', file);
                  form.append('caption', 'Wallpaper');
                  await apiFetch('/api/media/upload', { method: 'POST', body: form });
                  const latest = await apiFetch<{ id: string; mediaType: string }[]>('/api/media');
                  const firstPhoto = latest.find((x) => x.mediaType === 'photo');
                  if (firstPhoto) {
                    await apiFetch('/api/settings', {
                      method: 'PUT',
                      body: JSON.stringify({ wallpaperType: 'media', wallpaperValue: firstPhoto.id }),
                    });
                    showToast('Custom wallpaper applied');
                  }
                }}
              />
            </label>
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-4 md:grid-cols-6 gap-2.5">
            <button
              type="button"
              onClick={() =>
                apiFetch('/api/settings', {
                  method: 'PUT',
                  body: JSON.stringify({ wallpaperType: 'none', wallpaperValue: '' }),
                })
              }
              className={`h-20 rounded-2xl border flex flex-col items-center justify-center gap-1 text-xs font-semibold transition ${
                settings?.wallpaperType === 'none'
                  ? 'border-primary ring-2 ring-primary bg-muted'
                  : 'border-border bg-muted/40 hover:bg-muted'
              }`}
            >
              <MIcon name="block" size={20} />
              <span>Solid</span>
            </button>

            {WALLPAPER_PRESETS.map((wp) => {
              const active =
                settings?.wallpaperType === 'preset' && settings?.wallpaperValue === wp.id;
              return (
                <button
                  key={wp.id}
                  type="button"
                  onClick={() =>
                    apiFetch('/api/settings', {
                      method: 'PUT',
                      body: JSON.stringify({ wallpaperType: 'preset', wallpaperValue: wp.id }),
                    })
                  }
                  style={{ background: wp.preview }}
                  className={`h-20 rounded-2xl border relative overflow-hidden flex items-end p-2 text-left transition ${
                    active ? 'border-primary ring-2 ring-primary scale-[1.02]' : 'border-border/60'
                  }`}
                >
                  <span className="text-[11px] font-bold text-white drop-shadow">{wp.name}</span>
                </button>
              );
            })}
          </div>

          {media.filter((m) => m.mediaType === 'photo').length > 0 && (
            <div className="pt-1">
              <div className="text-xs text-muted-foreground mb-1.5">Or choose from your Photos:</div>
              <div className="flex gap-2 overflow-x-auto pb-1">
                {media
                  .filter((m) => m.mediaType === 'photo')
                  .slice(0, 12)
                  .map((m) => {
                    const active =
                      settings?.wallpaperType === 'media' && settings?.wallpaperValue === m.id;
                    return (
                      <button
                        key={m.id}
                        type="button"
                        onClick={() =>
                          apiFetch('/api/settings', {
                            method: 'PUT',
                            body: JSON.stringify({ wallpaperType: 'media', wallpaperValue: m.id }),
                          })
                        }
                        className={`w-24 h-16 rounded-xl overflow-hidden border shrink-0 transition ${
                          active ? 'border-primary ring-2 ring-primary' : 'border-border'
                        }`}
                      >
                        <img src={m.url} alt="" className="w-full h-full object-cover" />
                      </button>
                    );
                  })}
              </div>
            </div>
          )}

          {/* Drag & Drop, URL (Drive/Dropbox/OneDrive/Any), or AI Wallpaper */}
          <div
            onDragOver={(e) => {
              e.preventDefault();
              setDraggingWallpaper(true);
            }}
            onDragLeave={() => setDraggingWallpaper(false)}
            onDrop={async (e) => {
              e.preventDefault();
              setDraggingWallpaper(false);
              const file = e.dataTransfer.files?.[0];
              if (!file || !file.type.startsWith('image/')) return;
              const form = new FormData();
              form.append('file', file);
              const uploaded = await apiFetch<{ url: string }>('/api/media/upload', {
                method: 'POST',
                body: form,
              });
              await apiFetch('/api/settings', {
                method: 'PUT',
                body: JSON.stringify({ wallpaperType: 'custom', wallpaperValue: uploaded.url }),
              });
              showToast('Custom wallpaper applied');
            }}
            className={`p-4 rounded-2xl border-2 border-dashed transition space-y-3 ${
              draggingWallpaper ? 'border-primary bg-primary/10' : 'border-border/80 m3-surface-low'
            }`}
          >
            <div className="text-xs font-medium text-muted-foreground flex items-center gap-2">
              <MIcon name="cloud_upload" size={18} className="text-primary" />
              <span>
                Drag &amp; drop any image here, or paste a Google Drive, Dropbox, OneDrive, or direct image URL:
              </span>
            </div>

            <form
              onSubmit={async (e) => {
                e.preventDefault();
                if (!wallpaperUrlInput.trim()) return;
                try {
                  await apiFetch('/api/wallpaper/url', {
                    method: 'POST',
                    body: JSON.stringify({ url: wallpaperUrlInput.trim() }),
                  });
                  setWallpaperUrlInput('');
                  showToast('Wallpaper URL applied');
                } catch (err) {
                  showToast('Could not load URL', err instanceof Error ? err.message : String(err));
                }
              }}
              className="flex gap-2"
            >
              <input
                type="url"
                value={wallpaperUrlInput}
                onChange={(e) => setWallpaperUrlInput(e.target.value)}
                placeholder="Paste Google Drive / Dropbox / OneDrive / Image URL..."
                className="flex-1 min-w-0 h-10 px-3 rounded-xl bg-card border border-border text-xs"
              />
              <button
                type="submit"
                className="h-10 px-4 rounded-xl bg-primary text-primary-foreground text-xs font-semibold shrink-0"
              >
                Apply URL
              </button>
            </form>
          </div>

          {settings?.wallpaperType !== 'none' && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-2">
              <div>
                <div className="flex justify-between text-xs mb-1">
                  <span>Wallpaper Blur</span>
                  <span>{settings?.wallpaperBlur ?? 10}px</span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={28}
                  defaultValue={settings?.wallpaperBlur ?? 10}
                  onMouseUp={(e) =>
                    apiFetch('/api/settings', {
                      method: 'PUT',
                      body: JSON.stringify({ wallpaperBlur: Number((e.target as HTMLInputElement).value) }),
                    })
                  }
                  className="w-full accent-primary"
                />
              </div>
              <div>
                <div className="flex justify-between text-xs mb-1">
                  <span>Wallpaper Dimming</span>
                  <span>{settings?.wallpaperDim ?? 35}%</span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={85}
                  defaultValue={settings?.wallpaperDim ?? 35}
                  onMouseUp={(e) =>
                    apiFetch('/api/settings', {
                      method: 'PUT',
                      body: JSON.stringify({ wallpaperDim: Number((e.target as HTMLInputElement).value) }),
                    })
                  }
                  className="w-full accent-primary"
                />
              </div>
            </div>
          )}
        </div>

        {/* Custom Color Theme Builder */}
        <div className="pt-4 border-t border-border space-y-3">
          <div className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
            Custom Theme Palette
          </div>
          <div className="flex flex-wrap items-center gap-2.5">
            {(
              [
                { id: 'blue', label: 'Blue', hex: '#38bdf8' },
                { id: 'sage', label: 'Teal', hex: '#34d399' },
                { id: 'violet', label: 'Violet', hex: '#a78bfa' },
                { id: 'terracotta', label: 'Coral', hex: '#fb923c' },
              ] as const
            ).map((p) => (
              <button
                key={p.id}
                type="button"
                onClick={() =>
                  apiFetch('/api/settings', {
                    method: 'PUT',
                    body: JSON.stringify({ colorSeed: p.id, customPrimaryHex: '' }),
                  })
                }
                className={`h-10 px-3.5 rounded-full border flex items-center gap-2 text-xs font-semibold ${
                  settings?.colorSeed === p.id ? 'm3-pill-active border-primary' : 'bg-muted/40 border-border'
                }`}
              >
                <span className="w-4 h-4 rounded-full" style={{ backgroundColor: p.hex }} />
                {p.label}
              </button>
            ))}

            <label className="h-10 px-3.5 rounded-full border border-border bg-muted/40 hover:bg-muted flex items-center gap-2 text-xs font-semibold cursor-pointer">
              <span
                className="w-4 h-4 rounded-full border border-white/20 shrink-0"
                style={{ backgroundColor: settings?.customPrimaryHex || '#38bdf8' }}
              />
              <input
                type="color"
                value={settings?.customPrimaryHex || '#38bdf8'}
                onChange={(e) =>
                  apiFetch('/api/settings', {
                    method: 'PUT',
                    body: JSON.stringify({ colorSeed: 'custom', customPrimaryHex: e.target.value }),
                  })
                }
                className="sr-only"
              />
              Accent
            </label>

            <label className="h-10 px-3.5 rounded-full border border-border bg-muted/40 hover:bg-muted flex items-center gap-2 text-xs font-semibold cursor-pointer">
              <span
                className="w-4 h-4 rounded-full border border-white/20 shrink-0"
                style={{ backgroundColor: settings?.customSurfaceHex || '#141720' }}
              />
              <input
                type="color"
                value={settings?.customSurfaceHex || '#141720'}
                onChange={(e) =>
                  apiFetch('/api/settings', {
                    method: 'PUT',
                    body: JSON.stringify({ customSurfaceHex: e.target.value }),
                  })
                }
                className="sr-only"
              />
              Surface
            </label>
          </div>
        </div>
      </div>
      </div>
      )}

      {/* 2. FAMILY PROFILES */}
      {settingsTab === 'family' && (
      <div className="bg-card border border-border rounded-2xl p-5 space-y-4 animate-view-enter">
        <h3 className="text-base font-semibold flex items-center gap-2">
          <Users className="w-4 h-4 text-sky-400" /> Family Member Profiles
        </h3>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
          {profiles.map((p) => (
            <div
              key={p.id}
              className="p-3.5 rounded-2xl bg-muted/40 border border-border flex items-center justify-between gap-2"
            >
              <div className="flex items-center gap-3 min-w-0">
                <label
                  className="relative w-12 h-12 rounded-full flex items-center justify-center text-white shrink-0 cursor-pointer group overflow-hidden"
                  style={{ backgroundColor: p.color, boxShadow: `0 0 0 3px ${p.color}30` }}
                  title="Upload profile photo"
                >
                  <SmartGlyph value={p.avatar} size={22} />
                  <div className="absolute inset-0 bg-black/55 opacity-0 group-hover:opacity-100 flex items-center justify-center transition">
                    <MIcon name="photo_camera" size={18} />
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
                      showToast(`Updated photo for ${p.name}`);
                    }}
                  />
                </label>
                <div className="min-w-0">
                  <div className="text-sm font-bold truncate">{p.name}</div>
                  <div className="text-xs text-muted-foreground capitalize flex items-center gap-1">
                    <span>{p.role}</span>
                    <span>·</span>
                    <MIcon name="star" filled size={13} className="text-amber-400" />
                    <span>{p.starBalance}</span>
                  </div>
                </div>
              </div>
              <div className="flex items-center gap-1 shrink-0">
                <button
                  onClick={() =>
                    apiFetch(`/api/profiles/${p.id}/stars`, {
                      method: 'POST',
                      body: JSON.stringify({ delta: 5, reason: 'Bonus stars' }),
                    })
                  }
                  className="h-8 px-2.5 rounded-full bg-amber-500/15 text-amber-400 text-xs font-bold flex items-center gap-0.5"
                  title="Grant +5 bonus stars"
                >
                  +5
                  <MIcon name="star" filled size={13} />
                </button>
                {profiles.length > 1 && (
                  <button
                    onClick={() => apiFetch(`/api/profiles/${p.id}`, { method: 'DELETE' })}
                    className="w-8 h-8 rounded-full hover:bg-muted flex items-center justify-center text-muted-foreground hover:text-red-400"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                )}
              </div>
            </div>
          ))}
        </div>

        <form onSubmit={addProfile} className="space-y-3 pt-2">
          <div className="text-xs text-muted-foreground">
            Click any member&apos;s avatar above to upload their photo, or choose an icon for a new member:
          </div>
          <IconPickerGrid value={newProfileAvatar} onChange={setNewProfileAvatar} category="profile" />
          <div className="flex flex-wrap items-center gap-2.5">
            <input
              type="text"
              placeholder="Member name (e.g. Omar, Sarah, Leo)"
              value={newProfileName}
              onChange={(e) => setNewProfileName(e.target.value)}
              className="flex-1 min-w-[200px] h-11 px-4 rounded-2xl bg-muted/60 border border-border text-sm"
            />
            <select
              value={newProfileRole}
              onChange={(e) => setNewProfileRole(e.target.value as typeof newProfileRole)}
              className="h-11 px-4 min-w-[120px] rounded-2xl bg-muted/60 border border-border text-sm"
            >
              <option value="parent">Parent</option>
              <option value="child">Child</option>
              <option value="member">Member</option>
            </select>
            <label
              className="w-11 h-11 rounded-full border-2 border-border flex items-center justify-center cursor-pointer shrink-0"
              style={{ backgroundColor: newProfileColor }}
              title="Pick member color"
            >
              <input
                type="color"
                value={newProfileColor}
                onChange={(e) => setNewProfileColor(e.target.value)}
                className="sr-only"
              />
            </label>
            <button
              type="submit"
              className="h-11 px-6 rounded-full bg-primary text-primary-foreground text-xs font-bold whitespace-nowrap"
            >
              + Add Member
            </button>
          </div>
        </form>
      </div>
      )}

      {/* 3. ALL CALENDAR PROVIDERS HUB */}
      {settingsTab === 'calendars' && (
      <div className="bg-card border border-border rounded-2xl p-5 space-y-5 animate-view-enter">
        <h3 className="text-base font-semibold flex items-center gap-2">
          <Calendar className="w-4 h-4 text-violet-400" /> Connected Calendar Accounts (Google, Apple iCloud, Outlook, ICS)
        </h3>

        {/* Active Accounts */}
        {accounts.length > 0 && (
          <div className="space-y-2">
            {accounts.map((acc) => (
              <div
                key={acc.id}
                className="p-3.5 rounded-xl bg-muted/40 border border-border flex flex-wrap items-center justify-between gap-3"
              >
                <div className="flex items-center gap-3">
                  <input
                    type="checkbox"
                    checked={acc.enabled}
                    onChange={(e) =>
                      apiFetch(`/api/calendars/accounts/${acc.id}`, {
                        method: 'PATCH',
                        body: JSON.stringify({ enabled: e.target.checked }),
                      })
                    }
                  />
                  <span
                    className="w-3 h-3 rounded-full"
                    style={{ backgroundColor: acc.color }}
                  />
                  <div>
                    <div className="text-sm font-semibold">
                      {acc.displayName}{' '}
                      <span className="text-[11px] uppercase px-2 py-0.5 rounded bg-muted text-muted-foreground ml-1">
                        {acc.provider} {acc.readOnly ? '· read-only' : '· 2-way'}
                      </span>
                    </div>
                    <div className="text-xs text-muted-foreground">
                      {acc.lastError ? (
                        <span className="text-red-400">Error: {acc.lastError}</span>
                      ) : acc.lastSyncedAt ? (
                        `Last synced ${new Date(acc.lastSyncedAt).toLocaleTimeString()}`
                      ) : (
                        'Ready to sync'
                      )}
                    </div>
                  </div>
                </div>

                <div className="flex items-center gap-2">
                  <select
                    value={acc.defaultProfileId || ''}
                    onChange={(e) =>
                      apiFetch(`/api/calendars/accounts/${acc.id}`, {
                        method: 'PATCH',
                        body: JSON.stringify({ defaultProfileId: e.target.value || null }),
                      })
                    }
                    className="h-9 px-2.5 rounded-lg bg-card border border-border text-xs"
                  >
                    <option value="">All Members</option>
                    {profiles.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.avatar} {p.name}
                      </option>
                    ))}
                  </select>
                  <button
                    onClick={() =>
                      apiFetch(`/api/calendars/accounts/${acc.id}/sync`, { method: 'POST' }).then(
                        () => showToast(`Synced ${acc.displayName}`)
                      )
                    }
                    className="h-9 px-3 rounded-lg bg-card border border-border text-xs flex items-center gap-1"
                  >
                    <RefreshCw className="w-3.5 h-3.5" /> Sync
                  </button>
                  <button
                    onClick={() =>
                      apiFetch(`/api/calendars/accounts/${acc.id}`, { method: 'DELETE' })
                    }
                    className="w-9 h-9 rounded-lg hover:bg-muted flex items-center justify-center text-muted-foreground hover:text-red-400"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 pt-2">
          {/* Provider A: Instant ICS / WebCal */}
          <form onSubmit={connectIcs} className="p-4 rounded-xl bg-muted/30 border border-border space-y-2.5">
            <div className="text-xs font-semibold uppercase tracking-wider text-sky-400">
              1. Instant ICS / WebCal Feed (Zero API Key)
            </div>
            <input
              type="text"
              placeholder="Label (e.g. School District, Sports Schedule)"
              value={icsName}
              onChange={(e) => setIcsName(e.target.value)}
              className="w-full h-10 px-3 rounded-lg bg-card border border-border text-xs"
            />
            <div className="flex gap-2">
              <input
                type="text"
                placeholder="https://... or webcal://... (.ics link)"
                value={icsUrl}
                onChange={(e) => setIcsUrl(e.target.value)}
                className="flex-1 h-10 px-3 rounded-lg bg-card border border-border text-xs font-mono"
              />
              <button
                type="submit"
                className="h-10 px-4 rounded-lg bg-primary text-primary-foreground text-xs font-medium"
              >
                Connect
              </button>
            </div>
          </form>

          {/* Provider B: Apple iCloud / CalDAV 2-Way */}
          <div className="p-4 rounded-2xl bg-muted/30 border border-border space-y-2.5">
            <div className="text-xs font-semibold uppercase tracking-wider text-pink-400">
              2. Apple iCloud / CalDAV (Two-Way Sync)
            </div>
            <input
              type="text"
              value={caldavServer}
              onChange={(e) => setCaldavServer(e.target.value)}
              placeholder="https://caldav.icloud.com"
              className="w-full h-10 px-3.5 rounded-xl bg-card border border-border text-xs"
            />
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <input
                type="text"
                value={caldavUser}
                onChange={(e) => setCaldavUser(e.target.value)}
                placeholder="Apple ID Email"
                className="h-10 px-3.5 rounded-xl bg-card border border-border text-xs"
              />
              <input
                type="password"
                value={caldavPass}
                onChange={(e) => setCaldavPass(e.target.value)}
                placeholder="App-Specific Password"
                className="h-10 px-3.5 rounded-xl bg-card border border-border text-xs"
              />
            </div>
            <button
              type="button"
              disabled={discovering}
              onClick={handleDiscoverCaldav}
              className="h-10 px-4 rounded-lg bg-primary text-primary-foreground text-xs font-medium"
            >
              {discovering ? 'Discovering...' : 'Discover iCloud / CalDAV Calendars'}
            </button>
            {discoveredCaldav.length > 0 && (
              <div className="space-y-1.5 pt-2">
                {discoveredCaldav.map((c) => (
                  <div
                    key={c.url}
                    className="flex items-center justify-between p-2 rounded-lg bg-card border border-border text-xs"
                  >
                    <span>{c.displayName}</span>
                    <button
                      type="button"
                      onClick={() => connectCaldavCalendar(c)}
                      className="px-2.5 py-1 rounded bg-emerald-500/20 text-emerald-300 font-medium"
                    >
                      + Add 2-Way
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Provider C: Google Calendar OAuth2 */}
          <div className="p-4 rounded-xl bg-muted/30 border border-border space-y-2.5">
            <div className="text-xs font-semibold uppercase tracking-wider text-emerald-400">
              3. Google Calendar (2-Way OAuth2)
            </div>
            <p className="text-[11px] text-muted-foreground">
              Redirect URI:{' '}
              <code className="font-mono">{redirectOrigin}/api/calendars/oauth/google/callback</code>
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <input
                type="text"
                placeholder="Google OAuth Client ID"
                value={googleClientId}
                onChange={(e) => setGoogleClientId(e.target.value)}
                className="h-10 px-3 rounded-lg bg-card border border-border text-xs"
              />
              <input
                type="password"
                placeholder={
                  settings?.hasGoogleSecret ? 'Secret saved (enter to replace)' : 'Google Client Secret'
                }
                value={googleClientSecret}
                onChange={(e) => setGoogleClientSecret(e.target.value)}
                className="h-10 px-3 rounded-lg bg-card border border-border text-xs"
              />
            </div>
            <button
              type="button"
              onClick={() => saveOAuthAndRedirect('google')}
              className="h-10 px-4 rounded-lg bg-primary text-primary-foreground text-xs font-medium"
            >
              Save &amp; Connect Google Account
            </button>
          </div>

          {/* Provider D: Microsoft Outlook / 365 Graph OAuth2 */}
          <div className="p-4 rounded-2xl bg-muted/30 border border-border space-y-2.5">
            <div className="text-xs font-semibold uppercase tracking-wider text-blue-400">
              4. Microsoft Outlook / 365 (Two-Way Sync)
            </div>
            <p className="text-[11px] text-muted-foreground break-all">
              Redirect URI: {redirectOrigin}/api/calendars/oauth/outlook/callback
            </p>
            <input
              type="text"
              placeholder="Azure App Client ID"
              value={outlookClientId}
              onChange={(e) => setOutlookClientId(e.target.value)}
              className="w-full h-10 px-3.5 rounded-xl bg-card border border-border text-xs"
            />
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <input
                type="text"
                placeholder="Tenant ID (common)"
                value={outlookTenantId}
                onChange={(e) => setOutlookTenantId(e.target.value)}
                className="h-10 px-3.5 rounded-xl bg-card border border-border text-xs"
              />
              <input
                type="password"
                placeholder={
                  settings?.hasOutlookSecret ? 'Secret saved (replace)' : 'Azure Client Secret'
                }
                value={outlookClientSecret}
                onChange={(e) => setOutlookClientSecret(e.target.value)}
                className="h-10 px-3.5 rounded-xl bg-card border border-border text-xs"
              />
            </div>
            <button
              type="button"
              onClick={() => saveOAuthAndRedirect('outlook')}
              className="h-10 px-4 rounded-lg bg-primary text-primary-foreground text-xs font-medium"
            >
              Save &amp; Connect Outlook Account
            </button>
          </div>
        </div>
      </div>
      )}

      {/* 4. HOUSEHOLD THEME, NIGHT MODE & WEATHER */}
      {settingsTab === 'home' && (
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5 animate-view-enter">
        <form
          onSubmit={saveGeneralSettings}
          className="bg-card border border-border rounded-2xl p-5 space-y-4"
        >
          <h3 className="text-base font-semibold flex items-center gap-2">
            <Monitor className="w-4 h-4 text-sky-400" /> Display, Theme &amp; Sleep Schedule
          </h3>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="text-xs text-muted-foreground block mb-1">Household Name</label>
              <input
                type="text"
                value={householdName}
                onChange={(e) => setHouseholdName(e.target.value)}
                className="w-full h-10 px-3 rounded-xl bg-muted/60 border border-border text-xs"
              />
            </div>
            <div>
              <label className="text-xs text-muted-foreground block mb-1">Visual Theme</label>
              <select
                value={themeMode}
                onChange={(e) => setThemeMode(e.target.value as typeof themeMode)}
                className="w-full h-10 px-3 rounded-xl bg-muted/60 border border-border text-xs"
              >
                <option value="dark">Minimalist Dark Mode</option>
                <option value="light">Warm Daylight Mode</option>
                <option value="auto">Auto Day / Night Switch</option>
              </select>
            </div>
            <div>
              <label className="text-xs text-muted-foreground block mb-1">
                Photo Frame Idle Timeout (seconds, 0 = off)
              </label>
              <input
                type="number"
                min={0}
                value={idleSec}
                onChange={(e) => setIdleSec(Number(e.target.value))}
                className="w-full h-10 px-3 rounded-xl bg-muted/60 border border-border text-xs"
              />
            </div>
            <div>
              <label className="text-xs text-muted-foreground block mb-1">Clock Format</label>
              <select
                value={timeFormat}
                onChange={(e) => setTimeFormat(e.target.value as typeof timeFormat)}
                className="w-full h-10 px-3 rounded-xl bg-muted/60 border border-border text-xs"
              >
                <option value="12h">12-Hour (4:30 PM)</option>
                <option value="24h">24-Hour (16:30)</option>
              </select>
            </div>
            <div>
              <label className="text-xs text-muted-foreground block mb-1">
                Day Starts Hour (0–23)
              </label>
              <input
                type="number"
                min={0}
                max={23}
                value={dayStart}
                onChange={(e) => setDayStart(Number(e.target.value))}
                className="w-full h-10 px-3 rounded-xl bg-muted/60 border border-border text-xs"
              />
            </div>
            <div>
              <label className="text-xs text-muted-foreground block mb-1">
                Night Dimming Starts Hour (0–23)
              </label>
              <input
                type="number"
                min={0}
                max={23}
                value={nightStart}
                onChange={(e) => setNightStart(Number(e.target.value))}
                className="w-full h-10 px-3 rounded-xl bg-muted/60 border border-border text-xs"
              />
            </div>
          </div>
          <button
            type="submit"
            className="h-10 px-5 rounded-xl bg-primary text-primary-foreground text-xs font-medium"
          >
            Save Display Preferences
          </button>
        </form>

        <div className="bg-card border border-border rounded-2xl p-5 space-y-4">
          <h3 className="text-base font-semibold flex items-center gap-2">
            <Globe className="w-4 h-4 text-emerald-400" /> Weather Location &amp; Parent PIN
          </h3>
          <div className="text-xs text-muted-foreground">
            Current Weather Location: <strong>{settings?.weatherCity}</strong>
          </div>
          <form onSubmit={searchCity} className="flex gap-2">
            <input
              type="text"
              placeholder="Search city or postal code..."
              value={cityQuery}
              onChange={(e) => setCityQuery(e.target.value)}
              className="flex-1 h-10 px-3 rounded-xl bg-muted/60 border border-border text-xs"
            />
            <button
              type="submit"
              className="h-10 px-4 rounded-xl bg-muted hover:bg-accent border border-border text-xs font-medium"
            >
              Search
            </button>
          </form>
          {cityResults.length > 0 && (
            <div className="space-y-1">
              {cityResults.map((c, i) => (
                <button
                  key={i}
                  onClick={() => selectCity(c)}
                  className="w-full text-left px-3 py-2 rounded-lg bg-muted/50 hover:bg-accent text-xs"
                >
                  {[c.name, c.admin1, c.country].filter(Boolean).join(', ')}
                </button>
              ))}
            </div>
          )}

          <div className="pt-3 border-t border-border space-y-2">
            <div className="text-xs font-semibold flex items-center gap-1.5">
              <Lock className="w-3.5 h-3.5 text-amber-400" /> Parent Approval PIN{' '}
              {settings?.hasParentPin ? '(Active)' : '(Not Set)'}
            </div>
            <div className="flex gap-2">
              {settings?.hasParentPin && (
                <input
                  type="password"
                  placeholder="Current PIN"
                  value={currentPin}
                  onChange={(e) => setCurrentPin(e.target.value)}
                  className="w-28 h-10 px-3 rounded-xl bg-muted/60 border border-border text-xs"
                />
              )}
              <input
                type="password"
                placeholder="New 4-digit PIN (blank to clear)"
                value={newPin}
                onChange={(e) => setNewPin(e.target.value)}
                className="flex-1 h-10 px-3 rounded-xl bg-muted/60 border border-border text-xs"
              />
              <button
                type="button"
                onClick={async () => {
                  try {
                    await apiFetch('/api/settings/pin', {
                      method: 'POST',
                      body: JSON.stringify({ currentPin, newPin }),
                    });
                    setCurrentPin('');
                    setNewPin('');
                    showToast('Parent PIN updated');
                  } catch (err) {
                    showToast('PIN Error', err instanceof Error ? err.message : String(err));
                  }
                }}
                className="h-10 px-4 rounded-xl bg-primary text-primary-foreground text-xs font-medium"
              >
                Save PIN
              </button>
            </div>
          </div>
        </div>
      </div>
      )}

      {/* 5. AI ENGINE & HOME ASSISTANT */}
      {settingsTab === 'advanced' && (
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5 animate-view-enter">
        <form
          onSubmit={saveAiConfig}
          className="bg-card border border-border rounded-2xl p-5 space-y-3"
        >
          <h3 className="text-base font-semibold flex items-center gap-2">
            <Sparkles className="w-4 h-4 text-violet-400" /> Jules AI &amp; Email Import
          </h3>
          <select
            value={aiProvider}
            onChange={(e) => setAiProvider(e.target.value as typeof aiProvider)}
            className="w-full h-10 px-3 rounded-xl bg-muted/60 border border-border text-xs"
          >
            <option value="jules_cloud">Jules Cloud AI (Always Free · Zero Setup)</option>
            <option value="gemini">Google Gemini (Custom Key)</option>
            <option value="openai">OpenAI / Compatible (Custom Key)</option>
            <option value="ollama">Local Ollama</option>
            <option value="none">Offline Parser Only</option>
          </select>

          {aiProvider === 'jules_cloud' && (
            <div className="p-3 rounded-xl bg-emerald-500/10 border border-emerald-500/20 text-xs text-emerald-400">
              Jules Cloud AI is active and free — no API keys, local servers, or setup needed.
            </div>
          )}

          {aiProvider === 'ollama' && (
            <div className="space-y-2">
              <div className="flex gap-2">
                <input
                  type="text"
                  value={ollamaUrl}
                  onChange={(e) => setOllamaUrl(e.target.value)}
                  placeholder="http://127.0.0.1:11434"
                  className="flex-1 h-10 px-3 rounded-xl bg-muted/60 border border-border text-xs font-mono"
                />
                <button
                  type="button"
                  onClick={detectOllama}
                  className="h-10 px-3 rounded-xl bg-muted hover:bg-accent border border-border text-xs"
                >
                  Detect Models
                </button>
              </div>
              {detectedModels.length > 0 ? (
                <select
                  value={ollamaModel}
                  onChange={(e) => setOllamaModel(e.target.value)}
                  className="w-full h-10 px-3 rounded-xl bg-muted/60 border border-border text-xs"
                >
                  {detectedModels.map((m) => (
                    <option key={m} value={m}>
                      {m}
                    </option>
                  ))}
                </select>
              ) : (
                <input
                  type="text"
                  value={ollamaModel}
                  onChange={(e) => setOllamaModel(e.target.value)}
                  placeholder="Model name (e.g. llama3.2, qwen2.5-vl)"
                  className="w-full h-10 px-3 rounded-xl bg-muted/60 border border-border text-xs font-mono"
                />
              )}
            </div>
          )}

          {aiProvider === 'gemini' && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <input
                type="text"
                value={geminiModel}
                onChange={(e) => setGeminiModel(e.target.value)}
                placeholder="gemini-2.5-flash"
                className="h-10 px-3 rounded-xl bg-muted/60 border border-border text-xs font-mono"
              />
              <input
                type="password"
                value={geminiKey}
                onChange={(e) => setGeminiKey(e.target.value)}
                placeholder={settings?.hasGeminiKey ? 'API Key saved (replace)' : 'Gemini API Key'}
                className="h-10 px-3 rounded-xl bg-muted/60 border border-border text-xs"
              />
            </div>
          )}

          {aiProvider === 'openai' && (
            <div className="space-y-2">
              <input
                type="text"
                value={openaiBaseUrl}
                onChange={(e) => setOpenaiBaseUrl(e.target.value)}
                placeholder="https://api.openai.com/v1"
                className="w-full h-10 px-3 rounded-xl bg-muted/60 border border-border text-xs font-mono"
              />
              <div className="grid grid-cols-2 gap-2">
                <input
                  type="text"
                  value={openaiModel}
                  onChange={(e) => setOpenaiModel(e.target.value)}
                  placeholder="gpt-4o-mini"
                  className="h-10 px-3 rounded-xl bg-muted/60 border border-border text-xs font-mono"
                />
                <input
                  type="password"
                  value={openaiKey}
                  onChange={(e) => setOpenaiKey(e.target.value)}
                  placeholder={settings?.hasOpenaiKey ? 'Key saved (replace)' : 'API Key'}
                  className="h-10 px-3 rounded-xl bg-muted/60 border border-border text-xs"
                />
              </div>
            </div>
          )}

          <div className="pt-3 border-t border-border space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold">Forwarded Email Magic Import (IMAP)</span>
              <label className="flex items-center gap-1.5 text-xs cursor-pointer">
                <input
                  type="checkbox"
                  checked={imapEnabled}
                  onChange={(e) => setImapEnabled(e.target.checked)}
                />
                Enabled
              </label>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <input
                type="text"
                value={imapHost}
                onChange={(e) => setImapHost(e.target.value)}
                placeholder="IMAP Host (e.g. imap.gmail.com)"
                className="h-10 px-3 rounded-xl bg-muted/60 border border-border text-xs font-mono"
              />
              <input
                type="number"
                value={imapPort}
                onChange={(e) => setImapPort(Number(e.target.value))}
                placeholder="993"
                className="h-10 px-3 rounded-xl bg-muted/60 border border-border text-xs font-mono"
              />
              <input
                type="text"
                value={imapUser}
                onChange={(e) => setImapUser(e.target.value)}
                placeholder="Dedicated inbox email"
                className="h-10 px-3 rounded-xl bg-muted/60 border border-border text-xs"
              />
              <input
                type="password"
                value={imapPass}
                onChange={(e) => setImapPass(e.target.value)}
                placeholder={settings?.hasImapPass ? 'App password saved (replace)' : 'IMAP App Password'}
                className="h-10 px-3 rounded-xl bg-muted/60 border border-border text-xs"
              />
            </div>
          </div>

          <button
            type="submit"
            className="h-10 px-5 rounded-xl bg-primary text-primary-foreground text-xs font-medium"
          >
            Save AI &amp; Email Configuration
          </button>
        </form>

        <form
          onSubmit={saveHomeAssistant}
          className="bg-card border border-border rounded-2xl p-5 space-y-3"
        >
          <h3 className="text-base font-semibold flex items-center gap-2">
            <Home className="w-4 h-4 text-amber-400" /> Home Assistant Smart Home Bridge
          </h3>
          <input
            type="text"
            value={haUrl}
            onChange={(e) => setHaUrl(e.target.value)}
            placeholder="http://homeassistant.local:8123"
            className="w-full h-10 px-3 rounded-xl bg-muted/60 border border-border text-xs font-mono"
          />
          <input
            type="password"
            value={haToken}
            onChange={(e) => setHaToken(e.target.value)}
            placeholder={
              settings?.hasHomeAssistantToken
                ? 'Long-Lived Token saved (enter to replace)'
                : 'Home Assistant Long-Lived Access Token'
            }
            className="w-full h-10 px-3 rounded-xl bg-muted/60 border border-border text-xs"
          />
          <button
            type="submit"
            className="h-10 px-5 rounded-xl bg-primary text-primary-foreground text-xs font-medium"
          >
            Save Home Assistant
          </button>

          {haEntities.length > 0 && (
            <div className="pt-2 space-y-1.5 max-h-36 overflow-y-auto">
              <div className="text-xs text-muted-foreground">Pin tiles to Overview screen:</div>
              <div className="flex flex-wrap gap-1.5">
                {haEntities.slice(0, 24).map((e) => {
                  const pinned = settings?.homeAssistantPinnedEntities.includes(e.entityId);
                  return (
                    <button
                      key={e.entityId}
                      type="button"
                      onClick={() => togglePinnedEntity(e.entityId)}
                      className={`px-2.5 py-1 rounded-lg text-[11px] border ${
                        pinned
                          ? 'bg-amber-400/20 border-amber-400 text-foreground'
                          : 'bg-muted/40 border-border text-muted-foreground'
                      }`}
                    >
                      {e.friendlyName}
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </form>
      </div>
      )}

      {/* 6. FAMILYOS PLUS & SUPPORT */}
      {settingsTab === 'plus' && (
      <div className="bg-card border border-border rounded-2xl p-5 space-y-4 animate-view-enter">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-base font-semibold flex items-center gap-2">
              <Sparkles className="w-4 h-4 text-amber-400" /> FamilyOS Plus
            </h3>
            <p className="text-xs text-muted-foreground mt-0.5">
              Ad-free household display, unlimited Jules AI, and multi-room device mesh.
            </p>
          </div>
          <span
            className={`px-3 py-1 rounded-full text-xs font-semibold ${
              settings?.proUnlocked
                ? 'bg-emerald-500/15 text-emerald-400'
                : 'bg-sky-500/15 text-sky-400'
            }`}
          >
            {settings?.proUnlocked
              ? `Plus Active (${settings.proPlan === 'lifetime' ? 'Lifetime' : 'Monthly'})`
              : 'Free Edition'}
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {!settings?.proUnlocked && settings?.proCheckoutUrl && (
            <a
              href={settings.proCheckoutUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="h-10 px-5 rounded-full bg-primary text-primary-foreground text-xs font-semibold flex items-center gap-1.5 hover:brightness-110 transition"
            >
              Upgrade to FamilyOS Plus
            </a>
          )}
          {settings?.donationUrl && (
            <a
              href={settings.donationUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="h-10 px-4 rounded-full bg-muted hover:bg-accent text-xs font-semibold flex items-center gap-1.5 transition"
            >
              {settings.donationLabel || 'Support FamilyOS'}
            </a>
          )}
        </div>

        {/* Clean License Activation */}
        <div className="flex flex-wrap gap-2 pt-1">
          <input
            type="text"
            value={licenseInput}
            onChange={(e) => setLicenseInput(e.target.value.toUpperCase())}
            placeholder="Already have a Plus key? FMOS-XXXX-XXXX-XXXXXXXX"
            className="flex-1 min-w-[220px] h-10 px-3 rounded-xl bg-muted/60 border border-border text-xs font-mono"
          />
          <button
            type="button"
            onClick={async () => {
              try {
                await apiFetch('/api/monetization/activate', {
                  method: 'POST',
                  body: JSON.stringify({ licenseKey: licenseInput }),
                });
                setLicenseInput('');
                showToast('FamilyOS Plus unlocked', 'Ads disabled across all devices');
              } catch (err) {
                showToast('Invalid license key', err instanceof Error ? err.message : String(err));
              }
            }}
            className="h-10 px-4 rounded-xl bg-primary text-primary-foreground text-xs font-semibold"
          >
            Activate
          </button>
          {settings?.proUnlocked && (
            <button
              type="button"
              onClick={async () => {
                await apiFetch('/api/monetization/deactivate', { method: 'POST' });
                showToast('Switched to Free tier');
              }}
              className="h-10 px-4 rounded-xl bg-muted hover:bg-accent text-xs font-medium"
            >
              Switch to Free
            </button>
          )}
        </div>
      </div>
      )}

      {/* 7. LINUX APPLIANCE HARDWARE CONTROLS (SHOWN WHEN DEPLOYED ON MINI PC / PI) */}
      {settingsTab === 'advanced' && systemInfo?.isLinuxAppliance && (
        <div className="bg-card border border-border rounded-2xl p-5 space-y-4">
          <h3 className="text-base font-semibold flex items-center gap-2">
            <Cpu className="w-4 h-4 text-sky-400" /> Linux Appliance Hardware Controls (Wi-Fi &amp; Orientation)
          </h3>
          <div className="flex flex-wrap items-center gap-2">
            {(['normal', 'right', 'inverted', 'left'] as const).map((rot) => (
              <button
                key={rot}
                onClick={() =>
                  apiFetch('/api/system/rotation', {
                    method: 'POST',
                    body: JSON.stringify({ rotation: rot }),
                  })
                }
                className="h-10 px-3.5 rounded-xl bg-muted hover:bg-accent text-xs capitalize"
              >
                Rotate: {rot}
              </button>
            ))}
            <button
              onClick={() =>
                apiFetch<typeof wifiList>('/api/system/wifi').then(setWifiList)
              }
              className="h-10 px-4 rounded-xl bg-primary text-primary-foreground text-xs font-medium flex items-center gap-1.5"
            >
              <Wifi className="w-4 h-4" /> Scan Wi-Fi
            </button>
          </div>

          {wifiList.length > 0 && (
            <div className="flex flex-wrap gap-2 items-center">
              <select
                value={selectedSsid}
                onChange={(e) => setSelectedSsid(e.target.value)}
                className="h-10 px-3 rounded-xl bg-muted border border-border text-xs"
              >
                <option value="">Select Wi-Fi SSID</option>
                {wifiList.map((w) => (
                  <option key={w.ssid} value={w.ssid}>
                    {w.ssid} ({w.signal}% {w.active ? '· Connected' : ''})
                  </option>
                ))}
              </select>
              <input
                type="password"
                placeholder="Wi-Fi Password"
                value={wifiPassword}
                onChange={(e) => setWifiPassword(e.target.value)}
                className="h-10 px-3 rounded-xl bg-muted border border-border text-xs"
              />
              <button
                onClick={() =>
                  apiFetch('/api/system/wifi/connect', {
                    method: 'POST',
                    body: JSON.stringify({ ssid: selectedSsid, password: wifiPassword }),
                  }).then(() => showToast('Wi-Fi Connected'))
                }
                className="h-10 px-4 rounded-xl bg-emerald-500 text-zinc-950 text-xs font-semibold"
              >
                Join
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
