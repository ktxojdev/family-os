import React, { useEffect, useMemo, useRef, useState } from 'react';
import { addDays, format, isSameDay, parseISO, subDays } from 'date-fns';
import type { TaskListItem } from '@family-os/shared';
import {
  Camera,
  Check,
  ChevronLeft,
  ChevronRight,
  CloudSun,
  Image as ImageIcon,
  Plus,
  UserPlus,
  Utensils,
  X,
} from 'lucide-react';
import { useAppState } from '../context/AppStateContext';
import { apiFetch, formatLocalDateKey } from '../lib/api';
import { MIcon, SmartGlyph } from '../components/MaterialIcon';

const HOUR_HEIGHT = 64; // px per hour
const START_HOUR = 6;   // 6 AM
const END_HOUR = 22;    // 10 PM
const HOURS = Array.from({ length: END_HOUR - START_HOUR + 1 }, (_, i) => START_HOUR + i);

export const HubView: React.FC = () => {
  const {
    profiles,
    selectedProfileId,
    events,
    lists,
    media,
    meals,
    weather,
    settings,
    setEditingEvent,
    setScreensaverOpen,
    setActiveTab,
    showToast,
  } = useAppState();

  const [viewDate, setViewDate] = useState(() => new Date());
  const [now, setNow] = useState(() => new Date());
  const [activeListId, setActiveListId] = useState<string>('');
  const [listItems, setListItems] = useState<TaskListItem[]>([]);
  const [addingListItem, setAddingListItem] = useState(false);
  const [newListItemText, setNewListItemText] = useState('');
  const [photoIdx, setPhotoIdx] = useState(0);
  const [quickSetupOpen, setQuickSetupOpen] = useState(false);
  const [quickMemberNames, setQuickMemberNames] = useState('');
  const timelineRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const t = setInterval(() => setNow(new Date()), 30_000);
    return () => clearInterval(t);
  }, []);

  // Auto-scroll timeline near current time on mount
  useEffect(() => {
    if (timelineRef.current) {
      const currentHourOffset = Math.max(0, new Date().getHours() - START_HOUR - 1) * HOUR_HEIGHT;
      timelineRef.current.scrollTop = currentHourOffset;
    }
  }, []);

  // Rotate embedded home photo card every 10s
  useEffect(() => {
    if (media.length <= 1) return;
    const t = setInterval(() => setPhotoIdx((i) => (i + 1) % media.length), 10_000);
    return () => clearInterval(t);
  }, [media.length]);

  const activeList = useMemo(
    () => lists.find((l) => l.id === activeListId) || lists.find((l) => l.kind === 'todo') || lists[0],
    [lists, activeListId]
  );

  useEffect(() => {
    if (!activeList) return;
    apiFetch<TaskListItem[]>(`/api/lists/${activeList.id}/items`)
      .then(setListItems)
      .catch(() => undefined);
  }, [activeList, lists]);

  const visibleProfiles = useMemo(() => {
    if (selectedProfileId) {
      return profiles.filter((p) => p.id === selectedProfileId);
    }
    return profiles;
  }, [profiles, selectedProfileId]);

  const dayEvents = useMemo(() => {
    const dayStart = new Date(viewDate.getFullYear(), viewDate.getMonth(), viewDate.getDate(), 0, 0, 0);
    const dayEnd = new Date(viewDate.getFullYear(), viewDate.getMonth(), viewDate.getDate(), 23, 59, 59);
    return events.filter((ev) => {
      const s = parseISO(ev.startAt);
      const e = parseISO(ev.endAt);
      return isSameDay(s, viewDate) || (s <= dayEnd && e >= dayStart);
    });
  }, [events, viewDate]);

  const isViewingToday = isSameDay(viewDate, now);
  const currentTimeTopPx =
    (now.getHours() + now.getMinutes() / 60 - START_HOUR) * HOUR_HEIGHT;

  const openNewEventFor = (profileId: string, hour: number) => {
    const start = new Date(viewDate.getFullYear(), viewDate.getMonth(), viewDate.getDate(), hour, 0, 0);
    const end = new Date(start.getTime() + 3600_000);
    setEditingEvent({
      startAt: start.toISOString(),
      endAt: end.toISOString(),
      profileIds: [profileId],
    });
  };

  const handleQuickAddListItem = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newListItemText.trim() || !activeList) return;
    await apiFetch(`/api/lists/${activeList.id}/items`, {
      method: 'POST',
      body: JSON.stringify({ text: newListItemText.trim() }),
    });
    setNewListItemText('');
    setAddingListItem(false);
  };

  const handleQuickAddMembers = async (e: React.FormEvent) => {
    e.preventDefault();
    const names = quickMemberNames
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    if (names.length === 0) return;
    const palette = ['#fb7185', '#38bdf8', '#a78bfa', '#34d399', '#fbbf24', '#f97316'];
    const avatars = ['ms:face', 'ms:face_6', 'ms:face_3', 'ms:face_4', 'ms:person', 'ms:child_care'];
    for (let i = 0; i < names.length; i++) {
      await apiFetch('/api/profiles', {
        method: 'POST',
        body: JSON.stringify({
          name: names[i],
          color: palette[(profiles.length + i) % palette.length],
          avatar: avatars[i % avatars.length],
          role: i < 2 ? 'parent' : 'child',
        }),
      });
    }
    setQuickMemberNames('');
    setQuickSetupOpen(false);
    showToast(`Added ${names.length} family member(s)`);
  };

  const todayKey = formatLocalDateKey(viewDate);
  const tonightMeal = meals.find((m) => m.dateKey === todayKey && m.slot === 'dinner') || meals.find((m) => m.dateKey === todayKey);
  const currentMedia = media[photoIdx % Math.max(1, media.length)];
  const timeFmt = settings?.timeFormat === '24h' ? 'HH:mm' : 'h:mm a';

  return (
    <div className="h-full w-full grid grid-cols-1 lg:grid-cols-12 gap-4 overflow-hidden">
      {/* =================================================================== */}
      {/* LEFT 62%: COZYLA-STYLE MULTI-MEMBER VERTICAL TIMELINE CARD          */}
      {/* =================================================================== */}
      <div className="lg:col-span-8 h-full bg-card border border-border rounded-3xl shadow-sm flex flex-col overflow-hidden relative">
        {/* Card Header */}
        <div className="px-6 py-4 border-b border-border flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-3">
            <h2 className="text-lg font-bold tracking-tight">
              {isViewingToday ? "Today's Events" : format(viewDate, 'EEEE, MMM d')}
            </h2>
            {profiles.length <= 1 && (
              <button
                onClick={() => setQuickSetupOpen(true)}
                className="h-8 px-3 rounded-full bg-primary/15 text-primary text-xs font-semibold flex items-center gap-1.5 hover:bg-primary/25 transition"
              >
                <UserPlus className="w-3.5 h-3.5" /> Add Family Members
              </button>
            )}
          </div>

          <div className="flex items-center gap-1.5">
            <button
              onClick={() => setViewDate((d) => subDays(d, 1))}
              className="w-9 h-9 rounded-full hover:bg-muted flex items-center justify-center"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>
            <button
              onClick={() => setViewDate(new Date())}
              className="h-9 px-3.5 rounded-full bg-muted hover:bg-accent text-xs font-semibold"
            >
              Today
            </button>
            <button
              onClick={() => setViewDate((d) => addDays(d, 1))}
              className="w-9 h-9 rounded-full hover:bg-muted flex items-center justify-center"
            >
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Member Avatar Columns Header */}
        <div
          className="grid border-b border-border bg-muted/20 shrink-0"
          style={{
            gridTemplateColumns: `68px repeat(${Math.max(1, visibleProfiles.length)}, minmax(0, 1fr))`,
          }}
        >
          <div className="p-3" />
          {visibleProfiles.map((p) => {
            const allDayForMember = dayEvents.filter(
              (ev) =>
                ev.allDay &&
                (ev.profileIds.length === 0 || ev.profileIds.includes(p.id))
            );
            return (
              <div
                key={p.id}
                className="py-3 px-2 border-l border-border/60 flex flex-col items-center gap-1.5"
              >
                <div
                  className="w-12 h-12 rounded-full flex items-center justify-center text-white shadow-sm"
                  style={{
                    backgroundColor: p.color,
                    boxShadow: `0 0 0 3px ${p.color}35`,
                  }}
                >
                  <SmartGlyph value={p.avatar} size={24} />
                </div>
                <div className="text-sm font-semibold truncate max-w-full">{p.name}</div>
                {allDayForMember.length > 0 && (
                  <div className="w-full space-y-1 mt-1">
                    {allDayForMember.slice(0, 2).map((ev) => (
                      <div
                        key={ev.id}
                        onClick={() => setEditingEvent(ev)}
                        className="px-2.5 py-1 rounded-lg text-[11px] font-semibold text-white truncate text-center cursor-pointer"
                        style={{ backgroundColor: ev.color || p.color }}
                      >
                        {ev.title}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            );
          })}
        </div>

        {/* Proportional Hourly Member Timeline */}
        <div ref={timelineRef} className="flex-1 overflow-y-auto relative">
          <div
            className="relative grid"
            style={{
              height: `${HOURS.length * HOUR_HEIGHT}px`,
              gridTemplateColumns: `68px repeat(${Math.max(1, visibleProfiles.length)}, minmax(0, 1fr))`,
            }}
          >
            {/* Hour Axis Column */}
            <div className="relative">
              {HOURS.map((h, i) => (
                <div
                  key={h}
                  style={{ top: `${i * HOUR_HEIGHT}px`, height: `${HOUR_HEIGHT}px` }}
                  className="absolute inset-x-0 pr-3 pt-1 text-right text-[11px] font-medium text-muted-foreground tabular-nums"
                >
                  {format(new Date(2026, 0, 1, h), 'h a')}
                </div>
              ))}
            </div>

            {/* Individual Member Columns */}
            {visibleProfiles.map((p) => {
              const timedEvents = dayEvents.filter(
                (ev) =>
                  !ev.allDay &&
                  (ev.profileIds.length === 0 || ev.profileIds.includes(p.id))
              );

              return (
                <div key={p.id} className="relative border-l border-border/60">
                  {/* Clickable Hour Cells */}
                  {HOURS.map((h, i) => (
                    <div
                      key={h}
                      onClick={() => openNewEventFor(p.id, h)}
                      style={{ top: `${i * HOUR_HEIGHT}px`, height: `${HOUR_HEIGHT}px` }}
                      className="absolute inset-x-0 border-b border-border/40 hover:bg-accent/30 cursor-pointer transition-colors"
                    />
                  ))}

                  {/* Solid Time-Positioned Event Blocks */}
                  {timedEvents.map((ev) => {
                    const s = parseISO(ev.startAt);
                    const e = parseISO(ev.endAt);
                    const startHrs = s.getHours() + s.getMinutes() / 60;
                    const endHrs = Math.max(startHrs + 0.5, e.getHours() + e.getMinutes() / 60);
                    const clampedStart = Math.max(START_HOUR, startHrs);
                    const clampedEnd = Math.min(END_HOUR + 1, endHrs);
                    if (clampedEnd <= START_HOUR || clampedStart >= END_HOUR + 1) return null;

                    const topPx = (clampedStart - START_HOUR) * HOUR_HEIGHT + 2;
                    const heightPx = Math.max(36, (clampedEnd - clampedStart) * HOUR_HEIGHT - 4);
                    const blockColor = ev.color || p.color;

                    return (
                      <button
                        key={ev.id}
                        onClick={(evt) => {
                          evt.stopPropagation();
                          setEditingEvent(ev);
                        }}
                        style={{
                          top: `${topPx}px`,
                          height: `${heightPx}px`,
                          backgroundColor: blockColor,
                        }}
                        className="absolute inset-x-1.5 z-10 rounded-xl px-3 py-2 text-left text-white shadow-md hover:brightness-110 transition overflow-hidden flex flex-col justify-start"
                      >
                        <div className="text-xs font-bold leading-tight truncate">
                          {ev.title}
                        </div>
                        <div className="text-[11px] text-white/85 mt-0.5 tabular-nums truncate">
                          {format(s, timeFmt)} – {format(e, timeFmt)}
                        </div>
                        {heightPx >= 64 && ev.location && (
                          <div className="text-[10px] text-white/75 mt-0.5 truncate">
                            {ev.location}
                          </div>
                        )}
                      </button>
                    );
                  })}
                </div>
              );
            })}

            {/* LIVE CORAL/RED CURRENT TIME LINE ACROSS ALL COLUMNS */}
            {isViewingToday &&
              currentTimeTopPx >= 0 &&
              currentTimeTopPx <= HOURS.length * HOUR_HEIGHT && (
                <div
                  style={{ top: `${currentTimeTopPx}px` }}
                  className="absolute inset-x-0 z-20 pointer-events-none flex items-center"
                >
                  <div className="w-[66px] flex justify-end pr-1.5">
                    <span className="px-1.5 py-0.5 rounded-md bg-rose-500 text-white text-[10px] font-bold tabular-nums shadow">
                      {format(now, 'h:mm')}
                    </span>
                  </div>
                  <div className="w-2.5 h-2.5 rounded-full bg-rose-500 -ml-1 shadow" />
                  <div className="flex-1 h-[2px] bg-rose-500/90" />
                </div>
              )}
          </div>
        </div>

        {/* Floating M3 Squircle FAB inside Calendar Panel */}
        <button
          onClick={() => setEditingEvent({})}
          className="absolute bottom-5 right-5 z-30 w-14 h-14 rounded-2xl bg-primary text-primary-foreground shadow-xl hover:scale-105 active:scale-95 transition flex items-center justify-center"
          title="Add Calendar Event"
        >
          <MIcon name="add" size={28} />
        </button>
      </div>

      {/* =================================================================== */}
      {/* RIGHT 38%: STACKED LIVE TO-DO CARD + LIVE PHOTO FRAME WIDGET        */}
      {/* =================================================================== */}
      <div className="lg:col-span-4 h-full flex flex-col gap-4 overflow-hidden">
        {/* TOP CARD: Live To-Do / Grocery Card */}
        <div className="flex-1 min-h-0 bg-card border border-border rounded-3xl shadow-sm p-5 flex flex-col relative overflow-hidden">
          <div className="flex items-center justify-between gap-2 mb-3 shrink-0">
            <select
              value={activeList?.id || ''}
              onChange={(e) => setActiveListId(e.target.value)}
              className="text-base font-bold bg-transparent focus:outline-none cursor-pointer pr-2"
            >
              {lists.map((l) => (
                <option key={l.id} value={l.id} className="bg-card text-foreground">
                  {l.name}
                </option>
              ))}
            </select>
            <button
              onClick={() => setActiveTab('lists')}
              className="text-xs font-medium text-muted-foreground hover:text-foreground"
            >
              All Lists →
            </button>
          </div>

          <div className="flex-1 overflow-y-auto space-y-2 pr-1">
            {listItems.length === 0 ? (
              <div className="h-full flex items-center justify-center text-xs text-muted-foreground text-center px-4">
                Nothing on {activeList?.name} yet. Tap + to add an item.
              </div>
            ) : (
              listItems.map((item) => (
                <button
                  key={item.id}
                  onClick={() =>
                    apiFetch(`/api/lists/items/${item.id}`, {
                      method: 'PATCH',
                      body: JSON.stringify({ checked: !item.checked }),
                    })
                  }
                  className="w-full min-h-[44px] px-3 py-2 rounded-2xl hover:bg-muted/50 flex items-center gap-3 text-left transition"
                >
                  <div
                    className={`w-6 h-6 rounded-full border-2 flex items-center justify-center shrink-0 transition ${
                      item.checked
                        ? 'bg-emerald-500 border-emerald-500 text-white'
                        : 'border-muted-foreground/40'
                    }`}
                  >
                    {item.checked && <Check className="w-3.5 h-3.5 stroke-[3]" />}
                  </div>
                  <div className="min-w-0 flex-1">
                    <div
                      className={`text-sm font-medium truncate ${
                        item.checked ? 'line-through text-muted-foreground' : ''
                      }`}
                    >
                      {item.quantity ? `${item.quantity} ${item.unit} ` : ''}
                      {item.text}
                    </div>
                    {item.aisle && !item.checked && (
                      <div className="text-[11px] text-muted-foreground">{item.aisle}</div>
                    )}
                  </div>
                </button>
              ))
            )}
          </div>

          {/* Inline Popover Quick Add OR Floating + FAB */}
          {addingListItem ? (
            <form
              onSubmit={handleQuickAddListItem}
              className="mt-2 pt-2 border-t border-border flex items-center gap-2"
            >
              <input
                type="text"
                autoFocus
                placeholder="Add item..."
                value={newListItemText}
                onChange={(e) => setNewListItemText(e.target.value)}
                className="flex-1 h-11 px-3.5 rounded-xl bg-muted border border-border text-sm"
              />
              <button
                type="submit"
                className="h-11 px-4 rounded-xl bg-primary text-primary-foreground text-xs font-semibold"
              >
                Add
              </button>
              <button
                type="button"
                onClick={() => setAddingListItem(false)}
                className="w-10 h-11 rounded-xl hover:bg-muted flex items-center justify-center"
              >
                <X className="w-4 h-4" />
              </button>
            </form>
          ) : (
            <button
              onClick={() => setAddingListItem(true)}
              className="absolute bottom-4 right-4 w-12 h-12 rounded-full bg-foreground text-background shadow-lg hover:scale-105 transition flex items-center justify-center"
              title="Add list item"
            >
              <Plus className="w-6 h-6" />
            </button>
          )}
        </div>

        {/* BOTTOM CARD: Embedded Rotating Family Photo Widget (Cozyla Style!) */}
        <div className="flex-1 min-h-0 bg-card border border-border rounded-3xl shadow-sm overflow-hidden relative group">
          {currentMedia ? (
            <div
              onClick={() => setScreensaverOpen(true)}
              className="w-full h-full relative cursor-pointer"
            >
              {currentMedia.mediaType === 'video' ? (
                <video
                  key={currentMedia.id}
                  src={currentMedia.url}
                  autoPlay
                  muted
                  loop
                  playsInline
                  className="w-full h-full object-cover"
                />
              ) : (
                <img
                  key={currentMedia.id}
                  src={currentMedia.url}
                  alt={currentMedia.caption}
                  className="w-full h-full object-cover animate-kenburns"
                />
              )}
              <div className="absolute inset-x-0 bottom-0 p-4 bg-gradient-to-t from-black/75 via-black/25 to-transparent flex items-end justify-between text-white">
                <div className="text-xs font-medium truncate">
                  {currentMedia.caption || 'Family Memories'}
                </div>
                <span className="text-[10px] uppercase tracking-wider px-2 py-0.5 rounded-full bg-black/50 backdrop-blur">
                  Tap for Fullscreen
                </span>
              </div>
            </div>
          ) : (
            <div className="h-full p-5 flex flex-col justify-between bg-gradient-to-br from-sky-500/10 via-card to-violet-500/10">
              <div className="flex items-start justify-between">
                <div>
                  <div className="text-xs uppercase tracking-wider text-muted-foreground font-semibold">
                    Tonight&apos;s Kitchen &amp; Weather
                  </div>
                  {weather && (
                    <div className="flex items-center gap-2 mt-1.5">
                      <CloudSun className="w-6 h-6 text-sky-400" />
                      <span className="text-2xl font-bold tabular-nums">{weather.temperature}°</span>
                      <span className="text-xs text-muted-foreground">
                        {weather.conditionLabel} · H:{weather.high}° L:{weather.low}°
                      </span>
                    </div>
                  )}
                </div>
                <button
                  onClick={() => setActiveTab('photos')}
                  className="h-9 px-3 rounded-full bg-muted hover:bg-accent text-xs font-medium flex items-center gap-1.5"
                >
                  <Camera className="w-3.5 h-3.5" /> Add Photos
                </button>
              </div>

              {weather && weather.hourly.length > 0 && (
                <div className="grid grid-cols-5 gap-1.5 my-2">
                  {weather.hourly.slice(0, 5).map((h) => (
                    <div
                      key={h.time}
                      className="p-2 rounded-xl bg-background/60 border border-border/60 text-center"
                    >
                      <div className="text-[10px] text-muted-foreground">
                        {format(parseISO(h.time), 'ha').toLowerCase()}
                      </div>
                      <div className="text-sm font-bold mt-0.5">{h.temp}°</div>
                    </div>
                  ))}
                </div>
              )}

              <div
                onClick={() => setActiveTab('meals')}
                className="p-3 rounded-2xl bg-background/70 border border-border/60 flex items-center justify-between cursor-pointer hover:bg-accent/50 transition"
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <Utensils className="w-4 h-4 text-emerald-400 shrink-0" />
                  <div className="min-w-0">
                    <div className="text-[10px] uppercase tracking-wider text-muted-foreground">
                      Tonight&apos;s Dinner
                    </div>
                    <div className="text-sm font-semibold truncate">
                      {tonightMeal
                        ? tonightMeal.recipeTitle || tonightMeal.customTitle
                        : 'Tap to plan dinner →'}
                    </div>
                  </div>
                </div>
                <ImageIcon className="w-4 h-4 text-muted-foreground shrink-0" />
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Quick Family Member Setup Modal */}
      {quickSetupOpen && (
        <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-center justify-center p-4">
          <form
            onSubmit={handleQuickAddMembers}
            className="w-full max-w-md bg-card border border-border rounded-3xl p-6 space-y-4 shadow-2xl"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-lg font-bold">Add Family Columns</h3>
              <button type="button" onClick={() => setQuickSetupOpen(false)}>
                <X className="w-5 h-5" />
              </button>
            </div>
            <p className="text-xs text-muted-foreground">
              Enter comma-separated names to immediately create color-coded columns across your Calendar and Tasks boards:
            </p>
            <input
              type="text"
              autoFocus
              placeholder="e.g. Omar, Sarah, Leo, Maya"
              value={quickMemberNames}
              onChange={(e) => setQuickMemberNames(e.target.value)}
              className="w-full h-12 px-4 rounded-xl bg-muted border border-border text-sm"
            />
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setQuickSetupOpen(false)}
                className="h-11 px-4 rounded-xl text-xs hover:bg-muted"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="h-11 px-5 rounded-xl bg-primary text-primary-foreground text-xs font-semibold"
              >
                Create Columns
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
