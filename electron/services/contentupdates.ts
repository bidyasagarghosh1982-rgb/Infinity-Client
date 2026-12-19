import fs from 'node:fs';
import path from 'node:path';
import { fetchJson } from '../http';
import type { ServerEntry } from '../store';
import { downloadTo, getProjectVersions, removeOtherCopies, type ModrinthVersion } from './modrinth';
import {
  contentFiles,
  filterFor,
  installedIndex,
  pickVersion,
  resolveContent,
  type ResolvePlan
} from './contentsolver';
import type { ContentType } from './servercontent';

/**
 * Updates for installed server content.
 *
 * Modrinth identifies a jar by its sha1, so an installed file can be traced back to the exact
 * project and build without the launcher keeping a manifest of its own. Comparing that build with
 * the newest one compatible with this server's loader and Minecraft version is what an update is.
 *
 * Nothing is overwritten in place: the new file lands as .part, is checked against the size the API
 * reported, and only then displaces the old jar, which is kept as .bak until the swap succeeds.
 */
const BASE = 'https://api.modrinth.com/v2';

export interface UpdateRow {
  projectId: string;
  title: string;
  iconUrl: string | null;
  /** File currently on disk. */
  file: string;
  name: string;
  currentVersion: string;
  currentVersionId: string;
  latestVersion: string;
  latestVersionId: string;
  fileUrl: string;
  fileName: string;
  size: number;
  status: 'outdated' | 'current';
}

export interface UpdateReport {
  type: ContentType;
  rows: UpdateRow[];
  outdated: number;
  current: number;
  /** Files Modrinth does not host, so no update can be found for them. */
  unknown: string[];
  checkedAt: number;
}

/** Compares every recognised jar with the newest build this target can load. */
export async function checkUpdates(
  entry: Pick<ServerEntry, 'software' | 'mcVersion'>,
  type: ContentType,
  dir: string
): Promise<UpdateReport> {
  const filter = filterFor(entry.software, type, entry.mcVersion);
  const installed = await installedIndex(dir, type);
  const rows: UpdateRow[] = [];
  const known = new Set<string>();

  for (const item of installed.values()) {
    known.add(item.name);
    rows.push({
      projectId: item.projectId,
      title: item.title,
      iconUrl: item.iconUrl,
      file: item.file,
      name: item.name,
      currentVersion: item.versionName,
      currentVersionId: item.versionId,
      latestVersion: item.versionName,
      latestVersionId: item.versionId,
      fileUrl: '',
      fileName: item.name,
      size: 0,
      status: 'current'
    });
  }

  // Six requests at a time: a 100-mod server would otherwise hit Modrinth's rate limit in one burst.
  for (let start = 0; start < rows.length; start += 6) {
    await Promise.all(
      rows.slice(start, start + 6).map(async (row) => {
        try {
          const versions = await getProjectVersions(row.projectId, {
            loaders: filter.loaders.length ? filter.loaders : undefined,
            gameVersions: filter.gameVersion ? [filter.gameVersion] : undefined
          });
          const latest = pickVersion(versions);
          const file = latest?.files.find((candidate) => candidate.primary) || latest?.files[0];
          if (!latest || !file) return;
          row.latestVersion = latest.version_number;
          row.latestVersionId = latest.id;
          row.fileUrl = file.url;
          row.fileName = file.filename;
          row.size = file.size;
          row.status = latest.id === row.currentVersionId ? 'current' : 'outdated';
        } catch {
          // A project that cannot be read stays listed as current rather than as a fake update.
        }
      })
    );
  }

  const unknown = contentFiles(dir, type)
    .map((file) => path.basename(file))
    .filter((name) => !known.has(name));

  const outdated = rows.filter((row) => row.status === 'outdated').length;
  return {
    type,
    rows: rows.sort((a, b) => a.title.localeCompare(b.title)),
    outdated,
    current: rows.length - outdated,
    unknown,
    checkedAt: Date.now()
  };
}

export interface UpdateOutcome {
  updated: string[];
  unchanged: string[];
  failed: { title: string; error: string }[];
}

/**
 * Downloads updates next to the current jar, verifies each one, then swaps it in.
 *
 * A failed download leaves the installed jar exactly as it was; the .part file is removed and the
 * .bak is only deleted once the replacement is on disk at the expected size.
 */
