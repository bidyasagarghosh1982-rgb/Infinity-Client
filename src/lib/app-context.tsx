import { createContext, useContext } from 'react';
import type { AppState, Toast } from './types';

export type Page =
  | 'home'
  | 'instances'
  | 'health'
  | 'safelaunch'
  | 'launcherplugins'
  | 'sandbox'
  | 'compare'
  | 'modhistory'
  | 'modupdates'
  | 'packconflicts'
  | 'worldpreviewer'
  | 'worldstats'
  | 'seedexplorer'
  | 'bedrockinspector'
  | 'fileopener'
  | 'sharecodes'
  | 'clients'
  | 'optimizer'
  | 'performance'
  | 'studio'
  | 'replay'
  | 'ai'
  | 'bedrock'
  | 'bedrockworkspace'
  | 'bedrockaddons'
  | 'browse'
  | 'music'
  | 'bedrockclient'
  | 'clienthub'
  | 'servers'
  | 'serverbrowser'
  | 'skins'
  | 'capes'
  | 'elytras'
  | 'cosmetics'
  | 'accounts'
  | 'editions'
  | 'mods'
  | 'resourcepacks'
  | 'shaders'
  | 'modpacks'
  | 'plugins'
  | 'datapacks'
  | 'packs'
  | 'backups'
  | 'diagnostics'
  | 'themes'
  | 'crosshair'
  | 'controls'
  | 'emotes'
  | 'animations'
  | 'visualpresets'
  | 'fsr'
  | 'profiles'
  | 'setupbackup'
  | 'social'
  | 'community'
  | 'news'
  | 'instancetools'
  | 'settings'
  | 'servercompat'
  | 'recordingmonitor'
  | 'skincape'
  | 'arcade';

export interface LogLine {
  scope: string;
  line: string;
  stream?: string;
}

export interface AppContextValue {
  state: AppState;
  page: Page;
  setPage: (page: Page) => void;
  refresh: () => Promise<void>;
  notify: (kind: Toast['kind'], message: string) => void;
  run: <T>(label: string, fn: () => Promise<T>) => Promise<T | undefined>;
  busy: string | null;
}

export const AppContext = createContext<AppContextValue | null>(null);

export function useApp(): AppContextValue {
  const ctx = useContext(AppContext);
  if (!ctx) throw new Error('useApp must be used inside the app provider');
  return ctx;
}