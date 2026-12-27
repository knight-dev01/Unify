import { useEffect, useSyncExternalStore } from 'react';

// Screens that own the whole viewport ask for it here; the layout hides the
// header and the bottom bar while any of them is open. Bug handoff (26 Dec):
// notes and assessment pages in Studio keep only their own course bar at the
// top and Overview / Next at the bottom.

let holders = 0;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());

function subscribe(l: () => void): () => void {
  listeners.add(l);
  return () => listeners.delete(l);
}

/** True while some screen asked for the whole viewport. */
export function useImmersiveRequested(): boolean {
  return useSyncExternalStore(subscribe, () => holders > 0, () => false);
}

/** Call in a screen that should hide the app header and bottom bar. */
export function useImmersiveScreen(on = true): void {
  useEffect(() => {
    if (!on) return;
    holders += 1;
    emit();
    return () => {
      holders = Math.max(0, holders - 1);
      emit();
    };
  }, [on]);
}

/** Notes pages sit on a plain page colour, without the pattern (bug handoff, 26 Dec). */
export function usePlainNotePage(on = true): void {
  useEffect(() => {
    if (!on) return;
    const root = document.documentElement;
    root.dataset.notePage = '1';
    return () => { delete root.dataset.notePage; };
  }, [on]);
}
