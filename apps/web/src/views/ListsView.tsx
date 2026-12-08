import React, { useEffect, useState } from 'react';
import type { TaskListItem } from '@family-os/shared';
import { Check, Pin, Plus, ShoppingBag, Trash2, X } from 'lucide-react';
import { SmartGlyph } from '../components/MaterialIcon';
import { useAppState } from '../context/AppStateContext';
import { apiFetch } from '../lib/api';

export const ListsView: React.FC = () => {
  const { lists, notes, showToast } = useAppState();
  const [itemsByList, setItemsByList] = useState<Record<string, TaskListItem[]>>({});
  const [quickInput, setQuickInput] = useState<Record<string, string>>({});
  const [modalOpen, setModalOpen] = useState(false);
  const [modalKind, setModalKind] = useState<'list' | 'note'>('list');
  const [newListName, setNewListName] = useState('');
  const [newListColor, setNewListColor] = useState('#38bdf8');
  const [newNoteText, setNewNoteText] = useState('');
  const [orderModalListId, setOrderModalListId] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    Promise.all(
      lists.map(async (l) => {
        const items = await apiFetch<TaskListItem[]>(`/api/lists/${l.id}/items`).catch(() => []);
        return [l.id, items] as const;
      })
    ).then((entries) => {
      if (!active) return;
      const map: Record<string, TaskListItem[]> = {};
      for (const [id, items] of entries) map[id] = items;
      setItemsByList(map);
    });
    return () => {
      active = false;
    };
  }, [lists]);

  const handleAddItem = async (listId: string, e: React.FormEvent) => {
    e.preventDefault();
    const val = quickInput[listId]?.trim();
    if (!val) return;
    await apiFetch(`/api/lists/${listId}/items`, {
      method: 'POST',
      body: JSON.stringify({ text: val }),
    });
    setQuickInput((p) => ({ ...p, [listId]: '' }));
  };

  const handleModalSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (modalKind === 'list') {
      if (!newListName.trim()) return;
      await apiFetch('/api/lists', {
        method: 'POST',
        body: JSON.stringify({ name: newListName.trim(), kind: 'custom', icon: 'ms:list_alt', color: newListColor }),
      });
      setNewListName('');
      showToast('List created');
    } else {
      if (!newNoteText.trim()) return;
      await apiFetch('/api/notes', {
        method: 'POST',
        body: JSON.stringify({ content: newNoteText.trim(), color: newListColor, pinned: true }),
      });
      setNewNoteText('');
      showToast('Note pinned');
    }
    setModalOpen(false);
  };

  return (
    <div className="h-full w-full relative overflow-hidden flex flex-col">
      <div className="flex-1 flex gap-4 overflow-x-auto pb-2 snap-x">
        {lists.map((list) => {
          const items = itemsByList[list.id] || [];
          const unchecked = items.filter((i) => !i.checked);
          const checked = items.filter((i) => i.checked);

          // Group groceries by aisle
          const grouped: Record<string, TaskListItem[]> = {};
          if (list.kind === 'grocery') {
            for (const it of unchecked) {
              const aisle = it.aisle || 'Household & Other';
              if (!grouped[aisle]) grouped[aisle] = [];
              grouped[aisle].push(it);
            }
          } else {
            grouped['Items'] = unchecked;
          }

          return (
            <div
              key={list.id}
              className="flex-1 min-w-[300px] max-w-[420px] h-full rounded-3xl border border-border/80 flex flex-col overflow-hidden snap-start"
              style={{
                background: `linear-gradient(180deg, ${list.color}18 0%, ${list.color}06 100%)`,
              }}
            >
              <div className="px-5 py-4 flex items-center justify-between border-b border-border/50 shrink-0">
                <div className="flex items-center gap-2.5 min-w-0">
                  <div
                    className="w-10 h-10 rounded-2xl flex items-center justify-center text-white shrink-0"
                    style={{ backgroundColor: list.color }}
                  >
                    <SmartGlyph value={list.icon} size={20} />
                  </div>
                  <div className="min-w-0">
                    <h3 className="text-base font-bold truncate">{list.name}</h3>
                    <div className="text-[11px] text-muted-foreground">
                      {unchecked.length} remaining
                    </div>
                  </div>
                </div>
                <div className="flex items-center gap-1.5">
                  {list.kind === 'grocery' && unchecked.length > 0 && (
                    <button
                      onClick={() => setOrderModalListId(list.id)}
                      className="h-8 px-3 rounded-full bg-emerald-500 text-white text-[11px] font-bold flex items-center gap-1 shadow-sm hover:brightness-110 transition"
                      title="Order groceries online"
                    >
                      <ShoppingBag className="w-3.5 h-3.5" /> Order
                    </button>
                  )}
                  {checked.length > 0 && (
                    <button
                      onClick={() =>
                        apiFetch(`/api/lists/${list.id}/clear-checked`, { method: 'POST' })
                      }
                      className="h-8 px-2.5 rounded-full bg-card/80 text-[11px] font-medium hover:text-red-400"
                    >
                      Clear ✓
                    </button>
                  )}
                  {list.kind === 'custom' && (
                    <button
                      onClick={() => apiFetch(`/api/lists/${list.id}`, { method: 'DELETE' })}
                      className="w-8 h-8 rounded-full hover:bg-card/80 flex items-center justify-center text-muted-foreground hover:text-red-400"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  )}
                </div>
              </div>

              <div className="flex-1 overflow-y-auto p-4 space-y-4">
                {Object.entries(grouped).map(([aisle, groupItems]) =>
                  groupItems.length === 0 ? null : (
                    <div key={aisle} className="space-y-2">
                      {list.kind === 'grocery' && (
                        <div className="text-[11px] uppercase tracking-wider font-bold text-emerald-500 dark:text-emerald-400 px-1">
                          {aisle}
                        </div>
                      )}
                      {groupItems.map((item) => (
                        <button
                          key={item.id}
                          onClick={() =>
                            apiFetch(`/api/lists/items/${item.id}`, {
                              method: 'PATCH',
                              body: JSON.stringify({ checked: true }),
                            })
                          }
                          className="w-full min-h-[52px] px-4 py-2.5 rounded-2xl bg-card/90 hover:bg-card border border-border/70 shadow-sm flex items-center gap-3 text-left transition"
                        >
                          <div className="w-6 h-6 rounded-full border-2 border-muted-foreground/40 shrink-0" />
                          <div className="min-w-0 flex-1">
                            <div className="text-sm font-semibold truncate">
                              {item.quantity ? `${item.quantity} ${item.unit} ` : ''}
                              {item.text}
                            </div>
                            {item.sourceNote && (
                              <div className="text-[11px] text-muted-foreground truncate">
                                {item.sourceNote}
                              </div>
                            )}
                          </div>
                        </button>
                      ))}
                    </div>
                  )
                )}

                {checked.length > 0 && (
                  <div className="pt-2 border-t border-border/50 space-y-1.5">
                    {checked.map((item) => (
                      <button
                        key={item.id}
                        onClick={() =>
                          apiFetch(`/api/lists/items/${item.id}`, {
                            method: 'PATCH',
                            body: JSON.stringify({ checked: false }),
                          })
                        }
                        className="w-full px-3 py-2 rounded-xl flex items-center gap-2.5 text-left text-xs text-muted-foreground line-through hover:bg-card/50"
                      >
                        <Check className="w-4 h-4 text-emerald-400 shrink-0" />
                        <span className="truncate">{item.text}</span>
                      </button>
                    ))}
                  </div>
                )}
              </div>

              <form
                onSubmit={(e) => handleAddItem(list.id, e)}
                className="p-3 border-t border-border/50 bg-card/60 flex gap-2 shrink-0"
              >
                <input
                  type="text"
                  placeholder={list.kind === 'grocery' ? 'Add grocery item...' : 'Add item...'}
                  value={quickInput[list.id] || ''}
                  onChange={(e) =>
                    setQuickInput((p) => ({ ...p, [list.id]: e.target.value }))
                  }
                  className="flex-1 h-11 px-3.5 rounded-xl bg-background/80 border border-border text-sm"
                />
                <button
                  type="submit"
                  className="w-11 h-11 rounded-xl bg-primary text-primary-foreground flex items-center justify-center shrink-0"
                >
                  <Plus className="w-5 h-5" />
                </button>
              </form>
            </div>
          );
        })}

        {/* Sticky Notes Column */}
        <div className="flex-1 min-w-[290px] max-w-[380px] h-full rounded-3xl border border-border/80 bg-card/50 flex flex-col overflow-hidden snap-start">
          <div className="px-5 py-4 border-b border-border/50 flex items-center gap-2 shrink-0">
            <Pin className="w-5 h-5 text-amber-400" />
            <div>
              <h3 className="text-base font-bold">Family Bulletin</h3>
              <div className="text-[11px] text-muted-foreground">Pinned kitchen notes</div>
            </div>
          </div>
          <div className="flex-1 overflow-y-auto p-4 space-y-3">
            {notes.length === 0 ? (
              <div className="text-xs text-muted-foreground text-center py-10">
                No sticky notes yet. Tap + to pin a note.
              </div>
            ) : (
              notes.map((n) => (
                <div
                  key={n.id}
                  style={{ backgroundColor: `${n.color}22`, borderColor: `${n.color}55` }}
                  className="p-4 rounded-2xl border relative text-sm leading-relaxed whitespace-pre-wrap"
                >
                  {n.content}
                  <button
                    onClick={() => apiFetch(`/api/notes/${n.id}`, { method: 'DELETE' })}
                    className="absolute top-2.5 right-2.5 text-muted-foreground hover:text-red-400"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              ))
            )}
          </div>
        </div>
      </div>

      {/* Floating + FAB */}
      <button
        onClick={() => setModalOpen(true)}
        className="fixed bottom-16 right-5 xl:right-[84px] z-30 w-12 h-12 rounded-2xl bg-primary text-primary-foreground shadow-lg hover:scale-105 transition flex items-center justify-center"
        title="New List or Sticky Note"
      >
        <Plus className="w-7 h-7" />
      </button>

      {modalOpen && (
        <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-center justify-center p-4">
          <form
            onSubmit={handleModalSubmit}
            className="w-full max-w-md bg-card border border-border rounded-3xl p-6 space-y-4 shadow-2xl"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-lg font-bold">Create List or Note</h3>
              <button type="button" onClick={() => setModalOpen(false)}>
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="grid grid-cols-2 gap-2 p-1 bg-muted rounded-xl">
              <button
                type="button"
                onClick={() => setModalKind('list')}
                className={`h-10 rounded-lg text-xs font-semibold ${
                  modalKind === 'list' ? 'bg-card shadow-sm' : 'text-muted-foreground'
                }`}
              >
                New Custom List
              </button>
              <button
                type="button"
                onClick={() => setModalKind('note')}
                className={`h-10 rounded-lg text-xs font-semibold ${
                  modalKind === 'note' ? 'bg-card shadow-sm' : 'text-muted-foreground'
                }`}
              >
                Sticky Note
              </button>
            </div>
            {modalKind === 'list' ? (
              <input
                type="text"
                autoFocus
                placeholder="List Name (e.g. Costco Run, Camping Gear)"
                value={newListName}
                onChange={(e) => setNewListName(e.target.value)}
                className="w-full h-12 px-4 rounded-xl bg-muted border border-border text-sm"
              />
            ) : (
              <textarea
                rows={4}
                autoFocus
                placeholder="Write a note for the family..."
                value={newNoteText}
                onChange={(e) => setNewNoteText(e.target.value)}
                className="w-full p-4 rounded-xl bg-muted border border-border text-sm resize-none"
              />
            )}
            <div className="flex gap-2">
              {['#38bdf8', '#34d399', '#fbbf24', '#f472b6', '#a78bfa'].map((c) => (
                <button
                  key={c}
                  type="button"
                  onClick={() => setNewListColor(c)}
                  className={`w-8 h-8 rounded-full border-2 ${
                    newListColor === c ? 'border-foreground scale-110' : 'border-transparent'
                  }`}
                  style={{ backgroundColor: c }}
                />
              ))}
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="h-11 px-4 rounded-xl text-xs hover:bg-muted"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="h-11 px-5 rounded-xl bg-primary text-primary-foreground text-xs font-semibold"
              >
                Create
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Order Groceries Modal (Instacart / Walmart / Amazon Fresh) */}
      {orderModalListId && (
        <div
          onClick={() => setOrderModalListId(null)}
          className="fixed inset-0 z-50 bg-black/55 backdrop-blur-sm flex items-center justify-center p-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md bg-card border border-border rounded-3xl p-6 space-y-4 shadow-2xl"
          >
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <div className="w-10 h-10 rounded-2xl bg-emerald-500/15 text-emerald-500 flex items-center justify-center">
                  <ShoppingBag className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-base font-bold">Order Groceries</h3>
                  <p className="text-xs text-muted-foreground">
                    {(itemsByList[orderModalListId] || []).filter((i) => !i.checked).length} items ready to shop
                  </p>
                </div>
              </div>
              <button
                onClick={() => setOrderModalListId(null)}
                className="w-9 h-9 rounded-full hover:bg-muted flex items-center justify-center"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="max-h-60 overflow-y-auto space-y-1.5 pr-1">
              {(itemsByList[orderModalListId] || [])
                .filter((i) => !i.checked)
                .map((item) => (
                  <a
                    key={item.id}
                    href={`https://www.instacart.com/store/s?k=${encodeURIComponent(item.text)}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="flex items-center justify-between p-3 rounded-2xl m3-surface-low hover:bg-accent border border-border/60 text-xs font-semibold transition"
                  >
                    <span>
                      {item.quantity ? `${item.quantity} ${item.unit} ` : ''}
                      {item.text}
                    </span>
                    <span className="text-emerald-500 font-bold">Instacart →</span>
                  </a>
                ))}
            </div>

            <div className="grid grid-cols-2 gap-2 pt-1">
              <button
                type="button"
                onClick={async () => {
                  const lines = (itemsByList[orderModalListId] || [])
                    .filter((i) => !i.checked)
                    .map((i) => `${i.quantity ? `${i.quantity} ${i.unit} ` : ''}${i.text}`.trim());
                  await navigator.clipboard?.writeText(lines.join('\n')).catch(() => undefined);
                  showToast('Grocery list copied', 'Opening Instacart');
                  window.open(
                    `https://www.instacart.com/store/s?k=${encodeURIComponent(lines[0] || 'groceries')}`,
                    '_blank'
                  );
                }}
                className="h-11 rounded-2xl bg-emerald-500 text-white text-xs font-bold hover:brightness-110 transition"
              >
                Copy &amp; Open Instacart
              </button>
              <a
                href={`https://www.walmart.com/search?q=${encodeURIComponent(
                  (itemsByList[orderModalListId] || []).find((i) => !i.checked)?.text || 'groceries'
                )}`}
                target="_blank"
                rel="noopener noreferrer"
                className="h-11 rounded-2xl m3-surface-container hover:bg-accent border border-border text-xs font-semibold flex items-center justify-center transition"
              >
                Shop Walmart
              </a>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
