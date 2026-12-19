import fs from 'node:fs';
import path from 'node:path';
import { getState, type Instance, type ServerEntry } from '../store';
import { aiJson, chat, ready, type AiMessage } from './ai';
import { availableContent, listContent, searchContent, type ContentType, type SearchOptions } from './servercontent';
import { filterFor, installResolved, projectMeta, resolveContent, type InstallOutcome, type ResolvePlan } from './contentsolver';
import { missingDependencies } from './contentupdates';
import { listServers, serverDir, serverLogs } from './serverhost';

/** A stored server plus the runtime fields listServers() merges in (running, tps, mspt). */
type LiveServer = ReturnType<typeof listServers>[number];

/**
 * AI actions for the launcher.
 *
 * The model only ever proposes project slugs; every one of them is looked up on Modrinth here, and
 * the install plan is built from Modrinth's own dependency data. A slug the model invented comes
 * back marked "not found" instead of being written to disk, and every action has a deterministic
 * fallback so the page still does something useful with no provider configured.
 */
export type AiGoalKind = 'modpack' | 'plugins' | 'packs' | 'buildplan';

export const GOALS: { id: AiGoalKind; label: string; blurb: string; placeholder: string }[] = [
  {
    id: 'modpack',
    label: 'Modpack',
    blurb: 'A playable mod set for an instance',
    placeholder: 'A light 1.21.4 survival pack with shaders'
  },
  {
    id: 'plugins',
    label: 'Server plugins',
    blurb: 'Plugin set for a Paper or Velocity server',
    placeholder: 'Essentials for a small friends SMP with claims and permissions'
  },
  {
    id: 'packs',
    label: 'Resource packs',
    blurb: 'A look for an instance or a server',
    placeholder: 'Clean 32× vanilla-style textures with fresh animations'
  },
  {
    id: 'buildplan',
    label: 'Build plan',
    blurb: 'A step-by-step setup, checked against Modrinth',
    placeholder: 'A 10-player modded server on a 4 GB laptop'
  }
];

export interface AiTarget {
  kind: 'instance' | 'server';
  id: string;
  name: string;
  mcVersion: string;
  software: string;
  type: ContentType;
  dir: string;
}

function instanceTarget(instance: Instance): AiTarget {
  return {
    kind: 'instance',
    id: instance.id,
    name: instance.name,
    mcVersion: instance.mcVersion,
    software: instance.loader,
    type: 'mods',
    dir: path.join(getState().settings.gameDir, 'instances', instance.id, 'mods')
  };
}

function serverTarget(entry: ServerEntry): AiTarget {
  const types = availableContent(entry);
  const type: ContentType = types.includes('plugins') ? 'plugins' : types.includes('mods') ? 'mods' : 'resourcepacks';
  return {
    kind: 'server',
    id: entry.id,
    name: entry.name,
    mcVersion: entry.mcVersion,
    software: entry.software || 'vanilla',
    type,
    dir: path.join(serverDir(entry.id), type)
  };
}

/** Every place AI output could be installed into: instances and servers on this PC. */
export function targets(): AiTarget[] {
  const state = getState();
  return [
    ...state.instances.map(instanceTarget),
    ...state.servers.map(serverTarget)
  ];
}

function findTarget(id: string | undefined): AiTarget | null {
  if (!id) return null;
  return targets().find((target) => target.id === id) || null;
}

/** The solver only reads software and Minecraft version, so an instance maps onto it directly. */
function entryFor(target: AiTarget): ServerEntry {
  return {
    id: target.id,
    name: target.name,
    mcVersion: target.mcVersion,
    software: target.software,
    port: 0,
    memoryMb: 0,
    motd: '',
    maxPlayers: 0,
    onlineMode: true,
    created: 0
  } as ServerEntry;
}

export interface AiProject {
  projectId: string;
  slug: string;
  title: string;
  reason: string;
  iconUrl: string | null;
  found: boolean;
}

export interface AiStep {
  title: string;
  detail: string;
}

export interface AiProposal {
  kind: AiGoalKind;
  goal: string;
  source: 'ai' | 'curated';
  intro: string;
  notes: string[];
  projects: AiProject[];
  /** Slugs the model named that Modrinth does not have — shown, never installed. */
  notFound: string[];
  steps: AiStep[];
  plan: ResolvePlan | null;
  target: AiTarget | null;
  type: ContentType | null;
  provider: string;
}

