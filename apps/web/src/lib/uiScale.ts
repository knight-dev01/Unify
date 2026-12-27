// Bug handoff (26 Dec 2026), "Everything is too big": Figma is drawn on a
// 412 px phone, so every size shrinks with the screen, down to 87.5% on a
// 360 px phone (16px base becomes 14px). The app writes sizes in px in
// thousands of places, so the scale is applied once, as CSS zoom on #root
// (index.css), with the factor kept in --ui-scale. Typing boxes stay at 16px
// on screen so iPhones don't zoom in, and the few viewport-unit sizes divide
// by the factor so full-screen pages still fill the screen.

const DESIGN_WIDTH = 412;
const MIN_SCALE = 0.875;

let current = 1;

/** The zoom applied to the app right now (1 on screens 412 px and wider). */
export function uiScale(): number {
  return current;
}

function apply(): void {
  const w = window.innerWidth || DESIGN_WIDTH;
  const s = Math.round(Math.min(1, Math.max(MIN_SCALE, w / DESIGN_WIDTH)) * 1000) / 1000;
  if (s === current && document.documentElement.style.getPropertyValue('--ui-scale')) return;
  current = s;
  const root = document.documentElement;
  root.style.setProperty('--ui-scale', String(s));
  if (s < 1) root.dataset.uiScaled = '1';
  else delete root.dataset.uiScaled;
}

export function startUiScale(): void {
  if (typeof window === 'undefined') return;
  apply();
  window.addEventListener('resize', apply, { passive: true });
  window.addEventListener('orientationchange', apply, { passive: true });
}
