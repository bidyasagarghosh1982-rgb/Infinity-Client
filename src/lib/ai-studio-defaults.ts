export type ProjectKind = 'datapack' | 'resourcepack' | 'mod' | 'plugin' | 'modpack';

export const PROJECT_KINDS: { id: ProjectKind; label: string; blurb: string; output: string }[] = [
  { id: 'datapack', label: 'Data pack', blurb: 'Real functions, tags and mcmeta', output: 'Installable .zip' },
  { id: 'resourcepack', label: 'Resource pack', blurb: 'Splashes, language strings, icon', output: 'Installable .zip' },
  { id: 'mod', label: 'Fabric mod', blurb: 'Java source, fabric.mod.json, Gradle build', output: 'Project folder' },
  { id: 'plugin', label: 'Paper plugin', blurb: 'Java source, plugin.yml, Maven build', output: 'Project folder' },
  { id: 'modpack', label: 'Modpack', blurb: 'A mod list resolved against Modrinth', output: 'Installs mods' }
];

export interface ProjectResult {
  dir: string;
  kind: ProjectKind;
  name: string;
  files: { path: string; size: number }[];
  summary: string;
  notes: string[];
  source: 'ai' | 'builtin';
  installable: boolean;
  installHint: string;
}

export const SUPPORTED_VERSIONS = ['1.20.4', '1.21.1', '1.21.4', '1.21.5', '1.21.6'] as const;
export type SupportedVersion = (typeof SUPPORTED_VERSIONS)[number];
