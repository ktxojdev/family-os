import React, { useMemo, useState } from 'react';
import type { Profile, RoutinePeriod } from '@family-os/shared';
import { Check, Plus, Star, Timer, Trash2, X } from 'lucide-react';
import { IconPickerGrid, MIcon, SmartGlyph } from '../components/MaterialIcon';
import { AnimatedNumber } from '../components/ReactBits';
import { useAppState } from '../context/AppStateContext';
import { apiFetch, formatLocalDateKey, playStarChime } from '../lib/api';

type ColumnFilter = RoutinePeriod | 'chores' | 'all';

const PERIOD_META: { id: ColumnFilter; label: string; icon: string }[] = [
  { id: 'morning', label: 'Morning', icon: 'wb_twilight' },
  { id: 'afternoon', label: 'Afternoon', icon: 'wb_sunny' },
  { id: 'evening', label: 'Evening', icon: 'bedtime' },
  { id: 'chores', label: 'Chores', icon: 'cleaning_services' },
];

const CircularProgressRing: React.FC<{
  done: number;
  total: number;
  color: string;
  active: boolean;
  icon: string;
  label: string;
  onClick: () => void;
}> = ({ done, total, color, active, icon, label, onClick }) => {
  const pct = total > 0 ? done / total : 0;
  const r = 19;
  const circ = 2 * Math.PI * r;
  const offset = circ * (1 - pct);

  return (
    <button
      onClick={onClick}
      className={`flex flex-col items-center gap-1 transition ${
        active ? 'scale-105' : 'opacity-60 hover:opacity-100'
      }`}
    >
      <div className="relative w-11 h-11 flex items-center justify-center">
        <svg className="w-11 h-11 -rotate-90">
          <circle
            cx="22"
            cy="22"
            r={r}
            stroke="currentColor"
            strokeWidth="3"
            fill="transparent"
            className="text-border"
          />
          <circle
            cx="22"
            cy="22"
            r={r}
            stroke={color}
            strokeWidth="3"
            strokeLinecap="round"
            fill="transparent"
            strokeDasharray={circ}
            strokeDashoffset={offset}
          />
        </svg>
        <span className="absolute" style={{ color: active ? color : undefined }}>
          <MIcon name={icon} filled={active} size={19} />
        </span>
      </div>
      <span className={`text-[10px] font-semibold ${active ? 'text-foreground' : 'text-muted-foreground'}`}>
        {label}
      </span>
    </button>
  );
};

