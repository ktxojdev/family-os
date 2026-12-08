import React, { useState } from 'react';
import { Gift, History, Lock, Plus, ShieldCheck, Star, Trash2, X } from 'lucide-react';
import { IconPickerGrid, SmartGlyph } from '../components/MaterialIcon';
import { useAppState } from '../context/AppStateContext';
import { apiFetch, playStarChime } from '../lib/api';

export const RewardsView: React.FC = () => {
  const {
    profiles,
    selectedProfileId,
    rewards,
    choreApprovals,
    redemptions,
    starLedger,
    settings,
    triggerConfetti,
    showToast,
  } = useAppState();

  const [tab, setTab] = useState<'store' | 'approvals' | 'history'>('store');
  const [addOpen, setAddOpen] = useState(false);
  const [title, setTitle] = useState('');
  const [icon, setIcon] = useState('ms:icecream');
  const [cost, setCost] = useState(20);
  const [pinInput, setPinInput] = useState('');

  const activeProfile = profiles.find((p) => p.id === selectedProfileId) || profiles[0];
  const pendingCount =
    choreApprovals.length + redemptions.filter((r) => r.status === 'pending').length;

  const createReward = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) return;
    await apiFetch('/api/rewards', {
      method: 'POST',
      body: JSON.stringify({ title: title.trim(), icon, starCost: cost, requiresApproval: true }),
    });
    setTitle('');
    setAddOpen(false);
    showToast('Reward added to Star Store');
  };

  const redeem = async (rewardId: string) => {
    if (!activeProfile) return;
    try {
      await apiFetch(`/api/rewards/${rewardId}/redeem`, {
        method: 'POST',
        body: JSON.stringify({ profileId: activeProfile.id }),
      });
      playStarChime();
      triggerConfetti();
      showToast(`Redeemed for ${activeProfile.name}!`);
    } catch (err) {
      showToast('Cannot redeem', err instanceof Error ? err.message : String(err));
    }
  };

  return (
    <div className="h-full w-full flex flex-col gap-4 overflow-hidden relative">
      {/* Member Star Balances Row */}
      <div className="flex gap-3 overflow-x-auto no-scrollbar shrink-0">
        {profiles.map((p) => (
          <div
            key={p.id}
            style={{ background: `linear-gradient(135deg, ${p.color}22, ${p.color}08)` }}
            className="min-w-[200px] flex-1 p-4 rounded-2xl border border-border flex items-center justify-between gap-3"
          >
            <div className="flex items-center gap-3 min-w-0">
              <span
                className="w-11 h-11 rounded-full flex items-center justify-center text-white shrink-0"
                style={{ backgroundColor: p.color, boxShadow: `0 0 0 3px ${p.color}35` }}
              >
                <SmartGlyph value={p.avatar} size={22} />
              </span>
              <div className="min-w-0">
                <div className="text-sm font-bold truncate">{p.name}</div>
                <div className="text-[11px] text-muted-foreground capitalize">{p.role}</div>
              </div>
            </div>
            <div className="px-3 py-1.5 rounded-full bg-amber-500/15 text-amber-500 dark:text-amber-400 font-bold text-base flex items-center gap-1">
              <Star className="w-4 h-4 fill-current" />
              {p.starBalance}
            </div>
          </div>
        ))}
      </div>

      {/* Sub-Tabs */}
      <div className="flex gap-2 shrink-0">
        <button
          onClick={() => setTab('store')}
          className={`h-10 px-4 rounded-full text-xs font-semibold flex items-center gap-1.5 border ${
            tab === 'store'
              ? 'bg-primary text-primary-foreground border-primary'
              : 'bg-card border-border text-muted-foreground'
          }`}
        >
          <Gift className="w-4 h-4" /> Reward Store
        </button>
        <button
          onClick={() => setTab('approvals')}
          className={`h-10 px-4 rounded-full text-xs font-semibold flex items-center gap-1.5 border ${
            tab === 'approvals'
              ? 'bg-primary text-primary-foreground border-primary'
              : 'bg-card border-border text-muted-foreground'
          }`}
        >
          <ShieldCheck className="w-4 h-4" /> Parent Approvals
          {pendingCount > 0 && (
            <span className="px-1.5 py-0.5 rounded-full bg-rose-500 text-white text-[10px]">
              {pendingCount}
            </span>
          )}
        </button>
        <button
          onClick={() => setTab('history')}
          className={`h-10 px-4 rounded-full text-xs font-semibold flex items-center gap-1.5 border ${
            tab === 'history'
              ? 'bg-primary text-primary-foreground border-primary'
              : 'bg-card border-border text-muted-foreground'
          }`}
        >
          <History className="w-4 h-4" /> Star History
        </button>
      </div>

      {/* Scrollable Body */}
      <div className="flex-1 overflow-y-auto pb-20">
        {tab === 'store' && (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            {rewards.length === 0 ? (
              <div className="col-span-full py-16 text-center rounded-3xl border-2 border-dashed border-border text-sm text-muted-foreground">
                No rewards in the Star Store yet. Tap the + button to add rewards kids can earn!
              </div>
            ) : (
              rewards.map((r) => {
                const bal = activeProfile?.starBalance ?? 0;
                const pct = Math.min(100, Math.round((bal / Math.max(1, r.starCost)) * 100));
                const canAfford = bal >= r.starCost;
                return (
                  <div
                    key={r.id}
                    className="bg-card border border-border rounded-3xl p-5 flex flex-col justify-between gap-4 relative group shadow-sm"
                  >
                    <button
                      onClick={() => apiFetch(`/api/rewards/${r.id}`, { method: 'DELETE' })}
                      className="absolute top-3 right-3 opacity-0 group-hover:opacity-100 w-8 h-8 rounded-full bg-muted flex items-center justify-center text-muted-foreground hover:text-red-400"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                    <div className="text-center pt-2">
                      <div className="flex items-center justify-center mb-3 text-primary">
                        <SmartGlyph value={r.icon} size={48} />
                      </div>
                      <h3 className="text-base font-bold">{r.title}</h3>
                      <div className="inline-flex items-center gap-1 mt-1.5 px-3 py-1 rounded-full bg-amber-500/15 text-amber-500 dark:text-amber-400 text-xs font-bold">
                        <Star className="w-3.5 h-3.5 fill-current" /> {r.starCost} Stars
                      </div>
                    </div>
                    <div className="space-y-2">
                      <div className="h-2 rounded-full bg-muted overflow-hidden">
                        <div
                          className="h-full rounded-full bg-amber-400 transition-all"
                          style={{ width: `${pct}%` }}
                        />
                      </div>
                      <button
                        disabled={!canAfford}
                        onClick={() => redeem(r.id)}
                        className="w-full h-11 rounded-2xl bg-primary text-primary-foreground text-xs font-bold disabled:opacity-35"
                      >
                        {canAfford
                          ? `Redeem for ${activeProfile?.name}`
                          : `${r.starCost - bal} more ⭐ needed`}
                      </button>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        )}

        {tab === 'approvals' && (
          <div className="bg-card border border-border rounded-3xl p-6 space-y-5 max-w-3xl">
            {settings?.hasParentPin && (
              <div className="flex items-center gap-3 p-3.5 rounded-2xl bg-muted border border-border max-w-xs">
                <Lock className="w-4 h-4 text-amber-400" />
                <input
                  type="password"
                  placeholder="Parent PIN"
                  value={pinInput}
                  onChange={(e) => setPinInput(e.target.value)}
                  className="flex-1 bg-transparent text-sm focus:outline-none"
                />
              </div>
            )}

            <div className="space-y-2.5">
              <h4 className="text-sm font-bold">Pending Chore Sign-Offs</h4>
              {choreApprovals.length === 0 ? (
                <p className="text-xs text-muted-foreground">All caught up.</p>
              ) : (
                choreApprovals.map((ca) => (
                  <div
                    key={ca.id}
                    className="p-4 rounded-2xl bg-muted/40 border border-border flex items-center justify-between gap-4"
                  >
                    <div>
                      <div className="text-sm font-semibold">
                        {ca.profileName}: {ca.choreTitle}
                      </div>
                      <div className="text-xs text-muted-foreground">+{ca.starValue} ⭐</div>
                    </div>
                    <div className="flex gap-2">
                      <button
                        onClick={() =>
                          apiFetch(`/api/chores/approvals/${ca.id}/decide`, {
                            method: 'POST',
                            body: JSON.stringify({ approve: true, pin: pinInput }),
                          }).then(() => {
                            playStarChime();
                            showToast('Approved');
                          })
                        }
                        className="h-10 px-4 rounded-xl bg-emerald-500 text-zinc-950 text-xs font-bold"
                      >
                        Approve
                      </button>
                      <button
                        onClick={() =>
                          apiFetch(`/api/chores/approvals/${ca.id}/decide`, {
                            method: 'POST',
                            body: JSON.stringify({ approve: false, pin: pinInput }),
                          })
                        }
                        className="h-10 px-3 rounded-xl bg-muted text-xs"
                      >
                        Reject
                      </button>
                    </div>
                  </div>
                ))
              )}
            </div>

            <div className="space-y-2.5 pt-3 border-t border-border">
              <h4 className="text-sm font-bold">Pending Reward Redemptions</h4>
              {redemptions.filter((r) => r.status === 'pending').length === 0 ? (
                <p className="text-xs text-muted-foreground">No pending requests.</p>
              ) : (
                redemptions
                  .filter((r) => r.status === 'pending')
                  .map((rr) => (
                    <div
                      key={rr.id}
                      className="p-4 rounded-2xl bg-muted/40 border border-border flex items-center justify-between gap-4"
                    >
                      <div>
                        <div className="text-sm font-semibold">
                          {rr.profileName} redeemed {rr.rewardTitle}
                        </div>
                        <div className="text-xs text-muted-foreground">{rr.starCost} ⭐</div>
                      </div>
                      <div className="flex gap-2">
                        <button
                          onClick={() =>
                            apiFetch(`/api/rewards/redemptions/${rr.id}/decide`, {
                              method: 'POST',
                              body: JSON.stringify({ approve: true, pin: pinInput }),
                            }).then(() => showToast('Reward fulfilled!'))
                          }
                          className="h-10 px-4 rounded-xl bg-emerald-500 text-zinc-950 text-xs font-bold"
                        >
                          Fulfill
                        </button>
                        <button
                          onClick={() =>
                            apiFetch(`/api/rewards/redemptions/${rr.id}/decide`, {
                              method: 'POST',
                              body: JSON.stringify({ approve: false, pin: pinInput }),
                            })
                          }
                          className="h-10 px-3 rounded-xl bg-muted text-xs"
                        >
                          Refund
                        </button>
                      </div>
                    </div>
                  ))
              )}
            </div>
          </div>
        )}

        {tab === 'history' && (
          <div className="bg-card border border-border rounded-3xl p-5 max-w-3xl space-y-2">
            {starLedger.length === 0 ? (
              <p className="text-xs text-muted-foreground py-6 text-center">No star activity yet.</p>
            ) : (
              starLedger.map((entry) => {
                const prof = profiles.find((p) => p.id === entry.profileId);
                return (
                  <div
                    key={entry.id}
                    className="px-4 py-3 rounded-2xl bg-muted/35 flex items-center justify-between text-sm"
                  >
                    <div className="flex items-center gap-3">
                      <span>{prof?.avatar || '⭐'}</span>
                      <div>
                        <div className="font-medium">{entry.reason}</div>
                        <div className="text-[11px] text-muted-foreground">
                          {prof?.name} · {new Date(entry.createdAt).toLocaleString()}
                        </div>
                      </div>
                    </div>
                    <span
                      className={`font-bold ${
                        entry.delta >= 0 ? 'text-emerald-400' : 'text-rose-400'
                      }`}
                    >
                      {entry.delta >= 0 ? `+${entry.delta}` : entry.delta} ⭐
                    </span>
                  </div>
                );
              })
            )}
          </div>
        )}
      </div>

      {/* Floating + FAB */}
      <button
        onClick={() => setAddOpen(true)}
        className="fixed bottom-16 right-5 xl:right-[84px] z-30 w-12 h-12 rounded-2xl bg-primary text-primary-foreground shadow-lg hover:scale-105 transition flex items-center justify-center"
        title="Add Reward"
      >
        <Plus className="w-7 h-7" />
      </button>

      {addOpen && (
        <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-center justify-center p-4">
          <form
            onSubmit={createReward}
            className="w-full max-w-md bg-card border border-border rounded-3xl p-6 space-y-4 shadow-2xl"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-lg font-bold">New Star Reward</h3>
              <button type="button" onClick={() => setAddOpen(false)}>
                <X className="w-5 h-5" />
              </button>
            </div>
            <input
              type="text"
              required
              autoFocus
              placeholder="e.g. Ice Cream Trip, 30m Extra Screen Time"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              className="w-full h-12 px-4 rounded-2xl bg-muted border border-border text-sm"
            />
            <div>
              <div className="text-xs font-semibold text-muted-foreground mb-1.5">Choose Icon</div>
              <IconPickerGrid value={icon} onChange={setIcon} category="reward" />
            </div>
            <div>
              <label className="text-xs text-muted-foreground block mb-1">Star Cost ⭐</label>
              <input
                type="number"
                min={1}
                value={cost}
                onChange={(e) => setCost(Number(e.target.value))}
                className="w-full h-11 px-4 rounded-xl bg-muted border border-border text-sm font-bold"
              />
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setAddOpen(false)}
                className="h-11 px-4 rounded-xl text-xs hover:bg-muted"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="h-11 px-6 rounded-xl bg-primary text-primary-foreground text-xs font-semibold"
              >
                Add Reward
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
