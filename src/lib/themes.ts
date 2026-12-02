/**
 * Themes (#116): 12 light and 6 dark, 18 in all. The first 4 light and 4 dark come from the owner's RetailNexa app;
 * ten more styles (#269, Dec 2026) follow each group, and some also colour the side menu and change the font
 * (see globals.css). Swatches: paper, card, accent, ink. themes.test.ts pins the counts so these notes stay true.
 */
export const THEMES = [
  { id: 'sky', name: 'Sky', mode: 'light', sw: ['#ddeffc', '#ffffff', '#5b7ff5', '#1f2a4d'] },
  { id: 'white', name: 'Clean white', mode: 'light', sw: ['#f3f4f7', '#ffffff', '#3e63dd', '#1b1f2a'] },
  { id: 'sand', name: 'Sand', mode: 'light', sw: ['#f4ede2', '#fffdf9', '#c2643a', '#3a2e22'] },
  { id: 'mint', name: 'Mint', mode: 'light', sw: ['#dff3ec', '#ffffff', '#14946f', '#16372e'] },
  { id: 'navy', name: 'Classic navy', mode: 'light', sw: ['#f4f6fa', '#14213d', '#2b6cf6', '#16213a'] },
  { id: 'rose', name: 'Rose gold', mode: 'light', sw: ['#fbf5f2', '#ffffff', '#a85d69', '#3b2a2c'] },
  { id: 'emerald', name: 'Emerald ledger', mode: 'light', sw: ['#f6f3ea', '#0f3d2e', '#d9b45a', '#1f2b24'] },
  { id: 'coral', name: 'Coral sunset', mode: 'light', sw: ['#fff6ef', '#c8383e', '#c93d22', '#2d1f1a'] },
  { id: 'mono', name: 'Monochrome', mode: 'light', sw: ['#ffffff', '#0a0a0a', '#d4d4d4', '#0a0a0a'] },
  { id: 'purple', name: 'Royal purple', mode: 'light', sw: ['#f5f3fb', '#2a1660', '#f2c14e', '#6d3ee0'] },
  { id: 'ocean', name: 'Ocean', mode: 'light', sw: ['#e4f3fd', '#ffffff', '#0284c7', '#10304a'] },
  { id: 'sandmin', name: 'Sand minimal', mode: 'light', sw: ['#f7f4ef', '#fbfaf7', '#8a6a4a', '#2b2723'] },
  { id: 'midnight', name: 'Midnight blue', mode: 'dark', sw: ['#0f1630', '#18213f', '#7c9bff', '#e6ebfa'] },
  { id: 'charcoal', name: 'Charcoal', mode: 'dark', sw: ['#17181b', '#222327', '#8aa4ff', '#ececee'] },
  { id: 'oled', name: 'True black', mode: 'dark', sw: ['#000000', '#0e0e10', '#8fa8ff', '#f2f2f4'] },
  { id: 'plum', name: 'Plum', mode: 'dark', sw: ['#1c1328', '#271b37', '#c38bff', '#f0e8fa'] },
  { id: 'teal', name: 'Midnight teal', mode: 'dark', sw: ['#0b1120', '#121a2c', '#2dd4bf', '#e6ebf5'] },
  { id: 'lime', name: 'Graphite & lime', mode: 'dark', sw: ['#1c1d21', '#25272c', '#c6f432', '#f1f2f4'] },
] as const;
export type ThemeId = (typeof THEMES)[number]['id'];
export const THEME_COOKIE = 'rn_theme';
/** A saved theme, or Sky for anything unknown. */
export const themeFrom = (v: string | undefined | null): ThemeId => (THEMES.find((t) => t.id === v)?.id ?? 'sky');