const CURATED: Record<AiGoalKind, { intro: string; slugs: string[] }> = {
  modpack: {
    intro:
      'A dependable Fabric survival base: the mods that raise frame rate without changing how the game plays. Everything is resolved against this instance’s loader and Minecraft version.',
    slugs: ['fabric-api', 'sodium', 'lithium', 'ferrite-core', 'modernfix', 'entityculling', 'indium', 'iris']
  },
  plugins: {
    intro:
      'The plugin set almost every survival server ends up with: permissions, commands, world protection and a profiler.',
    slugs: ['luckperms', 'essentialsx', 'vault', 'worldedit', 'worldguard', 'spark', 'chunky', 'viaversion']
  },
  packs: {
    intro: 'A clean, bright vanilla look — higher-resolution textures with the animations kept.',
    slugs: ['faithful-32x', 'fresh-animations', 'stay-true', 'better-leaves']
  },
  buildplan: {
    intro:
      'A staged build: get the instance launching first, then add the mods that carry the frame rate, then tune memory and Java flags.',
    slugs: ['fabric-api', 'sodium', 'lithium', 'ferrite-core', 'modernfix']
  }
};

const THEMES: { match: RegExp; intro: string; slugs: string[] }[] = [
  {
    match: /tech|create|machine|factory|automation/i,
    intro: 'A Create-centred tech pack: engineering blocks, recipe lookup and the quality-of-life mods that make big builds bearable.',
    slugs: ['create', 'jei', 'jade', 'mouse-tweaks', 'architectury', 'createaddition', 'kotlin-for-forge']
  },
  {
    match: /magic|mage|spell|arcane/i,
    intro: 'A magic-forward set: two magic systems that coexist, plus the helpers that keep the recipe book readable.',
    slugs: ['botania', 'ars-nouveau', 'jei', 'curios', 'patchouli']
  },
  {
    match: /rpg|adventure|dungeon|quest/i,
    intro: 'An adventure set aimed at exploring: structures, combat and map quality of life.',
    slugs: ['when-dungeons-arise', 'yungs-better-dungeons', 'simply-swords', 'jei', 'xaeros-minimap']
  },
  {
    match: /shader|pretty|beautiful|graphics|visual/i,
    intro: 'Visual first: shaders with the rendering mods they need, and nothing that fights them.',
    slugs: ['iris', 'sodium', 'indium', 'continuity', 'entity-texture-features']
  },
  {
    match: /performance|fps|lag|optimi[sz]e|light|fast|low.?end/i,
    intro: 'Frame rate over everything: the small set of mods that reliably raise FPS and cut stutter on modest hardware.',
    slugs: ['fabric-api', 'sodium', 'lithium', 'ferrite-core', 'modernfix', 'entityculling', 'immediatelyfast']
  }
];

const PLUGIN_THEMES: { match: RegExp; intro: string; slugs: string[] }[] = [
  {
    match: /land|claim|grief|protect/i,
    intro: 'A survival server with land claims: protection, permissions and a rollback tool for when something goes wrong.',
    slugs: ['griefprevention', 'luckperms', 'coreprotect', 'essentialsx', 'vault']
  },
  {
    match: /economy|shop|money/i,
    intro: 'An economy round: a shop, a balance plugin and the permissions layer under both.',
    slugs: ['essentialsx', 'vault', 'luckperms', 'chestshop', 'placeholderapi']
  },
  {
    match: /proxy|network|velocity|bungee/i,
    intro: 'A proxy setup: the forwarding-safe essentials plus the commands players expect across servers.',
    slugs: ['luckperms', 'essentialsx', 'vault', 'viaversion', 'geyser']
  }
];

/** What the user asked for, when there is no model to ask. */
function curatedFor(kind: AiGoalKind, goal: string): { intro: string; slugs: string[] } {
  const themes = kind === 'plugins' ? PLUGIN_THEMES : kind === 'modpack' || kind === 'buildplan' ? THEMES : [];
  const theme = themes.find((candidate) => candidate.match.test(goal));
  if (theme) return { intro: theme.intro, slugs: theme.slugs };
  const base = CURATED[kind];
  return { intro: base.intro, slugs: base.slugs };
}

const BANNED = /\b(cracked|pirat|keygen|cheat|hack client|xray)\b/i;

function asObject(value: unknown, what: string): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error(`${what} is not an object`);
  return value as Record<string, unknown>;
}