export const TasksBoardView: React.FC = () => {
  const {
    profiles,
    selectedProfileId,
    routines,
    chores,
    setActiveTimer,
    triggerConfetti,
    showToast,
  } = useAppState();

  const [memberFilter, setMemberFilter] = useState<Record<string, ColumnFilter>>({});
  const [addModalOpen, setAddModalOpen] = useState(false);
  const [addMode, setAddMode] = useState<'routine' | 'chore'>('routine');
  const [targetProfileId, setTargetProfileId] = useState('');
  const [title, setTitle] = useState('');
  const [icon, setIcon] = useState('ms:dentistry');
  const [period, setPeriod] = useState<RoutinePeriod>('morning');
  const [stars, setStars] = useState(5);
  const [timerMins, setTimerMins] = useState(0);
  const [choreFreq, setChoreFreq] = useState<'daily' | 'weekdays' | 'weekly' | 'rotating'>('daily');
  const [requiresApproval, setRequiresApproval] = useState(false);

  const todayKey = formatLocalDateKey();
  const visibleProfiles = useMemo(() => {
    if (selectedProfileId) return profiles.filter((p) => p.id === selectedProfileId);
    const named = profiles.filter((p) => p.name.toLowerCase() !== 'everyone');
    return named.length > 0 ? named : profiles;
  }, [profiles, selectedProfileId]);

  const handleToggleRoutineStep = async (stepId: string) => {
    const res = await apiFetch<{ completed: boolean; starsAwarded: number }>(
      `/api/routines/steps/${stepId}/toggle`,
      { method: 'POST', body: JSON.stringify({ date: todayKey }) }
    );
    if (res.completed) {
      playStarChime();
      triggerConfetti();
      if (res.starsAwarded > 0) showToast(`+${res.starsAwarded} ⭐ earned!`);
    }
  };

  const handleToggleChore = async (choreId: string, profileId: string) => {
    const res = await apiFetch<{ status: string; starValue: number }>(
      `/api/chores/${choreId}/toggle`,
      { method: 'POST', body: JSON.stringify({ profileId, date: todayKey }) }
    );
    if (res.status === 'approved') {
      playStarChime();
      triggerConfetti();
      showToast(`+${res.starValue} ⭐ earned!`);
    } else if (res.status === 'pending') {
      showToast('Submitted for Parent Approval');
    }
  };

  const handleCreateTask = async (e: React.FormEvent) => {
    e.preventDefault();
    const pid = targetProfileId || visibleProfiles[0]?.id;
    if (!title.trim() || !pid) return;

    if (addMode === 'routine') {
      const existingRoutine = routines.find(
        (r) => r.profileId === pid && r.period === period
      );
      if (existingRoutine) {
        await apiFetch(`/api/routines/${existingRoutine.id}/steps`, {
          method: 'POST',
          body: JSON.stringify({
            title: title.trim(),
            icon: icon || '✨',
            timerSeconds: timerMins > 0 ? Math.round(timerMins * 60) : null,
            starValue: stars,
          }),
        });
      } else {
        const periodLabel = period.charAt(0).toUpperCase() + period.slice(1);
        await apiFetch('/api/routines', {
          method: 'POST',
          body: JSON.stringify({
            profileId: pid,
            title: `${periodLabel} Routine`,
            period,
            steps: [
              {
                title: title.trim(),
                icon: icon || '✨',
                timerSeconds: timerMins > 0 ? Math.round(timerMins * 60) : null,
                starValue: stars,
              },
            ],
          }),
        });
      }
      showToast('Added to routine board');
    } else {
      await apiFetch('/api/chores', {
        method: 'POST',
        body: JSON.stringify({
          title: title.trim(),
          icon: icon || '🧹',
          starValue: stars,
          frequency: choreFreq,
          daysOfWeek: choreFreq === 'weekdays' ? [1, 2, 3, 4, 5] : [0, 1, 2, 3, 4, 5, 6],
          assignedProfileIds: [pid],
          requiresApproval,
        }),
      });
      showToast('Chore added to board');
    }

    setTitle('');
    setTimerMins(0);
    setAddModalOpen(false);
  };

  const getMemberTasks = (p: Profile) => {
    const memberRoutines = routines.filter((r) => r.profileId === p.id);
    const memberChores = chores.filter(
      (c) => c.assignedProfileIds.length === 0 || c.assignedProfileIds.includes(p.id)
    );

    const stepsByPeriod = (per: RoutinePeriod) =>
      memberRoutines
        .filter((r) => r.period === per)
        .flatMap((r) => r.steps);

    const allSteps = memberRoutines.flatMap((r) => r.steps);
    const totalCount = allSteps.length + memberChores.length;
    const doneCount =
      allSteps.filter((s) => s.completedToday).length +
      memberChores.filter((c) => Boolean(c.completedForDate?.[p.id])).length;

    return { stepsByPeriod, memberChores, totalCount, doneCount };
  };

  return (
    <div className="h-full w-full relative overflow-hidden flex flex-col">
      {/* SKYLIGHT MAX SIDE-BY-SIDE MEMBER COLUMNS */}
      <div className="flex-1 flex gap-4 overflow-x-auto pb-2 snap-x">
        {visibleProfiles.map((p) => {
          const { stepsByPeriod, memberChores, totalCount, doneCount } = getMemberTasks(p);
          const activeFilter = memberFilter[p.id] || 'all';

          const sectionsToRender: {
            heading: string;
            kind: 'routine' | 'chore';
            items: {
              id: string;
              title: string;
              icon: string;
              stars: number;
              timerSeconds?: number | null;
              done: boolean;
              pending?: boolean;
            }[];
          }[] = [];

          if (activeFilter === 'all' || activeFilter === 'morning') {
            const items = stepsByPeriod('morning').map((s) => ({
              id: s.id,
              title: s.title,
              icon: s.icon,
              stars: s.starValue,
              timerSeconds: s.timerSeconds,
              done: Boolean(s.completedToday),
            }));
            if (items.length > 0 || activeFilter === 'morning') {
              sectionsToRender.push({ heading: 'Morning', kind: 'routine', items });
            }
          }
          if (activeFilter === 'all' || activeFilter === 'afternoon') {
            const items = stepsByPeriod('afternoon').map((s) => ({
              id: s.id,
              title: s.title,
              icon: s.icon,
              stars: s.starValue,
              timerSeconds: s.timerSeconds,
              done: Boolean(s.completedToday),
            }));
            if (items.length > 0 || activeFilter === 'afternoon') {
              sectionsToRender.push({ heading: 'Afternoon', kind: 'routine', items });
            }
          }
          if (activeFilter === 'all' || activeFilter === 'evening') {
            const items = [...stepsByPeriod('evening'), ...stepsByPeriod('bedtime')].map((s) => ({
              id: s.id,
              title: s.title,
              icon: s.icon,
              stars: s.starValue,
              timerSeconds: s.timerSeconds,
              done: Boolean(s.completedToday),
            }));
            if (items.length > 0 || activeFilter === 'evening') {
              sectionsToRender.push({ heading: 'Evening', kind: 'routine', items });
            }
          }
          if (activeFilter === 'all' || activeFilter === 'chores') {
            const items = memberChores.map((c) => ({
              id: c.id,
              title: c.title,
              icon: c.icon,
              stars: c.starValue,
              done: Boolean(c.completedForDate?.[p.id]),
              pending: c.completedForDate?.[p.id] === 'pending',
            }));
            if (items.length > 0 || activeFilter === 'chores') {
              sectionsToRender.push({ heading: 'Chores', kind: 'chore', items });
            }
          }

          return (
            <div
              key={p.id}
              className="flex-1 min-w-[270px] h-full rounded-3xl border border-border/80 flex flex-col overflow-hidden snap-start"
              style={{
                background: `linear-gradient(180deg, ${p.color}18 0%, ${p.color}08 100%)`,
              }}
            >
              {/* Column Top Header (Avatar + Name + Progress Pill + Star Pill) */}
              <div className="p-4 pb-3 space-y-3 shrink-0">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-3 min-w-0">
                    <div
                      className="w-12 h-12 rounded-full flex items-center justify-center text-white shrink-0 shadow-sm"
                      style={{
                        backgroundColor: p.color,
                        boxShadow: `0 0 0 3px ${p.color}35`,
                      }}
                    >
                      <SmartGlyph value={p.avatar} size={24} />
                    </div>
                    <div className="min-w-0">
                      <div className="text-lg font-bold tracking-tight truncate">{p.name}</div>
                      <div className="flex items-center gap-2 mt-0.5">
                        <span className="px-2 py-0.5 rounded-full bg-card/80 border border-border text-[11px] font-semibold">
                          ✓ {doneCount}/{totalCount}
                        </span>
                        <span className="px-2 py-0.5 rounded-full bg-amber-500/15 text-amber-500 dark:text-amber-400 text-[11px] font-bold flex items-center gap-0.5">
                          <Star className="w-3 h-3 fill-current" /> <AnimatedNumber value={p.starBalance} />
                        </span>
                      </div>
                    </div>
                  </div>
                </div>

                {/* 4 Circular Progress Ring Toggles (Skylight Signature Row!) */}
                <div className="flex items-center justify-between px-1 pt-1">
                  {PERIOD_META.map((pm) => {
                    let ringTotal = 0;
                    let ringDone = 0;
                    if (pm.id === 'chores') {
                      ringTotal = memberChores.length;
                      ringDone = memberChores.filter((c) => Boolean(c.completedForDate?.[p.id])).length;
                    } else if (pm.id === 'evening') {
                      const evSteps = [...stepsByPeriod('evening'), ...stepsByPeriod('bedtime')];
                      ringTotal = evSteps.length;
                      ringDone = evSteps.filter((s) => s.completedToday).length;
                    } else if (pm.id !== 'all') {
                      const st = stepsByPeriod(pm.id);
                      ringTotal = st.length;
                      ringDone = st.filter((s) => s.completedToday).length;
                    }

                    const isSelected = activeFilter === pm.id;
                    return (
                      <CircularProgressRing
                        key={pm.id}
                        done={ringDone}
                        total={ringTotal}
                        color={p.color}
                        active={isSelected || activeFilter === 'all'}
                        icon={pm.icon}
                        label={pm.label}
                        onClick={() =>
                          setMemberFilter((prev) => ({
                            ...prev,
                            [p.id]: prev[p.id] === pm.id ? 'all' : pm.id,
                          }))
                        }
                      />
                    );
                  })}
                </div>
              </div>

              {/* Scrollable Big Tactile Task Cards */}
              <div className="flex-1 overflow-y-auto px-3.5 pb-6 space-y-4">
                {sectionsToRender.length === 0 ? (
                  <button
                    onClick={() => {
                      setTargetProfileId(p.id);
                      setAddModalOpen(true);
                    }}
                    className="w-full py-12 rounded-2xl border-2 border-dashed border-border/70 text-xs font-medium text-muted-foreground hover:text-foreground transition"
                  >
                    + Add {p.name}&apos;s morning tasks or chores
                  </button>
                ) : (
                  sectionsToRender.map((sec) => (
                    <div key={sec.heading} className="space-y-2.5">
                      <div className="text-sm font-bold px-1">{sec.heading}</div>
                      {sec.items.map((item) => (
                        <div
                          key={item.id}
                          onClick={() =>
                            sec.kind === 'routine'
                              ? handleToggleRoutineStep(item.id)
                              : handleToggleChore(item.id, p.id)
                          }
                          style={{
                            backgroundColor: item.done ? `${p.color}45` : `${p.color}1a`,
                            borderColor: item.done ? `${p.color}88` : `${p.color}38`,
                          }}
                          className={`group relative rounded-3xl p-4 border cursor-pointer transition-all select-none flex flex-col justify-between min-h-[128px] ${
                            item.done
                              ? 'shadow-inner'
                              : 'hover:brightness-95 shadow-sm'
                          }`}
                        >
                          {/* Delete icon on hover */}
                          <button
                            onClick={(e) => {
                              e.stopPropagation();
                              void apiFetch(
                                sec.kind === 'routine'
                                  ? `/api/routines/steps/${item.id}`
                                  : `/api/chores/${item.id}`,
                                { method: 'DELETE' }
                              );
                            }}
                            className="absolute top-2.5 right-2.5 opacity-0 group-hover:opacity-100 w-7 h-7 rounded-full bg-background/80 flex items-center justify-center text-muted-foreground hover:text-red-400 transition"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>

                          {/* Large Centered Material Illustration */}
                          <div className="flex items-center justify-center my-2" style={{ color: p.color }}>
                            <SmartGlyph value={item.icon} size={42} />
                          </div>

                          {/* Bottom Row: Title + Star Pill + Timer + Big Circular Check */}
                          <div className="flex items-end justify-between gap-2 mt-2">
                            <div className="min-w-0">
                              <div className="text-sm font-bold leading-snug truncate">
                                {item.title}
                              </div>
                              <div className="flex items-center gap-1.5 mt-1">
                                <span className="inline-flex items-center gap-0.5 px-2 py-0.5 rounded-full bg-background/80 text-[11px] font-bold text-amber-500 dark:text-amber-400">
                                  <Star className="w-3 h-3 fill-current" /> {item.stars}
                                </span>
                                {item.timerSeconds && (
                                  <button
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      setActiveTimer({
                                        title: item.title,
                                        icon: item.icon,
                                        totalSeconds: item.timerSeconds!,
                                      });
                                    }}
                                    className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-sky-500/15 text-sky-500 dark:text-sky-400 text-[11px] font-semibold hover:bg-sky-500/25"
                                  >
                                    <Timer className="w-3 h-3" />
                                    {Math.round(item.timerSeconds / 60)}m
                                  </button>
                                )}
                                {item.pending && (
                                  <span className="text-[10px] font-semibold text-amber-400">
                                    Pending
                                  </span>
                                )}
                              </div>
                            </div>

                            <div
                              style={{
                                backgroundColor: item.done ? p.color : undefined,
                                borderColor: item.done ? p.color : undefined,
                              }}
                              className={`w-8 h-8 rounded-full border-2 flex items-center justify-center shrink-0 transition ${
                                item.done
                                  ? 'text-white shadow-sm'
                                  : 'bg-background/70 border-border'
                              }`}
                            >
                              {item.done && <Check className="w-4 h-4 stroke-[3]" />}
                            </div>
                          </div>
                        </div>
                      ))}
                    </div>
                  ))
                )}
              </div>
            </div>
          );
        })}
      </div>

      {/* Floating + Action Button (Skylight Max Style!) */}
      <button
        onClick={() => {
          setTargetProfileId(visibleProfiles[0]?.id || '');
          setAddModalOpen(true);
        }}
        className="fixed bottom-16 right-5 xl:right-[84px] z-30 w-12 h-12 rounded-2xl bg-primary text-primary-foreground shadow-lg hover:scale-105 active:scale-95 transition flex items-center justify-center"
        title="Add Routine Task or Chore"
      >
        <Plus className="w-7 h-7" />
      </button>

      {/* Clean Modal Sheet for Adding Task / Chore */}
      {addModalOpen && (
        <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-center justify-center p-4">
          <form
            onSubmit={handleCreateTask}
            className="w-full max-w-md bg-card border border-border rounded-3xl p-6 space-y-4 shadow-2xl"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-lg font-bold">Add to Tasks Board</h3>
              <button type="button" onClick={() => setAddModalOpen(false)}>
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="grid grid-cols-2 gap-2 p-1 bg-muted rounded-xl">
              <button
                type="button"
                onClick={() => setAddMode('routine')}
                className={`h-10 rounded-lg text-xs font-semibold ${
                  addMode === 'routine' ? 'bg-card shadow-sm' : 'text-muted-foreground'
                }`}
              >
                Daily Routine Step
              </button>
              <button
                type="button"
                onClick={() => setAddMode('chore')}
                className={`h-10 rounded-lg text-xs font-semibold ${
                  addMode === 'chore' ? 'bg-card shadow-sm' : 'text-muted-foreground'
                }`}
              >
                Household Chore
              </button>
            </div>

            <input
              type="text"
              required
              autoFocus
              placeholder={addMode === 'routine' ? 'e.g. Brush teeth, Make bed' : 'e.g. Feed dog, Empty dishwasher'}
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              className="w-full h-12 px-4 rounded-2xl bg-muted border border-border text-sm font-medium"
            />

            {/* Curated Material 3 Icon Picker */}
            <div>
              <div className="text-xs font-semibold text-muted-foreground mb-1.5">Choose Icon</div>
              <IconPickerGrid value={icon} onChange={setIcon} category="task" />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="text-xs text-muted-foreground block mb-1">Family Member</label>
                <select
                  value={targetProfileId}
                  onChange={(e) => setTargetProfileId(e.target.value)}
                  className="w-full h-11 px-3 rounded-xl bg-muted border border-border text-sm"
                >
                  {profiles.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="text-xs text-muted-foreground block mb-1">
                  {addMode === 'routine' ? 'Time of Day' : 'Frequency'}
                </label>
                {addMode === 'routine' ? (
                  <select
                    value={period}
                    onChange={(e) => setPeriod(e.target.value as RoutinePeriod)}
                    className="w-full h-11 px-3 rounded-xl bg-muted border border-border text-sm"
                  >
                    <option value="morning">Morning</option>
                    <option value="afternoon">Afternoon</option>
                    <option value="evening">Evening</option>
                    <option value="bedtime">Bedtime</option>
                  </select>
                ) : (
                  <select
                    value={choreFreq}
                    onChange={(e) => setChoreFreq(e.target.value as typeof choreFreq)}
                    className="w-full h-11 px-3 rounded-xl bg-muted border border-border text-sm"
                  >
                    <option value="daily">Daily</option>
                    <option value="weekdays">Weekdays</option>
                    <option value="weekly">Weekly</option>
                    <option value="rotating">Rotating</option>
                  </select>
                )}
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="text-xs text-muted-foreground block mb-1">Star Reward ⭐</label>
                <input
                  type="number"
                  min={1}
                  max={100}
                  value={stars}
                  onChange={(e) => setStars(Number(e.target.value))}
                  className="w-full h-11 px-3 rounded-xl bg-muted border border-border text-sm font-semibold"
                />
              </div>
              {addMode === 'routine' ? (
                <div>
                  <label className="text-xs text-muted-foreground block mb-1">
                    Visual Timer (min, 0=none)
                  </label>
                  <input
                    type="number"
                    min={0}
                    max={120}
                    value={timerMins}
                    onChange={(e) => setTimerMins(Number(e.target.value))}
                    className="w-full h-11 px-3 rounded-xl bg-muted border border-border text-sm"
                  />
                </div>
              ) : (
                <label className="flex items-center gap-2 text-xs font-medium pt-5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={requiresApproval}
                    onChange={(e) => setRequiresApproval(e.target.checked)}
                    className="w-4 h-4"
                  />
                  Require Parent Approval
                </label>
              )}
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setAddModalOpen(false)}
                className="h-11 px-4 rounded-xl text-xs hover:bg-muted"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="h-11 px-6 rounded-xl bg-primary text-primary-foreground text-xs font-semibold"
              >
                Add Card
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
