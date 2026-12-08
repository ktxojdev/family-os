import React, { useMemo, useState } from 'react';
import {
  addDays,
  addMonths,
  eachDayOfInterval,
  endOfMonth,
  endOfWeek,
  format,
  isSameDay,
  isSameMonth,
  parseISO,
  startOfMonth,
  startOfWeek,
  subDays,
  subMonths,
} from 'date-fns';
import type { CalendarEvent } from '@family-os/shared';
import { ChevronLeft, ChevronRight, Plus, RefreshCw } from 'lucide-react';
import { useAppState } from '../context/AppStateContext';
import { apiFetch } from '../lib/api';

type CalendarMode = 'month' | 'week' | '3day' | 'day' | 'agenda';

export const CalendarView: React.FC = () => {
  const {
    events,
    profiles,
    selectedProfileId,
    setEditingEvent,
    calendarWindowCenter,
    setCalendarWindowCenter,
    showToast,
  } = useAppState();

  const [mode, setMode] = useState<CalendarMode>('month');
  const [syncing, setSyncing] = useState(false);
  const [draggedEvent, setDraggedEvent] = useState<CalendarEvent | null>(null);

  const cursor = calendarWindowCenter;

  const filteredEvents = useMemo(() => {
    if (!selectedProfileId) return events;
    return events.filter(
      (ev) => ev.profileIds.length === 0 || ev.profileIds.includes(selectedProfileId)
    );
  }, [events, selectedProfileId]);

  const navigate = (dir: -1 | 1) => {
    if (mode === 'month') {
      setCalendarWindowCenter(dir === 1 ? addMonths(cursor, 1) : subMonths(cursor, 1));
    } else if (mode === 'week') {
      setCalendarWindowCenter(dir === 1 ? addDays(cursor, 7) : subDays(cursor, 7));
    } else if (mode === '3day') {
      setCalendarWindowCenter(dir === 1 ? addDays(cursor, 3) : subDays(cursor, 3));
    } else {
      setCalendarWindowCenter(dir === 1 ? addDays(cursor, 1) : subDays(cursor, 1));
    }
  };

  const handleSyncAll = async () => {
    setSyncing(true);
    try {
      await apiFetch('/api/calendars/sync-all', { method: 'POST' });
      showToast('All calendars synced');
    } catch (err) {
      showToast('Sync error', err instanceof Error ? err.message : String(err));
    } finally {
      setSyncing(false);
    }
  };

  const openNewEventAt = (day: Date, hour = 9) => {
    const start = new Date(day.getFullYear(), day.getMonth(), day.getDate(), hour, 0, 0);
    const end = new Date(start.getTime() + 3600_000);
    setEditingEvent({
      startAt: start.toISOString(),
      endAt: end.toISOString(),
      profileIds: selectedProfileId ? [selectedProfileId] : [],
    });
  };

  const handleDropEventOnDay = async (targetDay: Date, targetHour?: number) => {
    if (!draggedEvent || draggedEvent.readOnly) {
      setDraggedEvent(null);
      return;
    }
    const oldStart = parseISO(draggedEvent.startAt);
    const oldEnd = parseISO(draggedEvent.endAt);
    const durationMs = Math.max(1800_000, oldEnd.getTime() - oldStart.getTime());

    const newStart = new Date(
      targetDay.getFullYear(),
      targetDay.getMonth(),
      targetDay.getDate(),
      targetHour !== undefined ? targetHour : oldStart.getHours(),
      targetHour !== undefined ? 0 : oldStart.getMinutes(),
      0
    );
    const newEnd = new Date(newStart.getTime() + durationMs);
    const targetId = draggedEvent.masterEventId || draggedEvent.id;

    try {
      await apiFetch(`/api/events/${encodeURIComponent(targetId)}`, {
        method: 'PUT',
        body: JSON.stringify({
          startAt: newStart.toISOString(),
          endAt: newEnd.toISOString(),
        }),
      });
      showToast('Event rescheduled', format(newStart, 'EEE, MMM d'));
    } catch (err) {
      showToast('Reschedule failed', err instanceof Error ? err.message : String(err));
    } finally {
      setDraggedEvent(null);
    }
  };

  const eventsForDay = (day: Date) =>
    filteredEvents.filter((ev) => {
      const s = parseISO(ev.startAt);
      const e = parseISO(ev.endAt);
      const dayStart = new Date(day.getFullYear(), day.getMonth(), day.getDate(), 0, 0, 0);
      const dayEnd = new Date(day.getFullYear(), day.getMonth(), day.getDate(), 23, 59, 59);
      return isSameDay(s, day) || (s <= dayEnd && e >= dayStart);
    });

  const monthDays = useMemo(() => {
    const start = startOfWeek(startOfMonth(cursor), { weekStartsOn: 0 });
    const end = endOfWeek(endOfMonth(cursor), { weekStartsOn: 0 });
    return eachDayOfInterval({ start, end });
  }, [cursor]);

  const multiColumnDays = useMemo(() => {
    if (mode === 'week') {
      const start = startOfWeek(cursor, { weekStartsOn: 0 });
      return eachDayOfInterval({ start, end: addDays(start, 6) });
    }
    if (mode === '3day') {
      return [cursor, addDays(cursor, 1), addDays(cursor, 2)];
    }
    return [cursor];
  }, [cursor, mode]);

  const hours = Array.from({ length: 16 }, (_, idx) => idx + 6);

  return (
    <div className="h-full w-full flex flex-col gap-3 overflow-hidden relative">
      {/* Compact Appliance Calendar Header */}
      <div className="flex flex-wrap items-center justify-between gap-3 shrink-0">
        <div className="flex items-center gap-2">
          <button
            onClick={() => navigate(-1)}
            className="w-10 h-10 rounded-full bg-card border border-border hover:bg-muted flex items-center justify-center"
          >
            <ChevronLeft className="w-5 h-5" />
          </button>
          <button
            onClick={() => setCalendarWindowCenter(new Date())}
            className="h-10 px-4 rounded-full bg-card border border-border hover:bg-muted text-xs font-bold"
          >
            Today
          </button>
          <button
            onClick={() => navigate(1)}
            className="w-10 h-10 rounded-full bg-card border border-border hover:bg-muted flex items-center justify-center"
          >
            <ChevronRight className="w-5 h-5" />
          </button>
          <h2 className="text-xl font-bold tracking-tight ml-2">
            {mode === 'month' ? format(cursor, 'MMMM yyyy') : format(cursor, 'MMM d, yyyy')}
          </h2>
        </div>

        <div className="flex items-center gap-2">
          <div className="flex bg-card p-1 rounded-full border border-border">
            {(['month', 'week', '3day', 'day', 'agenda'] as CalendarMode[]).map((m) => (
              <button
                key={m}
                onClick={() => setMode(m)}
                className={`h-8 px-3.5 rounded-full text-xs font-semibold capitalize transition ${
                  mode === m
                    ? 'bg-primary text-primary-foreground shadow-sm'
                    : 'text-muted-foreground hover:text-foreground'
                }`}
              >
                {m === '3day' ? '3-Day' : m}
              </button>
            ))}
          </div>

          <button
            onClick={handleSyncAll}
            disabled={syncing}
            title="Sync all calendars"
            className="h-10 w-10 rounded-full bg-card border border-border hover:bg-muted flex items-center justify-center"
          >
            <RefreshCw className={`w-4 h-4 ${syncing ? 'animate-spin' : ''}`} />
          </button>
        </div>
      </div>

      {/* MONTH GRID VIEW (FULL-BLEED HEIGHT) */}
      {mode === 'month' && (
        <div className="flex-1 min-h-0 bg-card border border-border rounded-3xl overflow-hidden flex flex-col shadow-sm">
          <div className="grid grid-cols-7 border-b border-border bg-muted/30 shrink-0">
            {['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map((d) => (
              <div key={d} className="py-2.5 text-center text-xs font-bold text-muted-foreground uppercase tracking-wider">
                {d}
              </div>
            ))}
          </div>
          <div
            className="flex-1 grid grid-cols-7 overflow-y-auto"
            style={{ gridAutoRows: 'minmax(110px, 1fr)' }}
          >
            {monthDays.map((day) => {
              const dayEvents = eventsForDay(day);
              const isToday = isSameDay(day, new Date());
              const inMonth = isSameMonth(day, cursor);
              return (
                <div
                  key={day.toISOString()}
                  onClick={() => openNewEventAt(day)}
                  onDragOver={(e) => e.preventDefault()}
                  onDrop={() => void handleDropEventOnDay(day)}
                  className={`p-2 border-b border-r border-border/60 cursor-pointer hover:bg-accent/25 transition flex flex-col ${
                    !inMonth ? 'opacity-35 bg-muted/15' : ''
                  }`}
                >
                  <div className="flex items-center justify-between mb-1.5">
                    <span
                      className={`w-7 h-7 rounded-full text-xs font-bold flex items-center justify-center ${
                        isToday ? 'bg-primary text-primary-foreground shadow-sm' : ''
                      }`}
                    >
                      {format(day, 'd')}
                    </span>
                  </div>
                  <div className="space-y-1 flex-1 overflow-hidden">
                    {dayEvents.slice(0, 4).map((ev) => {
                      const assigned = profiles.filter((p) => ev.profileIds.includes(p.id));
                      const owner = assigned[0];
                      const chipColor = ev.color || owner?.color || '#38bdf8';
                      const secondColor = assigned[1]?.color;
                      const bgStyle = secondColor
                        ? {
                            background: `repeating-linear-gradient(135deg, ${chipColor}2e 0px, ${chipColor}2e 12px, ${secondColor}2e 12px, ${secondColor}2e 24px)`,
                            borderLeft: `3px solid ${chipColor}`,
                          }
                        : {
                            backgroundColor: `${chipColor}26`,
                            borderLeft: `3px solid ${chipColor}`,
                          };
                      return (
                        <div
                          key={ev.id}
                          draggable={!ev.readOnly}
                          onDragStart={() => setDraggedEvent(ev)}
                          onClick={(e) => {
                            e.stopPropagation();
                            setEditingEvent(ev);
                          }}
                          className="px-2 py-1 rounded-xl text-[11px] font-semibold text-foreground flex items-center justify-between gap-1.5 shadow-sm hover:brightness-95 transition"
                          style={bgStyle}
                        >
                          <div className="truncate">
                            {!ev.allDay && (
                              <span className="opacity-70 mr-1 font-medium">
                                {format(parseISO(ev.startAt), 'h:mma').toLowerCase()}
                              </span>
                            )}
                            {ev.title}
                          </div>
                          {assigned.length > 0 && (
                            <div className="flex -space-x-1 shrink-0">
                              {assigned.slice(0, 3).map((m) => (
                                <span
                                  key={m.id}
                                  className="w-4 h-4 rounded-full text-[9px] font-bold text-white flex items-center justify-center ring-1 ring-card"
                                  style={{ backgroundColor: m.color }}
                                >
                                  {m.name.slice(0, 1).toUpperCase()}
                                </span>
                              ))}
                            </div>
                          )}
                        </div>
                      );
                    })}
                    {dayEvents.length > 4 && (
                      <div className="text-[11px] font-semibold text-muted-foreground pl-1">
                        +{dayEvents.length - 4} more
                      </div>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* WEEK / 3-DAY / DAY TIME-GRID VIEW */}
      {(mode === 'week' || mode === '3day' || mode === 'day') && (
        <div className="flex-1 min-h-0 bg-card border border-border rounded-3xl overflow-hidden flex flex-col shadow-sm">
          <div
            className="grid border-b border-border bg-muted/30 shrink-0"
            style={{ gridTemplateColumns: `64px repeat(${multiColumnDays.length}, minmax(0, 1fr))` }}
          >
            <div className="p-3" />
            {multiColumnDays.map((day) => {
              const isToday = isSameDay(day, new Date());
              const allDayEvs = eventsForDay(day).filter((e) => e.allDay);
              return (
                <div key={day.toISOString()} className="p-2.5 border-l border-border">
                  <div className={`text-sm font-bold ${isToday ? 'text-primary' : ''}`}>
                    {format(day, 'EEE M/d')}
                  </div>
                  <div className="mt-1 space-y-1">
                    {allDayEvs.map((ev) => (
                      <div
                        key={ev.id}
                        onClick={() => setEditingEvent(ev)}
                        className="px-2 py-0.5 rounded-md bg-primary text-primary-foreground text-[11px] font-semibold truncate cursor-pointer"
                      >
                        {ev.title}
                      </div>
                    ))}
                  </div>
                </div>
              );
            })}
          </div>

          <div className="flex-1 overflow-y-auto">
            {hours.map((hour) => (
              <div
                key={hour}
                className="grid border-b border-border/50 min-h-[60px]"
                style={{
                  gridTemplateColumns: `64px repeat(${multiColumnDays.length}, minmax(0, 1fr))`,
                }}
              >
                <div className="p-2 text-[11px] text-muted-foreground text-right pr-3">
                  {format(new Date(2026, 0, 1, hour), 'h a')}
                </div>
                {multiColumnDays.map((day) => {
                  const slotEvents = eventsForDay(day).filter((ev) => {
                    if (ev.allDay) return false;
                    return parseISO(ev.startAt).getHours() === hour;
                  });
                  return (
                    <div
                      key={day.toISOString()}
                      onClick={() => openNewEventAt(day, hour)}
                      onDragOver={(e) => e.preventDefault()}
                      onDrop={() => void handleDropEventOnDay(day, hour)}
                      className="border-l border-border/50 p-1 hover:bg-accent/25 cursor-pointer space-y-1"
                    >
                      {slotEvents.map((ev) => {
                        const owner = profiles.find((p) => ev.profileIds.includes(p.id));
                        const color = ev.color || owner?.color || '#38bdf8';
                        return (
                          <div
                            key={ev.id}
                            draggable={!ev.readOnly}
                            onDragStart={() => setDraggedEvent(ev)}
                            onClick={(e) => {
                              e.stopPropagation();
                              setEditingEvent(ev);
                            }}
                            className="p-2 rounded-xl text-xs font-bold text-white shadow-sm"
                            style={{ backgroundColor: color }}
                          >
                            <div className="truncate">{ev.title}</div>
                            <div className="text-[10px] text-white/85">
                              {format(parseISO(ev.startAt), 'h:mm a')} –{' '}
                              {format(parseISO(ev.endAt), 'h:mm a')}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  );
                })}
              </div>
            ))}
          </div>
        </div>
      )}

      {/* CONTINUOUS AGENDA VIEW */}
      {mode === 'agenda' && (
        <div className="flex-1 min-h-0 overflow-y-auto bg-card border border-border rounded-3xl p-5 space-y-2.5 shadow-sm">
          {filteredEvents
            .filter((e) => parseISO(e.endAt) >= subDays(cursor, 1))
            .slice(0, 60)
            .map((ev) => {
              const owner = profiles.find((p) => ev.profileIds.includes(p.id));
              const color = ev.color || owner?.color || '#38bdf8';
              return (
                <div
                  key={ev.id}
                  onClick={() => setEditingEvent(ev)}
                  className="p-4 rounded-2xl bg-muted/35 hover:bg-accent/50 border border-border/60 flex items-center justify-between gap-4 cursor-pointer"
                >
                  <div className="flex items-center gap-4 min-w-0">
                    <div
                      className="w-2 h-11 rounded-full shrink-0"
                      style={{ backgroundColor: color }}
                    />
                    <div className="min-w-0">
                      <div className="text-xs font-medium text-muted-foreground">
                        {format(parseISO(ev.startAt), 'EEEE, MMM d')} ·{' '}
                        {ev.allDay
                          ? 'All Day'
                          : `${format(parseISO(ev.startAt), 'h:mm a')} – ${format(
                              parseISO(ev.endAt),
                              'h:mm a'
                            )}`}
                      </div>
                      <div className="font-bold text-base truncate mt-0.5">{ev.title}</div>
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    {profiles
                      .filter((p) => ev.profileIds.includes(p.id))
                      .map((p) => (
                        <span
                          key={p.id}
                          className="px-3 py-1 rounded-full text-xs font-semibold"
                          style={{ backgroundColor: `${p.color}25` }}
                        >
                          {p.avatar} {p.name}
                        </span>
                      ))}
                  </div>
                </div>
              );
            })}
        </div>
      )}

      {/* Floating + FAB */}
      <button
        onClick={() => openNewEventAt(cursor)}
        className="fixed bottom-16 right-5 xl:right-[84px] z-30 w-12 h-12 rounded-2xl bg-primary text-primary-foreground shadow-lg hover:scale-105 transition flex items-center justify-center"
        title="Add Event"
      >
        <Plus className="w-7 h-7" />
      </button>
    </div>
  );
};