function asString(value: unknown, what: string): string {
  if (typeof value !== 'string' || !value.trim()) throw new Error(`${what} is not text`);
  return value.trim();
}

function asStringList(value: unknown, what: string): string[] {
  if (!Array.isArray(value)) throw new Error(`${what} is not a list`);
  return value.map((item) => asString(item, what)).slice(0, 40);
}

interface RawProposal {
  intro: string;
  projects: { slug: string; reason: string }[];
  steps: AiStep[];
}

function readProposal(value: unknown): RawProposal {
  const object = asObject(value, 'The reply');
  const intro = typeof object.intro === 'string' ? object.intro.trim() : '';
  if (!Array.isArray(object.projects)) throw new Error('The reply has no projects list');
  const projects = object.projects.slice(0, 20).map((entry) => {
    const item = asObject(entry, 'A project');
    return {
      slug: asString(item.slug, 'A project slug').toLowerCase().replace(/[^a-z0-9-]/g, ''),
      reason: typeof item.reason === 'string' ? item.reason.trim() : ''
    };
  });
  const steps = Array.isArray(object.steps)
    ? object.steps.slice(0, 10).map((entry) => {
        const item = asObject(entry, 'A step');
        return { title: asString(item.title, 'A step title'), detail: typeof item.detail === 'string' ? item.detail : '' };
      })
    : [];
  return { intro, projects: projects.filter((project) => project.slug), steps };
}

function promptFor(kind: AiGoalKind, goal: string, target: AiTarget | null): AiMessage[] {
  const destination = target
    ? `Destination: ${target.kind === 'server' ? 'server' : 'instance'} "${target.name}", Minecraft ${target.mcVersion}, ${target.software}, content folder "${target.type}".`
    : 'No destination chosen — propose generally for the newest release.';
  const shape =
    kind === 'buildplan'
      ? '{"intro": string, "projects": [{"slug": string, "reason": string}], "steps": [{"title": string, "detail": string}]}'
      : '{"intro": string, "projects": [{"slug": string, "reason": string}]}';
  return [
    {
      role: 'system',
      content: [
        'You help set up Minecraft mods and server plugins.',
        'Name only real projects that exist on Modrinth, using their Modrinth slug (lowercase, hyphens).',
        'Prefer a small set that works together over a long list. Respect the loader and Minecraft version given.',
        'Never suggest cheats, cracked clients or piracy tools.',
        `Reply with ONLY JSON shaped like ${shape}.`
      ].join(' ')
    },
    { role: 'user', content: `${goal}\n${destination}` }
  ];
}

async function validateSlugs(
  raw: { slug: string; reason: string }[]
): Promise<{ projects: AiProject[]; notFound: string[] }> {
  const projects: AiProject[] = [];
  const notFound: string[] = [];
  const seen = new Set<string>();
  for (const item of raw) {
    if (seen.has(item.slug)) continue;
    seen.add(item.slug);
    const meta = await projectMeta(item.slug);
    if (!meta) {
      notFound.push(item.slug);
      projects.push({
        projectId: '',
        slug: item.slug,
        title: item.slug,
        reason: item.reason,
        iconUrl: null,
        found: false
      });
      continue;
    }
    projects.push({
      projectId: meta.id,
      slug: meta.slug,
      title: meta.title,
      reason: item.reason,
      iconUrl: meta.icon_url,
      found: true
    });
  }
  return { projects, notFound };
}

/**
 * Turns a goal into a verified project list and, when a destination is chosen, an install plan.
 * The model is optional: without a key the curated set for that goal is used.
 */
