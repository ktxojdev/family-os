import React from 'react';
import { useAppState } from '../context/AppStateContext';
import { AuroraBackground } from './ReactBits';

export const WALLPAPER_PRESETS: {
  id: string;
  name: string;
  preview: string;
  animated?: boolean;
}[] = [
  {
    id: 'aurora-obsidian',
    name: 'Aurora',
    preview: 'radial-gradient(circle at 20% 20%, #1e3a8a 0%, #0f172a 48%, #09090b 100%)',
    animated: true,
  },
  {
    id: 'midnight-ocean',
    name: 'Ocean',
    preview: 'linear-gradient(135deg, #0c192c 0%, #10375c 45%, #09203f 100%)',
  },
  {
    id: 'desert-dusk',
    name: 'Dusk',
    preview: 'linear-gradient(135deg, #2d142c 0%, #510a32 40%, #801336 75%, #c72c41 100%)',
  },
  {
    id: 'emerald-mist',
    name: 'Emerald',
    preview: 'linear-gradient(135deg, #06281e 0%, #0f4c3a 50%, #0b2027 100%)',
  },
  {
    id: 'sunset-glow',
    name: 'Sunset',
    preview: 'linear-gradient(135deg, #1a1033 0%, #4c1d95 45%, #be185d 85%, #f97316 100%)',
  },
  {
    id: 'deep-slate',
    name: 'Slate',
    preview: 'linear-gradient(160deg, #18181b 0%, #27272a 50%, #09090b 100%)',
  },
  {
    id: 'cosmic-indigo',
    name: 'Indigo',
    preview: 'radial-gradient(circle at 80% 15%, #3730a3 0%, #1e1b4b 45%, #09090b 100%)',
    animated: true,
  },
  {
    id: 'alpine-mist',
    name: 'Mist',
    preview: 'linear-gradient(135deg, #0f172a 0%, #1e293b 45%, #0f766e 100%)',
  },
  {
    id: 'warm-sand',
    name: 'Sand',
    preview: 'linear-gradient(135deg, #451a03 0%, #78350f 45%, #b45309 100%)',
  },
  {
    id: 'rose-velvet',
    name: 'Velvet',
    preview: 'linear-gradient(135deg, #1f1024 0%, #500724 50%, #9d174d 100%)',
  },
];

export function hexToHslString(hex: string): { h: number; s: number; l: number } | null {
  const clean = hex.replace('#', '').trim();
  if (!/^[0-9a-fA-F]{6}$/.test(clean)) return null;
  const r = parseInt(clean.slice(0, 2), 16) / 255;
  const g = parseInt(clean.slice(2, 4), 16) / 255;
  const b = parseInt(clean.slice(4, 6), 16) / 255;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  let h = 0;
  let s = 0;
  const l = (max + min) / 2;

  if (max !== min) {
    const d = max - min;
    s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
    switch (max) {
      case r:
        h = (g - b) / d + (g < b ? 6 : 0);
        break;
      case g:
        h = (b - r) / d + 2;
        break;
      case b:
        h = (r - g) / d + 4;
        break;
    }
    h *= 60;
  }
  return { h: Math.round(h), s: Math.round(s * 100), l: Math.round(l * 100) };
}

export const WallpaperLayer: React.FC = () => {
  const { settings } = useAppState();
  if (!settings || settings.wallpaperType === 'none' || !settings.wallpaperValue) {
    return null;
  }

  const blurPx = settings.wallpaperBlur ?? 10;
  const dimAlpha = Math.max(0, Math.min(0.88, (settings.wallpaperDim ?? 35) / 100));

  if (settings.wallpaperType === 'preset') {
    const preset =
      WALLPAPER_PRESETS.find((p) => p.id === settings.wallpaperValue) || WALLPAPER_PRESETS[0];
    return (
      <div className="fixed inset-0 z-0 pointer-events-none overflow-hidden transition-all duration-700">
        <div
          className="absolute inset-0 scale-105 transition-all duration-700"
          style={{
            background: preset.preview,
            filter: blurPx > 0 ? `blur(${blurPx}px)` : undefined,
          }}
        />
        {preset.animated && <AuroraBackground />}
        <div
          className="absolute inset-0 bg-background transition-opacity duration-500"
          style={{ opacity: dimAlpha }}
        />
      </div>
    );
  }

  // 'media' or 'url'
  const imgSrc =
    settings.wallpaperType === 'media'
      ? `/api/media/file/${settings.wallpaperValue}`
      : settings.wallpaperValue;

  return (
    <div className="fixed inset-0 z-0 pointer-events-none overflow-hidden transition-all duration-700">
      <img
        src={imgSrc}
        alt=""
        className="w-full h-full object-cover scale-105 transition-all duration-700"
        style={{ filter: blurPx > 0 ? `blur(${blurPx}px)` : undefined }}
      />
      <div
        className="absolute inset-0 bg-background transition-opacity duration-500"
        style={{ opacity: dimAlpha }}
      />
    </div>
  );
};
