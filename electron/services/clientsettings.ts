/**
 * Reader for the Infinity Client's own settings file (`<instance>/config/infinity-client.settings`),
 * written by the Java mod as plain `key=value` properties.
 *
 * The launcher only needs a couple of those flags — whether the FSR upscaler is switched on, for
 * example — so this stays a small parser instead of a settings format of its own. Pure, so it can
 * be tested without Electron.
 */

export type ClientSettingsMap = Record<string, string>;

/** Java-properties subset: `key=value`, `#`/`!` comments, no escapes needed by this file. */
export function parseClientSettings(text: string): ClientSettingsMap {
  const map: ClientSettingsMap = {};
  for (const rawLine of String(text || '').split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#') || line.startsWith('!')) continue;
    const eq = line.indexOf('=');
    if (eq <= 0) continue;
    const key = line.slice(0, eq).trim();
    const value = line.slice(eq + 1).trim();
    if (key) map[key] = value;
  }
  return map;
}

/** Feature switches are stored as `feature.<id>`; defaults live in the mod, not here. */
export function featureFlag(settings: ClientSettingsMap, featureId: string): boolean {
  return String(settings[`feature.${featureId}`] || '').toLowerCase() === 'true';
}

/** True when the player switched FSR Upscaler on in the client menu. */
export function fsrEnabled(text: string): boolean {
  return featureFlag(parseClientSettings(text), 'fsrUpscaler');
}