export async function generate(kind: AiGoalKind, goal: string, targetId?: string): Promise<AiProposal> {
  const trimmed = (goal || '').trim();
  if (!trimmed) throw new Error('Describe what you want first');
  if (BANNED.test(trimmed)) throw new Error('That is not something the launcher installs');
  if (!GOALS.some((entry) => entry.id === kind)) throw new Error('Unknown AI action');

  const target = findTarget(targetId);
  const notes: string[] = [];
  let source: 'ai' | 'curated' = 'curated';
  let provider = ready().label;
  let intro = '';
  let rawProjects: { slug: string; reason: string }[] = [];
  let steps: AiStep[] = [];

  const status = ready();
  if (status.ok) {
    try {
      const proposal = await aiJson(promptFor(kind, trimmed, target), readProposal);
      if (proposal.projects.length === 0) throw new Error('The model proposed nothing');
      source = 'ai';
      intro = proposal.intro;
      rawProjects = proposal.projects;
      steps = proposal.steps;
    } catch (err) {
      notes.push(`AI unavailable (${(err as Error).message}) — using the built-in set instead.`);
      provider = provider || 'No provider';
    }
  } else {
    notes.push(`${status.reason || 'No AI provider configured'} — using the built-in set instead.`);
  }

  if (rawProjects.length === 0) {
    const curated = curatedFor(kind, trimmed);
    intro = curated.intro;
    rawProjects = curated.slugs.map((slug) => ({ slug, reason: '' }));
  }

  if (target?.kind === 'server' && target.software === 'vanilla') {
    notes.push('Vanilla servers load neither mods nor plugins — create a Paper or Fabric server to install these.');
  }

  const { projects, notFound } = await validateSlugs(rawProjects);
  if (notFound.length) {
    notes.push(`${notFound.length} suggested project${notFound.length === 1 ? '' : 's'} could not be found on Modrinth.`);
  }

  let plan: ResolvePlan | null = null;
  const type: ContentType | null = target ? target.type : kind === 'plugins' ? 'plugins' : kind === 'packs' ? 'resourcepacks' : 'mods';
  const found = projects.filter((project) => project.found);
  if (target && found.length && !(target.kind === 'server' && target.software === 'vanilla')) {
    try {
      plan = await resolveContent(entryFor(target), type!, found.map((project) => project.projectId), target.dir);
    } catch (err) {
      notes.push(`Could not resolve installs: ${(err as Error).message}`);
    }
  }

  if (kind === 'buildplan' && steps.length === 0) {
    steps = fallbackSteps(target);
  }

  return {
    kind,
    goal: trimmed,
    source,
    intro,
    notes,
    projects,
    notFound,
    steps,
    plan,
    target,
    type,
    provider
  };
}

function fallbackSteps(target: AiTarget | null): AiStep[] {
  const steps: AiStep[] = [];
  if (target?.kind === 'instance') {
    steps.push({
      title: `Confirm ${target.software} ${target.mcVersion} launches`,
      detail: 'Start the instance once with no extra content. A crash here is a loader or Java problem, not a mod problem.'
    });
    steps.push({
      title: 'Install the loader API first',
      detail: target.software === 'fabric' || target.software === 'quilt'
        ? 'Fabric API is required by nearly every Fabric mod; install it before anything else.'
        : 'Install the loader’s own API/library mods before the content mods.'
    });
    steps.push({
      title: 'Add performance mods, then content',
      detail: 'Install Sodium, Lithium, FerriteCore and ModernFix, launch once, then add gameplay mods in small batches.'
    });
    steps.push({
      title: 'Set memory sensibly',
      detail: '2–4 GB is enough for a light pack; more memory does not raise FPS and makes garbage collection pauses longer.'
    });
  } else if (target?.kind === 'server') {
    steps.push({
      title: `Start ${target.name} once before adding content`,
      detail: 'The first boot writes server.properties, eula.txt and the world folders. Content added first can hide a config error.'
    });
    steps.push({
      title: 'Install permissions and protection before commands',
      detail: 'LuckPerms plus a protection plugin first; op-based permissions are lost the moment someone else joins.'
    });
    steps.push({
      title: 'Restart after installing, then watch the console',
      detail: 'Plugins and mods load only at boot. The console names the first failure, which is the one worth fixing.'
    });
  } else {
    steps.push({ title: 'Pick an instance', detail: 'Choose an instance or server so the plan can be resolved against its loader and version.' });
    steps.push({ title: 'Start with performance mods', detail: 'Sodium, Lithium, FerriteCore and ModernFix are safe on almost any Fabric setup.' });
    steps.push({ title: 'Add content in small batches', detail: 'Launch between batches so a broken mod is easy to identify.' });
  }
  return steps;
}

export interface DoctorIssue {
  severity: 'high' | 'medium' | 'low';
  title: string;
  detail: string;
  fix: string;
}

export interface DoctorReport {
  source: 'ai' | 'rules';
  summary: string;
  issues: DoctorIssue[];
  facts: string[];
  provider: string;
  notes: string[];
}

