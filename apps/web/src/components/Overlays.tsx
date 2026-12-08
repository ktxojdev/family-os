import React, { useEffect, useMemo, useState } from 'react';
import { format, parseISO } from 'date-fns';
import {
  Calendar,
  Clock,
  CloudSun,
  MapPin,
  Pause,
  Play,
  Plus,
  RotateCcw,
  Trash2,
  X,
} from 'lucide-react';
import { useAppState } from '../context/AppStateContext';
import { apiFetch, playTimerCompleteChime } from '../lib/api';
import { MIcon, SmartGlyph } from './MaterialIcon';
import { AuroraBackground } from './ReactBits';

// ============================================================================
// 1. AMBIENT PHOTO & VIDEO WAKE SCREEN (SMOOTH SPRING WAKE/SLEEP TRANSITION)
// ============================================================================
export const ScreensaverOverlay: React.FC = () => {
  const { screensaverOpen, setScreensaverOpen, media, weather, events, settings } = useAppState();
  const [index, setIndex] = useState(0);
  const [now, setNow] = useState(() => new Date());

  useEffect(() => {
    if (!screensaverOpen) return;
    const t = setInterval(() => setNow(new Date()), 1000);
    return () => clearInterval(t);
  }, [screensaverOpen]);

  useEffect(() => {
    if (!screensaverOpen || media.length <= 1) return;
    const slideMs = Math.max(5, settings?.screensaverSlideSeconds ?? 12) * 1000;
    const t = setInterval(() => {
      setIndex((i) => (i + 1) % media.length);
    }, slideMs);
    return () => clearInterval(t);
  }, [screensaverOpen, media.length, settings?.screensaverSlideSeconds]);

  const upcomingEvent = useMemo(() => {
    const nowIso = now.toISOString();
    return events.find((e) => e.endAt >= nowIso);
  }, [events, now]);

  const currentMedia = media[index % Math.max(1, media.length)];
  const timePattern = settings?.timeFormat === '24h' ? 'HH:mm' : 'h:mm';

  return (
    <div
      onClick={() => screensaverOpen && setScreensaverOpen(false)}
      style={{
        transition:
          'opacity 560ms cubic-bezier(0.22, 1, 0.36, 1), transform 620ms cubic-bezier(0.22, 1, 0.36, 1), filter 560ms cubic-bezier(0.22, 1, 0.36, 1)',
      }}
      className={`fixed inset-0 z-50 bg-zinc-950 text-white overflow-hidden select-none flex flex-col justify-between ${
        screensaverOpen
          ? 'opacity-100 scale-100 blur-0 pointer-events-auto cursor-pointer'
          : 'opacity-0 scale-105 blur-md pointer-events-none'
      }`}
    >
      {currentMedia ? (
        <div className="absolute inset-0 overflow-hidden">
          {currentMedia.mediaType === 'video' ? (
            <video
              key={currentMedia.id}
              src={currentMedia.url}
              autoPlay
              muted
              loop
              playsInline
              className="w-full h-full object-cover opacity-85"
            />
          ) : (
            <img
              key={currentMedia.id}
              src={currentMedia.url}
              alt={currentMedia.caption}
              className="w-full h-full object-cover animate-kenburns opacity-85"
            />
          )}
          <div className="absolute inset-0 bg-gradient-to-t from-black/85 via-black/15 to-black/45" />
        </div>
      ) : (
        <div className="absolute inset-0 bg-zinc-950">
          <AuroraBackground className="opacity-90" />
        </div>
      )}

      <div
        className={`relative z-10 p-8 flex items-center justify-between transition-all duration-700 ${
          screensaverOpen ? 'translate-y-0 opacity-100' : '-translate-y-4 opacity-0'
        }`}
      >
        <div className="text-xs uppercase tracking-[0.22em] text-zinc-300 font-medium flex items-center gap-2">
          <MIcon name="touch_app" size={16} />
          {settings?.householdName || 'FamilyOS'} · Tap anywhere to wake
        </div>
        {weather && (
          <div className="flex items-center gap-3 px-4 py-2 rounded-full bg-black/45 backdrop-blur-xl border border-white/15">
            <MIcon name="partly_cloudy_day" filled size={22} className="text-sky-300" />
            <span className="text-lg font-semibold">{weather.temperature}°</span>
            <span className="text-sm text-zinc-300 font-secondary">{weather.conditionLabel}</span>
          </div>
        )}
      </div>

      <div
        className={`relative z-10 p-10 flex flex-col md:flex-row md:items-end justify-between gap-6 transition-all duration-700 delay-75 ${
          screensaverOpen ? 'translate-y-0 opacity-100' : 'translate-y-6 opacity-0'
        }`}
      >
        <div>
          <div className="text-7xl md:text-8xl font-light tracking-tight tabular-nums">
            {format(now, timePattern)}
            {settings?.timeFormat !== '24h' && (
              <span className="text-2xl ml-2 text-zinc-400 font-normal">{format(now, 'a')}</span>
            )}
          </div>
          <div className="text-xl md:text-2xl text-zinc-300 mt-1 font-normal">
            {format(now, 'EEEE, MMMM d')}
          </div>
          {currentMedia?.caption && (
            <div className="text-sm text-zinc-400 mt-3 max-w-xl font-secondary">
              {currentMedia.caption}
            </div>
          )}
        </div>

        {upcomingEvent && (
          <div className="px-5 py-4 rounded-[24px] bg-black/50 backdrop-blur-xl border border-white/15 max-w-sm">
            <div className="text-xs uppercase tracking-wider text-zinc-400 mb-1">Up Next</div>
            <div className="font-semibold text-base truncate">{upcomingEvent.title}</div>
            <div className="text-sm text-zinc-300 mt-0.5 font-secondary">
              {upcomingEvent.allDay
                ? 'All Day'
                : `${format(parseISO(upcomingEvent.startAt), 'EEE h:mm a')}`}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};

// ============================================================================
// 2. INTERACTIVE FULLSCREEN VISUAL TIMER (SKYLIGHT BUDDY STYLE)
// ============================================================================
export const VisualTimerModal: React.FC = () => {
  const { activeTimer, setActiveTimer } = useAppState();
  const [remaining, setRemaining] = useState(0);
  const [running, setRunning] = useState(true);
  const [total, setTotal] = useState(60);

  useEffect(() => {
    if (activeTimer) {
      setTotal(activeTimer.totalSeconds);
      setRemaining(activeTimer.totalSeconds);
      setRunning(true);
    }
  }, [activeTimer]);

  useEffect(() => {
    if (!activeTimer || !running || remaining <= 0) return;
    const t = setInterval(() => {
      setRemaining((prev) => {
        if (prev <= 1) {
          playTimerCompleteChime();
          setRunning(false);
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
    return () => clearInterval(t);
  }, [activeTimer, running, remaining]);

  if (!activeTimer) return null;

  const progress = total > 0 ? remaining / total : 0;
  const radius = 120;
  const circumference = 2 * Math.PI * radius;
  const strokeDashoffset = circumference * (1 - progress);
  const mins = Math.floor(remaining / 60);
  const secs = remaining % 60;

  return (
    <div className="fixed inset-0 z-50 bg-background/95 backdrop-blur-md flex items-center justify-center p-6">
      <div className="w-full max-w-md bg-card border border-border rounded-3xl p-8 shadow-2xl flex flex-col items-center text-center relative">
        <button
          onClick={() => setActiveTimer(null)}
          className="absolute top-5 right-5 w-11 h-11 rounded-full bg-muted flex items-center justify-center hover:bg-accent"
        >
          <X className="w-5 h-5" />
        </button>

        <div className="mb-2 text-primary">
          <SmartGlyph value={activeTimer.icon} size={44} />
        </div>
        <h2 className="text-xl font-semibold">{activeTimer.title}</h2>
        <p className="text-xs text-muted-foreground mt-1">Focus Countdown Timer</p>

        <div className="relative my-8 flex items-center justify-center">
          <svg className="w-72 h-72 -rotate-90">
            <circle
              cx="144"
              cy="144"
              r={radius}
              stroke="currentColor"
              strokeWidth="12"
              fill="transparent"
              className="text-muted"
            />
            <circle
              cx="144"
              cy="144"
              r={radius}
              stroke="currentColor"
              strokeWidth="12"
              strokeLinecap="round"
              fill="transparent"
              strokeDasharray={circumference}
              strokeDashoffset={strokeDashoffset}
              className={`transition-all duration-700 ${
                remaining === 0 ? 'text-emerald-400' : 'text-sky-400'
              }`}
            />
          </svg>
          <div className="absolute inset-0 flex flex-col items-center justify-center">
            <span className="text-6xl font-mono font-semibold tabular-nums">
              {String(mins).padStart(2, '0')}:{String(secs).padStart(2, '0')}
            </span>
            {remaining === 0 && (
              <span className="text-sm font-medium text-emerald-400 mt-2">Time&apos;s Up! 🎉</span>
            )}
          </div>
        </div>

        <div className="flex items-center gap-3 w-full">
          <button
            onClick={() => setRunning((r) => !r)}
            disabled={remaining === 0}
            className="flex-1 h-12 rounded-xl bg-primary text-primary-foreground font-medium flex items-center justify-center gap-2 disabled:opacity-40"
          >
            {running ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4" />}
            {running ? 'Pause' : 'Resume'}
          </button>
          <button
            onClick={() => {
              setTotal((t) => t + 60);
              setRemaining((r) => r + 60);
              setRunning(true);
            }}
            className="h-12 px-4 rounded-xl bg-muted hover:bg-accent font-medium flex items-center gap-1"
          >
            <Plus className="w-4 h-4" /> 1m
          </button>
          <button
            onClick={() => {
              setRemaining(activeTimer.totalSeconds);
              setTotal(activeTimer.totalSeconds);
              setRunning(true);
            }}
            className="h-12 w-12 rounded-xl bg-muted hover:bg-accent flex items-center justify-center"
            title="Reset"
          >
            <RotateCcw className="w-4 h-4" />
          </button>
        </div>
      </div>
    </div>
  );
};

// ============================================================================
// 3. EVENT CREATE / EDIT MODAL (WITH 2-WAY SYNC ACCOUNT & RECURRENCE PICKER)
// ============================================================================
function toDatetimeLocalValue(iso?: string): string {
  const d = iso ? new Date(iso) : new Date();
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(
    d.getMinutes()
  )}`;
}

export const EventEditorModal: React.FC = () => {
  const { editingEvent, setEditingEvent, profiles, accounts, showToast } = useAppState();
  const [title, setTitle] = useState('');
  const [location, setLocation] = useState('');
  const [description, setDescription] = useState('');
  const [allDay, setAllDay] = useState(false);
  const [startLocal, setStartLocal] = useState('');
  const [endLocal, setEndLocal] = useState('');
  const [rrule, setRrule] = useState('');
  const [accountId, setAccountId] = useState<string>('');
  const [profileIds, setProfileIds] = useState<string[]>([]);
  const [color, setColor] = useState<string>('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!editingEvent) return;
    const now = new Date();
    now.setMinutes(0, 0, 0);
    const oneHourLater = new Date(now.getTime() + 3600_000);

    setTitle(editingEvent.title || '');
    setLocation(editingEvent.location || '');
    setDescription(editingEvent.description || '');
    setAllDay(Boolean(editingEvent.allDay));
    setStartLocal(toDatetimeLocalValue(editingEvent.startAt || now.toISOString()));
    setEndLocal(toDatetimeLocalValue(editingEvent.endAt || oneHourLater.toISOString()));
    setRrule(editingEvent.rrule || '');
    setAccountId(editingEvent.accountId || '');
    setProfileIds(editingEvent.profileIds || []);
    setColor(editingEvent.color || '');
  }, [editingEvent]);

  if (!editingEvent) return null;

  const isExisting = Boolean(editingEvent.id);
  const writableAccounts = accounts.filter((a) => a.enabled && !a.readOnly);

  const toggleProfile = (id: string) => {
    setProfileIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) return;
    setSaving(true);
    try {
      const startIso = allDay
        ? new Date(`${startLocal.slice(0, 10)}T00:00:00`).toISOString()
        : new Date(startLocal).toISOString();
      const endIso = allDay
        ? new Date(`${endLocal.slice(0, 10)}T23:59:59`).toISOString()
        : new Date(endLocal).toISOString();

      const payload = {
        accountId: accountId || null,
        title: title.trim(),
        location: location.trim(),
        description: description.trim(),
        allDay,
        startAt: startIso,
        endAt: endIso,
        rrule: rrule || null,
        profileIds,
        color: color || null,
      };

      if (isExisting && editingEvent.id) {
        const targetId = editingEvent.masterEventId || editingEvent.id;
        await apiFetch(`/api/events/${encodeURIComponent(targetId)}`, {
          method: 'PUT',
          body: JSON.stringify(payload),
        });
        showToast('Event updated');
      } else {
        await apiFetch('/api/events', {
          method: 'POST',
          body: JSON.stringify(payload),
        });
        showToast('Event added to calendar');
      }
      setEditingEvent(null);
    } catch (err) {
      showToast('Could not save event', err instanceof Error ? err.message : String(err));
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async () => {
    if (!editingEvent.id) return;
    setSaving(true);
    try {
      const targetId = editingEvent.masterEventId || editingEvent.id;
      await apiFetch(`/api/events/${encodeURIComponent(targetId)}`, { method: 'DELETE' });
      showToast('Event deleted');
      setEditingEvent(null);
    } catch (err) {
      showToast('Delete failed', err instanceof Error ? err.message : String(err));
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-center justify-center p-4">
      <form
        onSubmit={handleSave}
        className="w-full max-w-lg bg-card border border-border rounded-2xl shadow-2xl overflow-hidden"
      >
        <div className="px-6 py-4 border-b border-border flex items-center justify-between">
          <div className="flex items-center gap-2 font-semibold">
            <Calendar className="w-4 h-4 text-sky-400" />
            {isExisting ? 'Edit Event' : 'New Calendar Event'}
          </div>
          <button
            type="button"
            onClick={() => setEditingEvent(null)}
            className="w-9 h-9 rounded-lg hover:bg-muted flex items-center justify-center"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-6 space-y-4 max-h-[78vh] overflow-y-auto">
          <div>
            <input
              type="text"
              required
              autoFocus
              placeholder="Event title (e.g. Soccer Practice, Dentist, Date Night)"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              className="w-full h-12 px-4 rounded-xl bg-muted/60 border border-border text-base font-medium focus:outline-none focus:ring-2 focus:ring-ring"
            />
          </div>

          <div className="flex items-center justify-between gap-4">
            <label className="flex items-center gap-2.5 text-sm cursor-pointer select-none">
              <input
                type="checkbox"
                checked={allDay}
                onChange={(e) => setAllDay(e.target.checked)}
                className="w-4 h-4 rounded"
              />
              All-day event
            </label>

            {!isExisting && (
              <select
                value={accountId}
                onChange={(e) => setAccountId(e.target.value)}
                className="h-10 px-3 rounded-lg bg-muted border border-border text-xs"
              >
                <option value="">Local FamilyOS Calendar</option>
                {writableAccounts.map((acc) => (
                  <option key={acc.id} value={acc.id}>
                    2-Way Sync: {acc.displayName} ({acc.provider})
                  </option>
                ))}
              </select>
            )}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="text-xs text-muted-foreground block mb-1">Starts</label>
              <input
                type={allDay ? 'date' : 'datetime-local'}
                value={allDay ? startLocal.slice(0, 10) : startLocal}
                onChange={(e) =>
                  setStartLocal(allDay ? `${e.target.value}T00:00` : e.target.value)
                }
                className="w-full h-11 px-3 rounded-xl bg-muted/60 border border-border text-sm"
              />
            </div>
            <div>
              <label className="text-xs text-muted-foreground block mb-1">Ends</label>
              <input
                type={allDay ? 'date' : 'datetime-local'}
                value={allDay ? endLocal.slice(0, 10) : endLocal}
                onChange={(e) =>
                  setEndLocal(allDay ? `${e.target.value}T23:59` : e.target.value)
                }
                className="w-full h-11 px-3 rounded-xl bg-muted/60 border border-border text-sm"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="text-xs text-muted-foreground flex items-center gap-1 mb-1">
                <Clock className="w-3.5 h-3.5" /> Repeat
              </label>
              <select
                value={rrule}
                onChange={(e) => setRrule(e.target.value)}
                className="w-full h-11 px-3 rounded-xl bg-muted/60 border border-border text-sm"
              >
                <option value="">Does not repeat</option>
                <option value="FREQ=DAILY">Every day</option>
                <option value="FREQ=WEEKLY;BYDAY=MO,TU,WE,TH,FR">Every weekday (Mon–Fri)</option>
                <option value="FREQ=WEEKLY">Every week</option>
                <option value="FREQ=WEEKLY;INTERVAL=2">Every 2 weeks</option>
                <option value="FREQ=MONTHLY">Every month</option>
                <option value="FREQ=YEARLY">Every year</option>
              </select>
            </div>
            <div>
              <label className="text-xs text-muted-foreground flex items-center gap-1 mb-1">
                <MapPin className="w-3.5 h-3.5" /> Location
              </label>
              <input
                type="text"
                placeholder="Optional address or room"
                value={location}
                onChange={(e) => setLocation(e.target.value)}
                className="w-full h-11 px-3 rounded-xl bg-muted/60 border border-border text-sm"
              />
            </div>
          </div>

          <div>
            <label className="text-xs text-muted-foreground block mb-1.5">Family Members</label>
            <div className="flex flex-wrap gap-2">
              {profiles.map((p) => {
                const active = profileIds.includes(p.id);
                return (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => toggleProfile(p.id)}
                    className={`h-10 px-3.5 rounded-full text-xs font-medium flex items-center gap-2 border transition ${
                      active
                        ? 'border-foreground bg-accent text-foreground'
                        : 'border-border bg-muted/40 text-muted-foreground hover:text-foreground'
                    }`}
                  >
                    <span
                      className="w-5 h-5 rounded-full flex items-center justify-center text-white"
                      style={{ backgroundColor: p.color }}
                    >
                      <SmartGlyph value={p.avatar} size={12} />
                    </span>
                    <span>{p.name}</span>
                  </button>
                );
              })}
            </div>
          </div>

          <div>
            <label className="text-xs text-muted-foreground block mb-1">Notes</label>
            <textarea
              rows={2}
              placeholder="Optional notes, items to bring, instructions..."
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              className="w-full p-3 rounded-xl bg-muted/60 border border-border text-sm resize-none"
            />
          </div>
        </div>

        <div className="px-6 py-4 border-t border-border flex items-center justify-between bg-muted/20">
          {isExisting && !editingEvent.readOnly ? (
            <button
              type="button"
              disabled={saving}
              onClick={handleDelete}
              className="h-11 px-4 rounded-xl text-xs font-medium text-red-400 hover:bg-red-500/10 flex items-center gap-1.5"
            >
              <Trash2 className="w-4 h-4" /> Delete
            </button>
          ) : (
            <div />
          )}

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setEditingEvent(null)}
              className="h-11 px-4 rounded-xl text-sm hover:bg-muted"
            >
              Cancel
            </button>
            {!editingEvent.readOnly && (
              <button
                type="submit"
                disabled={saving}
                className="h-11 px-5 rounded-xl bg-primary text-primary-foreground text-sm font-medium hover:opacity-90 disabled:opacity-50"
              >
                {saving ? 'Saving...' : isExisting ? 'Save Changes' : 'Add Event'}
              </button>
            )}
          </div>
        </div>
      </form>
    </div>
  );
};
