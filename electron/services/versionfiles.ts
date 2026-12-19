import fs from 'node:fs';
import path from 'node:path';

export function installedFilesForVersion(gameDir: string, versionId: string, rootId: string): string[] {
  const files: string[] = [];
  const versionDir = path.join(gameDir, 'versions', versionId);
  try {
    if (fs.existsSync(path.join(versionDir, `${rootId}.jar`))) files.push(path.join(versionDir, `${rootId}.jar`));
    if (fs.existsSync(path.join(versionDir, `${versionId}.json`))) files.push(path.join(versionDir, `${versionId}.json`));
  } catch {}
  try {
    const libraries = path.join(gameDir, 'libraries');
    if (fs.existsSync(libraries)) {
      for (const name of fs.readdirSync(libraries)) files.push(path.join(libraries, name));
    }
  } catch {}
  try {
    const assets = path.join(gameDir, 'assets');
    if (fs.existsSync(assets)) {
      for (const name of fs.readdirSync(assets)) files.push(path.join(assets, name));
    }
  } catch {}
  return files;
}
