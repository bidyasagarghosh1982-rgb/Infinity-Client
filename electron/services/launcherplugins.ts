import { dialog, shell } from 'electron';
import fs from 'node:fs';
import path from 'node:path';
import { dataDir } from '../store';

/**
 * Launcher Plugins: small, declarative add-ons that change how the launcher looks and what it
 * shows. A plugin is a folder with a plugin.json file. It can add cards, links, an accent colour,
 * a background and safe CSS.
 *
 * The safety rule is enforced here, not just written in the UI: plugin files are data only. The
 * launcher never runs plugin code, never loads a remote file, and never gives a plugin access to
 * the file system, the network, the shell or account data. CSS is filtered to remove imports,
 * remote URLs and script-capable values.
 */
export interface PluginCard {
  title: string;
  text: string;
}

export interface PluginLink {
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
  cards: PluginCard[];
  links: PluginLink[];
  enabled: boolean;
  folder: string;
}

interface PluginState {
  enabled: Record<string, boolean>;
}

const ID = /^[a-z0-9][a-z0-9_-]{1,40}$/;
const HEX = /^#[0-9a-f]{6}$/i;

function pluginsDir(): string {
  return path.join(dataDir(), 'plugins');
}

function statePath(): string {
  return path.join(dataDir(), 'launcher-plugins.json');
}

function readState(): PluginState {
  try {
    const raw = JSON.parse(fs.readFileSync(statePath(), 'utf8'));
    return { enabled: raw && typeof raw.enabled === 'object' ? raw.enabled : {} };
  } catch {
    return { enabled: {} };
  }
}

function writeState(state: PluginState): void {
  fs.mkdirSync(dataDir(), { recursive: true });
  fs.writeFileSync(statePath(), JSON.stringify(state, null, 2));
}

function text(value: unknown, max: number): string {
  return typeof value === 'string' ? value.trim().slice(0, max) : '';
}

/** Removes anything that could load a remote file or run script from a CSS value. */
export function safeCss(raw: unknown): string {
  let css = text(raw, 6000);
  css = css.replace(/@import[^;]*;?/gi, '');
  css = css.replace(/url\s*\([^)]*\)/gi, 'none');
  css = css.replace(/expression\s*\([^)]*\)/gi, '');
  css = css.replace(/javascript\s*:/gi, '');
  css = css.replace(/behavior\s*:/gi, '');
  css = css.replace(/-moz-binding\s*:/gi, '');
  return css;
}

function safeBackground(raw: unknown): string {
  const value = text(raw, 200);
  if (!value) return '';
  if (/url|@import|javascript|expression|</i.test(value)) return '';
  return value;
}

function normalize(raw: any): Omit<LauncherPlugin, 'enabled' | 'folder'> | null {
  if (!raw || typeof raw !== 'object') return null;
  const id = text(raw.id, 41).toLowerCase();
  if (!ID.test(id)) return null;
  const cards = Array.isArray(raw.cards)
    ? raw.cards.slice(0, 8).map((card: any) => ({
        title: text(card?.title, 60),
        text: text(card?.text, 220)
      })).filter((card: PluginCard) => card.title.length > 0)
    : [];
  const links = Array.isArray(raw.links)
    ? raw.links.slice(0, 8).map((link: any) => ({
        label: text(link?.label, 40),
        page: text(link?.page, 40)
      })).filter((link: PluginLink) => link.label.length > 0 && link.page.length > 0)
    : [];
  return {
    id,
    name: text(raw.name, 60) || id,
    version: text(raw.version, 20) || '1.0.0',
    author: text(raw.author, 60) || 'Unknown',
    description: text(raw.description, 300),
    accent: HEX.test(String(raw.accent || '')) ? String(raw.accent) : '',
    background: safeBackground(raw.background),
    css: safeCss(raw.css),
    cards,
    links
  };
}

export function listPlugins(): LauncherPlugin[] {
  const dir = pluginsDir();
  fs.mkdirSync(dir, { recursive: true });
  const state = readState();
  const out: LauncherPlugin[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (!entry.isDirectory() || !ID.test(entry.name)) continue;
    const folder = path.join(dir, entry.name);
    const file = path.join(folder, 'plugin.json');
    try {
      if (fs.statSync(file).size > 64 * 1024) continue;
      const plugin = normalize(JSON.parse(fs.readFileSync(file, 'utf8')));
      if (!plugin) continue;
      out.push({
        ...plugin,
        enabled: state.enabled[plugin.id] !== false,
        folder
      });
    } catch {
      // A broken plugin is skipped, never loaded.
    }
  }
  return out.sort((a, b) => a.name.localeCompare(b.name));
}

export async function importPlugin(): Promise<{ plugins: LauncherPlugin[]; message: string }> {
  const picked = await dialog.showOpenDialog({
    title: 'Import a launcher plugin',
    filters: [{ name: 'Infinity plugin', extensions: ['json'] }],
    properties: ['openFile']
  });
  if (picked.canceled || !picked.filePaths[0]) return { plugins: listPlugins(), message: 'Import cancelled' };
  const file = picked.filePaths[0];
  if (fs.statSync(file).size > 64 * 1024) throw new Error('Plugin file is larger than 64 KB');
  const plugin = normalize(JSON.parse(fs.readFileSync(file, 'utf8')));
  if (!plugin) throw new Error('This file is not a valid plugin. It needs an id like "my-plugin".');
  const folder = path.join(pluginsDir(), plugin.id);
  fs.mkdirSync(folder, { recursive: true });
  fs.writeFileSync(path.join(folder, 'plugin.json'), JSON.stringify(plugin, null, 2));
  const state = readState();
  state.enabled[plugin.id] = true;
  writeState(state);
  return { plugins: listPlugins(), message: `${plugin.name} imported` };
}

export function createExample(): LauncherPlugin[] {
  const folder = path.join(pluginsDir(), 'example-plugin');
  fs.mkdirSync(folder, { recursive: true });
  const example = {
    id: 'example-plugin',
    name: 'Example Plugin',
    version: '1.0.0',
    author: 'You',
    description: 'A safe starter plugin. Edit plugin.json to change the cards, colours and CSS.',
    accent: '#a855f7',
    background: 'linear-gradient(135deg, #140b26, #1d1038)',
    css: '.page-head h1 { letter-spacing: 0.5px; }',
    cards: [
      { title: 'Welcome', text: 'This card comes from a launcher plugin. It is only data, never code.' },
      { title: 'Make it yours', text: 'Change the accent, background, cards and safe CSS in plugin.json.' }
    ],
    links: [{ label: 'Open Settings', page: 'settings' }]
  };
  fs.writeFileSync(path.join(folder, 'plugin.json'), JSON.stringify(example, null, 2));
  const state = readState();
  state.enabled['example-plugin'] = true;
  writeState(state);
  return listPlugins();
}

export function togglePlugin(id: string, enabled: boolean): LauncherPlugin[] {
  if (!ID.test(id)) throw new Error('Unknown plugin');
  const state = readState();
  state.enabled[id] = Boolean(enabled);
  writeState(state);
  return listPlugins();
}

export function removePlugin(id: string): LauncherPlugin[] {
  if (!ID.test(id)) throw new Error('Unknown plugin');
  const folder = path.join(pluginsDir(), id);
  if (fs.existsSync(folder)) fs.rmSync(folder, { recursive: true, force: true });
  const state = readState();
  delete state.enabled[id];
  writeState(state);
  return listPlugins();
}

export async function openPluginsFolder(): Promise<void> {
  const dir = pluginsDir();
  fs.mkdirSync(dir, { recursive: true });
  await shell.openPath(dir);
}
