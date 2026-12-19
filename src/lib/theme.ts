/**
 * Launcher appearance: accent colours, backgrounds and the Appearance Studio controls live here
 * so Settings can offer them and App can apply the saved choice on boot.
 */

export interface AccentPreset {
  id: string;
  label: string;
  accent: string;
  accent2: string;
  soft: string;
  text: string;
}

export const ACCENTS: AccentPreset[] = [
  { id: 'violet', label: 'Violet', accent: '#8b5cf6', accent2: '#22d3ee', soft: 'rgba(139,92,246,0.16)', text: '#c4b5fd' },
  { id: 'cyan', label: 'Cyan', accent: '#06b6d4', accent2: '#8b5cf6', soft: 'rgba(6,182,212,0.16)', text: '#a5f3fc' },
  { id: 'emerald', label: 'Emerald', accent: '#10b981', accent2: '#22d3ee', soft: 'rgba(16,185,129,0.16)', text: '#a7f3d0' },
  { id: 'amber', label: 'Amber', accent: '#f59e0b', accent2: '#ef4444', soft: 'rgba(245,158,11,0.16)', text: '#fcd34d' },
  { id: 'rose', label: 'Rose', accent: '#f43f5e', accent2: '#8b5cf6', soft: 'rgba(244,63,94,0.16)', text: '#fecdd3' },
  { id: 'blue', label: 'Ocean', accent: '#3b82f6', accent2: '#22d3ee', soft: 'rgba(59,130,246,0.16)', text: '#bfdbfe' },
  { id: 'auto', label: 'Auto', accent: '#8b5cf6', accent2: '#22d3ee', soft: 'rgba(139,92,246,0.16)', text: '#c4b5fd' }
];

/** Accent used when the user picks Auto: one colour that suits each background. */
export const AUTO_ACCENT: Record<string, string> = {
  aurora: 'violet',
  midnight: 'blue',
  nebula: 'rose',
  forest: 'emerald',
  mono: 'cyan',
  starfield: 'cyan',
  ember: 'amber'
};

export interface BackgroundPreset {
  id: string;
  label: string;
  swatch: string;
}

export const BACKGROUNDS: BackgroundPreset[] = [
  { id: 'aurora', label: 'Aurora', swatch: 'linear-gradient(135deg,#191228,#14203a 55%,#0d2a33)' },
  { id: 'midnight', label: 'Midnight', swatch: 'linear-gradient(135deg,#07050d,#101528 60%,#0a0f1c)' },
  { id: 'nebula', label: 'Nebula', swatch: 'linear-gradient(135deg,#1a0b2e,#3b1052 50%,#0d1030)' },
  { id: 'forest', label: 'Forest', swatch: 'linear-gradient(135deg,#08140f,#12271c 55%,#0a1a1f)' },
  { id: 'mono', label: 'Mono', swatch: 'linear-gradient(135deg,#0a0a0c,#141418 60%,#0b0b0e)' },
  { id: 'starfield', label: 'Starfield', swatch: 'radial-gradient(circle at 30% 30%,#e8f1ff 0 1px,transparent 2px),linear-gradient(160deg,#05060f,#0b1226 60%,#05070f)' },
  { id: 'ember', label: 'Ember', swatch: 'linear-gradient(135deg,#1a0a06,#3a1408 55%,#120806)' }
];

export interface ThemePreset {
  id: string;
  label: string;
  note: string;
  settings: Partial<ThemeSettings>;
}