function readIssues(value: unknown): { summary: string; issues: DoctorIssue[] } {
  const object = asObject(value, 'The reply');
  if (!Array.isArray(object.issues)) throw new Error('The reply has no issues list');
  const issues = object.issues.slice(0, 10).map((entry) => {
    const item = asObject(entry, 'An issue');
    const severity = item.severity === 'high' || item.severity === 'medium' || item.severity === 'low' ? item.severity : 'low';
    return {
      severity: severity as DoctorIssue['severity'],
      title: asString(item.title, 'An issue title'),
      detail: typeof item.detail === 'string' ? item.detail : '',
      fix: typeof item.fix === 'string' ? item.fix : ''
    };
  });
  return { summary: typeof object.summary === 'string' ? object.summary : '', issues };
}

/** Rules that hold regardless of the model: real log lines and real folder contents. */
async function serverFacts(entry: LiveServer): Promise<{ facts: string[]; missing: string[] }> {
  const types = availableContent(entry);
  const facts: string[] = [];
  let missing: string[] = [];
  for (const type of types) {
    const files = listContent(serverDir(entry.id), type);
    if (type === 'resourcepacks') continue;
    facts.push(`${type}: ${files.length} file(s)`);
    if (files.length) {
      try {
        const report = await missingDependencies(entry, type, path.join(serverDir(entry.id), type));
        missing = [...new Set([...missing, ...report.missing])];
        if (report.missing.length) facts.push(`${type} missing dependencies: ${report.missing.length}`);
      } catch {
        // Skip the dependency probe if Modrinth cannot be reached.
      }
    }
  }
  const logs = serverLogs(entry.id) || [];
  const tail = logs.slice(-120);
  const errors = tail.filter((line) => /error|exception|failed/i.test(line)).slice(-5);
  if (errors.length) facts.push(`Recent console errors: ${errors.join(' | ').slice(0, 600)}`);
  return { facts, missing };
}

function ruleIssues(entry: LiveServer, facts: string[], missing: string[]): DoctorIssue[] {
  const issues: DoctorIssue[] = [];
  const logs = (serverLogs(entry.id) || []).join('\n');

  if (/UnsupportedClassVersionError/i.test(logs)) {
    issues.push({
      severity: 'high',
      title: 'The server jar needs a newer Java',
      detail: 'The console reported UnsupportedClassVersionError, which means the java.exe on this PC is older than the server requires.',
      fix: 'Set a newer Java under Settings → Java runtime, then start the server again.'
    });
  }
  if (/Address already in use/i.test(logs)) {
    issues.push({
      severity: 'high',
      title: `Port ${entry.port} is already taken`,
      detail: 'Something else is listening on the server port, so the server cannot bind it.',
      fix: 'Stop the other server or change this one’s port in Server settings.'
    });
  }
  if (missing.length) {
    issues.push({
      severity: 'high',
      title: `${missing.length} required dependenc${missing.length === 1 ? 'y is' : 'ies are'} missing`,
      detail: 'Installed files declare dependencies that are not in the folder. Loaders usually refuse to start in that state.',
      fix: 'Open Content → Reinstall missing dependencies and approve the plan.'
    });
  }
  const info = availableContent(entry);
  if (!info.includes('mods') && !info.includes('plugins') && listContent(serverDir(entry.id), 'resourcepacks').length === 0) {
    issues.push({
      severity: 'low',
      title: 'Vanilla server has no content folders',
      detail: 'Vanilla loads neither plugins nor mods, so content cannot be added to this server as it is.',
      fix: 'Create a Paper server for plugins or a Fabric/Forge server for mods.'
    });
  }
  if (entry.running && entry.tps != null && entry.tps < 18) {
    issues.push({
      severity: 'high',
      title: `TPS is ${entry.tps.toFixed(1)} — the server is behind`,
      detail: 'Below 20 TPS the world runs slower than real time and players see rubber-banding.',
      fix: 'Check spark or the live dashboard for the entity or chunk load causing it, and lower view-distance.'
    });
  } else if (entry.running && entry.mspt != null && entry.mspt > 50) {
    issues.push({
      severity: 'medium',
      title: `Tick time is ${entry.mspt.toFixed(1)} ms`,
      detail: 'Above 50 ms per tick the server cannot keep 20 TPS for long.',
      fix: 'Reduce view-distance and simulation-distance, and check which plugins run on every tick.'
    });
  }
  if (!entry.onlineMode) {
    issues.push({
      severity: 'medium',
      title: 'Online mode is off',
      detail: 'Anyone can join with any username, and Mojang accounts are not verified.',
      fix: 'Turn online mode on unless this server is only for people you trust on the LAN.'
    });
  }
  if (!entry.running && entry.lastStarted && Date.now() - entry.lastStarted > 86_400_000 && !entry.running) {
    issues.push({
      severity: 'low',
      title: 'The server has not run in a while',
      detail: 'Nothing is wrong, but a world backup before the next start costs nothing.',
      fix: 'Copy the world folder somewhere safe before starting it again.'
    });
  }
  if (facts.length === 0) {
    issues.push({
      severity: 'low',
      title: 'Not enough collected data',
      detail: 'Start the server so the console and the live stats have something to report on.',
      fix: 'Start the server and run the doctor again.'
    });
  }
  return issues;
}

