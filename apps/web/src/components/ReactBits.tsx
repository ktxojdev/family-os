import React, { useEffect, useRef, useState } from 'react';

/**
 * ReactBits-inspired Aurora Mesh Background
 * Soft, GPU-accelerated dynamic Material You ambient light blobs.
 */
export const AuroraBackground: React.FC<{ className?: string }> = ({ className = '' }) => (
  <div className={`pointer-events-none absolute inset-0 overflow-hidden ${className}`}>
    <div
      className="absolute -top-1/3 -left-1/4 w-[65vw] h-[65vw] rounded-full blur-[120px] opacity-25 dark:opacity-20 animate-aurora"
      style={{ background: 'radial-gradient(circle, hsl(var(--primary)), transparent 70%)' }}
    />
    <div
      className="absolute -bottom-1/3 -right-1/4 w-[60vw] h-[60vw] rounded-full blur-[130px] opacity-20 dark:opacity-15 animate-aurora"
      style={{
        animationDelay: '-7s',
        background: 'radial-gradient(circle, #a78bfa, transparent 70%)',
      }}
    />
    <div
      className="absolute top-1/4 right-1/4 w-[40vw] h-[40vw] rounded-full blur-[110px] opacity-15 dark:opacity-10 animate-aurora"
      style={{
        animationDelay: '-12s',
        background: 'radial-gradient(circle, #34d399, transparent 70%)',
      }}
    />
  </div>
);

/**
 * ReactBits-inspired BlurText staggered word reveal
 */
export const BlurText: React.FC<{
  text: string;
  className?: string;
  delayStepMs?: number;
}> = ({ text, className = '', delayStepMs = 55 }) => {
  const words = text.split(' ');
  return (
    <span className={`inline-flex flex-wrap gap-x-[0.28em] ${className}`}>
      {words.map((word, idx) => (
        <span
          key={`${word}-${idx}`}
          className="animate-blur-in inline-block"
          style={{ animationDelay: `${idx * delayStepMs}ms` }}
        >
          {word}
        </span>
      ))}
    </span>
  );
};

/**
 * ReactBits-inspired SpotlightCard
 * Subtle pointer-tracking tonal sheen on Material Design 3 surfaces.
 */
export const SpotlightCard: React.FC<{
  children: React.ReactNode;
  className?: string;
  onClick?: () => void;
  style?: React.CSSProperties;
}> = ({ children, className = '', onClick, style }) => {
  const ref = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState({ x: 0, y: 0, visible: false });

  return (
    <div
      ref={ref}
      onClick={onClick}
      onPointerMove={(e) => {
        if (!ref.current) return;
        const rect = ref.current.getBoundingClientRect();
        setPos({ x: e.clientX - rect.left, y: e.clientY - rect.top, visible: true });
      }}
      onPointerLeave={() => setPos((p) => ({ ...p, visible: false }))}
      style={style}
      className={`relative overflow-hidden ${className}`}
    >
      <div
        className="pointer-events-none absolute inset-0 transition-opacity duration-300"
        style={{
          opacity: pos.visible ? 1 : 0,
          background: `radial-gradient(280px circle at ${pos.x}px ${pos.y}px, hsl(var(--primary) / 0.11), transparent 70%)`,
        }}
      />
      <div className="relative z-10 h-full w-full">{children}</div>
    </div>
  );
};

/**
 * ReactBits-inspired AnimatedNumber counter
 */
export const AnimatedNumber: React.FC<{ value: number; className?: string }> = ({
  value,
  className = '',
}) => {
  const [display, setDisplay] = useState(value);
  useEffect(() => {
    const start = display;
    const diff = value - start;
    if (diff === 0) return;
    const duration = 420;
    const startTime = performance.now();
    let raf = 0;
    const tick = (now: number) => {
      const t = Math.min(1, (now - startTime) / duration);
      const eased = 1 - Math.pow(1 - t, 3);
      setDisplay(Math.round(start + diff * eased));
      if (t < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [value]);
  return <span className={`tabular-nums ${className}`}>{display}</span>;
};
