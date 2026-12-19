import type { Instance, ServerEntry, TextureEntry, Account, DownloadEntry } from '../../electron/store';
import type { ModrinthHit, ProjectType } from '../../electron/services/modrinth';
import type { Loader as LoaderFromStore } from '../../electron/store';

export type {
  Instance, ServerEntry, TextureEntry, Account, DownloadEntry,
  ModrinthHit, ProjectType
};
export type Loader = LoaderFromStore;
export interface LoaderVersion { id: string; stable?: boolean; }

import type { SystemInfo } from '../../electron/services/system';
import type { ContentSort, ContentType } from '../../electron/services/servercontent';
import type { ServerSample } from '../../electron/services/serverhost';
import type { PortStatus } from '../../electron/services/portcheck';
import type { PlanNode, ResolvePlan, InstallOutcome } from '../../electron/services/contentsolver';
import type { UpdateOutcome, UpdateReport, UpdateRow } from '../../electron/services/contentupdates';
import type { SearchPlan } from '../../electron/services/aiassist';
import type { ServerSoftware } from '../../electron/services/servertemplates';
import type {
  HealthIssue,
  HealthReport,
  HealthSeverity,
  InstanceHealth
} from '../../electron/services/health';
import type { ModFile } from '../../electron/services/modkit';
import type { SafeLaunchPlan, SafeLaunchSession } from '../../electron/services/safelaunch';
import type { ModDelta, ModHistory } from '../../electron/services/modhistory';
import type { WorldSummary, WorldStats } from '../../electron/services/worlds';
import type { SeedNote } from '../../electron/services/seeds';
import type { PackReport, PackConflict } from '../../electron/services/packs';
import type { BedrockInspectionResult, BedrockPackReport } from '../../electron/services/bedrockinspect';
import type { ShareManifest, ImportResult } from '../../electron/services/sharecode';

export type {
  SystemInfo, ContentSort, ContentType, ServerSample, PortStatus,
  PlanNode, ResolvePlan, InstallOutcome, UpdateOutcome, UpdateReport, UpdateRow,
  SearchPlan, ServerSoftware,
  HealthIssue, HealthReport, HealthSeverity, InstanceHealth,
  ModFile, SafeLaunchPlan, SafeLaunchSession, ModDelta, ModHistory,
  WorldSummary, WorldStats, SeedNote, PackReport, PackConflict,
  BedrockInspectionResult, BedrockPackReport, ShareManifest, ImportResult
};

export interface ServerSoftwareInfo {
  id: ServerSoftware;
  label: string;
  blurb: string;
  content: string;
  installer?: boolean;
  proxy?: boolean;
}

export interface VersionInfo {
  id: string;
  type: string;
  releaseTime?: string;
}

export interface ServerContentFile {
  name: string;
  size: number;
  modified: number;
}

export interface ServerContentGroup {
  type: ContentType;
  label: string;
  loaders?: string[];
  gameVersion?: string | null;
  files: ServerContentFile[];
}

export type ServerContentType = ContentType;

export interface Progress {
  current: number;
  total: number;
}

export type ToastKind = 'success' | 'error' | 'info' | 'warn';

export interface Toast {
  id: string;
  kind: ToastKind;
  message: string;
}

