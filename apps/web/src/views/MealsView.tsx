import React, { useMemo, useState } from 'react';
import { addDays, format, startOfWeek } from 'date-fns';
import type { MealPlanEntry, MealSlot } from '@family-os/shared';
import { ChevronLeft, ChevronRight, ShoppingCart, X } from 'lucide-react';
import { useAppState } from '../context/AppStateContext';
import { apiFetch, formatLocalDateKey } from '../lib/api';

const SLOT_CONFIG: { id: MealSlot; label: string; accent: string }[] = [
  { id: 'breakfast', label: 'Breakfast', accent: '#fbbf24' },
  { id: 'lunch', label: 'Lunch', accent: '#38bdf8' },
  { id: 'dinner', label: 'Dinner', accent: '#34d399' },
  { id: 'snack', label: 'Snack', accent: '#a78bfa' },
];

export const MealsView: React.FC = () => {
  const { meals, recipes, setActiveTab, showToast } = useAppState();
  const [weekStart, setWeekStart] = useState(() => startOfWeek(new Date(), { weekStartsOn: 1 }));
  const [activeSlot, setActiveSlot] = useState<{ dateKey: string; slot: MealSlot } | null>(null);
  const [slotRecipeId, setSlotRecipeId] = useState('');
  const [slotCustomTitle, setSlotCustomTitle] = useState('');
  const [draggedMeal, setDraggedMeal] = useState<MealPlanEntry | null>(null);

  const weekDays = useMemo(
    () => Array.from({ length: 7 }, (_, i) => addDays(weekStart, i)),
    [weekStart]
  );

  const saveMealSlot = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeSlot || (!slotRecipeId && !slotCustomTitle.trim())) return;
    await apiFetch('/api/meals', {
      method: 'POST',
      body: JSON.stringify({
        dateKey: activeSlot.dateKey,
        slot: activeSlot.slot,
        recipeId: slotRecipeId || null,
        customTitle: slotCustomTitle.trim() || null,
      }),
    });
    setActiveSlot(null);
    setSlotRecipeId('');
    setSlotCustomTitle('');
    showToast('Meal planned');
  };

  const handleDropMeal = async (targetDateKey: string, targetSlot: MealSlot) => {
    if (!draggedMeal) return;
    if (draggedMeal.dateKey === targetDateKey && draggedMeal.slot === targetSlot) {
      setDraggedMeal(null);
      return;
    }
    await apiFetch('/api/meals', {
      method: 'POST',
      body: JSON.stringify({
        dateKey: targetDateKey,
        slot: targetSlot,
        recipeId: draggedMeal.recipeId || null,
        customTitle: draggedMeal.customTitle || null,
        servings: draggedMeal.servings,
      }),
    });
    await apiFetch(`/api/meals/${draggedMeal.id}`, { method: 'DELETE' });
    setDraggedMeal(null);
    showToast('Meal moved');
  };

  const generateWeekGroceries = async () => {
    const res = await apiFetch<{ addedCount: number; mergedCount: number }>(
      '/api/meals/generate-groceries',
      {
        method: 'POST',
        body: JSON.stringify({
          startDateKey: formatLocalDateKey(weekDays[0]),
          endDateKey: formatLocalDateKey(weekDays[6]),
        }),
      }
    );
    showToast(
      'Grocery List Updated',
      `Added ${res.addedCount} new, merged ${res.mergedCount} existing`
    );
    setActiveTab('lists');
  };

  return (
    <div className="h-full w-full flex flex-col gap-4 overflow-hidden">
      <div className="flex flex-wrap items-center justify-between gap-3 shrink-0">
        <div className="flex items-center gap-2">
          <button
            onClick={() => setWeekStart((w) => addDays(w, -7))}
            className="w-10 h-10 rounded-full bg-card border border-border hover:bg-muted flex items-center justify-center"
          >
            <ChevronLeft className="w-4 h-4" />
          </button>
          <button
            onClick={() => setWeekStart(startOfWeek(new Date(), { weekStartsOn: 1 }))}
            className="h-10 px-4 rounded-full bg-card border border-border hover:bg-muted text-xs font-semibold"
          >
            This Week
          </button>
          <button
            onClick={() => setWeekStart((w) => addDays(w, 7))}
            className="w-10 h-10 rounded-full bg-card border border-border hover:bg-muted flex items-center justify-center"
          >
            <ChevronRight className="w-4 h-4" />
          </button>
          <h2 className="text-base font-bold ml-2">
            {format(weekDays[0], 'MMM d')} – {format(weekDays[6], 'MMM d')}
          </h2>
        </div>

        <button
          onClick={generateWeekGroceries}
          className="h-11 px-5 rounded-full bg-emerald-500 text-zinc-950 font-bold text-xs flex items-center gap-2 shadow-sm hover:opacity-90"
        >
          <ShoppingCart className="w-4 h-4" /> Send Week to Grocery List
        </button>
      </div>

      {/* 7-Day Full-Height Meal Columns */}
      <div className="flex-1 flex gap-3 overflow-x-auto pb-2 snap-x">
        {weekDays.map((day) => {
          const dateKey = formatLocalDateKey(day);
          const isToday = dateKey === formatLocalDateKey(new Date());
          const dayMeals = meals.filter((m) => m.dateKey === dateKey);

          return (
            <div
              key={dateKey}
              className={`flex-1 min-w-[200px] h-full rounded-3xl border p-3.5 flex flex-col gap-2.5 snap-start ${
                isToday ? 'bg-primary/5 border-primary/40' : 'bg-card border-border'
              }`}
            >
              <div className="pb-2 border-b border-border flex items-baseline justify-between shrink-0">
                <span className="text-sm font-bold">{format(day, 'EEE')}</span>
                <span className="text-xs text-muted-foreground">{format(day, 'MMM d')}</span>
              </div>

              <div className="flex-1 flex flex-col gap-2.5 overflow-y-auto">
                {SLOT_CONFIG.map((slot) => {
                  const entry = dayMeals.find((m) => m.slot === slot.id);
                  return (
                    <div
                      key={slot.id}
                      draggable={Boolean(entry)}
                      onDragStart={() => entry && setDraggedMeal(entry)}
                      onDragOver={(e) => e.preventDefault()}
                      onDrop={() => void handleDropMeal(dateKey, slot.id)}
                      onClick={() => {
                        setActiveSlot({ dateKey, slot: slot.id });
                        setSlotRecipeId(entry?.recipeId || '');
                        setSlotCustomTitle(entry?.customTitle || '');
                      }}
                      style={{
                        backgroundColor: entry ? `${slot.accent}20` : undefined,
                        borderColor: entry ? `${slot.accent}55` : undefined,
                      }}
                      className={`flex-1 min-h-[78px] p-3 rounded-2xl border cursor-pointer flex flex-col justify-between transition ${
                        entry ? 'shadow-sm' : 'bg-muted/30 border-border/60 hover:bg-muted/60'
                      }`}
                    >
                      <div className="flex items-center justify-between">
                        <span
                          className="text-[10px] font-bold uppercase tracking-wider"
                          style={{ color: slot.accent }}
                        >
                          {slot.label}
                        </span>
                        {entry && (
                          <button
                            onClick={(e) => {
                              e.stopPropagation();
                              void apiFetch(`/api/meals/${entry.id}`, { method: 'DELETE' });
                            }}
                            className="text-muted-foreground hover:text-red-400"
                          >
                            <X className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                      <div className="text-xs font-semibold line-clamp-2 mt-1">
                        {entry ? (
                          entry.recipeTitle || entry.customTitle
                        ) : (
                          <span className="text-muted-foreground/50 font-normal">+ Plan</span>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          );
        })}
      </div>

      {activeSlot && (
        <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-center justify-center p-4">
          <form
            onSubmit={saveMealSlot}
            className="w-full max-w-md bg-card border border-border rounded-3xl p-6 space-y-4 shadow-2xl"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-lg font-bold capitalize">
                {activeSlot.slot} · {activeSlot.dateKey}
              </h3>
              <button type="button" onClick={() => setActiveSlot(null)}>
                <X className="w-5 h-5" />
              </button>
            </div>
            <select
              value={slotRecipeId}
              onChange={(e) => {
                setSlotRecipeId(e.target.value);
                if (e.target.value) setSlotCustomTitle('');
              }}
              className="w-full h-12 px-3.5 rounded-xl bg-muted border border-border text-sm"
            >
              <option value="">Pick from Recipe Vault (auto-grocery)...</option>
              {recipes.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.title}
                </option>
              ))}
            </select>
            <input
              type="text"
              placeholder="Or quick meal (e.g. Taco Night, Leftovers)"
              value={slotCustomTitle}
              onChange={(e) => {
                setSlotCustomTitle(e.target.value);
                if (e.target.value) setSlotRecipeId('');
              }}
              className="w-full h-12 px-4 rounded-xl bg-muted border border-border text-sm"
            />
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setActiveSlot(null)}
                className="h-11 px-4 rounded-xl text-xs hover:bg-muted"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="h-11 px-6 rounded-xl bg-primary text-primary-foreground text-xs font-semibold"
              >
                Save Meal
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
