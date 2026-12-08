import { useEffect, useId, useState } from 'react';

// Text-to-diagram (Mermaid) with a Unify Learn theme: flowcharts and UML
// class, sequence and state diagrams, ER diagrams. Mermaid is loaded only
// when a diagram needs it, so the main app bundle stays small.
// securityLevel 'strict' sanitises the SVG and disables click handlers,
// since contributors write the diagram text.

type MermaidApi = typeof import('mermaid')['default'];
let loader: Promise<MermaidApi> | null = null;

function loadMermaid(): Promise<MermaidApi> {
  if (!loader) {
    loader = import('mermaid').then((m) => {
      const mermaid = m.default;
      mermaid.initialize({
        startOnLoad: false,
        securityLevel: 'strict',
        theme: 'base',
        fontFamily: 'Nunito, system-ui, sans-serif',
        themeVariables: {
          background: '#ffffff',
          primaryColor: '#d3f9e1',
          primaryTextColor: '#0a0a0a',
          primaryBorderColor: '#0a0a0a',
          secondaryColor: '#fef3c7',
          tertiaryColor: '#f1f0ec',
          lineColor: '#0a0a0a',
          textColor: '#0a0a0a',
          noteBkgColor: '#fef3c7',
          noteBorderColor: '#c69a1a',
          fontSize: '15px',
        },
      });
      return mermaid;
    });
  }
  return loader;
}

/** Null when Mermaid can draw the code, otherwise its first error line. Used by the Studio's publish check. */
export async function checkMermaid(code: string): Promise<string | null> {
  const text = (code || '').trim();
  if (!text) return 'No diagram code yet.';
  try {
    const mermaid = await loadMermaid();
    await mermaid.parse(text);
    return null;
  } catch (e) {
    return (e instanceof Error ? e.message : String(e)).split('\n')[0].slice(0, 160) || 'Diagram code has a mistake.';
  }
}

export const MERMAID_TEMPLATES: { label: string; code: string }[] = [
  { label: 'Flowchart', code: 'flowchart LR\n  A[Raw water] --> B{Turbid?}\n  B -- yes --> C[Coagulation]\n  B -- no --> D[Filtration]\n  C --> D --> E[Storage tank]' },
  { label: 'Sequence (UML)', code: 'sequenceDiagram\n  participant S as Student\n  participant A as App\n  participant L as Lecturer\n  S->>A: Submit quiz\n  A->>L: Send class report\n  L-->>S: Feedback' },
  { label: 'Class (UML)', code: 'classDiagram\n  class Motor {\n    +float ratedPower\n    +float speed\n    +start()\n  }\n  class InductionMotor\n  Motor <|-- InductionMotor' },
  { label: 'State (UML)', code: 'stateDiagram-v2\n  [*] --> Idle\n  Idle --> Running: start\n  Running --> Idle: stop\n  Running --> Fault: overload\n  Fault --> Idle: reset' },
  { label: 'ER', code: 'erDiagram\n  STUDENT ||--o{ ENROLMENT : has\n  COURSE ||--o{ ENROLMENT : includes' },
];

export default function MermaidDiagram({ code, label, onError }: { code: string; label?: string; onError?: (msg: string | null) => void }) {
  const rid = 'mmd' + useId().replace(/[^a-zA-Z0-9]/g, '');
  const [svg, setSvg] = useState('');
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    const text = code.trim();
    if (!text) {
      setSvg('');
      setErr(null);
      onError?.(null);
      return;
    }
    // Debounced so typing doesn't re-render on every key.
    const t = window.setTimeout(async () => {
      try {
        const mermaid = await loadMermaid();
        await mermaid.parse(text);
        const out = await mermaid.render(`${rid}-${Date.now()}`, text);
        if (!alive) return;
        setSvg(out.svg);
        setErr(null);
        onError?.(null);
      } catch (e) {
        if (!alive) return;
        const msg = (e instanceof Error ? e.message : String(e)).split('\n').slice(0, 3).join(' ');
        setErr(msg);
        onError?.(msg);
      }
    }, 350);
    return () => {
      alive = false;
      window.clearTimeout(t);
    };
    // onError is a callback prop; re-running on its identity would loop.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [code, rid]);

  if (err && !svg) {
    return <div style={{ padding: 12, borderRadius: 8, background: '#fff', color: '#dc2626', fontSize: 12, fontWeight: 700 }}>Diagram code has a mistake: {err}</div>;
  }
  if (!svg) {
    return <div style={{ padding: 16, borderRadius: 8, background: '#fff', color: '#6b6b6b', fontSize: 12 }}>Drawing diagram…</div>;
  }
  return (
    <div
      role="img"
      aria-label={label || 'Diagram'}
      className="mermaid-figure"
      style={{ background: '#fff', borderRadius: 8, padding: 8, overflowX: 'auto', textAlign: 'center' }}
      // Mermaid output with securityLevel 'strict' (DOMPurify-sanitised).
      dangerouslySetInnerHTML={{ __html: svg }}
    />
  );
}
