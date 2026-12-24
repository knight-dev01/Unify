import type { ContentBlock } from '../types/note';
import Formula, { escHtml } from './Formula';
import { MathText, MathPlain } from './MathText';
import { lazy, Suspense, useEffect, useState } from 'react';
import { SketchView } from './Sketch';

// Mermaid is large; it loads only when a note actually has a code diagram.
const MermaidDiagram = lazy(() => import('./MermaidDiagram'));

// A diagram picture that can't load (an expired link from an AI image tool, or
// no connection) used to leave the browser's broken-image icon. Now the box
// says so, with one retry, and the caption and description below still read.
function DiagramPicture({ src, alt }: { src: string; alt: string }) {
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    setFailed(false);
    setAttempt(0);
  }, [src]);
  if (failed) {
    return (
      <div style={{ border: '1px dashed var(--border)', borderRadius: 8, padding: '20px 16px', color: 'var(--text3)', fontSize: 12, fontWeight: 700 }}>
        This picture couldn't load.{' '}
        <button type="button" onClick={() => { setFailed(false); setAttempt((a) => a + 1); }} style={{ background: 'none', border: 'none', padding: 0, color: 'var(--text)', fontWeight: 800, textDecoration: 'underline', fontSize: 12 }}>
          Try again
        </button>
      </div>
    );
  }
  const url = attempt ? `${src}${src.includes('?') ? '&' : '?'}r=${attempt}` : src;
  return (
    <img
      key={url}
      src={url}
      alt={alt}
      loading="lazy"
      onError={() => setFailed(true)}
      style={{ display: 'block', width: '100%', aspectRatio: '16 / 9', objectFit: 'contain', background: '#fff', borderRadius: 8 }}
    />
  );
}

export function ContentBlockView({ block, fig }: { block: ContentBlock; fig?: number | string }) {
  switch (block.type) {
    case 'paragraph':
      return <MathText html={block.text} />;
    case 'bullets': {
      const items = block.items.map((li, i) => (
        <li key={i}>
          <MathText html={li} />
        </li>
      ));
      return block.ordered ? <ol>{items}</ol> : <ul>{items}</ul>;
    }
    case 'symbol': {
      // BUG-011: the symbol is math (often raw LaTeX like \alpha) — render
      // it through Formula (KaTeX), never as raw text running into the name.
      const raw = block.symbol || '';
      const symHtml = /^\\/.test(raw.trim()) ? `\\(${raw.trim()}\\)` : raw;
      return (
        <div className="symbol-card">
          <div className="sym">
            <MathText html={symHtml} />
          </div>
          <div className="sym-body">
            <div className="sym-name">
              <MathPlain text={block.name} />
            </div>
            <div className="sym-desc">
              <MathPlain text={block.desc} />
            </div>
          </div>
        </div>
      );
    }
    case 'formula':
      return (
        <div className="formula-box">
          <div className="f-label">{block.label}</div>
          <Formula latex={block.equation} display />
          {block.note && (
            <div className="f-note">
              <MathText html={block.note} />
            </div>
          )}
        </div>
      );
    case 'insight': {
      // Escape everything, then allow back only bold, italics and line breaks.
      const safe = escHtml(block.text || '')
        .replace(/&lt;(\/?)(strong|b|em|i)&gt;/gi, '<$1$2>')
        .replace(/&lt;br\s*\/?&gt;/gi, '<br>')
        .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
      const label = block.kind === 'definition' ? 'Definition' : block.kind === 'note' ? block.label?.trim() || 'Take note' : 'Key Insight';
      return (
        <div className={block.kind === 'note' ? 'insight-box note-box' : block.kind === 'definition' ? 'insight-box def-box' : 'insight-box'}>
          <div className="i-label">{label}</div>
          {block.kind === 'definition' && block.label?.trim() ? <div className="def-term"><MathPlain text={block.label} inline /></div> : null}
          <p>
            <MathText html={safe} inline />
          </p>
        </div>
      );
    }
    case 'table': {
      const cell = (t: string) => <MathPlain text={t} inline />;
      return (
        <figure className="table-wrap" style={{ margin: 0 }}>
          <div style={{ overflowX: 'auto', border: '1px solid var(--border)', borderRadius: 12, background: 'var(--surface)' }}>
            <table className="note-table">
              {block.headers.some((h) => h.trim()) && (
                <thead>
                  <tr>{block.headers.map((h, i) => <th key={i}>{cell(h)}</th>)}</tr>
                </thead>
              )}
              <tbody>
                {block.rows.map((r, ri) => (
                  <tr key={ri}>{r.map((c, ci) => <td key={ci}>{cell(c)}</td>)}</tr>
                ))}
              </tbody>
            </table>
          </div>
          {block.caption?.trim() && <figcaption className="d-caption" style={{ marginTop: 6 }}>{block.caption}</figcaption>}
        </figure>
      );
    }
    case 'analogy':
      return (
        <div className="analogy-box">
          <div className="a-label">Analogy</div>
          <p>
            <MathPlain text={block.text} />
          </p>
          {block.sketch && block.sketch.shapes.length > 0 && (
            <div style={{ marginTop: 8 }}>
              <SketchView sketch={block.sketch} label="Analogy picture" />
            </div>
          )}
        </div>
      );
    case 'workedExample':
      return (
        <div className="worked-example">
          <div className="we-eyebrow">{block.eyebrow}</div>
          <div className="we-title">
            <MathPlain text={block.title} />
          </div>
          {block.given?.length > 0 && (
            <div className="we-given">
              <div className="g-label">Given</div>
              <ul>
                {block.given.map((g, i) => (
                  <li key={i}>
                    <MathPlain text={g} />
                  </li>
                ))}
              </ul>
            </div>
          )}
          {block.steps?.map((st, i) => (
            <div key={i} className="we-step">
              <div className="we-step-label">{st.label}</div>
              <div className="we-step-title">
                <MathPlain text={st.title} />
              </div>
              {st.body && (
                <div className="we-step-body">
                  <MathPlain text={st.body} />
                </div>
              )}
              {st.math && (
                <div className="we-math">
                  <Formula latex={st.math} />
                </div>
              )}
            </div>
          ))}
          {block.result && (
            <div className="we-result">
              <MathPlain text={block.result} />
            </div>
          )}
        </div>
      );
    case 'diagram':
      return (
      <figure className="diagram-wrap">
        {block.mode === 'shapes' && block.sketch && block.sketch.shapes.length > 0 ? (
          <SketchView sketch={block.sketch} label={block.caption} />
        ) : block.mode === 'code' && block.mermaid?.trim() ? (
          <Suspense fallback={<div style={{ padding: 16, fontSize: 12, color: 'var(--text3)' }}>Drawing diagram…</div>}>
            <MermaidDiagram code={block.mermaid} label={block.caption} />
          </Suspense>
        ) : block.imageRef ? (
          <DiagramPicture src={block.imageRef} alt={block.caption} />
        ) : (
            <div
              style={{
                border: '1px dashed var(--border)',
                borderRadius: 8,
                padding: '20px 16px',
                color: 'var(--text3)',
                fontSize: 12,
                fontWeight: 700,
              }}
            >
              Illustration{fig ? ` ${fig}` : ''} — see description below
            </div>
          )}
          <figcaption>
            <div className="d-caption">
              {fig ? `Fig ${fig} — ` : ''}{block.caption}
            </div>
            {block.description && (
              <div style={{ fontSize: 12, color: 'var(--text2)', marginTop: 4 }}>
                <MathPlain text={block.description} />
              </div>
            )}
          </figcaption>
        </figure>
      );
    default:
      return null;
  }
}