export async function applyUpdates(
  entry: ServerEntry,
  type: ContentType,
  dir: string,
  projectIds?: string[],
  onProgress?: (index: number, total: number, title: string) => void
): Promise<UpdateOutcome> {
  const report = await checkUpdates(entry, type, dir);
  const wanted = new Set(projectIds || []);
  const pending = report.rows.filter(
    (row) => row.status === 'outdated' && row.fileUrl && (wanted.size === 0 || wanted.has(row.projectId))
  );
  const outcome: UpdateOutcome = { updated: [], unchanged: [], failed: [] };
  let index = 0;

  for (const row of pending) {
    index += 1;
    onProgress?.(index, pending.length, row.title);
    const dest = path.join(dir, row.fileName);
    const part = `${dest}.part`;
    const backup = `${row.file}.bak`;
    try {
      await downloadTo(row.fileUrl, part);
      if (row.size && fs.statSync(part).size !== row.size) {
        fs.rmSync(part, { force: true });
        throw new Error('downloaded file is the wrong size');
      }
      const sameFile = path.resolve(dest) === path.resolve(row.file);
      if (!sameFile) {
        // New filename: keep the old jar until the new one is in place.
        fs.renameSync(row.file, backup);
      } else {
        fs.renameSync(row.file, backup);
      }
      fs.renameSync(part, dest);
      if (row.size && fs.statSync(dest).size !== row.size) {
        fs.rmSync(dest, { force: true });
        fs.renameSync(backup, row.file);
        throw new Error('the swapped file has the wrong size');
      }
      fs.rmSync(backup, { force: true });
      if (type === 'mods') removeOtherCopies(dir, dest);
      outcome.updated.push(`${row.title} ${row.currentVersion} → ${row.latestVersion}`);
    } catch (err) {
      fs.rmSync(part, { force: true });
      if (fs.existsSync(backup) && !fs.existsSync(row.file)) {
        try {
          fs.renameSync(backup, row.file);
        } catch {
          // The old jar stays under its .bak name; the row above still reports the failure.
        }
      }
      outcome.failed.push({ title: row.title, error: (err as Error).message });
    }
  }

  outcome.unchanged = report.rows
    .filter((row) => row.status === 'current' || (wanted.size > 0 && !wanted.has(row.projectId)))
    .map((row) => row.title);
  return outcome;
}

export interface MissingDependencies {
  /** Project ids that installed files require but the folder does not contain. */
  missing: string[];
  requiredBy: { project: string; needs: string }[];
  installed: number;
}

/** Reads each installed build's required dependencies and reports what the folder lacks. */
export async function missingDependencies(
  entry: ServerEntry,
  type: ContentType,
  dir: string
): Promise<MissingDependencies> {
  const installed = await installedIndex(dir, type);
  const have = new Set(installed.keys());
  const missing = new Set<string>();
  const requiredBy: { project: string; needs: string }[] = [];

  await Promise.all(
    [...installed.values()].map(async (item) => {
      try {
        const version = await fetchJson<ModrinthVersion>(`${BASE}/version/${item.versionId}`);
        for (const dependency of version.dependencies || []) {
          if (dependency.dependency_type !== 'required' || !dependency.project_id) continue;
          if (have.has(dependency.project_id)) continue;
          missing.add(dependency.project_id);
          requiredBy.push({ project: item.title, needs: dependency.project_id });
        }
      } catch {
        // An unreadable version only means its dependencies are not checked.
      }
    })
  );

  return { missing: [...missing], requiredBy, installed: installed.size };
}

/** Builds an install plan for the dependencies the folder is missing, for the user to approve. */
export async function repairContent(
  entry: ServerEntry,
  type: ContentType,
  dir: string
): Promise<ResolvePlan & { missing: string[] }> {
  const report = await missingDependencies(entry, type, dir);
  if (report.missing.length === 0) {
    return { nodes: [], warnings: [], installCount: 0, alreadyCount: 0, missingCount: 0, missing: [] };
  }
  const plan = await resolveContent(entry, type, report.missing, dir);
  return { ...plan, missing: report.missing };
}