/** Server Doctor: reads the console, the folders and the live stats, then explains what is wrong. */
export async function diagnose(serverId: string): Promise<DoctorReport> {
  const entry = listServers().find((server) => server.id === serverId);
  if (!entry) throw new Error('Server not found');
  const { facts, missing } = await serverFacts(entry);
  const extra = [
    `software: ${entry.software || 'vanilla'} ${entry.mcVersion}`,
    `running: ${entry.running ? 'yes' : 'no'}`,
    entry.tps != null ? `tps: ${entry.tps}` : '',
    entry.mspt != null ? `mspt: ${entry.mspt}` : '',
    `online-mode: ${entry.onlineMode ? 'on' : 'off'}`,
    `memory: ${entry.memoryMb} MB`
  ].filter(Boolean);
  const allFacts = [...extra, ...facts];
  const rules = ruleIssues(entry, facts, missing);
  const status = ready();
  const notes: string[] = [];

  if (status.ok) {
    try {
      const result = await aiJson(
        [
          {
            role: 'system',
            content:
              'You diagnose Minecraft servers. Use only the facts given; do not invent errors. Reply with JSON {"summary": string, "issues": [{"severity": "high"|"medium"|"low", "title": string, "detail": string, "fix": string}]}. Fewer, more certain issues are better.'
          },
          {
            role: 'user',
            content: `Server facts:\n${allFacts.join('\n')}\n\nRules already found these issues:\n${rules.map((issue) => issue.title).join('\n') || '(none)'}`
          }
        ],
        readIssues
      );
      return {
        source: 'ai',
        summary: result.summary,
        issues: result.issues.length ? result.issues : rules,
        facts: allFacts,
        provider: status.label,
        notes
      };
    } catch (err) {
      notes.push(`AI unavailable (${(err as Error).message}) — these findings come from local rules.`);
    }
  } else {
    notes.push(`${status.reason || 'No AI provider configured'} — these findings come from local rules.`);
  }

  return {
    source: 'rules',
    summary:
      rules.length === 0
        ? 'No conflicting settings or load errors were found in the collected data.'
        : `${rules.length} finding${rules.length === 1 ? '' : 's'} from the console, the content folders and the live stats.`,
    issues: rules,
    facts: allFacts,
    provider: status.label,
    notes
  };
}

