import React, { useRef, useState } from 'react';
import { FolderSync, Heart, ImagePlus, Play, Trash2 } from 'lucide-react';
import { MIcon } from '../components/MaterialIcon';
import { useAppState } from '../context/AppStateContext';
import { apiFetch } from '../lib/api';

export const PhotoFrameManagerView: React.FC = () => {
  const { media, settings, setScreensaverOpen, showToast } = useAppState();
  const [folderPath, setFolderPath] = useState(settings?.localMediaFolder || '');
  const [caption, setCaption] = useState('');
  const [uploading, setUploading] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  const handleUpload = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    setUploading(true);
    try {
      const form = new FormData();
      Array.from(files).forEach((f) => form.append('files', f));
      if (caption.trim()) form.append('caption', caption.trim());
      const res = await apiFetch<{ uploaded: number }>('/api/media/upload', {
        method: 'POST',
        body: form,
      });
      setCaption('');
      if (inputRef.current) inputRef.current.value = '';
      showToast(`Added ${res.uploaded} photo(s)/video(s) to Frame`);
    } catch (err) {
      showToast('Upload failed', err instanceof Error ? err.message : String(err));
    } finally {
      setUploading(false);
    }
  };

  const handleSaveAndScanFolder = async (e: React.FormEvent) => {
    e.preventDefault();
    await apiFetch('/api/settings', {
      method: 'PUT',
      body: JSON.stringify({ localMediaFolder: folderPath.trim() }),
    });
    const stats = await apiFetch<{ indexed: number; removed: number }>('/api/media/scan-folder', {
      method: 'POST',
    });
    showToast('Folder Synced', `Indexed ${stats.indexed} new file(s)`);
  };

  return (
    <div className="space-y-5">
      <div className="bg-card border border-border rounded-2xl p-5 flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-base font-semibold">Ambient Photo &amp; Video Frame</h2>
          <p className="text-xs text-muted-foreground">
            Automatically activates after {Math.round((settings?.screensaverIdleSeconds ?? 300) / 60)}{' '}
            minutes of idle time, or launch anytime.
          </p>
        </div>
        <button
          onClick={() => setScreensaverOpen(true)}
          className="h-11 px-5 rounded-xl bg-primary text-primary-foreground text-xs font-semibold flex items-center gap-2"
        >
          <Play className="w-4 h-4" /> Start Ambient Frame Now
        </button>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="bg-card border border-border rounded-2xl p-5 space-y-3">
          <div className="text-sm font-semibold">Beam Photos or Short Videos from Phone / PC</div>
          <input
            type="text"
            placeholder="Optional caption (e.g. Summer Trip 2026)"
            value={caption}
            onChange={(e) => setCaption(e.target.value)}
            className="w-full h-10 px-3 rounded-xl bg-muted/60 border border-border text-xs"
          />
          <label className="h-24 rounded-2xl border-2 border-dashed border-border hover:border-foreground/40 flex flex-col items-center justify-center gap-1.5 cursor-pointer text-xs text-muted-foreground">
            <ImagePlus className="w-5 h-5 text-sky-400" />
            <span>{uploading ? 'Uploading...' : 'Click or tap to select photos/videos'}</span>
            <input
              ref={inputRef}
              type="file"
              multiple
              accept="image/*,video/mp4,video/webm"
              onChange={(e) => handleUpload(e.target.files)}
              className="hidden"
            />
          </label>
        </div>

        <form
          onSubmit={handleSaveAndScanFolder}
          className="bg-card border border-border rounded-2xl p-5 space-y-3"
        >
          <div className="text-sm font-semibold flex items-center gap-2">
            <FolderSync className="w-4 h-4 text-emerald-400" /> Local Folder / NAS Auto-Scanner
          </div>
          <p className="text-xs text-muted-foreground">
            Point directly at any folder on your PC or Mini PC (zero file duplication).
          </p>
          <div className="flex gap-2">
            <input
              type="text"
              placeholder="e.g. C:\Users\Omar Murad\Pictures"
              value={folderPath}
              onChange={(e) => setFolderPath(e.target.value)}
              className="flex-1 h-11 px-3.5 rounded-xl bg-muted/60 border border-border text-xs font-mono"
            />
            <button
              type="submit"
              className="h-11 px-4 rounded-xl bg-muted hover:bg-accent border border-border text-xs font-medium"
            >
              Save &amp; Scan
            </button>
          </div>
        </form>
      </div>

      <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-3">
        {media.map((m) => (
          <div
            key={m.id}
            className="group relative aspect-[4/3] rounded-2xl overflow-hidden bg-muted border border-border"
          >
            {m.mediaType === 'video' ? (
              <video src={m.url} muted className="w-full h-full object-cover" />
            ) : (
              <img src={m.url} alt={m.caption} className="w-full h-full object-cover" loading="lazy" />
            )}
            <div className="absolute inset-x-0 bottom-0 p-2 bg-gradient-to-t from-black/80 to-transparent flex items-center justify-between">
              <span className="text-[11px] text-white truncate">{m.caption}</span>
              <div className="flex items-center gap-1">
                {m.mediaType === 'photo' && (
                  <button
                    onClick={() =>
                      apiFetch('/api/settings', {
                        method: 'PUT',
                        body: JSON.stringify({ wallpaperType: 'media', wallpaperValue: m.id }),
                      }).then(() => showToast('Wallpaper updated'))
                    }
                    className="p-1 rounded bg-black/50 text-white hover:text-sky-400"
                    title="Set as OS Wallpaper"
                  >
                    <MIcon name="wallpaper" size={16} />
                  </button>
                )}
                <button
                  onClick={() =>
                    apiFetch(`/api/media/${m.id}`, {
                      method: 'PATCH',
                      body: JSON.stringify({ favorite: !m.favorite }),
                    })
                  }
                  className="p-1 rounded bg-black/50 text-white"
                >
                  <Heart
                    className={`w-3.5 h-3.5 ${m.favorite ? 'fill-rose-500 text-rose-500' : ''}`}
                  />
                </button>
                <button
                  onClick={() => apiFetch(`/api/media/${m.id}`, { method: 'DELETE' })}
                  className="p-1 rounded bg-black/50 text-white hover:text-red-400"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
};
