import fs from 'node:fs';
import path from 'node:path';
import AdmZip from 'adm-zip';
import { getState, dataDir, type Instance } from '../store';
import * as ai from './ai';
import { packIcon } from './bedrockpack';
import * as modrinth from './modrinth';

/**
 * AI Studio projects.
 *
 * The model writes a JSON *spec*, never files: this module turns the spec into a real project on
 * disk. That is what lets the studio produce working datapacks and resource packs (zips Minecraft
 * loads), and compilable mod/plugin sources, instead of handing back a list of links.
 *
 * Without a provider the same generators run from a built-in spec, so the studio still works.
 */

export type ProjectKind = 'datapack' | 'resourcepack' | 'mod' | 'plugin' | 'modpack';

export const PROJECT_KINDS: { id: ProjectKind; label: string; blurb: string; output: string }[] = [
  { id: 'datapack', label: 'Data pack', blurb: 'Real functions, tags and mcmeta', output: 'Installable .zip' },
  { id: 'resourcepack', label: 'Resource pack', blurb: 'Splashes, language strings, icon', output: 'Installable .zip' },
  { id: 'mod', label: 'Fabric mod', blurb: 'Java source, fabric.mod.json, Gradle build', output: 'Project folder' },
  { id: 'plugin', label: 'Paper plugin', blurb: 'Java source, plugin.yml, Maven build', output: 'Project folder' },
  { id: 'modpack', label: 'Modpack', blurb: 'A mod list resolved against Modrinth', output: 'Installs mods' }
];

export const SUPPORTED_VERSIONS = ['1.20.4', '1.21.1', '1.21.4', '1.21.5', '1.21.6'] as const;

function slugify(text: string, fallback = 'infinity-project'): string {
  const slug = String(text || '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40);
  return slug || fallback;
}

const namespaceOf = (text: string) => slugify(text, 'infinity').replace(/-/g, '_').slice(0, 24) || 'infinity';

function packageOf(text: string): string {
  const parts = slugify(text, 'infinity').split('-').filter(Boolean).slice(0, 3);
  return ['com', 'infinity', ...parts].join('.');
}

function classOf(text: string): string {
  const name = String(text || 'Infinity')
    .replace(/[^A-Za-z0-9 ]/g, ' ')
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 4)
    .map((part) => part[0].toUpperCase() + part.slice(1))
    .join('');
  return `${name || 'Infinity'}Mod`.replace(/^[0-9]/, 'M$&');
}

/** `pack_format` values, per Minecraft version. */
const DATAPACK_FORMAT: [RegExp, number][] = [
  [/^1\.21\.(6|7|8|9)/, 80],
  [/^1\.21\.(4|5)/, 71],
  [/^1\.21\.(2|3)/, 57],
  [/^1\.21/, 48],
  [/^1\.20\.(5|6)/, 41],
  [/^1\.20/, 15],
  [/^1\.19/, 12],
  [/^1\.18/, 9],
  [/^1\.17/, 7]
];

const RESOURCEPACK_FORMAT: [RegExp, number][] = [
  [/^1\.21\.(6|7|8|9)/, 63],
  [/^1\.21\.(4|5)/, 55],
  [/^1\.21\.(2|3)/, 46],
  [/^1\.21/, 34],
  [/^1\.20\.(5|6)/, 32],
  [/^1\.20/, 22],
  [/^1\.19/, 15],
  [/^1\.18/, 9],
  [/^1\.17/, 8]
];

export function packFormat(kind: 'datapack' | 'resourcepack', mcVersion: string): number {
  const table = kind === 'datapack' ? DATAPACK_FORMAT : RESOURCEPACK_FORMAT;
  const found = table.find(([pattern]) => pattern.test(String(mcVersion || '')));
  return found ? found[1] : kind === 'datapack' ? 48 : 34;
}

// ------------------------------------------------------------------- specs

interface Spec {
  description: string;
  summary: string;
  datapack?: { namespace: string; description: string; functions: { name: string; commands: string[] }[] };
  resourcepack?: { description: string; splashes: string[]; lang: Record<string, string> };
  mod?: { modName: string; modId: string; description: string; mainClass: string; body: string };
  plugin?: { name: string; description: string; mainClass: string; command: string; body: string };
  modpack?: { description: string; mods: { slug: string; reason: string }[] };
}

