import { app } from 'electron';
import fs from 'node:fs';
import path from 'node:path';
import { clampMemory } from './services/system';

export type Loader = 'vanilla' | 'fabric' | 'quilt' | 'forge' | 'neoforge' | 'horizon';
export type InstanceType = 'java' | 'bedrock' | 'horizon';

export interface Instance {
  id: string;
  name: string;
  mcVersion: string;
  loader: Loader;
  loaderVersion?: string;
  memoryMb: number;
  javaPath?: string;
  jvmArgs?: string;
  created: number;
  lastPlayed?: number;
  icon?: string;
  optimized?: boolean;
  versionId?: string;
  /** For 'horizon' loader: which Horizon build tag is installed */
  horizonBuild?: string;
  /** For 'bedrock' instances: launch mode */
  instanceType?: InstanceType;
  /** Content counts (mods, resourcepacks, shaderpacks, worlds) for the browser preview and instance list. */
  content?: Record<string, number>;
  /** Set when this instance is a Mod Sandbox clone of another instance. */
  sandboxOf?: string;
}

export interface Account {
  id: string;
  /** 'infinity' is an Infinity Account: friends and chat, plays like an offline account. */
  type: 'offline' | 'microsoft' | 'infinity';
  name: string;
  uuid: string;
  accessToken?: string;
  refreshToken?: string;
  expiresAt?: number;
  skinUrl?: string;
  capeUrl?: string;
  /** Local (offline) textures: data URLs owned by this launcher. */
  localSkin?: string;
  localCape?: string;
  localSkinModel?: 'classic' | 'slim';
  /** Xbox User ID (XUID) for Microsoft accounts — used for multiplayer session verification. */
  xuid?: string;
}

export interface TextureEntry {
  id: string;
  name: string;
  kind: 'skin' | 'cape' | 'elytra';
  dataUrl: string;
  model?: 'classic' | 'slim';
  author?: string;
  source?: string;
}

export interface DownloadEntry {
  id: string;
  title: string;
  fileName: string;
  /** mod | resourcepack | shader | modpack | perf | import */
  kind: string;
  path: string;
  size?: number;
  at: number;
  instanceId?: string;
  instanceName?: string;
  versionName?: string;
}

/** Record Studio capture preferences. Stored with the rest of the launcher settings. */
export interface RecordingPrefs {
  /** Empty means <Videos>/Infinity Studio. */
  directory: string;
  fps: number;
  quality: 'low' | 'balanced' | 'high';
  resolution: 'source' | '1080p' | '720p' | '480p';
  lowEnd: boolean;
  desktopAudio: boolean;
  mic: boolean;
  micDeviceId: string;
  micVolume: number;
  desktopVolume: number;
  muted: boolean;
}