/** Performance Advisor for an instance: memory, loader and installed optimisation. */
export async function advise(instanceId: string): Promise<DoctorReport> {
  const state = getState();
  const instance = state.instances.find((entry) => entry.id === instanceId);
  if (!instance) throw new Error('Instance not found');
  const dir = path.join(state.settings.gameDir, 'instances', instance.id, 'mods');
  const mods = listContent(path.dirname(dir), 'mods');
  const names = mods.map((file) => file.name.toLowerCase());
  const has = (slug: string) => names.some((name) => name.includes(slug));
  const facts = [
    `loader: ${instance.loader}${instance.loaderVersion ? ` ${instance.loaderVersion}` : ''}`,
    `minecraft: ${instance.mcVersion}`,
    `mods installed: ${mods.length}`,
    `memory: ${instance.memoryMb} MB`,
    `jvm args: ${instance.jvmArgs || '(defaults)'}`,
    `max fps: ${state.settings.maxFps || 'unlimited'}`,
    `installed optimisation mods: ${['sodium', 'lithium', 'ferrite', 'modernfix'].filter(has).join(', ') || 'none detected'}`
  ];
  const issues: DoctorIssue[] = [];

  if (instance.loader === 'fabric' || instance.loader === 'quilt') {
    if (!has('sodium')) {
      issues.push({
        severity: 'high',
        title: 'Sodium is not installed',
        detail: 'Sodium replaces the renderer and is the single largest frame-rate gain available on Fabric.',
        fix: 'Install Sodium from the browser or run the Optimizer for this instance.'
      });
    }
    if (!has('lithium') && !has('modernfix')) {
      issues.push({
        severity: 'medium',
        title: 'No server-tick optimisation',
        detail: 'Lithium and ModernFix cut the cost of entities, block updates and chunk loading in single-player worlds.',
        fix: 'Install Lithium and ModernFix.'
      });
    }
  }
  if (instance.memoryMb < 2048 && mods.length > 5) {
    issues.push({
      severity: 'high',
      title: 'Memory is too low for this many mods',
      detail: `${mods.length} mods with ${instance.memoryMb} MB will run out of heap during world load.`,
      fix: 'Raise memory to at least 4096 MB in the instance settings.'
    });
  }
  if (instance.memoryMb > 12288) {
    issues.push({
      severity: 'low',
      title: 'Very large heap',
      detail: 'Heaps above 12 GB make garbage collection pauses longer without raising frame rate.',
      fix: 'Drop to 6–8 GB unless a specific modpack asks for more.'
    });
  }
  if (!/-XX:\+UseG1GC/.test(instance.jvmArgs || '')) {
    issues.push({
      severity: 'low',
      title: 'No G1 garbage collector flags',
      detail: 'The JVM default collector is not tuned for the allocation pattern of a modded client.',
      fix: 'Add -XX:+UseG1GC -XX:+ParallelRefProcEnabled -XX:MaxGCPauseMillis=200 to the instance JVM arguments.'
    });
  }
  if (issues.length === 0) {
    issues.push({
      severity: 'low',
      title: 'Nothing obviously wrong',
      detail: 'The usual optimisation mods are present and memory looks reasonable.',
      fix: 'If it still stutters, check the in-game debug screen (F3) for which part of the frame is slow.'
    });
  }

  const status = ready();
  const notes: string[] = [];
  if (status.ok) {
    try {
      const result = await aiJson(
        [
          {
            role: 'system',
            content:
              'You are a Minecraft performance advisor. Use only the facts given. Reply with JSON {"summary": string, "issues": [{"severity": "high"|"medium"|"low", "title": string, "detail": string, "fix": string}]}. Never promise a specific FPS number.'
          },
          { role: 'user', content: `Instance facts:\n${facts.join('\n')}` }
        ],
        readIssues
      );
      if (result.issues.length) {
        return { source: 'ai', summary: result.summary, issues: result.issues, facts, provider: status.label, notes };
      }
    } catch (err) {
      notes.push(`AI unavailable (${(err as Error).message}) — these findings come from local rules.`);
    }
  } else {
    notes.push(`${status.reason || 'No AI provider configured'} — these findings come from local rules.`);
  }

  return {
    source: 'rules',
    summary: 'Findings from the instance settings and the mods folder on this PC.',
    issues,
    facts,
    provider: status.label,
    notes
  };
}

const SEARCH_WORDS: { match: RegExp; terms: string; categories: string[] }[] = [
  { match: /optimi[sz]|fps|lag|perform/i, terms: 'performance', categories: ['optimization'] },
  { match: /essential|smp|friends|small server/i, terms: '', categories: ['management', 'utility'] },
  { match: /land|claim|grief|protect/i, terms: 'protection', categories: ['management'] },
  { match: /economy|shop|money/i, terms: 'economy', categories: ['economy'] },
  { match: /permission|rank|group/i, terms: 'permissions', categories: ['management'] },
  { match: /map|minimap/i, terms: 'map', categories: ['utility'] },
  { match: /shader|graphic|visual|pretty/i, terms: 'shader', categories: [] },
  { match: /quest|adventure|dungeon/i, terms: 'adventure', categories: ['adventure'] },
  { match: /tech|machine|factory/i, terms: 'technology', categories: ['technology'] },
  { match: /magic|spell/i, terms: 'magic', categories: ['magic'] },
  { match: /storage|backpack|inventory/i, terms: 'storage', categories: ['storage'] },
  { match: /chat|discord/i, terms: 'chat', categories: ['social'] }
];

export interface SearchPlan {
  query: string;
  categories: string[];
  source: 'ai' | 'dictionary';
  explanation: string;
}

