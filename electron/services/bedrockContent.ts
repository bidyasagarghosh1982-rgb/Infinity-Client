// Shared Bedrock content model used by Add-ons, Resource Packs, Behavior Packs, Worlds, Backups and Profiles.

import type { InstalledAddOn } from './bedrockAddOns';

export interface PackInfo {
  id: string;
  name: string;
  type: string;
  kind: 'behavior' | 'resource' | 'other';
  uuid: string;
  version: string;
  versionHash: string;
  supportedXVersions: string[];
  author: string;
  teaser: string | null;
  source: string;
  targetPath: string;
  manifestPath: string | null;
  sizeBytes: number;
  modifiedAt: number;
  at: number;
  duplicate: boolean;
  orphan: boolean;
  placedBy: 'system' | 'profile' | 'none';
  sourceArchive: string | null;
  hasModules: boolean;
}

export function packInfoOf(item: InstalledAddOn): PackInfo {
  return {
    id: item.id,
    name: item.name,
    type: item.type,
    kind: item.kind,
    uuid: item.uuid,
    version: item.version,
    versionHash: item.versionHash,
    supportedXVersions: item.supportedXVersions,
    author: item.author,
    teaser: item.teaser,
    source: item.source,
    targetPath: item.targetPath,
    manifestPath: item.manifestPath,
    sizeBytes: item.sizeBytes,
    modifiedAt: item.modifiedAt,
    at: item.at,
    duplicate: item.duplicate,
    orphan: item.orphan,
    placedBy: item.placedBy,
    sourceArchive: null,
    hasModules: false
  };
}