export interface Settings {
  gameDir: string;
  javaPath: string;
  memoryMb: number;
  curseforgeKey: string;
  msClientId: string;
  closeOnLaunch: boolean;
  jvmArgs: string;
  /** UI accent colour id, see src/lib/theme.ts. */
  accent: string;
  /** Background preset id, see src/lib/theme.ts. */
  background: string;
  /** Launcher UI size in percent (110 = default). Scales text and controls. */
  guiScale: number;
  /** Icon size in percent (100 = default), independent of the UI size. */
  iconScale: number;
  /** Trims blur/animation for low-end GPUs. */
  performanceMode: boolean;
  /** Frosted glass panels: a blur behind translucent surfaces. */
  glass?: boolean;
  /** Slow drift of the background gradient. */
  animatedBackground?: boolean;
  /** Chosen sidebar icon per page id, from src/lib/nav-icons.ts. */
  sidebarIcons?: Record<string, string>;
  /** Loading-screen motion: drive, zoom or still. */
  bootAnimation?: 'drive' | 'zoom' | 'still';
  /** Home screen layout: comfortable, compact or focus. */
  homeLayout?: 'comfortable' | 'compact' | 'focus';
  /** Software compositing + smaller caches; applied at the next launch. */
  lowMemoryMode: boolean;
  fullscreen: boolean;
  gameWidth: number;
  gameHeight: number;
  /** In-game FPS cap written to options.txt (0 = leave the game setting alone). */
  maxFps: number;
  /** AI Studio provider: ollama, gemini, deepseek or openrouter. */
  aiProvider: string;
  aiModel: string;
  ollamaUrl: string;
  geminiKey: string;
  deepseekKey: string;
  openrouterKey: string;
  /** Record Studio capture settings; video files live in their own folder. */
  recording: RecordingPrefs;
    /** Launcher-side cosmetic loadout: ids from src/lib/cosmetics.ts. */
    cosmeticLoadout?: { head: string; shirt: string; pants: string; aura: string; cape: string };
  /** Bedrock offhand swap keybind configured in this launcher. Empty means no binding configured.
   *  This is a launcher-side setting only: the launcher does not inject input into the game or
   *  read the game's inventory, so this binding is stored here for the UI and any future host that
   *  could report a supported action. It is not a hidden swap mechanism. */
  offhandSwapKeybind: string;
  /** Base URL of the Infinity Social backend (https://...). Empty disables Social. */
  socialBackendUrl: string;
  /** Music: show the floating mini-player on every page. Off by default. */
  musicMiniPlayer: boolean;
  /** Music: audio-reactive visualizer style. 'off' keeps the Web Audio graph out of playback. */
  musicVisualizer: 'off' | 'waveform' | 'bars' | 'circle';
  /** Music: animate album artwork while a track plays. */
  musicAnimatedArtwork: boolean;
  /** Music: start the PvP soundtrack when the Music PvP tab opens. */
  musicPvpAuto: boolean;
  /** Music: resume the last played track when the launcher starts. */
  musicStartup: boolean;
  /** Appearance Studio: dark, light, or light between 07:00 and 19:00. */
  themeMode: 'dark' | 'light' | 'auto';
  /** Panel transparency in percent; 0 keeps the surfaces solid. */
  uiTransparency: number;
  /** Panel corner radius in pixels. */
  cornerRadius: number;
  /** Padding scale for pages and panels. */
  uiSpacing: 'compact' | 'normal' | 'relaxed';
  /** Launcher font family preset. */
  fontFamily: 'system' | 'rounded' | 'serif' | 'mono';
  /** Base text scale in percent. */
  fontScale: number;
  /** Button corner style. */
  buttonShape: 'rounded' | 'pill' | 'square';
  /** Motion level: off removes motion, subtle keeps fades only. */
  animationIntensity: 'off' | 'subtle' | 'full';
  /** Launcher cursor style. */
  cursorStyle: 'default' | 'crosshair' | 'dot';
  /** Enable Distant Horizons (far-distance LOD rendering) when launching. */
  distantHorizons: boolean;
  /** Distant Horizons: how far (in chunks) LOD terrain is generated. */
  dhLodDistance: number;
  /** Distant Horizons: quality of LOD meshes. */
  dhQuality: 'low' | 'medium' | 'high' | 'ultra';
  /** Distant Horizons: number of worker threads for LOD generation. */
  dhThreads: number;
  /** Graphics API used by the game renderer. */
  graphicsApi: 'opengl' | 'frozen' | 'vulkan' | 'directx';
  /** Play a soft click for launcher buttons and menu items. */
  uiSounds: boolean;
  /** Tighter pages and panels for small screens. */
  compactMode: boolean;
  /** Toast style. */
  notificationStyle: 'full' | 'compact';
  /** Reopen the last page on the next launch. */
  rememberTab: boolean;
}

export interface ServerEntry {
  id: string;
  name: string;
  mcVersion: string;
  /** Server software: vanilla, paper, purpur, fabric, forge, neoforge or velocity. */
  software?: string;
  port: number;
  memoryMb: number;
  motd: string;
  maxPlayers: number;
  onlineMode: boolean;
  /** World settings written into server.properties. */
  gamemode?: 'survival' | 'creative' | 'adventure' | 'spectator';
  difficulty?: 'peaceful' | 'easy' | 'normal' | 'hard';
  seed?: string;
  whitelist?: boolean;
  created: number;
  lastStarted?: number;
  /** Live values filled in by the server service while the process runs. */
  players?: number;
  tps?: number | null;
  mspt?: number | null;
  /** Bedrock build this server was created for; ignored by Java servers. */
  bedrockVersion?: string;
  /** Whether the server process is currently running. */
  running?: boolean;
  /** Human-readable address shown in the UI. */
  address?: string;
  /** LAN address. */
  lanAddress?: string;
  /** Uptime in milliseconds. */
  uptimeMs?: number;
}

export interface AppState {
  settings: Settings;
  accounts: Account[];
  activeAccountId: string | null;
  selectedInstanceId: string | null;
  instances: Instance[];
  skins: TextureEntry[];
  capes: TextureEntry[];
  /** Custom elytra wing textures (launcher library, applied as a resource pack). */
  elytras: TextureEntry[];
  /** Library id of the elytra design currently installed by the launcher. */
  activeElytraId: string | null;
  servers: ServerEntry[];
  downloads: DownloadEntry[];
  /** The Java instance currently running, or null when nothing is launched. */
  running?: { instanceId: string } | null;
  /** Opaque Infinity Social session token for the active Microsoft account. Never a password. */
  socialSession?: { token: string; uuid: string; accountId: string } | null;
}