function readSearchPlan(value: unknown): SearchPlan {
  const object = asObject(value, 'The reply');
  const categories = Array.isArray(object.categories)
    ? object.categories.map((item) => asString(item, 'A category').toLowerCase().replace(/[^a-z0-9-]/g, '')).filter(Boolean).slice(0, 4)
    : [];
  return {
    query: typeof object.query === 'string' ? object.query.trim().slice(0, 80) : '',
    categories,
    source: 'ai',
    explanation: typeof object.explanation === 'string' ? object.explanation : ''
  };
}

/** Reads a sentence into Modrinth search terms; results themselves always come from the real API. */
export async function interpret(phrase: string): Promise<SearchPlan> {
  const text = (phrase || '').trim();
  if (!text) throw new Error('Type what you are looking for');
  const status = ready();
  if (status.ok) {
    try {
      return await aiJson(
        [
          {
            role: 'system',
            content:
              'Turn a request for Minecraft mods or plugins into a Modrinth search. Reply with JSON {"query": string, "categories": string[], "explanation": string}. Keep query to 1-3 words. Categories are Modrinth categories such as optimization, management, adventure, technology, magic, storage, utility, economy.'
          },
          { role: 'user', content: text }
        ],
        readSearchPlan
      );
    } catch {
      // Fall through to the dictionary.
    }
  }
  const hits = SEARCH_WORDS.filter((word) => word.match.test(text));
  const terms = hits.map((hit) => hit.terms).filter(Boolean).join(' ');
  return {
    query: terms || text,
    categories: [...new Set(hits.flatMap((hit) => hit.categories))].slice(0, 3),
    source: 'dictionary',
    explanation: hits.length
      ? 'Matched against the built-in phrases for common server and mod requests.'
      : 'Searched Modrinth with your words as typed.'
  };
}

/** One search for the AI-assisted box: interpret the sentence, then query the real API. */
export async function aiSearch(entry: ServerEntry, type: ContentType, phrase: string) {
  const plan = await interpret(phrase);
  const options: SearchOptions = { categories: plan.categories, limit: 10 };
  let hits = await searchContent(entry, type, plan.query, options);
  let relaxed = false;
  if (hits.length === 0 && plan.categories.length) {
    // A category the loader does not use should narrow nothing rather than hide everything.
    hits = await searchContent(entry, type, plan.query, { limit: 10 });
    relaxed = true;
  }
  return { ...plan, hits, relaxed };
}

/**
 * Free-text chat for the AI Studio composer. Sends the whole conversation to the configured
 * provider through the same chat() every AI feature uses. With no provider configured this
 * throws the provider's own message, so the composer shows the real reason instead of a
 * fake reply.
 */
export async function ask(
  history: { role: string; content: string }[],
  mode: string = 'normal'
): Promise<{ text: string; provider: string }> {
  const messages: AiMessage[] = [
    {
      role: 'system',
      content:
        'You are Infinity AI, the assistant inside the INFINITY CLIENT launcher. Help with Minecraft setup, mods, plugins, servers and performance. Be direct and specific. Say the real limits you know. Never promise a frame-rate number.' +
        (mode === 'detailed' ? ' Give a longer answer: steps, examples and the reason for each step.' : '')
    },
    ...history
      .filter((entry) => entry && typeof entry.content === 'string' && entry.content.trim())
      .slice(-20)
      .map((entry) => ({ role: entry.role === 'assistant' ? 'assistant' as const : 'user' as const, content: entry.content.trim().slice(0, 4000) }))
  ];
  if (messages.length < 2) throw new Error('Type a message first');
  const status = ready();
  const text = await chat(messages);
  return { text, provider: status.label };
}

/** Exposed for the UI so it can explain which loader facet a search will use. */
export function facetsFor(software: string, type: ContentType, mcVersion: string) {
  return filterFor(software, type, mcVersion);
}

/**
 * Installs the projects the user approved, given by id.
 *
 * The approved page sends ids rather than the plan it displayed: the main process resolves them
 * against Modrinth again, so the model's output and the renderer's copy are both advisory. A
 * project that no longer has a compatible build simply resolves to nothing.
 */
export async function install(targetId: string, type: ContentType, projectIds: string[]): Promise<InstallOutcome> {
  const target = findTarget(targetId);
  if (!target) throw new Error('Destination not found');
  fs.mkdirSync(target.dir, { recursive: true });
  return installResolved(entryFor(target), type, projectIds, target.dir);
}
