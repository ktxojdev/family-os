import React, { useState } from 'react';
import type { Recipe } from '@family-os/shared';
import { ExternalLink, Link2, Plus, Trash2, UtensilsCrossed, X } from 'lucide-react';
import { MIcon } from '../components/MaterialIcon';
import { useAppState } from '../context/AppStateContext';
import { apiFetch } from '../lib/api';

export const RecipesView: React.FC = () => {
  const { recipes, showToast } = useAppState();
  const [viewing, setViewing] = useState<Recipe | null>(null);
  const [addOpen, setAddOpen] = useState(false);
  const [mode, setMode] = useState<'url' | 'paste' | 'manual'>('url');
  const [url, setUrl] = useState('');
  const [pastedText, setPastedText] = useState('');
  const [urlError, setUrlError] = useState('');
  const [loading, setLoading] = useState(false);
  const [title, setTitle] = useState('');
  const [ingredients, setIngredients] = useState('');
  const [steps, setSteps] = useState('');

  const handleImport = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setUrlError('');
    try {
      if (mode === 'url') {
        const res = await apiFetch<{ title: string }>('/api/recipes/scrape', {
          method: 'POST',
          body: JSON.stringify({ url: url.trim() }),
        });
        setUrl('');
        showToast('Recipe Imported', res.title);
      } else if (mode === 'paste') {
        const res = await apiFetch<{ title: string }>('/api/recipes/parse-text', {
          method: 'POST',
          body: JSON.stringify({ title: title.trim(), text: pastedText.trim() }),
        });
        setTitle('');
        setPastedText('');
        showToast('Recipe Saved', res.title);
      } else {
        await apiFetch('/api/recipes', {
          method: 'POST',
          body: JSON.stringify({
            title: title.trim(),
            ingredientLines: ingredients.split('\n').map((s) => s.trim()).filter(Boolean),
            instructions: steps.split('\n').map((s) => s.trim()).filter(Boolean),
          }),
        });
        setTitle('');
        setIngredients('');
        setSteps('');
        showToast('Recipe Saved');
      }
      setAddOpen(false);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (mode === 'url') setUrlError(msg);
      showToast('Recipe Error', msg);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="h-full w-full overflow-y-auto pb-20 relative">
      {recipes.length === 0 ? (
        <div className="h-full flex flex-col items-center justify-center text-center gap-3">
          <UtensilsCrossed className="w-12 h-12 text-muted-foreground/40" />
          <div className="text-base font-semibold">Your Family Recipe Vault is Empty</div>
          <p className="text-xs text-muted-foreground max-w-sm">
            Tap the + button to paste any recipe website URL (zero ads) or type a family favorite.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
          {recipes.map((r) => (
            <div
              key={r.id}
              onClick={() => setViewing(r)}
              className="bg-card border border-border rounded-3xl overflow-hidden cursor-pointer hover:border-primary/50 transition shadow-sm flex flex-col justify-between group"
            >
              <div>
                <div className="h-44 bg-muted relative overflow-hidden">
                  {r.imageUrl ? (
                    <img
                      src={r.imageUrl}
                      alt={r.title}
                      className="w-full h-full object-cover group-hover:scale-105 transition duration-500"
                    />
                  ) : (
                    <div className="w-full h-full flex items-center justify-center text-primary bg-gradient-to-br from-emerald-500/15 to-sky-500/15">
                      <MIcon name="restaurant" filled size={44} />
                    </div>
                  )}
                  <button
                    onClick={(e) => {
                      e.stopPropagation();
                      void apiFetch(`/api/recipes/${r.id}`, { method: 'DELETE' });
                    }}
                    className="absolute top-3 right-3 opacity-0 group-hover:opacity-100 w-8 h-8 rounded-full bg-black/60 text-white flex items-center justify-center hover:text-red-400"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
                <div className="p-4">
                  <h3 className="font-bold text-base line-clamp-1">{r.title}</h3>
                  <div className="text-xs text-muted-foreground mt-1">
                    {r.ingredients.length} ingredients · {r.servings} servings
                    {r.cookMins ? ` · ${r.cookMins} min` : ''}
                  </div>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Floating + FAB */}
      <button
        onClick={() => setAddOpen(true)}
        className="fixed bottom-16 right-5 xl:right-[84px] z-30 w-12 h-12 rounded-2xl bg-primary text-primary-foreground shadow-lg hover:scale-105 transition flex items-center justify-center"
        title="Import or Create Recipe"
      >
        <Plus className="w-7 h-7" />
      </button>

      {/* Cook Mode Modal */}
      {viewing && (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="w-full max-w-3xl bg-card border border-border rounded-3xl max-h-[88vh] overflow-y-auto p-6 space-y-5 shadow-2xl">
            <div className="flex items-start justify-between gap-4">
              <div>
                <h2 className="text-2xl font-bold">{viewing.title}</h2>
                {viewing.sourceUrl && (
                  <a
                    href={viewing.sourceUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="text-xs text-primary inline-flex items-center gap-1 mt-1"
                  >
                    View Original Source <ExternalLink className="w-3 h-3" />
                  </a>
                )}
              </div>
              <button
                onClick={() => setViewing(null)}
                className="w-10 h-10 rounded-full bg-muted flex items-center justify-center"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-5 gap-6">
              <div className="md:col-span-2 space-y-2">
                <h4 className="text-xs uppercase tracking-wider text-muted-foreground font-bold">
                  Ingredients ({viewing.servings} servings)
                </h4>
                {viewing.ingredients.map((ing, i) => (
                  <div key={i} className="text-sm py-1.5 border-b border-border/50">
                    <strong>
                      {ing.quantity ?? ''} {ing.unit}
                    </strong>{' '}
                    {ing.item}
                  </div>
                ))}
              </div>
              <div className="md:col-span-3 space-y-3">
                <h4 className="text-xs uppercase tracking-wider text-muted-foreground font-bold">
                  Cook Mode Steps
                </h4>
                {viewing.instructions.map((step, i) => (
                  <div key={i} className="flex gap-3 text-sm leading-relaxed">
                    <span className="w-7 h-7 rounded-full bg-primary/15 text-primary text-xs font-bold flex items-center justify-center shrink-0">
                      {i + 1}
                    </span>
                    <p>{step}</p>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Import Modal */}
      {addOpen && (
        <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-center justify-center p-4">
          <form
            onSubmit={handleImport}
            className="w-full max-w-md bg-card border border-border rounded-3xl p-6 space-y-4 shadow-2xl"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-lg font-bold">Add Recipe</h3>
              <button type="button" onClick={() => setAddOpen(false)}>
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="grid grid-cols-3 gap-1.5 p-1 bg-muted rounded-2xl">
              <button
                type="button"
                onClick={() => {
                  setMode('url');
                  setUrlError('');
                }}
                className={`h-10 rounded-xl text-xs font-semibold flex items-center justify-center gap-1.5 ${
                  mode === 'url' ? 'bg-card shadow-sm' : 'text-muted-foreground'
                }`}
              >
                <Link2 className="w-3.5 h-3.5" /> Website
              </button>
              <button
                type="button"
                onClick={() => setMode('paste')}
                className={`h-10 rounded-xl text-xs font-semibold ${
                  mode === 'paste' ? 'bg-card shadow-sm' : 'text-muted-foreground'
                }`}
              >
                Paste Text
              </button>
              <button
                type="button"
                onClick={() => setMode('manual')}
                className={`h-10 rounded-xl text-xs font-semibold ${
                  mode === 'manual' ? 'bg-card shadow-sm' : 'text-muted-foreground'
                }`}
              >
                Manual
              </button>
            </div>

            {mode === 'url' ? (
              <div className="space-y-3">
                <input
                  type="url"
                  required
                  autoFocus
                  placeholder="Paste any recipe URL (https://...)"
                  value={url}
                  onChange={(e) => {
                    setUrl(e.target.value);
                    setUrlError('');
                  }}
                  className="w-full h-12 px-4 rounded-xl bg-muted border border-border text-sm"
                />
                {urlError && (
                  <div className="p-3.5 rounded-2xl bg-amber-500/10 border border-amber-500/30 text-xs space-y-2">
                    <div className="text-amber-300 font-medium">{urlError}</div>
                    <div className="flex flex-wrap gap-2">
                      <button
                        type="button"
                        onClick={() => setMode('paste')}
                        className="h-8 px-3 rounded-full bg-amber-500/20 text-amber-200 font-semibold"
                      >
                        Switch to Paste Text →
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          const origin = window.location.origin;
                          const code = `javascript:(()=>{try{const scripts=[...document.querySelectorAll('script[type="application/ld+json"]')];let r=null;const find=(n)=>{if(!n)return null;if(Array.isArray(n)){for(const x of n){const f=find(x);if(f)return f}return null}if(typeof n==='object'){const t=n['@type'];if(t==='Recipe'||(Array.isArray(t)&&t.includes('Recipe')))return n;if(n['@graph'])return find(n['@graph'])}return null};for(const s of scripts){try{r=find(JSON.parse(s.textContent));if(r)break}catch{}}if(!r){alert('No Recipe data found on this page');return}const steps=(Array.isArray(r.recipeInstructions)?r.recipeInstructions:[r.recipeInstructions]).flatMap(x=>typeof x==='string'?[x]:x?.text?[x.text]:Array.isArray(x?.itemListElement)?x.itemListElement.map(y=>y.text||y):[]).filter(Boolean);const img=typeof r.image==='string'?r.image:Array.isArray(r.image)?(typeof r.image[0]==='string'?r.image[0]:r.image[0]?.url):r.image?.url||null;fetch('${origin}/api/recipes',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({title:r.name||document.title,sourceUrl:location.href,imageUrl:img,ingredientLines:r.recipeIngredient||[],instructions:steps})}).then(res=>res.ok?alert('Saved to FamilyOS: '+(r.name||document.title)):alert('Save failed'))}catch(e){alert('Error: '+e.message)}})();`;
                          void navigator.clipboard.writeText(code);
                          showToast(
                            'Bookmarklet Copied!',
                            'Create a browser bookmark with this URL, then click it on any recipe page.'
                          );
                        }}
                        className="h-8 px-3 rounded-full bg-card border border-border text-foreground font-semibold"
                      >
                        Copy 1-Click Browser Bookmarklet
                      </button>
                    </div>
                  </div>
                )}
              </div>
            ) : mode === 'paste' ? (
              <div className="space-y-3">
                <input
                  type="text"
                  placeholder="Recipe Title (optional — auto-detected from first line)"
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  className="w-full h-11 px-4 rounded-xl bg-muted border border-border text-sm"
                />
                <textarea
                  rows={7}
                  required
                  autoFocus
                  placeholder={'Copy & paste the ingredients and instructions from any website...\n\nIngredients\n2 cups heavy cream\n1 cup whole milk\n...\n\nInstructions\n1. Whisk ingredients together...'}
                  value={pastedText}
                  onChange={(e) => setPastedText(e.target.value)}
                  className="w-full p-3.5 rounded-xl bg-muted border border-border text-xs resize-none"
                />
              </div>
            ) : (
              <div className="space-y-3">
                <input
                  type="text"
                  required
                  placeholder="Recipe Title"
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  className="w-full h-11 px-4 rounded-xl bg-muted border border-border text-sm"
                />
                <textarea
                  rows={3}
                  placeholder={'Ingredients (1 per line)\n2 lbs chicken\n3 cloves garlic'}
                  value={ingredients}
                  onChange={(e) => setIngredients(e.target.value)}
                  className="w-full p-3 rounded-xl bg-muted border border-border text-xs resize-none"
                />
                <textarea
                  rows={3}
                  placeholder={'Steps (1 per line)'}
                  value={steps}
                  onChange={(e) => setSteps(e.target.value)}
                  className="w-full p-3 rounded-xl bg-muted border border-border text-xs resize-none"
                />
              </div>
            )}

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
                disabled={loading}
                className="h-11 px-6 rounded-xl bg-primary text-primary-foreground text-xs font-semibold"
              >
                {loading ? 'Importing...' : 'Save Recipe'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
