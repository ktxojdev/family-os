import React, { useEffect, useRef, useState } from 'react';
import { type NavTab, useAppState } from '../context/AppStateContext';
import { apiFetch, playStarChime } from '../lib/api';
import type { JulesCursorStep } from './JulesCursor';
import { MIcon } from './MaterialIcon';

interface ChatTurn {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  actions?: { type: string; summary: string; ok: boolean }[];
}

const QUICK_PROMPTS = [
  "What's on my schedule today?",
  'Announce Dinner is ready in 5 minutes',
  'Add milk, eggs, and avocados to grocery list',
  'Start a 10 minute timer for homework',
  'Open devices mesh',
  'Pair a phone',
];

export const AssistantOverlay: React.FC<{
  open: boolean;
  onClose: () => void;
  onRunCursorSteps?: (steps: JulesCursorStep[]) => void;
  onOpenSetup?: () => void;
  onOpenPairing?: () => void;
}> = ({ open, onClose, onRunCursorSteps, onOpenSetup, onOpenPairing }) => {
  const { setActiveTab, setActiveTimer, setScreensaverOpen, triggerConfetti } = useAppState();
  const [input, setInput] = useState('');
  const [busy, setBusy] = useState(false);
  const [listening, setListening] = useState(false);
  const [dragPos, setDragPos] = useState<{ x: number; y: number } | null>(null);
  const dragOffset = useRef<{ dx: number; dy: number } | null>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const [turns, setTurns] = useState<ChatTurn[]>([
    {
      id: 'welcome',
      role: 'assistant',
      text: 'Hi, I am Jules — your FamilyOS AI. Ask me to do anything: schedule events, manage lists & chores, broadcast to every room, pair devices, start timers, switch themes, or navigate anywhere.',
    },
  ]);

  const inputRef = useRef<HTMLInputElement>(null);
  const listEndRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (open) {
      setTimeout(() => inputRef.current?.focus(), 80);
    }
  }, [open]);

  useEffect(() => {
    listEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [turns, busy]);

  const sendCommand = async (promptText: string) => {
    const clean = promptText.trim();
    if (!clean || busy) return;

    setTurns((prev) => [...prev, { id: `u-${Date.now()}`, role: 'user', text: clean }]);
    setInput('');
    setBusy(true);

    try {
      const res = await apiFetch<{
        reply: string;
        executedActions: { type: string; summary: string; ok: boolean }[];
        clientDirectives: {
          navigate?: string;
          startTimer?: { title: string; icon: string; totalSeconds: number };
          screensaver?: boolean;
          openSetup?: boolean;
          openPairing?: boolean;
          cursorSteps?: JulesCursorStep[];
        };
      }>('/api/assistant/command', {
        method: 'POST',
        body: JSON.stringify({
          prompt: clean,
          history: turns
            .filter((t) => t.id !== 'welcome')
            .slice(-8)
            .map((t) => ({ role: t.role, text: t.text })),
        }),
      });

      setTurns((prev) => [
        ...prev,
        {
          id: `a-${Date.now()}`,
          role: 'assistant',
          text: res.reply,
          actions: res.executedActions,
        },
      ]);

      if (res.executedActions.some((a) => a.type === 'award_stars' && a.ok)) {
        playStarChime();
        triggerConfetti();
      }

      if (res.clientDirectives.cursorSteps?.length && onRunCursorSteps) {
        onRunCursorSteps(res.clientDirectives.cursorSteps);
      }

      if (res.clientDirectives.navigate) {
        setActiveTab(res.clientDirectives.navigate as NavTab);
      }
      if (res.clientDirectives.openSetup && onOpenSetup) {
        onOpenSetup();
        onClose();
      }
      if (res.clientDirectives.openPairing && onOpenPairing) {
        onOpenPairing();
        onClose();
      }
      if (res.clientDirectives.startTimer) {
        setActiveTimer(res.clientDirectives.startTimer);
        onClose();
      }
      if (res.clientDirectives.screensaver) {
        setScreensaverOpen(true);
        onClose();
      }
    } catch (err) {
      setTurns((prev) => [
        ...prev,
        {
          id: `e-${Date.now()}`,
          role: 'assistant',
          text: err instanceof Error ? err.message : 'Something went wrong.',
        },
      ]);
    } finally {
      setBusy(false);
    }
  };

  const toggleVoice = () => {
    const SpeechRec =
      (window as unknown as { SpeechRecognition?: new () => SpeechRecognitionLike }).SpeechRecognition ||
      (window as unknown as { webkitSpeechRecognition?: new () => SpeechRecognitionLike }).webkitSpeechRecognition;
    if (!SpeechRec) return;

    const rec = new SpeechRec();
    rec.lang = 'en-US';
    rec.interimResults = false;
    setListening(true);
    rec.onresult = (ev) => {
      const transcript = ev.results?.[0]?.[0]?.transcript;
      if (transcript) void sendCommand(transcript);
    };
    rec.onerror = () => setListening(false);
    rec.onend = () => setListening(false);
    rec.start();
  };

  if (!open) return null;

  const startDrag = (e: React.PointerEvent) => {
    if ((e.target as HTMLElement).closest('button')) return;
    const rect = panelRef.current?.getBoundingClientRect();
    if (!rect) return;
    dragOffset.current = { dx: e.clientX - rect.left, dy: e.clientY - rect.top };

    const onMove = (ev: PointerEvent) => {
      if (!dragOffset.current) return;
      const maxX = Math.max(8, window.innerWidth - rect.width - 8);
      const maxY = Math.max(8, window.innerHeight - rect.height - 8);
      setDragPos({
        x: Math.min(maxX, Math.max(8, ev.clientX - dragOffset.current.dx)),
        y: Math.min(maxY, Math.max(8, ev.clientY - dragOffset.current.dy)),
      });
    };
    const onUp = () => {
      dragOffset.current = null;
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  };

  return (
    <div
      ref={panelRef}
      style={
        dragPos
          ? { left: `${dragPos.x}px`, top: `${dragPos.y}px`, height: 'min(640px, calc(100vh - 24px))' }
          : undefined
      }
      className={`fixed z-40 w-[calc(100vw-24px)] sm:w-[390px] bg-card/95 backdrop-blur-2xl border border-border rounded-[28px] shadow-2xl flex flex-col overflow-hidden animate-view-enter ${
        dragPos ? '' : 'top-20 right-4 bottom-16'
      }`}
    >
      {/* Draggable Header */}
      <div
        onPointerDown={startDrag}
        className="px-5 py-3.5 border-b border-border/70 flex items-center justify-between cursor-grab active:cursor-grabbing select-none"
        title="Drag Jules anywhere"
      >
        <div className="flex items-center gap-3">
          <div className="w-9 h-9 rounded-2xl m3-pill-active flex items-center justify-center">
            <MIcon name="auto_awesome" filled size={20} />
          </div>
          <div>
            <div className="text-sm font-bold">Jules</div>
            <div className="text-[11px] text-muted-foreground font-secondary">
              Drag anywhere · Ctrl+K
            </div>
          </div>
        </div>
        <div className="flex items-center gap-1">
          {dragPos && (
            <button
              onClick={() => setDragPos(null)}
              className="w-8 h-8 rounded-full m3-surface-container hover:bg-accent flex items-center justify-center"
              title="Dock to right side"
            >
              <MIcon name="dock_to_left" size={16} />
            </button>
          )}
          <button
            onClick={onClose}
            className="w-8 h-8 rounded-full m3-surface-container hover:bg-accent flex items-center justify-center"
          >
            <MIcon name="close" size={18} />
          </button>
        </div>
      </div>

        {/* Conversation Body */}
        <div className="flex-1 overflow-y-auto p-5 space-y-4">
          {turns.map((turn) => (
            <div
              key={turn.id}
              className={`flex flex-col ${turn.role === 'user' ? 'items-end' : 'items-start'}`}
            >
              <div
                className={`max-w-[85%] px-4 py-3 rounded-2xl text-sm leading-relaxed font-secondary ${
                  turn.role === 'user'
                    ? 'bg-primary text-primary-foreground rounded-br-md font-medium'
                    : 'm3-surface-container text-foreground rounded-bl-md'
                }`}
              >
                {turn.text}
              </div>

              {turn.actions && turn.actions.length > 0 && (
                <div className="flex flex-wrap gap-1.5 mt-2">
                  {turn.actions.map((act, i) => (
                    <span
                      key={i}
                      className={`inline-flex items-center gap-1 px-3 py-1 rounded-full text-xs font-semibold ${
                        act.ok
                          ? 'bg-emerald-500/15 text-emerald-500 dark:text-emerald-400'
                          : 'bg-destructive/15 text-destructive'
                      }`}
                    >
                      <MIcon name={act.ok ? 'check_circle' : 'error'} filled size={15} />
                      {act.summary}
                    </span>
                  ))}
                </div>
              )}
            </div>
          ))}

          {busy && (
            <div className="flex items-center gap-2 text-xs text-muted-foreground px-2">
              <MIcon name="progress_activity" size={16} className="animate-spin text-primary" />
              Working on it...
            </div>
          )}
          <div ref={listEndRef} />
        </div>

        {/* Quick Command Chips */}
        <div className="px-5 pb-2 flex gap-1.5 overflow-x-auto no-scrollbar">
          {QUICK_PROMPTS.map((q) => (
            <button
              key={q}
              type="button"
              onClick={() => void sendCommand(q)}
              className="h-8 px-3 rounded-full m3-surface-low hover:m3-pill-active border border-border text-xs font-medium shrink-0 transition"
            >
              {q}
            </button>
          ))}
        </div>

        {/* Input Composer */}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void sendCommand(input);
          }}
          className="p-4 border-t border-border/70 flex items-center gap-2 m3-surface-low"
        >
          <button
            type="button"
            onClick={toggleVoice}
            title="Speak command"
            className={`w-12 h-12 rounded-full flex items-center justify-center shrink-0 transition ${
              listening
                ? 'bg-rose-500 text-white animate-pulse'
                : 'm3-surface-container hover:bg-accent text-foreground'
            }`}
          >
            <MIcon name="mic" filled={listening} size={22} />
          </button>

          <input
            ref={inputRef}
            type="text"
            placeholder="Ask FamilyOS to do anything..."
            value={input}
            onChange={(e) => setInput(e.target.value)}
            className="flex-1 h-12 px-4 rounded-full bg-card border border-border text-sm focus:outline-none focus:ring-2 focus:ring-primary"
          />

          <button
            type="submit"
            disabled={busy || !input.trim()}
            className="w-12 h-12 rounded-full bg-primary text-primary-foreground flex items-center justify-center shrink-0 disabled:opacity-40 shadow-md"
          >
            <MIcon name="arrow_upward" size={22} />
          </button>
        </form>
    </div>
  );
};

interface SpeechRecognitionLike {
  lang: string;
  interimResults: boolean;
  onresult: ((ev: { results?: { 0?: { 0?: { transcript?: string } } } }) => void) | null;
  onerror: (() => void) | null;
  onend: (() => void) | null;
  start: () => void;
}
