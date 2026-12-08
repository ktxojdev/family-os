import React, { useRef, useState } from 'react';
import { format, parseISO } from 'date-fns';
import {
  AlertTriangle,
  Camera,
  Check,
  Mail,
  Sparkles,
  Trash2,
} from 'lucide-react';
import { useAppState } from '../context/AppStateContext';
import { apiFetch } from '../lib/api';

export const MagicImportView: React.FC = () => {
  const { magicImports, conflicts, profiles, settings, setActiveTab, showToast } = useAppState();
  const [text, setText] = useState('');
  const [file, setFile] = useState<File | null>(null);
  const [loading, setLoading] = useState(false);
  const [pollingEmail, setPollingEmail] = useState(false);
  const [selectedProfiles, setSelectedProfiles] = useState<string[]>([]);
  const fileRef = useRef<HTMLInputElement>(null);

  const handleExtract = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!text.trim() && !file) return;
    setLoading(true);
    try {
      const form = new FormData();
      if (text.trim()) form.append('text', text.trim());
      if (file) form.append('image', file);
      await apiFetch('/api/magic-import/extract', { method: 'POST', body: form });
      setText('');
      setFile(null);
      if (fileRef.current) fileRef.current.value = '';
      showToast('Extracted!', 'Review the parsed items below and approve with 1 click');
    } catch (err) {
      showToast('Extraction failed', err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  };

  const approveItem = async (id: string) => {
    await apiFetch(`/api/magic-import/${id}/approve`, {
      method: 'POST',
      body: JSON.stringify({ profileIds: selectedProfiles }),
    });
    showToast('Committed to Calendar & Lists!');
  };

  const handlePollEmail = async () => {
    setPollingEmail(true);
    try {
      const res = await apiFetch<{ imported: number }>('/api/magic-import/poll-imap', {
        method: 'POST',
      });
      showToast('Inbox Checked', `Imported ${res.imported} new forwarded email(s)`);
    } catch (err) {
      showToast('IMAP Poll Error', err instanceof Error ? err.message : String(err));
    } finally {
      setPollingEmail(false);
    }
  };

  const webhookUrl = `${window.location.origin}/api/magic-import/webhook`;

  return (
    <div className="space-y-5">
      {/* Zero-Password Live Sync & Newsletter Webhook */}
      <div className="bg-card border border-border rounded-2xl p-5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-base font-bold flex items-center gap-2">
              <Mail className="w-4 h-4 text-primary" /> Live Calendar &amp; School Newsletter Sync
            </h3>
            <p className="text-xs text-muted-foreground mt-0.5">
              Zero passwords stored — connect Google or Microsoft Outlook via OAuth2 in Settings, or push newsletters automatically via webhook.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setActiveTab('settings')}
              className="h-9 px-4 rounded-full bg-primary text-primary-foreground text-xs font-semibold"
            >
              Connect Google / Outlook OAuth
            </button>
            <button
              type="button"
              onClick={handlePollEmail}
              disabled={pollingEmail}
              className="h-9 px-3.5 rounded-full m3-pill-active text-xs font-semibold"
            >
              {pollingEmail ? 'Syncing...' : 'Sync Connected Inbox'}
            </button>
          </div>
        </div>

        <div className="p-3 rounded-xl m3-surface-low border border-border flex flex-wrap items-center justify-between gap-2 text-xs">
          <div className="truncate">
            <span className="font-semibold text-muted-foreground mr-2">Auto-Forward Webhook:</span>
            <code className="font-mono text-primary">{webhookUrl}</code>
          </div>
          <button
            type="button"
            onClick={async () => {
              await navigator.clipboard?.writeText(webhookUrl).catch(() => undefined);
              showToast('Webhook URL copied');
            }}
            className="h-8 px-3 rounded-full bg-card border border-border font-semibold hover:bg-accent shrink-0"
          >
            Copy URL
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        {/* Left: Input Studio */}
        <form
          onSubmit={handleExtract}
          className="lg:col-span-7 bg-card border border-border rounded-2xl p-5 space-y-4"
        >
          <div className="flex items-center justify-between">
            <div>
              <h2 className="text-base font-semibold flex items-center gap-2">
                <Sparkles className="w-4 h-4 text-violet-400" /> Sidekick Magic Import
              </h2>
              <p className="text-xs text-muted-foreground mt-0.5">
                Paste school newsletters, sports schedules, or snap a photo of a paper flyer.
                Active engine: <strong className="uppercase">{settings?.aiProvider}</strong>
              </p>
            </div>
            {settings?.imapEnabled && (
              <button
                type="button"
                disabled={pollingEmail}
                onClick={handlePollEmail}
                className="h-10 px-3.5 rounded-xl bg-muted hover:bg-accent text-xs font-medium flex items-center gap-1.5"
              >
                <Mail className="w-3.5 h-3.5" />
                {pollingEmail ? 'Checking...' : 'Check Email'}
              </button>
            )}
          </div>

          <textarea
            rows={5}
            placeholder={
              'Paste an email, schedule, or list here...\nExample:\n2026-11-30 4:30 PM Soccer Practice at Memorial Park\n12/04/2026 9:00am Pediatric Dentist\n- Buy shin guards\n- 2 gallons milk'
            }
            value={text}
            onChange={(e) => setText(e.target.value)}
            className="w-full p-3.5 rounded-xl bg-muted/60 border border-border text-sm resize-none"
          />

          <div className="flex flex-wrap items-center justify-between gap-3">
            <label className="h-11 px-4 rounded-xl bg-muted hover:bg-accent border border-border text-xs font-medium flex items-center gap-2 cursor-pointer">
              <Camera className="w-4 h-4 text-sky-400" />
              <span>{file ? file.name : 'Snap / Upload Flyer Image'}</span>
              <input
                ref={fileRef}
                type="file"
                accept="image/*"
                capture="environment"
                onChange={(e) => setFile(e.target.files?.[0] || null)}
                className="hidden"
              />
            </label>

            <button
              type="submit"
              disabled={loading}
              className="h-11 px-6 rounded-xl bg-primary text-primary-foreground text-xs font-semibold hover:opacity-90 disabled:opacity-50"
            >
              {loading ? 'Analyzing...' : 'Extract Events & Tasks'}
            </button>
          </div>
        </form>

        {/* Right: Proactive Conflict Detector */}
        <div className="lg:col-span-5 bg-card border border-border rounded-2xl p-5 space-y-3">
          <h3 className="text-base font-semibold flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 text-amber-400" /> 14-Day Conflict Scanner
          </h3>
          {conflicts.length === 0 ? (
            <div className="p-6 rounded-xl border border-dashed border-border text-center text-xs text-muted-foreground">
              Zero overlapping events across the next 14 days.
            </div>
          ) : (
            <div className="space-y-2.5 max-h-[250px] overflow-y-auto">
              {conflicts.map((c, idx) => (
                <div
                  key={idx}
                  className="p-3.5 rounded-xl bg-amber-500/10 border border-amber-500/25 text-xs space-y-1"
                >
                  <div className="font-semibold text-amber-300">
                    {c.overlapMinutes} min overlap
                  </div>
                  <div>
                    1. <strong>{c.eventA.title}</strong> (
                    {format(parseISO(c.eventA.startAt), 'MMM d, h:mm a')})
                  </div>
                  <div>
                    2. <strong>{c.eventB.title}</strong> (
                    {format(parseISO(c.eventB.startAt), 'MMM d, h:mm a')})
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Approval Queue */}
      <div className="bg-card border border-border rounded-2xl p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h3 className="text-sm font-semibold">Magic Import Queue</h3>
          <div className="flex items-center gap-1.5 flex-wrap">
            <span className="text-xs text-muted-foreground mr-1">Tag imported events with:</span>
            {profiles.map((p) => {
              const on = selectedProfiles.includes(p.id);
              return (
                <button
                  key={p.id}
                  onClick={() =>
                    setSelectedProfiles((prev) =>
                      prev.includes(p.id) ? prev.filter((x) => x !== p.id) : [...prev, p.id]
                    )
                  }
                  className={`h-8 px-2.5 rounded-full text-xs border ${
                    on ? 'bg-accent border-foreground' : 'bg-muted/40 border-border opacity-60'
                  }`}
                >
                  {p.avatar} {p.name}
                </button>
              );
            })}
          </div>
        </div>

        {magicImports.length === 0 ? (
          <p className="text-xs text-muted-foreground">No Magic Imports yet.</p>
        ) : (
          <div className="space-y-3">
            {magicImports.map((item) => (
              <div
                key={item.id}
                className="p-4 rounded-2xl bg-muted/35 border border-border space-y-3"
              >
                <div className="flex items-start justify-between gap-4">
                  <div>
                    <div className="text-sm font-semibold">{item.title}</div>
                    <div className="text-xs text-muted-foreground mt-0.5">
                      {item.extraction.summary}
                    </div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    {item.status === 'pending' ? (
                      <button
                        onClick={() => approveItem(item.id)}
                        className="h-10 px-4 rounded-xl bg-emerald-500 text-zinc-950 text-xs font-semibold flex items-center gap-1.5"
                      >
                        <Check className="w-4 h-4" /> Approve All
                      </button>
                    ) : (
                      <span className="text-xs text-emerald-400 font-medium">Imported ✓</span>
                    )}
                    <button
                      onClick={() => apiFetch(`/api/magic-import/${item.id}`, { method: 'DELETE' })}
                      className="w-9 h-9 rounded-lg hover:bg-muted flex items-center justify-center text-muted-foreground"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
                  {item.extraction.events.length > 0 && (
                    <div className="space-y-1">
                      <div className="font-semibold text-muted-foreground">
                        Events ({item.extraction.events.length})
                      </div>
                      {item.extraction.events.map((ev, i) => (
                        <div key={i} className="p-2 rounded-lg bg-card border border-border/60">
                          <strong>{ev.title}</strong> ·{' '}
                          {format(parseISO(ev.startAt), 'MMM d, yyyy h:mm a')}
                        </div>
                      ))}
                    </div>
                  )}
                  {item.extraction.tasks.length > 0 && (
                    <div className="space-y-1">
                      <div className="font-semibold text-muted-foreground">
                        List Items ({item.extraction.tasks.length})
                      </div>
                      {item.extraction.tasks.map((t, i) => (
                        <div key={i} className="p-2 rounded-lg bg-card border border-border/60">
                          [{t.listKind}] {t.text}
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};
