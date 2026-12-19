import fs from 'node:fs';
import path from 'node:path';
import { fetchJson, sha1File } from '../http';
import type { ServerEntry } from '../store';
import {
  downloadTo,
  getProjectVersions,
  removeOtherCopies,
  type ModrinthVersion
} from './modrinth';
import type { ContentType } from './servercontent';

/**
 * Modrinth dependency resolution for server content folders.
 *
 * The API's dependency list is the only trustworthy source: a model or a guess can name a project,
 * but only Modrinth says which build is compatible with this loader and Minecraft version. Walking
 * it here means the UI can show exactly what will be written, including what replaces what.
 */
const BASE = 'https://api.modrinth.com/v2';
const MAX_PROJECTS = 25;
const MAX_DEPTH = 4;

export interface ContentFilter {
  projectType: string;
  loaders: string[];
  gameVersion?: string;
}

/**
 * Which project type and loaders belong to this server's folder. A Fabric mod is never offered for
 * a Paper server because the facets come from the server's own software.
 */
export function filterFor(software: string | undefined, type: ContentType, mcVersion: string): ContentFilter {
  const id = software || 'vanilla';
  if (type === 'resourcepacks') return { projectType: 'resourcepack', loaders: [], gameVersion: undefined };
  if (type === 'plugins') {
    const loaders =
      id === 'velocity' ? ['velocity'] : id === 'purpur' ? ['purpur', 'paper', 'bukkit'] : ['paper', 'bukkit', 'spigot'];
    // A proxy's version numbers are Velocity's, not Minecraft's.
    return { projectType: 'plugin', loaders, gameVersion: id === 'velocity' ? undefined : mcVersion };
  }
  const loaders = id === 'forge' ? ['forge'] : id === 'neoforge' ? ['neoforge'] : ['fabric'];
  return { projectType: 'mod', loaders, gameVersion: mcVersion };
}

/** Release builds first, then beta, then alpha; newest within a channel. */
export function pickVersion(versions: ModrinthVersion[]): ModrinthVersion | null {
  const rank = (version: ModrinthVersion) =>
    version.version_type === 'release' ? 0 : version.version_type === 'beta' ? 1 : 2;
  return (
    [...versions].sort(
      (a, b) => rank(a) - rank(b) || Date.parse(b.date_published) - Date.parse(a.date_published)
    )[0] || null
  );
}

export interface InstalledEntry {
  file: string;
  name: string;
  projectId: string;
  versionId: string;
  versionName: string;
  title: string;
  iconUrl: string | null;
}

interface ProjectMeta {
  id: string;
  slug: string;
  title: string;
  icon_url: string | null;
}

const projectCache = new Map<string, ProjectMeta | null>();

export async function projectMeta(idOrSlug: string): Promise<ProjectMeta | null> {
  if (projectCache.has(idOrSlug)) return projectCache.get(idOrSlug)!;
  try {
    const data = await fetchJson<ProjectMeta & { project_type?: string }>(
      `${BASE}/project/${encodeURIComponent(idOrSlug)}`
    );
    const meta: ProjectMeta = { id: data.id, slug: data.slug, title: data.title, icon_url: data.icon_url ?? null };
    projectCache.set(idOrSlug, meta);
    projectCache.set(meta.id, meta);
    return meta;
  } catch {
    projectCache.set(idOrSlug, null);
    return null;
  }
}

export function contentFiles(dir: string, type: ContentType): string[] {
  if (!fs.existsSync(dir)) return [];
  const extensions = type === 'resourcepacks' ? ['.zip', '.jar'] : ['.jar'];
  return fs
    .readdirSync(dir, { withFileTypes: true })
    .filter((entry) => entry.isFile() && extensions.includes(path.extname(entry.name).toLowerCase()))
    .map((entry) => path.join(dir, entry.name));
}

/** Modrinth identifies an installed jar by its sha1 — no metadata file needed. */
async function lookupHashes(hashes: string[]): Promise<Map<string, ModrinthVersion>> {
  const found = new Map<string, ModrinthVersion>();
  for (let index = 0; index < hashes.length; index += 100) {
    const chunk = hashes.slice(index, index + 100);
    try {
      const data = await fetchJson<Record<string, ModrinthVersion>>(`${BASE}/version_files`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ hashes: chunk, algorithm: 'sha1' })
      });
      for (const [hash, version] of Object.entries(data)) found.set(hash, version);
    } catch {
      // A rate limit here only means fewer files are recognised, never a failed install.
    }
  }
  return found;
}

