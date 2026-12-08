import React from 'react';
import { useAppState } from '../context/AppStateContext';
import { MIcon } from './MaterialIcon';

export const AdsterraSlot: React.FC = () => {
  const { settings, setActiveTab } = useAppState();

  if (!settings || settings.proUnlocked || !settings.adsEnabled) {
    return null;
  }

  const key = (settings.adsterraKey || '7619356db5566a575d8ecd616a2a494c')
    .trim()
    .replace(/[^a-zA-Z0-9]/g, '');
  const hasRealKey = key.length >= 16;

  const srcDoc = hasRealKey
    ? `<!doctype html>
<html>
  <head>
    <meta charset="utf-8" />
    <style>
      html, body { margin: 0; padding: 0; background: transparent; overflow: hidden; display: flex; align-items: center; justify-content: center; height: 50px; }
    </style>
  </head>
  <body>
    <script type="text/javascript">
      atOptions = {
        'key' : '${key}',
        'format' : 'iframe',
        'height' : 50,
        'width' : 320,
        'params' : {}
      };
    </script>
    <script data-cfasync="false" src="https://bauval.org/22/${key}"></script>
  </body>
</html>`
    : '';

  return (
    <div className="shrink-0 px-4 py-1.5 border-t border-border/50 m3-surface-low/80 backdrop-blur-md flex flex-wrap items-center justify-between gap-2 text-xs">
      <div className="flex items-center gap-2.5 min-w-0">
        {hasRealKey ? (
          <div className="flex items-center gap-2">
            <span className="text-[10px] uppercase tracking-wider text-muted-foreground font-semibold">
              Sponsored
            </span>
            <iframe
              title="Sponsored Light Banner"
              srcDoc={srcDoc}
              sandbox="allow-scripts allow-popups allow-popups-to-escape-sandbox"
              className="w-[320px] h-[50px] border-0 rounded-lg overflow-hidden bg-transparent"
            />
          </div>
        ) : (
          <div className="flex items-center gap-2 text-muted-foreground font-secondary">
            <MIcon name="auto_awesome" size={15} className="text-primary" />
            <span>FamilyOS Free Edition</span>
            <span className="hidden sm:inline opacity-60">· Light Adsterra slot ready in Settings</span>
          </div>
        )}
      </div>

      <div className="flex items-center gap-2 ml-auto">
        {settings.donationUrl && (
          <a
            href={settings.donationUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="h-7 px-3 rounded-full m3-surface-container hover:bg-accent border border-border/60 text-[11px] font-semibold flex items-center gap-1 transition"
          >
            <MIcon name="favorite" size={13} className="text-rose-400" />
            <span>{settings.donationLabel || 'Support FamilyOS'}</span>
          </a>
        )}

        {settings.proCheckoutUrl ? (
          <a
            href={settings.proCheckoutUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="h-7 px-3 rounded-full m3-pill-active text-[11px] font-semibold flex items-center gap-1 hover:brightness-110 transition"
          >
            <MIcon name="workspace_premium" size={13} />
            <span>Remove Ads · Plus</span>
          </a>
        ) : (
          <button
            type="button"
            onClick={() => setActiveTab('settings')}
            className="h-7 px-3 rounded-full m3-pill-active text-[11px] font-semibold flex items-center gap-1 hover:brightness-110 transition"
          >
            <MIcon name="workspace_premium" size={13} />
            <span>Upgrade to Plus</span>
          </button>
        )}
      </div>
    </div>
  );
};
