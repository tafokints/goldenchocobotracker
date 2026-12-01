import type { Viewport } from 'next';
import type { ReactNode } from 'react';

export const viewport: Viewport = {
  themeColor: '#07080A',
  viewportFit: 'cover',
};

/**
 * Applies the AGY Neon precision-instrumentation palette & geometric typography across all `/boxes` routes:
 * - Pitch-obsidian canvas (`#07080A`), machined charcoal bento surfaces (`#0E1015`), recessed wells (`#090B0E`)
 * - Signal Ember primary accent (`#FF5A1F`) + cool crisp foreground (`#F4F5F8`) + slate telemetry (`#8A929E`)
 * - Geometric grotesque sans (`Inter`, tight `-0.025em` tracking) instead of fantasy serif headings
 */
const BOXES_NEON_ROOT_CSS = `
:root {
  --theme-bg-rgb: 7 8 10;
  --theme-surface-rgb: 14 16 21;
  --theme-recessed-rgb: 9 11 14;
  --theme-accent-rgb: 255 90 31;
  --theme-accent-bright-rgb: 255 130 77;
  --theme-fg-rgb: 244 245 248;
  --theme-muted-rgb: 138 146 158;
  --theme-disclosure-bg: #101218;
  --font-display: var(--font-sans);
}
h1, h2, .font-display {
  font-family: var(--font-sans), system-ui, -apple-system, sans-serif;
  letter-spacing: -0.025em;
}
`;

export default function BoxesSectionLayout({ children }: { children: ReactNode }) {
  return (
    <>
      <style dangerouslySetInnerHTML={{ __html: BOXES_NEON_ROOT_CSS }} />
      {children}
    </>
  );
}
