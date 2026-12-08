import React, { useEffect, useState } from 'react';
import { MIcon } from './MaterialIcon';

export interface JulesCursorStep {
  targetSelector: string;
  label: string;
  actionKind: 'move' | 'click' | 'type';
}

export const JulesCursor: React.FC<{
  steps: JulesCursorStep[];
  onDone: () => void;
}> = ({ steps, onDone }) => {
  const [pos, setPos] = useState<{ x: number; y: number } | null>(null);
  const [label, setLabel] = useState('');
  const [clicking, setClicking] = useState(false);

  useEffect(() => {
    if (!steps.length) return;
    let cancelled = false;

    const run = async () => {
      // Start near top-center where Jules command bar sits
      setPos({ x: window.innerWidth * 0.55, y: 72 });
      setLabel('Jules is on it...');
      await new Promise((r) => setTimeout(r, 120));

      for (const step of steps) {
        if (cancelled) return;
        const el = document.querySelector(step.targetSelector) as HTMLElement | null;
        if (el) {
          const rect = el.getBoundingClientRect();
          setPos({
            x: rect.left + rect.width / 2,
            y: rect.top + rect.height / 2,
          });
          setLabel(step.label);
          await new Promise((r) => setTimeout(r, 560));
          if (cancelled) return;

          if (step.actionKind === 'click') {
            setClicking(true);
            el.animate(
              [
                { transform: 'scale(1)', boxShadow: '0 0 0 0 rgba(168, 199, 250, 0.55)' },
                { transform: 'scale(0.95)', boxShadow: '0 0 0 12px rgba(168, 199, 250, 0)' },
                { transform: 'scale(1)', boxShadow: '0 0 0 0 rgba(168, 199, 250, 0)' },
              ],
              { duration: 480, easing: 'cubic-bezier(0.22, 1, 0.36, 1)' }
            );
            await new Promise((r) => setTimeout(r, 260));
            setClicking(false);
          }
        } else {
          setLabel(step.label);
          await new Promise((r) => setTimeout(r, 450));
        }
      }

      await new Promise((r) => setTimeout(r, 700));
      if (!cancelled) {
        setPos(null);
        onDone();
      }
    };

    void run();
    return () => {
      cancelled = true;
    };
  }, [steps, onDone]);

  if (!pos) return null;

  return (
    <div
      className="fixed inset-0 pointer-events-none z-[120]"
      aria-hidden="true"
    >
      <div
        className="absolute transition-all duration-500 ease-[cubic-bezier(0.22,1,0.36,1)]"
        style={{
          left: `${pos.x}px`,
          top: `${pos.y}px`,
          transform: `translate(-6px, -6px) scale(${clicking ? 0.9 : 1})`,
        }}
      >
        {/* Ripple ring when Jules clicks */}
        {clicking && (
          <span className="absolute -left-3 -top-3 w-10 h-10 rounded-full border-2 border-[var(--accent)] animate-ping opacity-80" />
        )}

        {/* Glowing cursor pointer */}
        <div className="relative flex items-start gap-2">
          <svg
            width="28"
            height="28"
            viewBox="0 0 28 28"
            fill="none"
            className="drop-shadow-[0_6px_18px_rgba(168,199,250,0.65)]"
          >
            <path
              d="M4 3L23 13.5L14.5 16L11 24.5L4 3Z"
              fill="var(--accent)"
              stroke="#08101E"
              strokeWidth="2"
              strokeLinejoin="round"
            />
          </svg>

          {/* Floating Jules pill */}
          <div className="mt-4 flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-[var(--surface-container-high)]/95 border border-[var(--accent)]/40 shadow-2xl backdrop-blur-xl text-xs font-semibold text-[var(--text-primary)] whitespace-nowrap">
            <MIcon name="auto_awesome" size={14} className="text-[var(--accent)] animate-pulse" />
            <span>Jules:</span>
            <span className="text-[var(--text-secondary)] font-medium max-w-[220px] truncate">{label}</span>
          </div>
        </div>
      </div>
    </div>
  );
};
