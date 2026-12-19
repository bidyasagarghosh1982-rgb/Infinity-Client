/**
 * Pure rules for the FSR upscaler (FSR Reloaded).
 *
 * The launcher must never claim an installed jar works because its file name looks right. Modrinth
 * version metadata is the only authority on which Minecraft versions and loaders a build supports,
 * so these helpers take that metadata (fetched by `fsr.ts`) and answer one question: does this
 * exact build belong in this instance? Kept free of fs/electron so the rules can be tested alone.
 */

/** Modrinth slug and the mod id inside the jar's fabric.mod.json. */
export const FSR_SLUG = 'fsr-reloaded';
export const FSR_MOD_ID = 'fsr-reloaded';

export interface FsrTarget {
  /** Instance name, only used in messages. */
  name: string;
  loader: string;
  mcVersion: string;
}

export interface FsrVersionFile {
  url: string;
  filename: string;
  size?: number;
  primary?: boolean;
  hashes?: { sha1?: string; sha512?: string };
}

export interface FsrVersionMeta {
  id: string;
  project_id?: string;
  version_number: string;
  version_type?: string;
  date_published: string;
  loaders: string[];
  game_versions: string[];
  files: FsrVersionFile[];
}

export interface FsrCompatibility {
  compatible: boolean;
  /** What the build does not cover, in words, e.g. ["Minecraft 26.3"]. */
  missing: string[];
  reason: string;
}

/** The jar file name pattern is only a hint for finding candidates, never proof. */
export function isFsrJarName(name: string): boolean {
  return /fsr[_-]?(reloaded|upscaler)/i.test(name);
}

/**
 * Does a build listing these loaders run on this instance's loader? Exact match, plus Quilt's
 * documented ability to load Fabric mods — reported in the reason so it is never silent.
 */
export function loaderAccepts(listed: string[], loader: string): boolean {
  const normalised = listed.map((entry) => entry.toLowerCase());
  const wanted = loader.toLowerCase();
  if (normalised.includes(wanted)) return true;
  return wanted === 'quilt' && normalised.includes('fabric');
}

export function describeTarget(target: Pick<FsrTarget, 'loader' | 'mcVersion'>): string {
  return `Minecraft ${target.mcVersion} / ${target.loader}`;
}

export function compatibility(meta: FsrVersionMeta, target: Pick<FsrTarget, 'loader' | 'mcVersion'>): FsrCompatibility {
  const missing: string[] = [];
  if (!meta.game_versions.includes(target.mcVersion)) missing.push(`Minecraft ${target.mcVersion}`);
  if (!loaderAccepts(meta.loaders, target.loader)) missing.push(target.loader);
  if (missing.length === 0) {
    const quiltNote =
      target.loader === 'quilt' && !meta.loaders.includes('quilt') ? ' (listed for fabric; Quilt runs Fabric mods)' : '';
    return {
      compatible: true,
      missing,
      reason: `Build ${meta.version_number} is published for ${describeTarget(target)}${quiltNote}.`
    };
  }
  const supports =
    `Minecraft ${meta.game_versions.join(', ') || 'nothing'}` +
    ` / ${meta.loaders.join(', ') || 'no loader'}`;
  return {
    compatible: false,
    missing,
    reason: `Build ${meta.version_number} supports ${supports}, not ${missing.join(' and ')}.`
  };
}

function rank(version: FsrVersionMeta): number {
  if (version.version_type === 'release') return 0;
  if (version.version_type === 'beta') return 1;
  return 2;
}

/** Newest build that lists both this Minecraft version and this loader. */
export function pickCompatible(
  versions: FsrVersionMeta[],
  target: Pick<FsrTarget, 'loader' | 'mcVersion'>
): FsrVersionMeta | null {
  const usable = versions.filter((version) => compatibility(version, target).compatible);
  if (usable.length === 0) return null;
  return (
    [...usable].sort((a, b) => rank(a) - rank(b) || Date.parse(b.date_published) - Date.parse(a.date_published))[0] ||
    null
  );
}

/** The file to download: Modrinth's primary file, else the first one. */
export function preferredFile(meta: FsrVersionMeta): FsrVersionFile | null {
  return meta.files.find((file) => file.primary) || meta.files[0] || null;
}

export interface FabricManifest {
  id: string;
  version: string;
  /** The `depends.minecraft` range, e.g. ">=26.0", or '' when the mod does not declare one. */
  minecraft: string;
  environment: string;
}

/** Reads the parts of fabric.mod.json that matter, tolerating the BOM some builders write. */
export function parseFabricManifest(text: string): FabricManifest | null {
  try {
    const clean = String(text || '').replace(/^\uFEFF/, '');
    const json = JSON.parse(clean);
    const depends = json.depends || {};
    return {
      id: String(json.id || ''),
      version: String(json.version || ''),
      minecraft: typeof depends.minecraft === 'string' ? depends.minecraft : '',
      environment: String(json.environment || '')
    };
  } catch {
    return null;
  }
}

/**
 * Offline sanity check for a jar Modrinth does not recognise: `>=26.0` style ranges, semver-ish
 * versions. Only used to describe the file, never to overrule Modrinth metadata.
 */
export function rangeAllows(range: string, version: string): boolean {
  const cleaned = String(range || '').trim();
  if (!cleaned || !version) return false;
  if (cleaned === '*' || cleaned.toLowerCase() === 'any') return true;
  const compare = (a: string, b: string): number => {
    const left = a.split(/[.\-+]/).map((part) => Number.parseInt(part, 10));
    const right = b.split(/[.\-+]/).map((part) => Number.parseInt(part, 10));
    for (let i = 0; i < Math.max(left.length, right.length); i++) {
      const l = Number.isFinite(left[i]) ? left[i] : 0;
      const r = Number.isFinite(right[i]) ? right[i] : 0;
      if (l !== r) return l < r ? -1 : 1;
    }
    return 0;
  };
  return cleaned.split(/\s+/).every((clause) => {
    const match = /^(>=|<=|>|<|=)?\s*(.+)$/.exec(clause);
    if (!match) return true;
    const operator = match[1] || '=';
    const result = compare(version, match[2]);
    switch (operator) {
      case '>=':
        return result >= 0;
      case '<=':
        return result <= 0;
      case '>':
        return result > 0;
      case '<':
        return result < 0;
      default:
        return result === 0;
    }
  });
}

export type FsrStatus = 'ok' | 'missing' | 'incompatible' | 'unverified' | 'unavailable' | 'unsupported-loader' | 'offline';

export function statusLabel(status: FsrStatus): string {
  switch (status) {
    case 'ok':
      return 'Compatible build installed';
    case 'missing':
      return 'Not installed';
    case 'incompatible':
      return 'Incompatible build installed';
    case 'unverified':
      return 'Installed build not verified';
    case 'unavailable':
      return 'No build for this version';
    case 'offline':
      return 'Cannot verify offline';
    default:
      return 'Not a Fabric/Quilt instance';
  }
}