/** One-click looks. Each preset sets the whole bundle, so a click is enough to change the theme. */
export const THEME_PRESETS: ThemePreset[] = [
  {
    id: 'infinity',
    label: 'Infinity',
    note: 'Violet on aurora. The default look.',
    settings: {
      accent: 'violet',
      background: 'aurora',
      themeMode: 'dark',
      cornerRadius: 12,
      buttonShape: 'rounded',
      fontFamily: 'system',
      uiTransparency: 0,
      compactMode: false
    }
  },
  {
    id: 'midnight',
    label: 'Midnight',
    note: 'Deep blue, tight corners, quiet.',
    settings: {
      accent: 'blue',
      background: 'midnight',
      themeMode: 'dark',
      cornerRadius: 8,
      buttonShape: 'rounded',
      fontFamily: 'system',
      uiTransparency: 10,
      compactMode: false
    }
  },
  {
    id: 'nebula',
    label: 'Nebula',
    note: 'Rose and violet, soft pill buttons.',
    settings: {
      accent: 'rose',
      background: 'nebula',
      themeMode: 'dark',
      cornerRadius: 18,
      buttonShape: 'pill',
      fontFamily: 'rounded',
      uiTransparency: 6,
      compactMode: false
    }
  },
  {
    id: 'forest',
    label: 'Forest',
    note: 'Emerald on dark green.',
    settings: {
      accent: 'emerald',
      background: 'forest',
      themeMode: 'dark',
      cornerRadius: 10,
      buttonShape: 'rounded',
      fontFamily: 'rounded',
      uiTransparency: 0,
      compactMode: false
    }
  },
  {
    id: 'daylight',
    label: 'Daylight',
    note: 'Light mode, cyan accent.',
    settings: {
      accent: 'cyan',
      background: 'aurora',
      themeMode: 'light',
      cornerRadius: 12,
      buttonShape: 'rounded',
      fontFamily: 'system',
      uiTransparency: 0,
      compactMode: false
    }
  },
  {
    id: 'glass',
    label: 'Glass',
    note: 'Frosted panels, cyan accent, soft corners.',
    settings: {
      accent: 'cyan',
      background: 'aurora',
      themeMode: 'dark',
      cornerRadius: 16,
      buttonShape: 'rounded',
      fontFamily: 'system',
      uiTransparency: 30,
      glass: true,
      animatedBackground: true,
      compactMode: false
    }
  },
  {
    id: 'mono',
    label: 'Mono',
    note: 'Grey, square, monospace, compact.',
    settings: {
      accent: 'blue',
      background: 'mono',
      themeMode: 'dark',
      cornerRadius: 4,
      buttonShape: 'square',
      fontFamily: 'mono',
      uiTransparency: 0,
      compactMode: true
    }
  }
];

export const FONT_PRESETS: { id: NonNullable<ThemeSettings['fontFamily']>; label: string; stack: string }[] = [
  { id: 'system', label: 'System (Inter / Segoe UI)', stack: "'Inter', 'Segoe UI', system-ui, -apple-system, 'Helvetica Neue', Arial, sans-serif" },
  { id: 'rounded', label: 'Rounded (Trebuchet)', stack: "'Segoe UI Variable', 'Trebuchet MS', Verdana, sans-serif" },
  { id: 'serif', label: 'Serif (Georgia)', stack: "Georgia, 'Times New Roman', serif" },
  { id: 'mono', label: 'Monospace (Cascadia)', stack: "'Cascadia Code', 'JetBrains Mono', Consolas, monospace" }
];

export interface ThemeSettings {
  accent: string;
  background: string;
  performanceMode: boolean;
  /** Launcher UI size in percent (80 = default). Scales text and controls. */
  guiScale?: number;
  /** Icon size in percent (100 = default), independent of the UI size. */
  iconScale?: number;
  themeMode?: 'dark' | 'light' | 'auto';
  uiTransparency?: number;
  cornerRadius?: number;
  uiSpacing?: 'compact' | 'normal' | 'relaxed';
  fontFamily?: 'system' | 'rounded' | 'serif' | 'mono';
  fontScale?: number;
  buttonShape?: 'rounded' | 'pill' | 'square';
  animationIntensity?: 'off' | 'subtle' | 'full';
  cursorStyle?: 'default' | 'crosshair' | 'dot';
  uiSounds?: boolean;
  compactMode?: boolean;
  /** Frosted glass panels: a blur behind translucent surfaces. */
  glass?: boolean;
  /** Slow drift of the background gradient. */
  animatedBackground?: boolean;
  /** Chosen sidebar icon per page id, from src/lib/nav-icons.ts. */
  sidebarIcons?: Record<string, string>;
  /** Loading-screen motion: drive, zoom or still. */
  bootAnimation?: 'drive' | 'zoom' | 'still';
  /** Home screen layout: comfortable, compact or focus. */
  homeLayout?: 'comfortable' | 'compact' | 'focus';
  notificationStyle?: 'full' | 'compact';
  rememberTab?: boolean;
}

interface Palette {
  bg: string;
  bg2: string;
  bg3: string;
  bg4: string;
  surface: string;
  surface2: string;
  surface3: string;
  border: string;
  border2: string;
  text: string;
  text2: string;
  text3: string;
}

const DARK: Palette = {
  bg: '#0a0612',
  bg2: '#100a1b',
  bg3: '#171021',
  bg4: '#20152e',
  surface: '#120b1c',
  surface2: '#191026',
  surface3: '#221531',
  border: '#2c1e40',
  border2: '#3a2854',
  text: '#ece6f8',
  text2: '#b9aecf',
  text3: '#8a7ca3'
};

const LIGHT: Palette = {
  bg: '#f4f1fb',
  bg2: '#ece7f7',
  bg3: '#e3dcf2',
  bg4: '#d9d0ec',
  surface: '#ffffff',
  surface2: '#f7f3ff',
  surface3: '#ece6f9',
  border: '#d8cdea',
  border2: '#c3b6dc',
  text: '#1d1630',
  text2: '#4a3f63',
  text3: '#6f6488'
};

