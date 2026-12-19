import { mockCall } from './mock';

export interface Bridge {
  invoke(channel: string, ...args: unknown[]): Promise<any>;
  on(callback: (event: { type: string; payload: any }) => void): () => void;
  platform: string;
  isElectron: boolean;
}

const bridge: Bridge | undefined = (window as any).infinity;

export const isDesktop = !!bridge;
export const platform = bridge?.platform ?? 'web';

/** Shown instead of a transport error, so every page reads the same way when the PC is offline. */
export const OFFLINE_TEXT =
  "You're offline — this needs an internet connection. Instances, worlds, Record Studio and launching installed versions keep working.";

const NETWORK_ERROR =
  /ENOTFOUND|EAI_AGAIN|ECONNREFUSED|ECONNRESET|ETIMEDOUT|EHOSTUNREACH|ENETUNREACH|fetch failed|net::ERR_|socket hang up/i;

function translate(error: unknown): Error {
  const message = String((error as Error)?.message || error || '');
  return NETWORK_ERROR.test(message) ? new Error(OFFLINE_TEXT) : (error as Error);
}

export async function call<T = any>(channel: string, ...args: unknown[]): Promise<T> {
  try {
    if (bridge) return (await bridge.invoke(channel, ...args)) as T;
    return (await mockCall(channel, args)) as T;
  } catch (error) {
    throw translate(error);
  }
}

export async function callAll<T = any>(channel: string, ...args: unknown[]): Promise<T> {
  try {
    if (bridge) return (await bridge.invoke(channel, ...args)) as T;
    return (await mockCall(channel, args)) as T;
  } catch (error) {
    throw translate(error);
  }
}

export function onEvent(callback: (event: { type: string; payload: any }) => void): () => void {
  if (bridge) return bridge.on(callback);
  return () => {};
}

export const windowControls = {
  minimize: () => call('window:minimize'),
  maximize: () => call('window:maximize'),
  close: () => call('window:close')
};

export function formatNumber(n: number): string {
  if (!Number.isFinite(n)) return '0';
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(1)}K`;
  return String(n);
}

export function relativeTime(ts?: number | string): string {
  if (!ts) return 'never';
  const date = typeof ts === 'number' ? new Date(ts) : new Date(ts);
  const diff = Date.now() - date.getTime();
  const mins = Math.round(diff / 60000);
  if (mins < 1) return 'just now';
  if (mins < 60) return `${mins}m ago`;
  const hours = Math.round(mins / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.round(hours / 24);
  if (days < 30) return `${days}d ago`;
  const months = Math.round(days / 30);
  if (months < 12) return `${months}mo ago`;
  return `${Math.round(months / 12)}y ago`;
}

export function loaderLabel(loader: string): string {
  return loader === 'vanilla' ? 'Vanilla' : loader.charAt(0).toUpperCase() + loader.slice(1);
}