/** Every recognised jar in a folder, keyed by Modrinth project id. */
export async function installedIndex(dir: string, type: ContentType): Promise<Map<string, InstalledEntry>> {
  const index = new Map<string, InstalledEntry>();
  const files = contentFiles(dir, type);
  const byHash = new Map<string, string>();
  for (const file of files) {
    const hash = sha1File(file);
    if (hash) byHash.set(hash, file);
  }
  if (byHash.size === 0) return index;
  const versions = await lookupHashes([...byHash.keys()]);
  const found = [...versions].filter(([hash]) => byHash.has(hash));
  // Six at a time: a folder with a hundred mods would otherwise fire a hundred requests at once.
  for (let index_ = 0; index_ < found.length; index_ += 6) {
    await Promise.all(
      found.slice(index_, index_ + 6).map(async ([hash, version]) => {
        const file = byHash.get(hash)!;
        const meta = await projectMeta(version.project_id);
        index.set(version.project_id, {
          file,
          name: path.basename(file),
          projectId: version.project_id,
          versionId: version.id,
          versionName: version.version_number,
          title: meta?.title || path.basename(file, '.jar'),
          iconUrl: meta?.icon_url || null
        });
      })
    );
  }
  return index;
}

export type PlanStatus = 'install' | 'already' | 'missing';

export interface PlanNode {
  projectId: string;
  slug: string;
  title: string;
  iconUrl: string | null;
  /** Empty when Modrinth has no compatible build (status 'missing'). */
  versionId: string;
  versionName: string;
  fileName: string;
  fileUrl: string;
  size: number;
  /** Title of the project that requires this one, null for what the user asked for. */
  requiredBy: string | null;
  depth: number;
  status: PlanStatus;
  note?: string;
  /**
   * Why this node is not a clean resolve: required at two different builds by different parents, or
   * selected alongside a project Modrinth marks as incompatible. Surfaced in the UI next to the node.
   */
  conflicts?: ('version-conflict' | 'incompatible')[];
}

export interface ResolvePlan {
  nodes: PlanNode[];
  warnings: string[];
  installCount: number;
  alreadyCount: number;
  missingCount: number;
}

/**
 * Breadth-first walk of the required dependencies of the given projects.
 *
 * Every node is the newest compatible build, so two projects that both need Fabric API resolve to
 * the same file instead of racing. Version pins and incompatible pairs are reported as warnings
 * rather than silently changing what gets installed.
 */
