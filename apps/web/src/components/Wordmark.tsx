// Unify Learn wordmark (review 2026-11-10: "Unify. Learn" became "Unify Learn"):
// both words in Playfair 900, no full stop between them. Always the full name:
// the Contributor Studio handoff rules out "Unify" alone anywhere in the app,
// so the old short "Unify." mark is gone. One component so every header
// renders the same lockup in both themes. `light` for dark grounds (auth
// hero), `onGreen` for the brand-green band.
export default function Wordmark({ size = 20, light = false, onGreen = false }: { size?: number; light?: boolean; onGreen?: boolean }) {
  const ink = onGreen ? 'var(--u-black)' : light ? '#fff' : 'var(--text)';
  return (
    <span style={{ fontSize: size, lineHeight: 1, whiteSpace: 'nowrap', fontFamily: "'Playfair Display',Georgia,serif", fontWeight: 900, color: ink }}>
      Unify Learn
    </span>
  );
}
