import { ReactNode } from 'react';

interface PressShellProps {
  children: ReactNode;
  /** `night` keeps the page black in light mode too (the home page's film needs it). */
  tone?: 'night';
}

/**
 * Paper-ground wrapper for every public "dossier" page. The `.press` class is
 * the scope root: all paper tokens + editorial styles in styles/press.css live
 * under it, so the dark v2 dashboard is never affected. No scanline/grain
 * overlays here — this surface is ink on paper, not a terminal.
 */
export function PressShell({ children, tone }: PressShellProps) {
  return <div className={tone ? `press ${tone}` : 'press'}>{children}</div>;
}
