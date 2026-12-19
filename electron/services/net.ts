import { net } from 'electron';

/**
 * Connectivity, in one place.
 *
 * Infinity is a local launcher: launching an installed instance, Record Studio, worlds and skins
 * stored on this PC all work with no connection. Only the online extras (Modrinth, CurseForge,
 * SkinMC, Microsoft sign-in, first-time version downloads) need one.
 *
 * `INFINITY_FORCE_OFFLINE=1` makes the whole app behave as if the cable is out, which is how the
 * offline paths are tested without unplugging anything. It never enables anything: it only makes
 * Infinity stop trying to reach the network.
 */
const FORCED = /^(1|true|yes)$/i.test(String(process.env.INFINITY_FORCE_OFFLINE || ''));

let cache: { at: number; online: boolean } | null = null;

export const OFFLINE_MESSAGE =
  'You are offline. This needs an internet connection — your instances, worlds, Record Studio and launching installed versions still work.';

export function offlineForced(): boolean {
  return FORCED;
}

/** Chromium's own view of the connection. Errs on the side of "online" so a false negative never blocks a download. */
export function networkAvailable(): boolean {
  if (FORCED) return false;
  try {
    if (typeof net?.isOnline === 'function') return net.isOnline();
    return true;
  } catch {
    return true;
  }
}

export async function isOnline(ttlMs = 4000): Promise<boolean> {
  if (FORCED) return false;
  const now = Date.now();
  if (cache && now - cache.at < ttlMs) return cache.online;
  const online = networkAvailable();
  cache = { at: now, online };
  return online;
}

export function resetOnlineCache(): void {
  cache = null;
}

/** The error the UI shows when a feature genuinely cannot work without a connection. */
export function offlineError(what: string): Error {
  return new Error(
    `${what} needs an internet connection, and this PC is offline. ` +
      'Everything local keeps working — your instances, worlds, skins stored here and Record Studio.'
  );
}

/** True when a thrown error is a transport failure rather than a real answer from a server. */
export function isNetworkError(error: unknown): boolean {
  const text = String((error as Error)?.message || error || '');
  return /ENOTFOUND|EAI_AGAIN|ECONNREFUSED|ECONNRESET|ETIMEDOUT|EHOSTUNREACH|ENETUNREACH|EPIPE|fetch failed|network error|net::ERR_|socket hang up/i.test(
    text
  );
}