function toRgba(hex: string, alpha: number): string {
  const clean = hex.replace('#', '');
  const value = parseInt(clean, 16);
  const r = (value >> 16) & 255;
  const g = (value >> 8) & 255;
  const b = value & 255;
  return `rgba(${r}, ${g}, ${b}, ${alpha.toFixed(3)})`;
}

/** Light from 07:00 to 19:00, dark otherwise. */
export function resolveThemeMode(mode: ThemeSettings['themeMode']): 'dark' | 'light' {
  if (mode === 'light') return 'light';
  if (mode === 'auto') {
    const hour = new Date().getHours();
    return hour >= 7 && hour < 19 ? 'light' : 'dark';
  }
  return 'dark';
}

export function applyTheme(settings: ThemeSettings) {
  const root = document.documentElement;
  if (!root) return;
  const accentId = settings.accent === 'auto' ? AUTO_ACCENT[settings.background] || 'violet' : settings.accent;
  const accent = ACCENTS.find((a) => a.id === accentId) || ACCENTS[0];
  root.style.setProperty('--accent', accent.accent);
  root.style.setProperty('--accent-2', accent.accent2);
  root.style.setProperty('--accent-soft', accent.soft);
  root.style.setProperty('--accent-text', accent.text);
  root.dataset.background = settings.background;

  // Theme mode: the light palette is applied here, so every surface and border follows it.
  const mode = resolveThemeMode(settings.themeMode);
  root.dataset.theme = mode;
  const palette = mode === 'light' ? LIGHT : DARK;
  const transparency = Math.min(40, Math.max(0, Number(settings.uiTransparency) || 0));
  const alpha = 1 - transparency / 100;
  root.style.setProperty('--bg', palette.bg);
  root.style.setProperty('--bg-2', palette.bg2);
  root.style.setProperty('--bg-3', palette.bg3);
  root.style.setProperty('--bg-4', palette.bg4);
  root.style.setProperty('--surface', toRgba(palette.surface, alpha));
  root.style.setProperty('--surface-2', toRgba(palette.surface2, alpha));
  root.style.setProperty('--surface-3', toRgba(palette.surface3, alpha));
  root.style.setProperty('--border', toRgba(palette.border, Math.min(1, alpha + 0.15)));
  root.style.setProperty('--border-2', toRgba(palette.border2, Math.min(1, alpha + 0.15)));
  root.style.setProperty('--text', palette.text);
  root.style.setProperty('--text-2', palette.text2);
  root.style.setProperty('--text-3', palette.text3);
  root.style.setProperty('--muted', palette.text3);

  // Shape, density and type.
  const radius = Math.min(20, Math.max(0, Number(settings.cornerRadius ?? 12)));
  root.style.setProperty('--radius', `${radius}px`);
  root.style.setProperty('--radius-sm', `${Math.max(0, radius - 4)}px`);
  root.style.setProperty('--radius-xs', `${Math.max(0, radius - 7)}px`);
  const spacing = settings.compactMode ? 'compact' : settings.uiSpacing || 'normal';
  root.dataset.spacing = spacing;
  root.dataset.compact = settings.compactMode ? 'true' : 'false';
  root.style.setProperty('--space', spacing === 'compact' ? '9px' : spacing === 'relaxed' ? '22px' : '16px');
  const font = FONT_PRESETS.find((f) => f.id === settings.fontFamily) || FONT_PRESETS[0];
  root.style.setProperty('--font', font.stack);
  const fontScale = Math.min(120, Math.max(90, Number(settings.fontScale ?? 100))) / 100;
  root.style.setProperty('--font-scale', fontScale.toFixed(3));

  // Interaction style.
  root.dataset.buttons = settings.buttonShape || 'rounded';
  root.dataset.anim = settings.animationIntensity || 'full';
  root.dataset.cursor = settings.cursorStyle || 'default';
  root.dataset.notify = settings.notificationStyle || 'full';
  root.dataset.glass = settings.glass ? 'true' : 'false';
  root.dataset.bgAnim = settings.animatedBackground ? 'true' : 'false';
  root.dataset.boot = settings.bootAnimation || 'drive';

  // Two independent controls: UI size grows text and controls, icon size grows or shrinks the
  // emblems on their own, so a bigger UI no longer forces smaller icons.
  const gui = Math.min(1.4, Math.max(0.8, (settings.guiScale ?? 80) / 100));
  const icons = Math.min(1.4, Math.max(0.7, (settings.iconScale ?? 100) / 100));
  root.style.setProperty('--gui-scale', gui.toFixed(3));
  root.style.setProperty('--icon-scale', icons.toFixed(3));
  root.classList.toggle('perf-lite', !!settings.performanceMode);
}

export function accentHex(id: string): string {
  const resolved = id === 'auto' ? 'violet' : id;
  return (ACCENTS.find((a) => a.id === resolved) || ACCENTS[0]).accent;
}