function builtinSpec(kind: ProjectKind, brief: string, mcVersion: string): Spec {
  const label = brief.trim().slice(0, 60) || 'Infinity project';
  const ns = namespaceOf(label);
  if (kind === 'resourcepack') {
    return {
      description: label,
      summary: 'Built-in pack: custom splashes and a few renamed items.',
      resourcepack: {
        description: label,
        splashes: ['Made with Infinity AI Studio', 'Custom pack, custom world', `${mcVersion} ready`],
        lang: {
          'item.minecraft.diamond': 'Infinity Gem',
          'item.minecraft.netherite_ingot': 'Infinity Ingot',
          'block.minecraft.beacon': 'Infinity Beacon'
        }
      }
    };
  }
  if (kind === 'mod') {
    return {
      description: label,
      summary: 'Built-in Fabric scaffold: a mod with one command.',
      mod: {
        modName: label,
        modId: ns,
        description: label,
        mainClass: classOf(label).replace(/Mod$/, ''),
        body: `context.getSource().sendFeedback(() -> Text.literal("${ns} is running"), false);`
      }
    };
  }
  if (kind === 'plugin') {
    return {
      description: label,
      summary: 'Built-in Paper scaffold: a plugin with one command.',
      plugin: {
        name: label,
        description: label,
        mainClass: classOf(label).replace(/Mod$/, ''),
        command: ns,
        body: `sender.sendMessage("${ns} says hello");`
      }
    };
  }
  if (kind === 'modpack') {
    return {
      description: label,
      summary: 'Built-in modpack: performance and quality-of-life picks.',
      modpack: {
        description: label,
        mods: [
          { slug: 'sodium', reason: 'Renderer' },
          { slug: 'lithium', reason: 'Server-side logic' },
          { slug: 'iris', reason: 'Shaders' }
        ]
      }
    };
  }
  return {
    description: label,
    summary: 'Built-in data pack: a healing field and a sunrise effect.',
    datapack: {
      namespace: ns,
      description: label,
      functions: [
        {
          name: 'heal',
          commands: [
            'effect give @a[distance=..16] minecraft:regeneration 5 0 true',
            'particle minecraft:heart ~ ~1 ~ 0.4 0.4 0.4 0.05 6',
            'say The Infinity field healed everyone nearby'
          ]
        },
        { name: 'dawn', commands: ['time set day', 'weather clear', 'title @a title {"text":"A new day"}'] }
      ]
    }
  };
}

function promptFor(kind: ProjectKind, brief: string, mcVersion: string): string {
  const common = `Minecraft version: ${mcVersion}. Reply with JSON only.`;
  if (kind === 'resourcepack') {
    return `Design a Minecraft resource pack. ${common}
Shape: {"summary": string, "description": string, "splashes": string[], "lang": {"translation.key": "New text"}}
Rules: 3-8 splashes (short, 60 chars max). lang keys must be real translation keys such as "item.minecraft.diamond"; 2-10 entries.`;
  }
  if (kind === 'mod') {
    return `Design a Fabric mod scaffold for Minecraft ${mcVersion}. JSON only.
Shape: {"summary": string, "description": string, "modName": string, "modId": string, "mainClass": string, "body": string}
Rules: modId is lowercase letters/digits/underscores. mainClass is a class name. "body" is Java statements placed inside a command that runs on the server, where context is a CommandContext<ServerCommandSource>. Keep it under 12 lines.`;
  }
  if (kind === 'plugin') {
    return `Design a Paper plugin scaffold for Minecraft ${mcVersion}. JSON only.
Shape: {"summary": string, "description": string, "name": string, "mainClass": string, "command": string, "body": string}
Rules: command is a lowercase command name, mainClass is a class name, "body" is Java statements inside onCommand where sender is a CommandSender. Keep it under 10 lines.`;
  }
  if (kind === 'modpack') {
    return `Choose mods for a Minecraft ${mcVersion} Fabric modpack. JSON only.
Shape: {"summary": string, "description": string, "mods": [{"slug": string, "reason": string}]}
Rules: 3-12 entries. "slug" must be a real Modrinth project slug (sodium, lithium, iris, jei...).`;
  }
  return `Design a Minecraft data pack. ${common}
Shape: {"summary": string, "description": string, "namespace": string,
"functions": [{"name": string, "commands": string[]}]}
Rules: 1-4 functions. "commands" are real Minecraft commands (no leading slash), one per line, modern 1.20+ syntax and real item/effect names. namespace is lowercase letters, digits, underscores.`;
}

