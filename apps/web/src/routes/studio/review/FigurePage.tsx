import { useState } from 'react';
import { copyText } from '../../../lib/kit';
import { uploadDiagram } from '../../../lib/storage';
import { diagramImagePrompt } from '../prompts';
import { EditPage } from './Sheet';

// 7.1 diagram studio: what the diagram should show (editable), copy the
// prompt, make it in an AI image app, add the image, caption, three checks,
// then Save diagram (only when all three are ticked).
export function FigurePage({
  figLabel,
  where,
  caption: startCaption,
  description: startDesc,
  imageUrl: startUrl,
  course,
  week,
  onSave,
  onCancel,
}: {
  /** "Fig 1.2" */
  figLabel: string;
  /** "Section 1 · 1.3" */
  where: string;
  caption: string;
  description: string;
  imageUrl: string | null;
  course: string;
  week: number;
  onSave: (v: { caption: string; description: string; imageUrl: string }) => void;
  onCancel: () => void;
}) {
  const [desc, setDesc] = useState(startDesc);
  const [editDesc, setEditDesc] = useState(!startDesc.trim());
  const [caption, setCaption] = useState(startCaption);
  const [url, setUrl] = useState<string | null>(startUrl);
  const [busy, setBusy] = useState(false);
  // The prepared picture, shown while it uploads.
  const [preview, setPreview] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState('');
  const [checks, setChecks] = useState([false, false, false]);

  const prompt = diagramImagePrompt(
    caption.replace(/^fig\s*[\d.]+\s*[—–-]\s*/i, '').trim() || 'diagram',
    'the main idea',
    // Bug handoff (26 Dec): the picture is redrawn from a screenshot, so its
    // labels come from the screenshot, not from a long description.
    desc.match(/Labels?:\s*([^\n]+)/i)?.[1]?.trim() || 'every label in the screenshot',
    desc.match(/Shows:\s*([^\n]+)/i)?.[1]?.trim() || 'as in the screenshot',
  ) + ' Use Unify Learn colours: black lines, one green highlight.';

  const copy = async () => {
    setError('');
    if (await copyText(prompt)) setCopied(true);
    else setError('Copy failed. Hold the prompt below to copy it by hand.');
  };
  const addFile = async (file: File) => {
    setError('');
    setBusy(true);
    try {
      const r = await uploadDiagram(file, course, week, setPreview);
      if (r.error || !r.url) setError(r.error || 'Upload failed. Try a smaller image.');
      else setUrl(r.url);
    } catch {
      setError('Upload failed. Check your connection and try again.');
    } finally {
      setBusy(false);
      setPreview(null);
    }
  };
  const items = ['Labels are readable on a phone', 'It matches the lecturer’s diagram', 'No spelling mistakes in the labels'];
  const title = caption.replace(/^fig\s*[\d.]+\s*[—–-]\s*/i, '').trim();
  const ready = !!url && checks.every(Boolean) && !busy;

  return (
    <EditPage title={`${figLabel} · ${title || 'Diagram'}`} sub={`${where} · ${url ? 'diagram added' : 'diagram needed'}`} onBack={onCancel}>
      <div className="ed-card">
        <div className="ed-preview-label">What it should show</div>
        {editDesc ? (
          <textarea className="ed-area" value={desc} onChange={(e) => setDesc(e.target.value)} rows={4} aria-label="What the diagram should show" />
        ) : (
          <p style={{ margin: 0, fontSize: 16, lineHeight: '24px', color: 'var(--text2)', whiteSpace: 'pre-wrap' }}>{desc}</p>
        )}
        <button type="button" className="ed-addlink" style={{ alignSelf: 'flex-start' }} onClick={() => setEditDesc(!editDesc)}>{editDesc ? 'Done' : 'Edit description'}</button>
      </div>
      <div className="ed-card">
        <div className="ed-step">
          <span className="ed-step-n">1</span>
          <div style={{ minWidth: 0 }}>
            <h3>Copy the diagram prompt</h3>
            <p>It describes the diagram, labels and Unify Learn colours.</p>
            <button type="button" className="ed-pillbtn" style={{ marginTop: 12 }} onClick={() => void copy()}>{copied ? '✓ Copied' : 'Copy prompt'}</button>
            {copied && <p style={{ userSelect: 'text' }}>{prompt}</p>}
          </div>
        </div>
      </div>
      <div className="ed-card">
        <div className="ed-step">
          <span className="ed-step-n">2</span>
          <div>
            <h3>Make it in your AI image app</h3>
            <p>ChatGPT, Gemini or any image tool.</p>
          </div>
        </div>
      </div>
      <div className="ed-card">
        <div className="ed-step">
          <span className="ed-step-n">3</span>
          <div><h3>Add the image</h3></div>
        </div>
        {busy && preview ? <img src={preview} alt="Uploading this picture" className="ed-figimg" style={{ opacity: 0.6 }} /> : url && <img src={url} alt={caption || figLabel} className="ed-figimg" />}
        <label className={`ed-pillbtn${url ? ' good' : ''}`} style={{ alignSelf: 'flex-start', opacity: busy ? 0.6 : 1 }}>
          {busy ? 'Uploading…' : url ? '✓ Image added · Replace' : 'Choose image'}
          <input type="file" accept="image/*" disabled={busy} style={{ display: 'none' }} onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) void addFile(f); }} />
        </label>
      </div>
      <label>
        <span className="ed-label">Caption</span>
        <input className="ed-input" style={{ fontSize: 14 }} value={caption} onChange={(e) => setCaption(e.target.value)} placeholder={`${figLabel} — what it shows`} />
      </label>
      <div className="ed-card">
        <span className="ed-label" style={{ margin: 0 }}>Before you save</span>
        {items.map((label, i) => (
          <label key={label} className="ed-check">
            <input type="checkbox" checked={checks[i]} onChange={(e) => setChecks(checks.map((c, j) => (j === i ? e.target.checked : c)))} />
            <span className="ed-box" aria-hidden="true">{checks[i] ? '✓' : ''}</span>
            {label}
          </label>
        ))}
      </div>
      {error && <p className="ed-err" role="alert">{error}</p>}
      <div className="ed-actions">
        <button type="button" className="ed-btn ed-btn--white" onClick={onCancel}>Cancel</button>
        <button type="button" className="ed-btn ed-btn--amber" disabled={!ready} onClick={() => url && onSave({ caption: caption.trim(), description: desc.trim(), imageUrl: url })}>Save diagram</button>
      </div>
    </EditPage>
  );
}
