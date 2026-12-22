/**
 * The page colors for places CSS variables can't reach (Recharts writes SVG
 * presentation attributes, where var() doesn't resolve). Mirrors the tokens in
 * styles/press.css; keep the two in step.
 */
export const PRESS_PALETTE = {
  ink: '#ece5d8',
  inkSoft: '#b9af9e',
  inkFaint: '#938979',
  paper2: '#131312',
  ruleStrong: '#453e34',
};

export type PressPalette = typeof PRESS_PALETTE;
