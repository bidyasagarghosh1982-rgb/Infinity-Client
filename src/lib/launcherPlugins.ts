export interface LauncherPluginCard {
  title: string;
  text: string;
}

export interface LauncherPluginLink {
  label: string;
  page: string;
}

export interface LauncherPlugin {
  id: string;
  name: string;
  version: string;
  author: string;
  description: string;
  accent: string;
  background: string;
  css: string;
  cards: LauncherPluginCard[];
  links: LauncherPluginLink[];
  enabled: boolean;
  folder: string;
}

/**
 * Applies the enabled plugins' safe theme values to the launcher. The main process already
 * filtered the CSS; this second pass removes anything that could load a remote file.
 */
export function applyPluginStyles(plugins: LauncherPlugin[]): void {
  const enabled = plugins.filter((plugin) => plugin.enabled);
  let style = document.getElementById('infinity-plugin-style') as HTMLStyleElement | null;
  if (!style) {
    style = document.createElement('style');
    style.id = 'infinity-plugin-style';
    document.head.appendChild(style);
  }
  const css = enabled
    .map((plugin) => plugin.css || '')
    .join('\n')
    .replace(/@import[^;]*;?/gi, '')
    .replace(/url\s*\([^)]*\)/gi, 'none')
    .replace(/javascript\s*:/gi, '');
  style.textContent = css;

  const root = document.documentElement;
  const accent = enabled.find((plugin) => plugin.accent)?.accent;
  const background = enabled.find((plugin) => plugin.background)?.background;
  if (accent) {
    root.style.setProperty('--accent', accent);
    root.style.setProperty('--accent-2', accent);
    root.style.setProperty('--accent-soft', `${accent}33`);
  }
  if (background) root.style.setProperty('--plugin-bg', background);
  else root.style.removeProperty('--plugin-bg');
}