const DEFAULT_STATE: AppState = {
  settings: {
    gameDir: '',
    javaPath: 'java',
    memoryMb: 4096,
    curseforgeKey: '',
    msClientId: '',
    closeOnLaunch: false,
    jvmArgs: '-XX:+UseG1GC -XX:+UnlockExperimentalVMOptions -XX:G1NewSizePercent=20 -XX:MaxGCPauseMillis=50',
    accent: 'violet',
    background: 'aurora',
    guiScale: 80,
    iconScale: 100,
    performanceMode: false,
    lowMemoryMode: false,
    fullscreen: false,
    gameWidth: 1280,
    gameHeight: 720,
    maxFps: 260,
    aiProvider: 'ollama',
    aiModel: '',
    ollamaUrl: 'http://127.0.0.1:11434',
    geminiKey: '',
    deepseekKey: '',
    openrouterKey: '',
    cosmeticLoadout: { head: 'head-cap', shirt: '', pants: '', aura: '', cape: '' },
    offhandSwapKeybind: '',
    socialBackendUrl: '',
    musicMiniPlayer: false,
    musicVisualizer: 'off',
    musicAnimatedArtwork: true,
    musicPvpAuto: false,
    musicStartup: false,
    themeMode: 'dark',
    uiTransparency: 0,
    cornerRadius: 12,
    uiSpacing: 'normal',
    fontFamily: 'system',
    fontScale: 100,
    buttonShape: 'rounded',
    animationIntensity: 'full',
    cursorStyle: 'default',
    distantHorizons: false,
    dhLodDistance: 32,
    dhQuality: 'medium',
    dhThreads: 2,
    graphicsApi: 'opengl',
    uiSounds: false,
    compactMode: false,
    notificationStyle: 'full',
    rememberTab: false,
    recording: {
      directory: '',
      fps: 30,
      quality: 'balanced',
      resolution: 'source',
      lowEnd: false,
      desktopAudio: true,
      mic: false,
      micDeviceId: '',
      micVolume: 1,
      desktopVolume: 1,
      muted: false
    }
  },
  accounts: [],
  activeAccountId: null,
  selectedInstanceId: null,
  instances: [],
  skins: [],
  capes: [],
  elytras: [],
  activeElytraId: null,
  servers: [],
  downloads: []
};

let cache: AppState | null = null;

export function dataDir(): string {
  return path.join(app.getPath('userData'), 'infinity');
}

function statePath(): string {
  return path.join(dataDir(), 'state.json');
}

export function getState(): AppState {
  if (cache) return cache;
  const dir = dataDir();
  fs.mkdirSync(dir, { recursive: true });
  fs.mkdirSync(path.join(dir, 'skins'), { recursive: true });
  fs.mkdirSync(path.join(dir, 'elytras'), { recursive: true });
  let loaded: AppState = structuredClone(DEFAULT_STATE);
  let dirty = false;
  try {
    const raw = JSON.parse(fs.readFileSync(statePath(), 'utf8'));
    loaded = {
      ...loaded,
      ...raw,
      settings: { ...loaded.settings, ...(raw.settings || {}) },
      accounts: raw.accounts || [],
      instances: raw.instances || [],
      skins: raw.skins || [],
      capes: raw.capes || [],
      elytras: raw.elytras || [],
      activeElytraId: raw.activeElytraId ?? null,
      servers: raw.servers || [],
      downloads: raw.downloads || []
    };
  } catch {
    /* first run: the defaults are written once below */
    dirty = true;
  }
  if (!loaded.settings.gameDir) {
    loaded.settings.gameDir = path.join(dir, 'minecraft');
    dirty = true;
  }
  // Never keep a heap setting the machine cannot back (e.g. 6 GB on a 4 GB laptop).
  const clampedMemory = clampMemory(loaded.settings.memoryMb, 2048);
  if (clampedMemory !== loaded.settings.memoryMb) {
    loaded.settings.memoryMb = clampedMemory;
    dirty = true;
  }
  loaded.instances = loaded.instances.map((instance) => {
    const memoryMb = clampMemory(instance.memoryMb, clampedMemory);
    if (memoryMb !== instance.memoryMb) dirty = true;
    return { ...instance, memoryMb };
  });
  fs.mkdirSync(loaded.settings.gameDir, { recursive: true });
  cache = loaded;
  // A plain read must not rewrite the whole state file (it holds the skin pictures) on every
  // launch. Only a new or repaired file is saved, so a normal cold start skips the write.
  if (dirty) saveState();
  return loaded;
}

export function saveState(): void {
  if (!cache) return;
  fs.mkdirSync(dataDir(), { recursive: true });
  fs.writeFileSync(statePath(), JSON.stringify(cache, null, 2));
}

export function updateState(patch: Partial<AppState>): AppState {
  const state = getState();
  cache = {
    ...state,
    ...patch,
    settings: patch.settings ? { ...state.settings, ...patch.settings } : state.settings
  };
  saveState();
  return cache;
}

export function instanceDir(instance: Instance): string {
  return path.join(getState().settings.gameDir, 'instances', instance.id);
}