function coerceSpec(kind: ProjectKind, raw: any, brief: string, mcVersion: string): Spec {
  const fallback = builtinSpec(kind, brief, mcVersion);
  if (!raw || typeof raw !== 'object') return fallback;
  const summary = typeof raw.summary === 'string' ? raw.summary.slice(0, 300) : fallback.summary;
  const description = typeof raw.description === 'string' ? raw.description.slice(0, 300) : brief;

  if (kind === 'datapack') {
    const functions = (Array.isArray(raw.functions) ? raw.functions : [])
      .slice(0, 6)
      .map((fn: any) => ({
        name: slugify(String(fn?.name || 'action'), 'action').replace(/-/g, '_'),
        commands: (Array.isArray(fn?.commands) ? fn.commands : [])
          .map((line: unknown) => String(line || '').replace(/^\//, '').trim())
          .filter((line: string) => line.length > 0 && line.length < 200)
          .slice(0, 20)
      }))
      .filter((fn: any) => fn.commands.length > 0);
    if (!functions.length) return fallback;
    return {
      summary,
      description,
      datapack: { namespace: namespaceOf(String(raw.namespace || brief)), description, functions }
    };
  }

  if (kind === 'resourcepack') {
    const splashes = (Array.isArray(raw.splashes) ? raw.splashes : [])
      .map((line: unknown) => String(line || '').slice(0, 70).trim())
      .filter(Boolean)
      .slice(0, 12);
    const lang: Record<string, string> = {};
    if (raw.lang && typeof raw.lang === 'object') {
      for (const [key, value] of Object.entries(raw.lang).slice(0, 24)) {
        if (/^[a-z0-9_.]+\.[a-z0-9_.]+$/i.test(key) && typeof value === 'string') lang[key] = value.slice(0, 80);
      }
    }
    if (!splashes.length && !Object.keys(lang).length) return fallback;
    return {
      summary,
      description,
      resourcepack: {
        description,
        splashes: splashes.length ? splashes : fallback.resourcepack!.splashes,
        lang
      }
    };
  }

  if (kind === 'mod') {
    const modName = String(raw.modName || brief).slice(0, 48) || 'Infinity Mod';
    return {
      summary,
      description,
      mod: {
        modName,
        modId: namespaceOf(String(raw.modId || modName)),
        description,
        mainClass: String(raw.mainClass || classOf(modName)).replace(/[^A-Za-z0-9]/g, '') || 'InfinityMod',
        body: String(raw.body || '').slice(0, 2000)
      }
    };
  }

  if (kind === 'plugin') {
    const name = String(raw.name || brief).slice(0, 48) || 'Infinity Plugin';
    return {
      summary,
      description,
      plugin: {
        name,
        description,
        mainClass: String(raw.mainClass || classOf(name)).replace(/[^A-Za-z0-9]/g, '') || 'InfinityPlugin',
        command: slugify(String(raw.command || name), 'infinity').replace(/-/g, '').slice(0, 20) || 'infinity',
        body: String(raw.body || '').slice(0, 2000)
      }
    };
  }

  let mods: { slug: string; reason: string }[] = [];
  if (Array.isArray(raw.mods)) {
    mods = raw.mods
      .map((entry: any) => ({
        slug: typeof entry === 'string' ? slugify(entry) : slugify(String(entry?.slug || entry?.name || '')),
        reason: String(entry?.reason || entry?.description || '').slice(0, 120)
      }))
      .filter((entry: { slug: string }) => !!entry.slug)
      .slice(0, 20);
  }
  if (!mods.length) return fallback;
  return { summary, description, modpack: { description, mods } };
}

// ----------------------------------------------------------------- writing

interface WrittenFile {
  path: string;
  size: number;
}

export interface ProjectResult {
  dir: string;
  kind: ProjectKind;
  name: string;
  files: WrittenFile[];
  summary: string;
  notes: string[];
  source: 'ai' | 'builtin';
  installable: boolean;
  installHint: string;
}

function writeAll(dir: string, files: [string, Buffer | string][]): WrittenFile[] {
  fs.rmSync(dir, { recursive: true, force: true });
  fs.mkdirSync(dir, { recursive: true });
  const written: WrittenFile[] = [];
  for (const [relative, content] of files) {
    const target = path.resolve(dir, relative);
    if (!target.startsWith(path.resolve(dir) + path.sep)) throw new Error('Refusing to write outside the project folder');
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, content);
    written.push({ path: relative.split(path.sep).join('/'), size: fs.statSync(target).size });
  }
  return written;
}

const indent = (text: string, pad: string) =>
  String(text || '')
    .split(/\r?\n/)
    .map((line) => (line.trim() ? `${pad}${line}` : ''))
    .join('\n');

function javaModFile(javaPackage: string, spec: NonNullable<Spec['mod']>): string {
  const body = spec.body?.trim() ? indent(spec.body, '            ') : '            context.getSource().sendFeedback(() -> Text.literal("hello"), false);';
  return `package ${javaPackage};

import net.fabricmc.api.ModInitializer;
import net.fabricmc.fabric.api.command.v2.CommandRegistrationCallback;
import net.minecraft.server.command.CommandManager;
import net.minecraft.text.Text;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;

public class ${spec.mainClass} implements ModInitializer {
    public static final String MOD_ID = "${spec.modId}";
    public static final Logger LOGGER = LoggerFactory.getLogger(MOD_ID);

    @Override
    public void onInitialize() {
        CommandRegistrationCallback.EVENT.register((dispatcher, registry, environment) ->
            dispatcher.register(CommandManager.literal(MOD_ID).executes(context -> {
${body}
                return 1;
            }))
        );
        LOGGER.info("{} loaded", MOD_ID);
    }
}
`;
}

function javaPluginFile(javaPackage: string, spec: NonNullable<Spec['plugin']>): string {
  const body = spec.body?.trim() ? indent(spec.body, '        ') : '        sender.sendMessage("hello from the plugin");';
  return `package ${javaPackage};

import org.bukkit.command.Command;
import org.bukkit.command.CommandSender;
import org.bukkit.plugin.java.JavaPlugin;

public class ${spec.mainClass} extends JavaPlugin {

    @Override
    public void onEnable() {
        getLogger().info("${spec.name} enabled");
    }

    @Override
    public boolean onCommand(CommandSender sender, Command command, String label, String[] args) {
${body}
        return true;
    }
}
`;
}

function packFolder(format: number): 'function' | 'functions' {
  return format >= 48 ? 'function' : 'functions';
}

function buildFiles(kind: ProjectKind, spec: Spec, projectName: string, mcVersion: string): [string, Buffer | string][] {
  if (kind === 'datapack' && spec.datapack) {
    const ns = spec.datapack.namespace;
    const format = packFormat('datapack', mcVersion);
    const folder = packFolder(format);
    const files: [string, Buffer | string][] = [
      ['pack.mcmeta', `${JSON.stringify({ pack: { pack_format: format, description: spec.datapack.description } }, null, 2)}\n`],
      ['README.md', `# ${projectName}\n\n${spec.summary}\n\nDrop the zip in an instance's \`datapacks\` folder.\n`]
    ];
    for (const fn of spec.datapack.functions) {
      files.push([`data/${ns}/${folder}/${fn.name}.mcfunction`, `${fn.commands.join('\n')}\n`]);
    }
    files.push([
      `data/minecraft/tags/${folder}/load.json`,
      `${JSON.stringify({ values: [`${ns}:${spec.datapack.functions[0].name}`] }, null, 2)}\n`
    ]);
    return files;
  }

  if (kind === 'resourcepack' && spec.resourcepack) {
    const files: [string, Buffer | string][] = [
      [
        'pack.mcmeta',
        `${JSON.stringify(
          { pack: { pack_format: packFormat('resourcepack', mcVersion), description: spec.resourcepack.description } },
          null,
          2
        )}\n`
      ],
      ['pack.png', packIcon(128)],
      ['assets/minecraft/texts/splashes.txt', `${spec.resourcepack.splashes.join('\n')}\n`],
      ['README.md', `# ${projectName}\n\n${spec.summary}\n\nDrop the zip in an instance's \`resourcepacks\` folder.\n`]
    ];
    if (Object.keys(spec.resourcepack.lang).length) {
      files.push(['assets/minecraft/lang/en_us.json', `${JSON.stringify(spec.resourcepack.lang, null, 2)}\n`]);
    }
    return files;
  }

  if (kind === 'mod' && spec.mod) {
    const pkg = packageOf(spec.mod.modName);
    return [
      [
        'fabric.mod.json',
        `${JSON.stringify(
          {
            schemaVersion: 1,
            id: spec.mod.modId,
            version: '1.0.0',
            name: spec.mod.modName,
            description: spec.mod.description,
            entrypoints: { main: [`${pkg}.${spec.mod.mainClass}`] },
            depends: { fabricloader: '>=0.15.0', minecraft: `~${mcVersion}`, java: '>=21' }
          },
          null,
          2
        )}\n`
      ],
      [`src/main/java/${pkg.split('.').join('/')}/${spec.mod.mainClass}.java`, javaModFile(pkg, spec.mod)],
      [
        'build.gradle',
        `plugins { id 'fabric-loom' version '1.7-SNAPSHOT' }\n\nversion = '1.0.0'\ngroup = '${pkg}'\n\nrepositories { mavenCentral() }\n\ndependencies {\n    minecraft "com.mojang:minecraft:${mcVersion}"\n    modImplementation "net.fabricmc:fabric-loader:0.16.0"\n}\n`
      ],
      ['gradle.properties', `org.gradle.jvmargs=-Xmx2G\nminecraft_version=${mcVersion}\n`],
      ['README.md', `# ${spec.mod.modName}\n\n${spec.summary}\n\nBuild with \`gradle build\` (Fabric Loom) and drop the jar in an instance's \`mods\` folder.\n`]
    ];
  }

  if (kind === 'plugin' && spec.plugin) {
    const pkg = packageOf(spec.plugin.name);
    return [
      [
        'plugin.yml',
        `name: ${spec.plugin.name.replace(/[^A-Za-z0-9 _-]/g, '').slice(0, 32) || 'InfinityPlugin'}
main: ${pkg}.${spec.plugin.mainClass}
version: 1.0.0
api-version: '${mcVersion.split('.').slice(0, 2).join('.')}'
description: ${spec.plugin.description.replace(/\n/g, ' ').slice(0, 120)}
commands:
  ${spec.plugin.command}:
    description: ${spec.plugin.description.replace(/\n/g, ' ').slice(0, 80)}
`
      ],
      [`src/main/java/${pkg.split('.').join('/')}/${spec.plugin.mainClass}.java`, javaPluginFile(pkg, spec.plugin)],
      [
        'pom.xml',
        `<?xml version="1.0" encoding="UTF-8"?>
<project xmlns="http://maven.apache.org/POM/4.0.0">
  <modelVersion>4.0.0</modelVersion>
  <groupId>${pkg}</groupId>
  <artifactId>${slugify(spec.plugin.name)}</artifactId>
  <version>1.0.0</version>
  <properties><maven.compiler.release>21</maven.compiler.release></properties>
  <repositories><repository><id>papermc</id><url>https://repo.papermc.io/repository/maven-public/</url></repository></repositories>
  <dependencies>
    <dependency><groupId>io.papermc.paper</groupId><artifactId>paper-api</artifactId><version>${mcVersion}-R0.1-SNAPSHOT</version><scope>provided</scope></dependency>
  </dependencies>
</project>
`
      ],
      ['README.md', `# ${spec.plugin.name}\n\n${spec.summary}\n\nBuild with \`mvn package\` and drop the jar in a server's \`plugins\` folder.\n`]
    ];
  }

  const pack = spec.modpack!;
  const manifest = {
    pack: {
      pack_format: 22,
      description: spec.summary
    },
    header: {
      name: projectName,
      description: spec.summary,
      author: 'Infinity AI Studio',
      version: {
        major: 1,
        minor: 0,
        patch: 0
      }
    },
    modules: [
      {
        type: 'data',
        compression: 'gzip',
        path: 'data',
        modLoaders: [{ id: 'fabric', primary: true }, { id: 'quilt', primary: false }]
      },
      {
        type: 'resources',
        compression: 'gzip',
        path: 'resources',
        environment: 'server'
      }
    ],
    dependency: {
      environment: 'what else to load this modpack needs',
      modules: [{ type: 'data', id: 'fabric-loader', version: `>=0.15.0` }]
    }
  };
  return [
    ['fabric.mod.json', `${JSON.stringify(
      {
        schemaVersion: 1,
        id: 'infinity-modpack',
        version: '1.0.0',
        name: projectName,
        description: spec.summary,
        author: 'Infinity AI Studio',
        contact: 'support@infinity.example',
        environment: 'server',
        entrypoints: { main: ['infinity.modpack.ModpackApp'] },
        depends: { fabricloader: '>=0.15.0', minecraft: `~${mcVersion}` }
      },
      null,
      2
    )}\n`],
    ['config.json', `${JSON.stringify(
      {
        pack_format: 22,
        description: spec.summary,
        modules: [
          { type: 'data', compression: 'gzip', path: 'data' },
          { type: 'resources', compression: 'gzip', path: 'resources' }
        ]
      },
      null,
      2
    )}\n`],
    ['mods.md', pack.mods.map((mod) => `- \`${mod.slug}\` — ${mod.reason}`).join('\n') + '\n'],
    ['mods/', ''],
    ['README.md', `# ${projectName}\n\n${spec.summary}\n\nInstall it from AI Studio into an instance; every project is resolved against Modrinth first.\n`]
  ];
}

/**
 * Generation must never destroy an earlier project: writeAll clears its target folder, so reusing a
 * taken name would silently wipe the previous result. Suffix instead.
 */
function uniqueProjectDir(root: string, base: string): string {
  let dir = path.join(root, base);
  let n = 2;
  while (fs.existsSync(dir)) dir = path.join(root, `${base}-${n++}`);
  return dir;
}

export async function generateProject(input: {
  kind: ProjectKind;
  brief: string;
  mcVersion?: string;
  name?: string;
}): Promise<ProjectResult> {
  const kind = PROJECT_KINDS.some((entry) => entry.id === input.kind) ? (input.kind as ProjectKind) : 'datapack';
  const brief = String(input.brief || '').trim();
  if (!brief) throw new Error('Describe what you want to build');
  const mcVersion = String(input.mcVersion || '1.21.4');
  const status = ai.ready();

  let spec = builtinSpec(kind, brief, mcVersion);
  let source: 'ai' | 'builtin' = 'builtin';
  if (status.ok) {
    try {
      const raw = await ai.chat(
        [
          { role: 'system', content: 'You design Minecraft content. You always answer with a single JSON object and nothing else.' },
          { role: 'user', content: promptFor(kind, brief, mcVersion) }
        ],
        { json: true }
      );
      spec = coerceSpec(kind, ai.extractJson(raw), brief, mcVersion);
      source = 'ai';
    } catch {
      source = 'builtin';
    }
  }

  const projectName = String(input.name || '').trim() || spec.description || brief;
  const dir = uniqueProjectDir(path.join(dataDir(), 'ai-projects'), `${slugify(projectName)}-${kind}`);
  const files = writeAll(dir, buildFiles(kind, spec, projectName, mcVersion));

  const notes: string[] = [];
  if (source === 'builtin') {
    notes.push(
      status.ok
        ? 'The provider could not answer, so a built-in design was used.'
        : 'No AI provider is configured, so a built-in design was used. Add one in Settings → AI for a custom result.'
    );
  }
  if (kind === 'mod' || kind === 'plugin') notes.push('This is source code — build it before it can be installed.');

  return {
    dir,
    kind,
    name: projectName,
    files,
    summary: spec.summary || brief,
    notes,
    source,
    installable: kind !== 'mod' && kind !== 'plugin',
    installHint:
      kind === 'datapack'
        ? 'Installs as a zip into the instance datapacks folder'
        : kind === 'resourcepack'
          ? 'Installs as a zip into the instance resourcepacks folder'
          : kind === 'modpack'
            ? 'Resolves each mod on Modrinth and installs it'
            : 'Build the project, then drop the jar in manually'
  };
}

function instanceById(id: string): Instance {
  const instance = getState().instances.find((entry) => entry.id === id);
  if (!instance) throw new Error('Pick an instance first');
  return instance;
}

/** Zips a generated datapack/resource pack and puts it where the game reads it. */
export async function installProject(projectDir: string, instanceId: string): Promise<{ placed: string; kind: ProjectKind }> {
  const dir = path.resolve(String(projectDir || ''));
  if (!fs.existsSync(dir) || !fs.existsSync(path.join(dir, 'pack.mcmeta'))) {
    throw new Error('That folder is not a generated datapack or resource pack');
  }
  const instance = instanceById(instanceId);
  const kind: ProjectKind = fs.existsSync(path.join(dir, 'data')) ? 'datapack' : 'resourcepack';
  const targetDir = path.join(modrinth.instancePath(instance), kind === 'datapack' ? 'datapacks' : 'resourcepacks');
  fs.mkdirSync(targetDir, { recursive: true });
  const zip = new AdmZip();
  zip.addLocalFolder(dir);
  const placed = path.join(targetDir, `${path.basename(dir)}.zip`);
  zip.writeZip(placed);
  return { placed, kind };
}

/** A modpack project is installed mod by mod through the same resolver the launcher uses. */
export async function installModpack(projectDir: string, instanceId: string): Promise<{ installed: string[]; failed: string[] }> {
  const instance = instanceById(instanceId);
  const dir = path.resolve(String(projectDir || ''));
  if (!fs.existsSync(dir)) throw new Error('That modpack project folder does not exist');
  const file = path.join(dir, 'mods.md');
  const slugs = file && fs.existsSync(file)
    ? [...new Set([...fs.readFileSync(file, 'utf8').matchAll(/`([a-z0-9][a-z0-9-_]{1,60})`/gi)].map((m) => m[1] as string))]
    : [];
  const installed: string[] = [];
  const failed: string[] = [];
  const max = Math.min(slugs.length, 20);
  for (let i = 0; i < max; i++) {
    const slug = slugs[i];
    try {
      const result = await modrinth.installProject(instance, slug, 'mod');
      installed.push(result.title);
    } catch (err) {
      failed.push(`${slug}: ${(err as Error).message}`);
    }
  }
  return { installed, failed };
}

export function listProjects(): { dir: string; name: string; kind: string; at: number; files: number }[] {
  const root = path.join(dataDir(), 'ai-projects');
  if (!fs.existsSync(root)) return [];
  const count = (dir: string): number =>
    fs.readdirSync(dir, { withFileTypes: true }).reduce((sum, item) => {
      const next = path.join(dir, item.name);
      return sum + (item.isDirectory() ? count(next) : 1);
    }, 0);
  return fs
    .readdirSync(root, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => {
      const full = path.join(root, entry.name);
      // A de-duplicated folder ends in -2, -3…; strip it before splitting off the project kind.
      const [name, kind] = entry.name.replace(/-\d+$/, '').split(/-(?=[a-z]+$)/);
      let at = Date.now();
      try {
        at = fs.statSync(full).mtimeMs;
      } catch {
        // The folder was removed between readdir and stat — keep the entry listed by name only.
      }
      return { dir: full, name, kind: kind || 'project', at, files: count(full) };
    })
    .sort((a, b) => b.at - a.at);
}