export interface AppState {
  settings: {
    gameDir: string;
    javaPath: string;
    memoryMb: number;
    curseforgeKey: string;
    msClientId: string;
    closeOnLaunch: boolean;
    jvmArgs: string;
    accent: string;
    background: string;
    /** Launcher UI size in percent (110 = default). Scales text and controls. */
    guiScale: number;
    /** Icon size in percent (100 = default), independent of the UI size. */
    iconScale: number;
    performanceMode: boolean;
    /** Frosted glass panels: a blur behind translucent surfaces. */
    glass?: boolean;
    /** Slow drift of the background gradient. */
    animatedBackground?: boolean;
    /** Chosen sidebar icon per page id. */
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
    maxFps: number;
    aiProvider: string;
    aiModel: string;
    ollamaUrl: string;
    geminiKey?: string;
    deepseekKey?: string;
    openrouterKey?: string;
    /** Launcher-side cosmetic loadout: ids from src/lib/cosmetics.ts. */
    cosmeticLoadout?: { head: string; shirt: string; pants: string; aura: string; cape: string };
    /** Launcher-side Bedrock offhand swap keybind (stored in Settings). Not injected into the game. */
    offhandSwapKeybind?: string;
  socialBackendUrl?: string;
    /** Music: show the floating mini-player on every page. Off by default. */
    musicMiniPlayer?: boolean;
    /** Music: audio-reactive visualizer style. 'off' disables the Web Audio graph. */
    musicVisualizer?: 'off' | 'waveform' | 'bars' | 'circle';
    /** Music: animate album artwork while a track plays. */
    musicAnimatedArtwork?: boolean;
    /** Music: start the PvP soundtrack when the Music PvP tab opens. */
    musicPvpAuto?: boolean;
    /** Music: resume the last played track when the launcher starts. */
    musicStartup?: boolean;
    /** Appearance Studio: dark, light, or light between 07:00 and 19:00. */
    themeMode?: 'dark' | 'light' | 'auto';
    uiTransparency?: number;
    cornerRadius?: number;
    uiSpacing?: 'compact' | 'normal' | 'relaxed';
    fontFamily?: 'system' | 'rounded' | 'serif' | 'mono';
    fontScale?: number;
    buttonShape?: 'rounded' | 'pill' | 'square';
    animationIntensity?: 'off' | 'subtle' | 'full';
    cursorStyle?: 'default' | 'crosshair' | 'dot';
    distantHorizons?: boolean;
    dhLodDistance?: number;
    dhQuality?: 'low' | 'medium' | 'high' | 'ultra';
    dhThreads?: number;
    graphicsApi?: 'opengl' | 'frozen' | 'vulkan' | 'directx';
    uiSounds?: boolean;
    compactMode?: boolean;
    notificationStyle?: 'full' | 'compact';
    rememberTab?: boolean;
  };
  accounts: Account[];
  activeAccountId: string | null;
  instances: Instance[];
  selectedInstanceId: string | null;
  servers: ServerEntry[];
  downloads: DownloadEntry[];
  skins: TextureEntry[];
  capes: TextureEntry[];
  elytras: TextureEntry[];
  activeElytraId: string | null;
  /** The Java instance currently running, or null when nothing is launched. */
  running?: { instanceId: string } | null;
}

export interface RecordedHistory {
  lifetimeSeconds: number;
  lifetimeRecordingSeconds: number;
  sessionCount: number;
  sessions: RecordingSession[];
}

export interface RecordingSession {
  id: string;
  started: number;
  seconds: number;
  recordingSeconds: number;
  events: number;
  label: string;
  journal: string;
  modified: number;
}

export interface InstalledAddOn {
  id: string;
  name: string;
  type: string;
  kind: 'behavior' | 'resource' | 'other';
  uuid: string;
  version: string;
  versionHash: string;
  supportedXVersions: string[];
  source: string;
  placedBy: 'system' | 'profile';
  targetPath: string;
  manifestPath: string | null;
  teaser: string | null;
  author: string;
  sizeBytes: number;
  modifiedAt: number;
  at: number;
  duplicate: boolean;
  orphan?: boolean;
}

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

export interface PlaceResult {
  ok: boolean;
  alreadyExists: boolean;
  copiedTo: string | null;
  error: string | null;
}

export interface BedrockInstallInfo {
  installed: boolean;
  mango: string | null;
  error: string | null;
}

export interface ClassifyResult {
  isBedrock: boolean;
  reason: string;
  kind: 'add-on' | 'resource-pack' | 'unknown' | 'incompatible';
}

export interface Bridge {
  invoke(channel: string, ...args: any[]): Promise<any>;
  on(callback: (event: ServerEvent) => void): () => void;
}

export interface JavaReplayFrame {
  tick: number;
  time: number;
  x: number;
  y: number;
  z: number;
  yaw: number;
  pitch: number;
  sprint: boolean;
  ground: boolean;
  dim: string;
}

export interface JavaReplayMeta {
  id: string;
  path: string;
  started: number;
  durationSeconds: number;
  ticks: number;
  frames: number;
  sizeBytes: number;
  modified: number;
  dim: string;
  error: string | null;
}

export interface LoadedReplay {
  meta: JavaReplayMeta;
  frames: JavaReplayFrame[];
}
export interface ReplaySummary {
  id: string;
  path: string;
  started: number;
  durationSeconds: number;
  ticks: number;
  frames: number;
  sizeBytes: number;
  modified: number;
  dim: string;
  error: string | null;
}

export interface ServerEvent {
  type: string;
  payload: any;
}
