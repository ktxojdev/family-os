import React from 'react';

const COLORS = ['#38bdf8', '#f472b6', '#34d399', '#fbbf24', '#a78bfa', '#fb7185'];

export const ConfettiBurst: React.FC<{ burstKey: number }> = ({ burstKey }) => {
  if (burstKey === 0) return null;
  const particles = Array.from({ length: 24 }, (_, i) => {
    const angle = (i / 24) * Math.PI * 2 + (i % 3) * 0.2;
    const dist = 70 + (i % 4) * 38;
    const tx = `${Math.round(Math.cos(angle) * dist)}px`;
    const ty = `${Math.round(Math.sin(angle) * dist - 40)}px`;
    const rot = `${(i % 2 === 0 ? 1 : -1) * (180 + i * 25)}deg`;
    return {
      id: `${burstKey}-${i}`,
      color: COLORS[i % COLORS.length],
      tx,
      ty,
      rot,
    };
  });

  return (
    <div
      key={burstKey}
      className="fixed inset-0 z-50 pointer-events-none flex items-center justify-center overflow-hidden"
    >
      {particles.map((p) => (
        <span
          key={p.id}
          className="absolute w-3 h-3 rounded-sm animate-confetti"
          style={
            {
              backgroundColor: p.color,
              '--tx': p.tx,
              '--ty': p.ty,
              '--rot': p.rot,
            } as React.CSSProperties
          }
        />
      ))}
    </div>
  );
};
