import { useState } from 'react';
import { copyText } from '../../../lib/kit';
import { uploadDiagram } from '../../../lib/storage';
import type { FigItem } from '../minimal';
import { Sheet } from './Sheet';

// 7.1 per-figure flow: copy a prompt for this figure, add the image back,
// run the checks, use it. Mirrors the all-figures flow one figure at a time.
export function FigureSheet({
  fig,
  course,
  week,
  onUse,
  onCancel,
}: {
  fig: FigItem;
  course: string;
  week: number;
  onUse: (url: string) => void;
  onCancel: () => void;
}) {
  const [imageUrl, setImageUrl] = useState<string | null>(fig.imageUrl);
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);
  const [checks, setChecks] = useState<boolean[]>([false, false, false]);
  const [error, setError] = useState('');

  const prompt = `Draw 1 diagram for a study note, in a plain minimal style (thin dark lines on white, Unify colours). Keep every label readable.\nFig - ${fig.caption}: ${fig.desc || 'no description'}\nSave the drawing as an image.`;

  const copy = async () => {
    setError('');
    if (await copyText(prompt)) setCopied(true);
    else setError('Copy failed — long-press the prompt to copy it by hand.');
  };

  const addFile = async (file: File) => {
    setError('');
    setBusy(true);
    try {
      const r = await uploadDiagram(file, course, week);
      if (r.error || !r.url) setError(r.error || 'Upload failed. Try a smaller image.');
      else setImageUrl(r.url);
    } catch {
      setError('Upload failed. Check your connection and try again.');
    } finally {
      setBusy(false);
    }
  };

  const items = ['Readable on a phone', "Matches the lecturer's diagram", 'Black text, green accents, no spelling mistakes'];

  return (
    <Sheet eyebrow={`Fig ${fig.n} · ${fig.caption}`} title="Add the diagram" onClose={onCancel}>
      <b style={{ fontSize: 13 }}>1 · Copy the diagram prompt</b>
      <div className="t-13 muted" style={{ marginTop: 4, lineHeight: 1.5 }}>{prompt}</div>
      <button type="button" onClick={copy} className="btn btn--amber btn--block" style={{ marginTop: 8 }}>
        {copied ? 'Copied — paste it into your AI' : 'Copy prompt'}
      </button>
      <b style={{ display: 'block', fontSize: 13, marginTop: 16 }}>2 · Add the image</b>
      <div style={{ marginTop: 8, borderRadius: 12, border: '1px solid var(--border)', background: 'var(--surface2)', minHeight: 120, display: 'flex', alignItems: 'center', justifyContent: 'center', overflow: 'hidden' }}>
        {imageUrl ? <img src={imageUrl} alt={fig.caption} style={{ maxWidth: '100%', display: 'block' }} /> : <span className="t-13 muted">Image preview</span>}
      </div>
      <div style={{ display: 'flex', gap: 8, marginTop: 8 }}>
        <label style={{ flex: 1, textAlign: 'center', padding: 12, borderRadius: 12, background: 'var(--surface)', border: '1px solid var(--border)', fontWeight: 700, fontSize: 13, opacity: busy ? 0.6 : 1 }}>
          {busy ? 'Uploading…' : imageUrl ? 'Replace image' : 'Add image'}
          <input type="file" accept="image/*" disabled={busy} onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) void addFile(f); }} style={{ display: 'none' }} />
        </label>
        <div style={{ flex: 1, padding: 12, borderRadius: 12, background: 'var(--surface2)', fontSize: 12, color: 'var(--text2)' }}>
          Caption<br /><b style={{ color: 'var(--text)' }}>Fig {fig.n} · {fig.caption || 'untitled'}</b>
        </div>
      </div>
      <b style={{ display: 'block', fontSize: 13, marginTop: 16 }}>3 · Check it</b>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 6, marginTop: 8 }}>
        {items.map((label, i) => (
          <label key={label} style={{ display: 'flex', gap: 8, alignItems: 'center', fontSize: 13 }}>
            <input type="checkbox" checked={checks[i]} onChange={(e) => setChecks(checks.map((c, j) => (j === i ? e.target.checked : c)))} style={{ width: 18, height: 18, accentColor: 'var(--u-green)' }} />
            {label}
          </label>
        ))}
      </div>
      {error && <p style={{ color: 'var(--u-red)', fontSize: 13, marginTop: 8 }}>{error}</p>}
      <div style={{ display: 'flex', gap: 8, marginTop: 12 }}>
        <button type="button" onClick={onCancel} className="btn btn--white" style={{ flex: 1 }}>Cancel</button>
        <button type="button" disabled={!imageUrl} onClick={() => imageUrl && onUse(imageUrl)} className="btn btn--amber" style={{ flex: 1, opacity: imageUrl ? 1 : 0.55 }}>
          Use this diagram
        </button>
      </div>
    </Sheet>
  );
}