export async function resolveContent(
  entry: ServerEntry,
  type: ContentType,
  projectIds: string[],
  dir: string
): Promise<ResolvePlan> {
  const filter = filterFor(entry.software, type, entry.mcVersion);
  const installed = await installedIndex(dir, type);
  const nodes = new Map<string, PlanNode>();
  const warnings: string[] = [];
  const pins: { projectId: string; versionId: string; requiredBy: string }[] = [];
  const incompatible: { projectId: string; by: string }[] = [];

  const queue: { projectId: string; depth: number; requiredBy: string | null }[] = projectIds.map((projectId) => ({
    projectId,
    depth: 0,
    requiredBy: null
  }));

  while (queue.length > 0) {
    const item = queue.shift()!;
    if (nodes.has(item.projectId)) continue;
    if (nodes.size >= MAX_PROJECTS) {
      warnings.push(`Stopped at ${MAX_PROJECTS} projects — install the rest in a second pass.`);
      break;
    }

    let meta: ProjectMeta | null = null;
    try {
      meta = await projectMeta(item.projectId);
    } catch {
      meta = null;
    }
    if (!meta) {
      nodes.set(item.projectId, {
        projectId: item.projectId,
        slug: item.projectId,
        title: item.projectId,
        iconUrl: null,
        versionId: '',
        versionName: '',
        fileName: '',
        fileUrl: '',
        size: 0,
        requiredBy: item.requiredBy,
        depth: item.depth,
        status: 'missing',
        note: 'Modrinth does not know this project'
      });
      continue;
    }

    let version: ModrinthVersion | null = null;
    try {
      version = pickVersion(
        await getProjectVersions(item.projectId, {
          loaders: filter.loaders.length ? filter.loaders : undefined,
          gameVersions: filter.gameVersion ? [filter.gameVersion] : undefined
        })
      );
    } catch {
      version = null;
    }

    const file = version ? version.files.find((candidate) => candidate.primary) || version.files[0] : undefined;
    if (!version || !file) {
      nodes.set(item.projectId, {
        projectId: meta.id,
        slug: meta.slug,
        title: meta.title,
        iconUrl: meta.icon_url,
        versionId: '',
        versionName: '',
        fileName: '',
        fileUrl: '',
        size: 0,
        requiredBy: item.requiredBy,
        depth: item.depth,
        status: 'missing',
        note: `No ${filter.gameVersion ? `${filter.gameVersion} ` : ''}${filter.loaders[0] || filter.projectType} build`
      });
      continue;
    }

    const current = installed.get(meta.id);
    const status: PlanStatus = current && current.versionId === version.id ? 'already' : 'install';
    nodes.set(meta.id, {
      projectId: meta.id,
      slug: meta.slug,
      title: meta.title,
      iconUrl: meta.icon_url,
      versionId: version.id,
      versionName: version.version_number,
      fileName: file.filename,
      fileUrl: file.url,
      size: file.size,
      requiredBy: item.requiredBy,
      depth: item.depth,
      status,
      note:
        status === 'already'
          ? 'Already installed'
          : current
            ? `Replaces ${current.versionName}`
            : undefined
    });

    for (const dependency of version.dependencies || []) {
      if (dependency.dependency_type === 'required' && dependency.project_id) {
        if (dependency.version_id) {
          pins.push({ projectId: dependency.project_id, versionId: dependency.version_id, requiredBy: meta.title });
        }
        if (item.depth + 1 > MAX_DEPTH) {
          warnings.push(`${meta.title} needs another dependency but the chain is already ${MAX_DEPTH} deep.`);
        } else {
          queue.push({ projectId: dependency.project_id, depth: item.depth + 1, requiredBy: meta.title });
        }
      } else if (dependency.dependency_type === 'incompatible' && dependency.project_id) {
        incompatible.push({ projectId: dependency.project_id, by: meta.title });
      }
    }
  }

  const flag = (node: PlanNode, kind: 'version-conflict' | 'incompatible', detail: string) => {
    node.conflicts = [...new Set([...(node.conflicts || []), kind])];
    node.note = node.note ? (node.note.includes(detail) ? node.note : `${node.note} · ${detail}`) : detail;
  };

  // Pins grouped per project: "the same project required at two builds" is one conflict, not two
  // independent warnings, and it marks the node instead of looking like a clean resolve.
  const pinned = new Map<string, { versionId: string; requiredBy: string }[]>();
  for (const pin of pins) {
    const list = pinned.get(pin.projectId) || [];
    list.push({ versionId: pin.versionId, requiredBy: pin.requiredBy });
    pinned.set(pin.projectId, list);
  }
  for (const [projectId, list] of pinned) {
    const node = nodes.get(projectId);
    const builds = [...new Set(list.map((pin) => pin.versionId))];
    const title = node?.title || projectId;
    if (builds.length > 1) {
      const askers = list.map((pin) => `${pin.requiredBy} → ${pin.versionId}`).join(', ');
      warnings.push(
        `${title} is required at two different builds (${askers}); the newest compatible build is installed instead.`
      );
      if (node && node.status !== 'missing') flag(node, 'version-conflict', 'required at two different builds');
      continue;
    }
    if (!node || node.status === 'missing') continue;
    if (node.versionId && node.versionId !== builds[0]) {
      warnings.push(
        `${list[0].requiredBy} asks for a specific build of ${title}, but ${node.versionName} is the newest compatible one.`
      );
      flag(node, 'version-conflict', 'requested build differs from the newest');
    }
  }
  for (const pair of incompatible) {
    const other = nodes.get(pair.projectId);
    const present = other ? other.status !== 'missing' : installed.has(pair.projectId);
    if (!present) continue;
    const title = other?.title || pair.projectId;
    warnings.push(`${pair.by} is marked incompatible with ${title} — both are selected.`);
    if (other) flag(other, 'incompatible', `marked incompatible by ${pair.by}`);
    const requirer = [...nodes.values()].find((node) => node.title === pair.by);
    if (requirer) flag(requirer, 'incompatible', `incompatible with ${title}`);
  }

  const list = [...nodes.values()];
  return {
    nodes: list,
    warnings,
    installCount: list.filter((node) => node.status === 'install').length,
    alreadyCount: list.filter((node) => node.status === 'already').length,
    missingCount: list.filter((node) => node.status === 'missing').length
  };
}

