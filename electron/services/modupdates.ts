import path from 'node:path';
import { getState, instanceDir } from '../store';
import { checkUpdates, type UpdateReport } from './contentupdates';

/**
 * Mod update check for a launcher instance.
 *
 * Modrinth identifies an installed jar by its sha1, so the check works without any manifest of
 * our own: hash the files, ask Modrinth, compare with the newest build for this loader and
 * Minecraft version. This is a read-only check; no file is downloaded or replaced here.
 */
export interface ModUpdateResult {
  instanceId: string;
  instanceName: string;
  dir: string;
  report: UpdateReport;
}

export async function checkInstanceMods(instanceId: string): Promise<ModUpdateResult> {
  const instance = getState().instances.find((row) => row.id === instanceId);
  if (!instance) throw new Error('Pick an instance first');
  const dir = path.join(instanceDir(instance), 'mods');
  const report = await checkUpdates({ software: instance.loader, mcVersion: instance.mcVersion }, 'mods', dir);
  return { instanceId: instance.id, instanceName: instance.name, dir, report };
}