export interface InstallOutcome {
  installed: string[];
  replaced: string[];
  skipped: string[];
  failed: { title: string; error: string }[];
}

/**
 * The only hosts an install may read from.
 *
 * The plan is built from Modrinth's API, but the install channels are reachable from the renderer,
 * so the URL is checked at write time instead of being trusted because it arrived in a plan object.
 */
const FILE_HOSTS = new Set(['cdn.modrinth.com', 'api.modrinth.com']);

export function trustedFileUrl(url: string): boolean {
  try {
    const parsed = new URL(url);
    return parsed.protocol === 'https:' && FILE_HOSTS.has(parsed.hostname.toLowerCase());
  } catch {
    return false;
  }
}

/** Downloads an approved plan in order, removing the build each file replaces. */
export async function installPlan(
  entry: ServerEntry,
  type: ContentType,
  plan: ResolvePlan,
  dir: string,
  onProgress?: (index: number, total: number, title: string) => void
): Promise<InstallOutcome> {
  const outcome: InstallOutcome = { installed: [], replaced: [], skipped: [], failed: [] };
  const current = await installedIndex(dir, type);
  const pending = plan.nodes.filter((node) => node.status === 'install' && node.fileUrl);
  let index = 0;
  for (const node of pending) {
    index += 1;
    onProgress?.(index, pending.length, node.title);
    const dest = path.join(dir, node.fileName);
    try {
      if (!trustedFileUrl(node.fileUrl)) {
        throw new Error("refusing a file that is not on Modrinth's CDN");
      }
      if (fs.existsSync(dest) && fs.statSync(dest).size === node.size) {
        outcome.skipped.push(node.title);
        continue;
      }
      await downloadTo(node.fileUrl, dest);
      if (node.size && fs.statSync(dest).size !== node.size) {
        fs.rmSync(dest, { force: true });
        throw new Error('downloaded file is the wrong size');
      }
      if (type === 'mods') removeOtherCopies(dir, dest);
      const previous = current.get(node.projectId);
      if (previous && path.resolve(previous.file) !== path.resolve(dest)) {
        fs.rmSync(previous.file, { force: true });
        outcome.replaced.push(`${path.basename(previous.file)} → ${node.fileName}`);
      }
      outcome.installed.push(node.title);
    } catch (err) {
      outcome.failed.push({ title: node.title, error: (err as Error).message });
    }
  }
  return outcome;
}

/**
 * Installs projects the user approved, by id, re-resolving every file in the main process.
 *
 * This is the only install entry point the renderer can reach: it sends project ids and nothing
 * else, so neither an AI reply nor the page itself can name a file that Modrinth did not resolve.
 */
export async function installResolved(
  entry: ServerEntry,
  type: ContentType,
  projectIds: string[],
  dir: string,
  onProgress?: (index: number, total: number, title: string) => void
): Promise<InstallOutcome> {
  // Ids are Modrinth's 8-character ids; slugs are names like "iris" or "fabric-api". Both resolve.
  const ids = [
    ...new Set(
      (projectIds || [])
        .map((id) => (typeof id === 'string' ? id.trim() : ''))
        .filter((id) => /^[A-Za-z0-9][A-Za-z0-9_-]{1,63}$/.test(id))
    )
  ];
  if (ids.length === 0) return { installed: [], replaced: [], skipped: [], failed: [] };
  const plan = await resolveContent(entry, type, ids, dir);
  return installPlan(entry, type, plan, dir, onProgress);
}
