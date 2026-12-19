import type { AppState, Instance, ModrinthHit, TextureEntry, VersionInfo } from './types';
import mockSkinSample from '../assets/bedrock_skin.png';

/**
 * Browser fallback so the UI can be previewed outside Electron (vite dev server).
 * The desktop app talks to the real main-process backend instead.
 */

const now = Date.now();

const mockOverlay = {
  open: false,
  edition: 'Bedrock',
  instanceName: '',
  sessionStarted: null as number | null,
  recording: false,
  recordingStarted: null as number | null,
  hotkey: 'Alt+Shift'
};

const mockOffhand = {
  running: false
};

function configuredKeybind(): string {
  return (state.settings.offhandSwapKeybind || '').trim();
}

function mockOffhandStatus() {
  const trimmed = configuredKeybind();
  const hasConfiguredBinding = trimmed.length > 0;
  if (!mockOffhand.running) {
    return {
      running: false,
      supported: false,
      slotSupported: true,
      keybind: null,
      reason: 'Bedrock is not running',
      detail: 'Bedrock is not running, so there is no hand to switch. Launch Bedrock to check what that build supports.'
    };
  }
  return {
    running: true,
    supported: true,
    slotSupported: true,
    keybind: hasConfiguredBinding ? trimmed : null,
    reason: hasConfiguredBinding
      ? 'Offhand slot is available; a launcher-side swap keybind is configured (shown here, but not injected into the game)'
      : 'Offhand slot is available; no swap keybind is configured',
    detail: hasConfiguredBinding
      ? `The offhand slot works in Bedrock — items placed there are retained and usable in-game, the same as vanilla Bedrock. A swap keybind is configured in this launcher ("${trimmed}"); it is shown here but is not injected into the game. Bedrock has no in-game swap action of its own.`
      : `The offhand slot works in Bedrock — items placed there are retained and usable in-game, the same as vanilla Bedrock. Bedrock has no in-game key to swap hands, and this launcher does not inject input into the game or read its inventory. Set a key in Settings to have it shown on this card.`
  };
}

function mockOverlaySnapshot() {
  const at = Date.now();
  return {
    ...mockOverlay,
    playtimeMs: mockOverlay.sessionStarted ? at - mockOverlay.sessionStarted : 0,
    recordingMs: mockOverlay.recording && mockOverlay.recordingStarted ? at - mockOverlay.recordingStarted : 0
  };
}

const instances: Instance[] = [
  {
    id: 'demo-fabric',
    name: 'Survival Optimized',
    mcVersion: '1.21.4',
    loader: 'fabric',
    loaderVersion: '0.16.10',
    memoryMb: 6144,
    created: now - 86400000 * 3,
    lastPlayed: now - 3600_000 * 5,
    optimized: true,
    content: { mods: 18, resourcepacks: 4, shaderpacks: 2, worlds: 3 }
  },
  {
    id: 'demo-neoforge',
    name: 'Tech & Magic',
    mcVersion: '1.20.1',
    loader: 'neoforge',
    loaderVersion: '47.2.0',
    memoryMb: 8192,
    created: now - 86400000 * 12,
    lastPlayed: now - 86400000 * 2,
    content: { mods: 64, resourcepacks: 2, shaderpacks: 0, worlds: 1 }
  },
  {
    id: 'demo-vanilla',
    name: 'Vanilla Snapshot',
    mcVersion: '1.21.5',
    loader: 'vanilla',
    memoryMb: 4096,
    created: now - 86400000 * 1,
    content: { mods: 0, resourcepacks: 0, shaderpacks: 0, worlds: 0 }
  }
];

const skins: TextureEntry[] = [
  { id: 's1', name: 'Void Walker', kind: 'skin', dataUrl: '', author: 'Infinity', model: 'classic', source: 'Featured' },
  { id: 's2', name: 'Neon Knight', kind: 'skin', dataUrl: '', author: 'Infinity', model: 'slim', source: 'Featured' },
  { id: 's3', name: 'Crimson Monk', kind: 'skin', dataUrl: '', author: 'Infinity', model: 'classic', source: 'Featured' }
];

const capes: TextureEntry[] = [
  { id: 'c1', name: 'Migrator', kind: 'cape', dataUrl: '', source: 'Mojang' },
  { id: 'c2', name: 'Infinity Prime', kind: 'cape', dataUrl: '', source: 'Infinity' }
];

const elytras: TextureEntry[] = [];

/** Animation Engine mock: the browser preview has no data folder, so the draft stays in memory. */
let mockAnimation: Record<string, unknown> | null = null;

/** Browser preview only: a crosshair store so the Crosshair page loads without the desktop app. */
let mockCrosshair: Record<string, unknown> | null = null;

function mockCrosshairStore() {
  const current = mockCrosshair || {
    enabled: true,
    shape: 'cross',
    size: 8,
    thickness: 2,
    gap: 4,
    opacity: 100,
    color: '#ffffff',
    color2: '#8b5cf6',
    gradient: false,
    outline: true,
    outlineColor: '#000000',
    dot: false,
    dynamic: false,
    pulse: false
  };
  return { current, presets: [] };
}
const MOCK_ANIMATION_PRESETS = [
  {
    id: 'smooth',
    name: 'Smooth',
    note: 'Blended limbs and soft transitions. The everyday choice.',
    settings: { speed: 110, blending: 60, interpolation: true, firstPersonHands: true, thirdPersonBody: true, capeMotion: true, perEquipment: true, lowEnd: false, distance: 48 }
  },
  {
    id: 'classic',
    name: 'Classic',
    note: 'Vanilla timing with a little smoothing.',
    settings: { speed: 100, blending: 20, interpolation: true, firstPersonHands: true, thirdPersonBody: true, capeMotion: false, perEquipment: false, lowEnd: false, distance: 32 }
  },
  {
    id: 'cinematic',
    name: 'Cinematic',
    note: 'Slow, wide transitions for filming and screenshots.',
    settings: { speed: 85, blending: 90, interpolation: true, firstPersonHands: true, thirdPersonBody: true, capeMotion: true, perEquipment: true, lowEnd: false, distance: 64 }
  },
  {
    id: 'pvp',
    name: 'PvP',
    note: 'Short, sharp transitions. Nothing that changes reach or aim.',
    settings: { speed: 125, blending: 25, interpolation: true, firstPersonHands: true, thirdPersonBody: true, capeMotion: false, perEquipment: true, lowEnd: false, distance: 24 }
  },
  {
    id: 'lowend',
    name: 'Low-End',
    note: 'No blending, close distance, smallest work per frame.',
    settings: { speed: 100, blending: 0, interpolation: false, firstPersonHands: false, thirdPersonBody: false, capeMotion: false, perEquipment: false, lowEnd: true, distance: 16 }
  }
];

function mockAnimationStore() {
  const current = (mockAnimation || {
    enabled: true,
    preset: 'smooth',
    ...MOCK_ANIMATION_PRESETS[0].settings,
    profiles: {}
  }) as Record<string, any>;
  mockAnimation = current;
  return {
    current,
    presets: MOCK_ANIMATION_PRESETS,
    instances: ((state.instances || []) as any[]).slice(0, 8).map((entry) => ({
      id: entry.id,
      name: entry.name,
      modInstalled: false,
      jar: null,
      preset: (current.profiles && current.profiles[entry.id]) || ''
    })),
    modBuilt: false
  };
}

/** Visual Preset mock: the browser preview has no game folders, so each demo instance gets a fixed pack list. */
let mockVisual: { profiles: Record<string, string>; custom: any[] } = { profiles: {}, custom: [] };
const MOCK_VISUAL_PRESETS: any[] = [
  { id: 'vanilla', name: 'Vanilla', note: 'No shader and no resource pack.', shader: false, needs: [] },
  { id: 'vanilla-plus', name: 'Vanilla+', note: 'Sharper textures with the default sky.', shader: false, needs: [{ kind: 'resource', label: 'Faithful or Modernity', variants: [['faithful'], ['modernity']] }] },
  { id: 'crisp-64', name: 'Crisp 64×', note: 'Higher resolution textures.', shader: false, needs: [{ kind: 'resource', label: 'Patrix or Stratum', variants: [['patrix'], ['stratum']] }] },
  { id: 'realistic', name: 'Realistic', note: 'Natural colour and soft shadows.', shader: true, needs: [{ kind: 'shader', label: 'BSL or SEUS', variants: [['bsl'], ['seus']] }] },
  { id: 'cinematic', name: 'Cinematic', note: 'Warm light, made for filming.', shader: true, needs: [{ kind: 'shader', label: 'Complementary', variants: [['complementary']] }] },
  { id: 'fantasy', name: 'Fantasy', note: 'Bright colours and heavy foliage.', shader: true, needs: [{ kind: 'shader', label: 'Rethinking Voxels or Bliss', variants: [['rethinking', 'voxels'], ['bliss']] }, { kind: 'resource', label: 'Jicklus', variants: [['jicklus']] }] },
  { id: 'cel', name: 'Cel-Shaded', note: 'Flat shading with dark edges.', shader: true, needs: [{ kind: 'shader', label: 'Toon or cel shader', variants: [['toon'], ['cel']] }] },
  { id: 'retro', name: 'Retro Pixel', note: 'Small textures and a plain sky.', shader: false, needs: [{ kind: 'resource', label: 'Bare Bones or Programmer Art', variants: [['bare', 'bones'], ['programmer', 'art']] }] },
  { id: 'noir', name: 'Noir', note: 'Low saturation and strong contrast.', shader: true, needs: [{ kind: 'shader', label: 'KUDA or Solas', variants: [['kuda'], ['solas']] }] },
  { id: 'pastel', name: 'Pastel', note: 'Soft colours with low contrast.', shader: false, needs: [{ kind: 'resource', label: 'Mizuno or Pastel', variants: [['mizuno'], ['pastel']] }] },
  { id: 'water', name: 'Water Focus', note: 'Clear water, waves and reflections.', shader: true, needs: [{ kind: 'shader', label: "Sildur's Vibrant or BSL", variants: [['sildur', 'vibrant'], ['bsl']] }] },
  { id: 'night', name: 'Night Sky', note: 'Stars, aurora and a dark sky.', shader: true, needs: [{ kind: 'resource', label: 'Better Sky or Astral', variants: [['better', 'sky'], ['astral']] }] },
  { id: 'photoreal', name: 'Photoreal', note: 'Path-traced light and high resolution textures.', shader: true, needs: [{ kind: 'shader', label: 'SEUS PTGI or Iteration', variants: [['seus', 'ptgi'], ['iteration']] }, { kind: 'resource', label: 'Patrix or Stratum', variants: [['patrix'], ['stratum']] }] },
  { id: 'performance', name: 'Performance Lite', note: 'A very light shader.', shader: true, needs: [{ kind: 'shader', label: "MakeUp Ultra Fast or Sildur's Fast", variants: [['makeup', 'ultra', 'fast'], ['sildur', 'fast']] }] },
  { id: 'lowend', name: 'Low-End', note: 'No shader and no pack.', shader: false, needs: [] }
];
const MOCK_VISUAL_PACKS: Record<string, { renderer: string; shaderSupport: boolean; resourcePacks: string[]; shaderPacks: string[] }> = {
  'demo-fabric': { renderer: 'Iris', shaderSupport: true, resourcePacks: ['Faithful 32x'], shaderPacks: ['Complementary Reimagined r5.5'] },
  'demo-neoforge': { renderer: 'Oculus', shaderSupport: true, resourcePacks: [], shaderPacks: ['BSL v8.2'] },
  'demo-vanilla': { renderer: 'Vanilla', shaderSupport: false, resourcePacks: [], shaderPacks: [] }
};

function mockVisualStore() {
  const presets = [...MOCK_VISUAL_PRESETS, ...mockVisual.custom].map((preset) => ({ custom: false, ...preset }));
  return {
    presets,
    instances: (state.instances || []).map((entry) => {
      const packs = MOCK_VISUAL_PACKS[entry.id] || { renderer: 'Vanilla', shaderSupport: false, resourcePacks: [], shaderPacks: [] };
      return {
        id: entry.id,
        name: entry.name,
        ...packs,
        profile: mockVisual.profiles[entry.id] || ''
      };
    }),
    customCount: mockVisual.custom.length
  };
}

/** FSR mock: the browser preview has no game folder and no GPU read, so those checks say so. */
let mockFsr: Record<string, any> = {};
const MOCK_FSR_MODES = [
  { id: 'quality', name: 'Quality', scale: 2 / 3, factor: 1.5, note: 'Each side renders at 67%. The sharpest of the four modes.' },
  { id: 'balanced', name: 'Balanced', scale: 1 / 1.7, factor: 1.7, note: 'Each side renders at 59%. A middle choice.' },
  { id: 'performance', name: 'Performance', scale: 0.5, factor: 2, note: 'Each side renders at 50%. The largest saving of the classic modes.' },
  { id: 'ultra', name: 'Ultra Performance', scale: 1 / 3, factor: 3, note: 'Each side renders at 33%. FSR 2 and newer only; the image is much softer.' }
];

function mockFsrStore() {
  return {
    available: false,
    reason: 'This build has no upscale stage. The settings below are saved for a future renderer integration and do not change the game now.',
    modes: MOCK_FSR_MODES,
    machine: {
      platform: 'Windows',
      gpu: 'Unknown GPU (browser preview)',
      accelerated: true,
      weak: false,
      note: 'The browser preview cannot read your graphics card. The desktop app reads it.'
    },
    instances: ((state.instances || []) as any[]).map((entry) => {
      const packs = MOCK_VISUAL_PACKS[entry.id] || { renderer: 'Vanilla', shaderSupport: false, resourcePacks: [], shaderPacks: [] };
      const mods = packs.renderer === 'Vanilla' ? 0 : 42;
      return {
        id: entry.id,
        name: entry.name,
        mcVersion: entry.mcVersion,
        loader: String(entry.loader || 'vanilla'),
        renderer: packs.renderer,
        shaderSupport: packs.shaderSupport,
        shaderPacks: packs.shaderPacks,
        modCount: mods,
        settings: mockFsr[entry.id] || { enabled: false, mode: 'quality', sharpness: 0.2 },
        checks: [
          {
            id: 'frame-access',
            label: 'Game frame access',
            state: 'fail',
            detail: 'The launcher never sees the game frame. An upscaler needs that frame, so this is the missing part.'
          },
          {
            id: 'renderer',
            label: 'Renderer mod',
            state: mods === 0 ? 'fail' : packs.shaderSupport ? 'ok' : 'warn',
            detail:
              mods === 0
                ? 'No mods found in this instance. A upscale pass would sit inside a renderer such as Sodium or Iris.'
                : `${packs.renderer} found. A pass inside this renderer is the usual route on Java.`
          },
          {
            id: 'version',
            label: 'Game version',
            state: 'ok',
            detail: `${entry.mcVersion} is 1.20 or newer, so it sits in the range the planned pass would target.`
          },
          {
            id: 'shader-packs',
            label: 'Shader packs',
            state: packs.shaderPacks.length ? 'warn' : 'ok',
            detail: packs.shaderPacks.length
              ? `${packs.shaderPacks.length} shader pack(s) installed. A pack draws the scene first, so the pass would upscale the pack output, not its inner buffers.`
              : 'No shader pack installed. Nothing else would run before the upscale stage.'
          },
          {
            id: 'gpu',
            label: 'Graphics card',
            state: 'warn',
            detail: 'The browser preview cannot read your graphics card. The planned pass needs OpenGL 2.1 or newer.'
          }
        ]
      };
    })
  };
}

function defaultState(): AppState {
  return {
    settings: {
      gameDir: 'C:\\Users\\You\\AppData\\Roaming\\infinity\\minecraft',
      javaPath: 'java',
      memoryMb: 6144,
      curseforgeKey: '',
      msClientId: '',
      closeOnLaunch: false,
      jvmArgs: '-XX:+UseG1GC -XX:+UnlockExperimentalVMOptions -XX:G1NewSizePercent=20',
      accent: 'violet',
      background: 'aurora',
      guiScale: 80,
      iconScale: 100,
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
      dhLodDistance: 256,
      dhQuality: 'medium',
      dhThreads: 2,
      graphicsApi: 'opengl',
      uiSounds: false,
      compactMode: false,
      notificationStyle: 'full',
      rememberTab: false,
      performanceMode: false,
      lowMemoryMode: false,
      cosmeticLoadout: { head: 'head-cap', shirt: '', pants: '', aura: '', cape: '' },
      fullscreen: false,
      gameWidth: 1280,
      gameHeight: 720,
      maxFps: 260,
      aiProvider: 'ollama',
      aiModel: 'llama3.1',
      ollamaUrl: 'http://127.0.0.1:11434',
      geminiKey: '',
      deepseekKey: '',
      openrouterKey: '',
      offhandSwapKeybind: '',
      socialBackendUrl: ''
    },
    accounts: [
      { id: 'acc-offline', type: 'offline', name: 'InfinityPlayer', uuid: '8667ba71-b85a-4004-af54-457a9734eed7' }
    ],
    activeAccountId: 'acc-offline',
    selectedInstanceId: 'demo-fabric',
    instances,
    skins,
    capes,
    elytras,
    activeElytraId: null,
    servers: [
      {
        id: 'demo-server',
        name: 'Paper 26.3 server',
        mcVersion: '26.3',
        software: 'paper',
        port: 25565,
        memoryMb: 2048,
        motd: 'Infinity survival',
        maxPlayers: 10,
        onlineMode: false,
        gamemode: 'survival',
        difficulty: 'easy',
        created: now - 86_400_000,
        lastStarted: now - 600_000,
        running: true,
        players: 2,
        tps: 20,
        mspt: 23.6,
        address: 'localhost:25565',
        lanAddress: '192.168.1.20:25565',
        uptimeMs: 600_000
      }
    ],
    downloads: [],
    running: null
  };
}

let state = defaultState();

/* Preview-only state behind the batch-1 tools; the real behaviour lives in the Electron services. */
const MOCK_MOD_NAMES = [
  'fabric-api-0.92.3+1.21.4.jar',
  'cloth-config-15.0.140.jar',
  'sodium-fabric-0.6.5.jar',
  'lithium-fabric-0.14.3.jar',
  'iris-fabric-1.8.0.jar',
  'modmenu-11.0.3.jar',
  'jei-1.21.4-19.21.0.jar',
  'xaeros-minimap-24.2.0.jar',
  'wthit-12.4.0.jar',
  'appleskin-3.0.5.jar'
];
const mockDisabled: Record<string, Set<string>> = {};
const mockSafeLaunch: Record<string, any> = {};
const mockHistory: Record<string, any> = {};
const mockSeeds: any[] = [
  { id: 'seed-1', seed: '123456789', label: 'Village spawn', notes: 'Spawned next to a plains village.', tags: ['survival', '1.21'], updatedAt: Date.now() - 86400000 }
];

function mockStem(name: string): string {
  return name
    .replace(/\.jar(\.disabled)?$/i, '')
    .toLowerCase()
    .replace(/[-_]\d[\w.+-]*$/, '')
    .replace(/[-_](fabric|forge|neoforge|quilt)$/i, '');
}

function mockMods(instanceId: string) {
  const instance = state.instances.find((entry) => entry.id === instanceId);
  const count = instance?.content?.mods ?? 0;
  const disabled = mockDisabled[instanceId] || new Set<string>();
  // The second demo instance starts part-way through the list so a comparison has real differences.
  const offset = instanceId === 'demo-neoforge' ? 7 : 0;
  const rows: any[] = [];
  for (let i = 0; i < Math.max(count, 3); i += 1) {
    const slot = i + offset;
    const extra = Math.floor(slot / MOCK_MOD_NAMES.length);
    let base = MOCK_MOD_NAMES[slot % MOCK_MOD_NAMES.length];
    if (extra) {
      base = `${base.replace(/\.jar$/, '')}-x${String.fromCharCode(97 + (slot % 26))}${String.fromCharCode(
        97 + extra
      )}.jar`;
    }
    if (instanceId === 'demo-neoforge') {
      base = base.replace(/^sodium-fabric-[\d.]+\.jar$/, 'sodium-fabric-0.5.11.jar');
      if (extra) base = `tm-${base}`;
    }
    const off = disabled.has(base);
    rows.push({
      name: off ? `${base}.disabled` : base,
      stem: mockStem(base),
      enabled: !off,
      size: 180 * 1024 + i * 37 * 1024,
      modified: now - i * 86400000
    });
  }
  return rows;
}

function mockPlan(instanceId: string) {
  const mods = mockMods(instanceId);
  const enabled = mods.filter((mod) => mod.enabled);
  const keep = enabled.filter((mod) => /fabric-api|cloth-config|architectury/.test(mod.name)).map((mod) => mod.name);
  const disable = enabled.filter((mod) => !keep.includes(mod.name)).map((mod) => mod.name);
  return { instanceId, total: enabled.length, keep, disable, alreadyDisabled: mods.length - enabled.length };
}

const FALLBACK_VERSIONS: VersionInfo[] = [
  '1.21.5', '1.21.4', '1.21.3', '1.21.1', '1.20.6', '1.20.4', '1.20.1', '1.19.4', '1.18.2', '1.16.5', '1.12.2', '1.8.9', '1.7.10', 'b1.7.3', '1.0'
].map((id) => ({ id, type: id.startsWith('b') ? 'old_beta' : 'release', releaseTime: '2024-01-01T00:00:00Z' }));

const SAMPLE_HITS: ModrinthHit[] = [
  {
    project_id: 'AANobbMI',
    slug: 'sodium',
    title: 'Sodium',
    description: 'A high-performance rendering engine replacement for Minecraft, greatly improving frame rates.',
    author: 'jellysquid3',
    categories: ['fabric', 'optimization'],
    versions: ['1.21.4'],
    downloads: 48_000_000,
    follows: 120_000,
    icon_url: 'https://cdn.modrinth.com/data/AANobbMI/295862f4-a4d6-4c4b-9a4b-8a4c0d8e2f21.png',
    project_type: 'mod',
    date_modified: new Date(now - 86400000).toISOString()
  }
];

async function realModrinthSearch(opts: any): Promise<{ hits: ModrinthHit[]; total_hits: number }> {
  const groups: string[][] = [];
  if (opts.type) groups.push([`project_type:${opts.type}`]);
  if (opts.loader && opts.loader !== 'vanilla') groups.push([`categories:${opts.loader}`]);
  if (opts.gameVersion) groups.push([`versions:${opts.gameVersion}`]);
  const params = new URLSearchParams({
    query: opts.query || '',
    limit: String(opts.limit ?? 24),
    offset: String(opts.offset ?? 0),
    index: opts.index || 'relevance'
  });
  if (groups.length) params.set('facets', JSON.stringify(groups));
  const res = await fetch(`https://api.modrinth.com/v2/search?${params}`);
  if (!res.ok) throw new Error(`Modrinth ${res.status}`);
  return res.json();
}

/**
 * The browser preview has no music folder and no infinity-music:// protocol, so it must not offer
 * fake tracks: a row that cannot play used to answer with "Could not play <name>".
 */
function mockMusicLibrary() {
  return { folders: [], files: [], tracks: [], errors: [], volume: 0.7, favourites: [], recent: [] };
}

export async function mockCall(channel: string, args: any[]): Promise<any> {
  switch (channel) {
    case 'state:get':
      return { ...state, instances: state.instances.map((i) => ({ ...i })) };
    case 'sessions:summary': {
      // Preview numbers. The desktop app reads its own launch log instead.
      const now = Date.now();
      const day = (offset: number, seconds: number, launches: number) => ({
        date: new Date(now - offset * 86400000).toISOString().slice(0, 10),
        label: ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][new Date(now - offset * 86400000).getDay()],
        seconds,
        launches
      });
      return {
        todaySeconds: 4320,
        todayLaunches: 2,
        weekSeconds: 27180,
        weekLaunches: 9,
        totalLaunches: 34,
        running: null,
        lastLaunch: { name: state.instances[0]?.name || 'Survival', started: now - 3600000, seconds: 4320 },
        days: [day(6, 1800, 1), day(5, 0, 0), day(4, 5400, 2), day(3, 2700, 1), day(2, 3660, 1), day(1, 9300, 2), day(0, 4320, 2)],
        changes: [
          { instance: state.instances[0]?.name || 'Survival', at: now - 86400000 * 2, added: 3, removed: 0, updated: 1 }
        ]
      };
    }
    case 'app:versions':
      try {
        const res = await fetch('https://launchermeta.mojang.com/mc/game/version_manifest_v2.json');
        if (res.ok) {
          const data = await res.json();
          return {
            latest: data.latest,
            versions: data.versions.map((v: any) => ({ id: v.id, type: v.type, releaseTime: v.releaseTime }))
          };
        }
      } catch {
        /* offline */
      }
      return { latest: { release: '1.21.5', snapshot: '1.21.6-snapshot' }, versions: FALLBACK_VERSIONS };
    case 'loaders:list':
      return ['0.16.10', '0.16.9', '0.15.11'].map((id) => ({ id, stable: true }));
    case 'instances:create': {
      const instance: Instance = {
        id: `demo-${Math.random().toString(36).slice(2)}`,
        name: args[0]?.name || 'New Instance',
        mcVersion: args[0]?.mcVersion || '1.21.4',
        loader: args[0]?.loader || 'vanilla',
        loaderVersion: args[0]?.loaderVersion,
        memoryMb: args[0]?.memoryMb || 4096,
        created: Date.now(),
        icon: args[0]?.icon,
        optimized: !!args[0]?.optimized,
        content: { mods: 0, resourcepacks: 0, shaderpacks: 0, worlds: 0 }
      };
      state.instances = [...state.instances, instance];
      state.selectedInstanceId = instance.id;
      return instance;
    }
    case 'instances:update': {
      const { id, patch } = args[0] || {};
      state.instances = state.instances.map((i) => (i.id === id ? { ...i, ...patch } : i));
      return state.instances.find((i) => i.id === id);
    }
    case 'instances:choose-icon':
      // Browser preview has no native file dialog, so the picker returns a stand-in icon. The
      // Electron build returns the real data URL of the file the user chose.
      return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(
        '<svg xmlns="http://www.w3.org/2000/svg" width="128" height="128" viewBox="0 0 128 128">' +
          '<defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1">' +
          '<stop offset="0" stop-color="#c89aff"/><stop offset="1" stop-color="#5c8cff"/></linearGradient></defs>' +
          '<rect width="128" height="128" rx="28" fill="url(#g)"/>' +
          '<path d="M34 84V44l30-14 30 14v40l-30 14z" fill="#0e0e12" fill-opacity="0.35"/>' +
          '<path d="M34 44l30 14 30-14M64 58v40" stroke="#fff" stroke-width="5" fill="none" opacity="0.85"/>' +
          '</svg>'
      )}`;
    case 'instances:delete':
      state.instances = state.instances.filter((i) => i.id !== args[0]);
      return true;
    case 'instances:play':
      state.running = { instanceId: args[0] };
      setTimeout(() => (state.running = null), 4000);
      return { ok: true, pid: 4242, preview: true };
    case 'instances:optimize':
      return { installed: ['sodium', 'lithium', 'ferrite-core'], failed: [] };
    case 'instances:open-folder':
      return true;
    case 'instances:mods':
      return mockMods(args[0]);
    case 'launcherplugins:list':
      return [];
    case 'launcherplugins:example':
    case 'launcherplugins:toggle':
    case 'launcherplugins:remove':
      return [];
    case 'launcherplugins:import':
      throw new Error('Launcher plugins need the desktop app.');
    case 'launcherplugins:folder':
      return null;
    case 'safelaunch:plan':
      return mockPlan(args[0]);
    case 'safelaunch:status':
      return mockSafeLaunch[args[0]] || null;
    case 'safelaunch:start': {
      const plan = mockPlan(args[0]);
      if (!plan.disable.length) {
        throw new Error('Every mod in this instance is a library or API — there is nothing safe to disable.');
      }
      const session = { instanceId: args[0], startedAt: Date.now(), disabled: plan.disable };
      mockSafeLaunch[args[0]] = session;
      const disabled = mockDisabled[args[0]] || new Set<string>();
      for (const name of plan.disable) disabled.add(name);
      mockDisabled[args[0]] = disabled;
      state.running = { instanceId: args[0] };
      setTimeout(() => (state.running = null), 4000);
      return { session, plan: mockPlan(args[0]) };
    }
    case 'safelaunch:restore': {
      const session = mockSafeLaunch[args[0]];
      if (session) {
        const disabled = mockDisabled[args[0]] || new Set<string>();
        for (const name of session.disabled) disabled.delete(name);
        mockDisabled[args[0]] = disabled;
        delete mockSafeLaunch[args[0]];
      }
      return { restored: session?.disabled || [], missing: [] };
    }
    case 'history:read':
      return mockHistory[args[0]] || null;
    case 'history:scan': {
      const entries = mockMods(args[0]).map((mod) => ({ name: mod.name, size: mod.size, modified: mod.modified }));
      const previous = mockHistory[args[0]];
      const deltas = previous
        ? [
            { at: Date.now(), added: ['jei-1.21.4-19.22.0.jar'], removed: [], updated: [] },
            ...previous.deltas
          ]
        : [{ at: Date.now(), added: [], removed: [], updated: [] }];
      const history = { instanceId: args[0], updatedAt: Date.now(), entries, deltas: deltas.slice(0, 40) };
      mockHistory[args[0]] = history;
      return history;
    }
    case 'sandbox:create': {
      const source = state.instances.find((entry) => entry.id === args[0]);
      if (!source) throw new Error('Instance not found');
      const sandbox = {
        ...source,
        id: `sandbox-${Date.now()}`,
        name: `${source.name} (sandbox)`,
        created: Date.now(),
        lastPlayed: undefined,
        sandboxOf: source.id
      };
      state.instances = [...state.instances, sandbox];
      return sandbox;
    }
    case 'worlds:list': {
      return [
        { name: 'Survival World', dir: '/tmp/saves/Survival World', levelName: 'Survival World', seed: '123456789', gameType: 'Survival', difficulty: 'Normal', hardcore: false, cheats: false, lastPlayed: Date.now() - 3600000, sizeBytes: 142 * 1024 * 1024, iconDataUrl: null, version: '1.21.4', day: 42, spawn: { x: 120, y: 64, z: -340 }, stats: { players: 1, playTicks: 2_880_000, deaths: 12, blocksMined: 48210, distanceCm: 9_800_000 } },
        { name: 'Creative Flat', dir: '/tmp/saves/Creative Flat', levelName: 'Creative Flat', seed: '-987654321', gameType: 'Creative', difficulty: 'Peaceful', hardcore: false, cheats: true, lastPlayed: Date.now() - 86400000 * 3, sizeBytes: 38 * 1024 * 1024, iconDataUrl: null, version: '1.21.4', day: 0, spawn: { x: 0, y: 4, z: 0 }, stats: { players: 1, playTicks: 180000, deaths: 0, blocksMined: 120, distanceCm: 40000 } }
      ];
    }
    case 'worlds:open-folder':
      return true;
    case 'seeds:list':
      return mockSeeds;
    case 'seeds:save': {
      const note = { id: `seed-${Date.now()}`, seed: args[0].seed, label: args[0].label || args[0].seed, notes: args[0].notes || '', tags: args[0].tags || [], instanceId: args[0].instanceId, updatedAt: Date.now() };
      mockSeeds.unshift(note);
      return note;
    }
    case 'seeds:update': {
      const idx = mockSeeds.findIndex((s) => s.id === args[0]);
      if (idx >= 0) mockSeeds[idx] = { ...mockSeeds[idx], ...args[1], updatedAt: Date.now() };
      return mockSeeds[idx] || null;
    }
    case 'seeds:delete': {
      const i = mockSeeds.findIndex((s) => s.id === args[0]);
      if (i >= 0) mockSeeds.splice(i, 1);
      return true;
    }
    case 'packs:analyze': {
      return {
        packsScanned: 4, sharedPaths: 12, skipped: ['textures (folder)'],
        packs: [
          { file: 'Faithful 32x.zip', size: 18_400_000, entries: 3200, namespaces: ['minecraft'] },
          { file: 'Modernity.zip', size: 24_000_000, entries: 4100, namespaces: ['minecraft'] },
          { file: 'Better-Leaves.zip', size: 2_100_000, entries: 180, namespaces: ['minecraft'] },
          { file: 'Custom-Sounds.zip', size: 8_000_000, entries: 95, namespaces: ['minecraft'] }
        ],
        conflicts: [
          { a: 'Faithful 32x.zip', b: 'Modernity.zip', shared: 2840, samples: ['assets/minecraft/textures/block/stone.png', 'assets/minecraft/textures/block/dirt.png', 'assets/minecraft/textures/item/diamond.png', 'assets/minecraft/models/block/cube_all.json', 'assets/minecraft/sounds/ambient/cave/cave1.ogg'] },
          { a: 'Faithful 32x.zip', b: 'Better-Leaves.zip', shared: 12, samples: ['assets/minecraft/textures/block/oak_leaves.png'] },
          { a: 'Modernity.zip', b: 'Custom-Sounds.zip', shared: 3, samples: ['assets/minecraft/sounds/ambient/cave/cave1.ogg'] }
        ]
      };
    }
    case 'bedrock:inspect': {
      return {
        installedUuids: ['uuid-a', 'uuid-b'],
        missingCount: 1,
        packs: [
          { name: 'Better Foliage', uuid: 'uuid-a', version: '1.2.0', kind: 'resource', file: '', targetPath: '', modules: ['resources'], minEngine: '1.21.0', dependencies: [{ uuid: 'uuid-b', version: '1.0.0', missing: false }], missingCount: 0 },
          { name: 'Extra Mobs BP', uuid: 'uuid-c', version: '0.9.1', kind: 'behavior', file: '', targetPath: '', modules: ['data'], minEngine: '1.21.0', dependencies: [{ uuid: 'uuid-missing', version: '2.0.0', missing: true }], missingCount: 1 }
        ]
      };
    }
    case 'files:pick':
      return { path: 'C:/mods/sodium-fabric-0.6.5.jar', kind: 'mod', ext: '.jar', size: 1_200_000, description: 'Java mod (.jar) — copy into an instance mods folder.' };
    case 'files:dispatch':
      return { ok: true, dest: 'C:/instances/demo/mods/sodium-fabric-0.6.5.jar' };
    case 'share:export': {
      const inst = state.instances.find((i) => i.id === args[0]);
      const manifest = { version: 1, name: inst?.name || 'Shared', mcVersion: inst?.mcVersion || '1.21.4', loader: inst?.loader || 'fabric', memoryMb: inst?.memoryMb || 4096, mods: [{ file: 'sodium-fabric-0.6.5.jar', sha1: 'abc123', size: 1200000 }], resourcepacks: [], shaderpacks: [], createdAt: Date.now() };
      const code = btoa(JSON.stringify(manifest));
      return { manifest, code };
    }
    case 'share:import': {
      let manifest: any = null;
      try { manifest = JSON.parse(atob(args[0])); } catch { throw new Error('Invalid share code'); }
      const newId = `shared-${Date.now()}`;
      const inst = { id: newId, name: manifest?.name || 'Shared instance', mcVersion: manifest?.mcVersion || '1.21.4', loader: manifest?.loader || 'fabric', memoryMb: manifest?.memoryMb || 4096, created: Date.now() };
      state.instances = [...state.instances, inst as any];
      return { instanceId: newId, instanceName: inst.name, installed: [], missing: manifest?.mods?.map((m: any) => m.file) || [], resolved: 0, failed: manifest?.mods?.length || 0 };
    }
    case 'health:scan': {
      // Browser preview: the same shape the Electron scan returns, so the page lays out identically.
      const scannedAt = Date.now();
      const rows = state.instances.map((instance) => {
        const mods = instance.content?.mods ?? 0;
        const shaders = instance.content?.shaderpacks ?? 0;
        const issues: any[] = [];
        if (shaders > 0 && instance.loader === 'fabric') {
          issues.push({
            id: 'shaders-without-loader',
            severity: 'warn',
            title: 'Shaders cannot load without a shader mod',
            detail: `${shaders} shader packs are installed, but no Iris, Oculus or OptiFine jar is present. Vanilla will ignore them.`,
            action: { kind: 'folder', label: 'Open shaders folder' }
          });
        }
        if (mods >= 8) {
          issues.push({
            id: 'no-performance-mod',
            severity: 'info',
            title: 'No performance mod detected',
            detail: `${mods} mods are loaded without Sodium or Embeddium. Adding the performance pack usually buys 30–70% more frames here.`,
            action: { kind: 'optimizer', label: 'Open Optimizer' }
          });
        }
        if (mods >= 40) {
          issues.push({
            id: 'duplicate-mod',
            severity: 'warn',
            title: '1 mod installed twice',
            detail: 'jei-1.20.1-15.2.0.27.jar and jei-1.20.1-15.2.0.22.jar — two builds of the same mod usually crash the game on start.',
            action: { kind: 'folder', label: 'Open mods folder' }
          });
        }
        if (instance.name === 'Tech & Magic') {
          issues.push({
            id: 'memory-over-commit',
            severity: 'warn',
            title: 'Memory allocation is above 65% of this PC',
            detail: 'Allocating 8.0 GB of 12.0 GB leaves Windows and the launcher too little. Lower it or close other apps.',
            action: { kind: 'instances', label: 'Open Instances' }
          });
        }
        const lost = issues.reduce(
          (sum, issue) => sum + (issue.severity === 'error' ? 30 : issue.severity === 'warn' ? 12 : 3),
          0
        );
        return {
          id: instance.id,
          name: instance.name,
          mcVersion: instance.mcVersion,
          loader: instance.loader,
          instanceType: instance.instanceType,
          score: Math.max(0, 100 - lost),
          issues,
          counts: {
            mods,
            disabled: 0,
            worlds: instance.content?.worlds ?? 0,
            resourcepacks: instance.content?.resourcepacks ?? 0,
            shaderpacks: shaders,
            modsBytes: mods * 12 * 1048576
          }
        };
      });
      const global = [
        {
          id: 'offline-account',
          severity: 'info',
          title: 'Offline profile is active',
          detail:
            'Offline profiles cannot join online-mode servers, and skins stay local. Switch to a Microsoft account for those servers.',
          action: { kind: 'accounts', label: 'Open Accounts' }
        }
      ];
      const base = rows.length
        ? Math.round(rows.reduce((sum: number, row: any) => sum + row.score, 0) / rows.length)
        : 100;
      const all = [...global, ...rows.flatMap((row) => row.issues)];
      const score = Math.max(0, Math.min(100, base - 3));
      return {
        score,
        grade: score >= 90 ? 'Excellent' : score >= 75 ? 'Good' : score >= 55 ? 'Needs attention' : 'At risk',
        checkedAt: scannedAt,
        gameDir: state.settings.gameDir,
        gameDirExists: true,
        instances: rows,
        global,
        totals: {
          errors: all.filter((issue) => issue.severity === 'error').length,
          warnings: all.filter((issue) => issue.severity === 'warn').length,
          info: all.filter((issue) => issue.severity === 'info').length
        }
      };
    }
    case 'horizon:status':
      return { installed: true, buildTag: 'nightly-2026-10-15', mcVersion: '26.3', javaMajor: 21, prepareStatus: 'ready', prepareDir: 'C:\\Users\\You\\AppData\\Roaming\\infinity\\horizon\\prepared' };
    case 'horizon:releases':
      return { releases: [{ tag: 'nightly-2026-10-15', mcVersion: '26.3' }, { tag: 'nightly-2026-10-08', mcVersion: '26.3' }, { tag: 'nightly', mcVersion: '26.3' }], platform: 'windows-x64' };
    case 'horizon:install':
      return { installed: true, buildTag: args[0] };
    case 'horizon:prepare':
      return { installed: true, prepareStatus: 'ready' };
    case 'horizon:open-folder':
      return true;
    case 'bedrock:detect':
    case 'bedrock:info':
      return {
        found: true,
        installs: [
          {
            kind: 'store',
            label: 'Minecraft: Bedrock Edition',
            packageFamilyName: 'Microsoft.MinecraftUWP_8wekyb3d8bbwe',
            aumids: ['Microsoft.MinecraftUWP_8wekyb3d8bbwe!Game'],
            installPath: 'C:\\Program Files\\WindowsApps\\Microsoft.MinecraftUWP_26.1.2.0_x64__8wekyb3d8bbwe',
            version: '26.1.2.0'
          }
        ],
        executablePath: null,
        installType: 'store',
        version: '26.1.2.0',
        note: 'Minecraft: Bedrock Edition 26.1.2.0 found.',
        trialNote: 'Bedrock starts the same way it does from the Start menu. Multiplayer is authenticated by Xbox Live inside the game.',
        dataPath: 'C:\\Users\\You\\AppData\\Roaming\\Minecraft Bedrock\\Users\\13322503304483212848\\games\\com.mojang'
      };
    case 'bedrockclient:info':
      return {
        client: {
          id: 'bedrock',
          name: 'Infinity Bedrock Client',
          tagline: 'Bedrock, launched from Infinity',
          blurb: 'Detects the Bedrock copy on this PC and opens a dashboard.',
          features: ['Quick launch', 'Worlds folder', 'Client pack']
        },
        status: 'ready',
        statusLabel: 'Ready',
        installed: true,
        version: '26.1.2.0',
        installType: 'store',
        versionSource: 'package',
        dataPath: 'C:\\Users\\You\\AppData\\Roaming\\Minecraft Bedrock\\Users\\13322503304483212848\\games\\com.mojang',
        worldsPath:
          'C:\\Users\\You\\AppData\\Roaming\\Minecraft Bedrock\\Users\\13322503304483212848\\games\\com.mojang\\minecraftWorlds',
        worldCount: 1,
        note: 'Minecraft: Bedrock Edition 26.1.2.0 found.',
        trialNote: 'Bedrock starts the same way it does from the Start menu. Multiplayer is authenticated by Xbox Live inside the game.',
        launch: { aumid: 'Microsoft.MinecraftUWP_8wekyb3d8bbwe!Game', executablePath: null, protocol: true },
        telemetry: { available: true, path: 'C:\\Infinity\\native\\infinity-overlay\\build\\infinity-overlay.exe', sizeBytes: 142652, running: mockOverlay.open },
        warnings: [],
        notes: []
      };
    case 'bedrock:play':
    case 'bedrock:launch':
      return { success: true, command: 'shell:appsFolder\\Microsoft.MinecraftUWP_8wekyb3d8bbwe!Game', via: 'aumid' };
    case 'bedrock:open-store':
      return true;
    case 'bedrock:open-folder':
      return {
        ok: true,
        path: 'C:\\Users\\You\\AppData\\Roaming\\Minecraft Bedrock\\Users\\13322503304483212848\\games\\com.mojang',
        worldsPath:
          'C:\\Users\\You\\AppData\\Roaming\\Minecraft Bedrock\\Users\\13322503304483212848\\games\\com.mojang\\minecraftWorlds',
        worldCount: 1,
        error: null
      };
    case 'bedrock:worlds-path':
      return {
        worldsPath:
          'C:\\Users\\You\\AppData\\Roaming\\Minecraft Bedrock\\Users\\13322503304483212848\\games\\com.mojang\\minecraftWorlds',
        worldCount: 1
      };
    case 'bedrock:overlay-start':
      mockOverlay.open = true;
      mockOverlay.instanceName = String(args[0] || 'Bedrock session');
      mockOverlay.sessionStarted = mockOverlay.sessionStarted ?? Date.now();
      return mockOverlaySnapshot();
    case 'bedrock:overlay-stop':
      mockOverlay.open = false;
      mockOverlay.sessionStarted = null;
      mockOverlay.recording = false;
      mockOverlay.recordingStarted = null;
      return mockOverlaySnapshot();
    case 'bedrock:overlay-state':
      return mockOverlaySnapshot();
    case 'overlay:info':
      return {
        available: true,
        path: 'C:\\Infinity\\native\\infinity-overlay\\build\\infinity-overlay.exe',
        sizeBytes: 142652,
        builtAt: now - 1800_000,
        running: mockOverlay.open
      };
    case 'bedrock:record-toggle':
      mockOverlay.recording = !mockOverlay.recording;
      mockOverlay.recordingStarted = mockOverlay.recording ? Date.now() : null;
      return mockOverlaySnapshot();
    case 'recording-monitor:state':
      return mockOverlaySnapshot();
    case 'recording-monitor:start':
      if (!mockOverlay.open) {
        mockOverlay.open = true;
        mockOverlay.instanceName = 'Recording monitor';
        mockOverlay.sessionStarted = mockOverlay.sessionStarted ?? Date.now();
      }
      mockOverlay.recording = true;
      mockOverlay.recordingStarted = mockOverlay.recordingStarted ?? Date.now();
      return mockOverlaySnapshot();
    case 'recording-monitor:pause':
    case 'recording-monitor:stop':
      mockOverlay.recording = false;
      mockOverlay.recordingStarted = null;
      return mockOverlaySnapshot();
    case 'recording-monitor:resume':
      if (mockOverlay.open) {
        mockOverlay.recording = true;
        mockOverlay.recordingStarted = Date.now();
      }
      return mockOverlaySnapshot();
    case 'bedrock:offhand-status':
      return mockOffhandStatus();
    case 'bedrock:probe':
      return {
        platform: 'win32',
        checkedAt: Date.now(),
        found: true,
        installs: [
          {
            kind: 'store',
            label: 'Minecraft: Bedrock Edition',
            packageFamilyName: 'Microsoft.MinecraftUWP_8wekyb3d8bbwe',
            installPath: 'C:\\Program Files\\WindowsApps\\Microsoft.MinecraftUWP_26.1.2.0_x64__8wekyb3d8bbwe',
            executablePath: null,
            dataPath: 'C:\\Users\\You\\AppData\\Roaming\\Minecraft Bedrock\\Users\\13322503304483212848\\games\\com.mojang',
            version: '26.1.2.0',
            versionSource: 'package',
            aumids: ['Microsoft.MinecraftUWP_8wekyb3d8bbwe!Game']
          }
        ],
        primary: {
          kind: 'store',
          label: 'Minecraft: Bedrock Edition',
          packageFamilyName: 'Microsoft.MinecraftUWP_8wekyb3d8bbwe',
          installPath: 'C:\\Program Files\\WindowsApps\\Microsoft.MinecraftUWP_26.1.2.0_x64__8wekyb3d8bbwe',
          executablePath: null,
          dataPath: 'C:\\Users\\You\\AppData\\Roaming\\Minecraft Bedrock\\Users\\13322503304483212848\\games\\com.mojang',
          version: '26.1.2.0',
          versionSource: 'package',
          aumids: ['Microsoft.MinecraftUWP_8wekyb3d8bbwe!Game']
        },
        version: '26.1.2.0',
        versionSource: 'package',
        dataRoots: [
          {
            path: 'C:\\Users\\You\\AppData\\Roaming\\Minecraft Bedrock\\Users\\13322503304483212848\\games\\com.mojang',
            source: 'user',
            sourceLabel: 'per-user profile',
            exists: true,
            hasWorlds: true,
            worldCount: 1,
            lastModified: Date.now() - 60000,
            selected: true,
            reason: 'Selected because it is the per-user profile with the most worlds (1) and the most recent world activity among 1 roots with worlds.'
          },
          {
            path: 'C:\\Users\\You\\AppData\\Roaming\\Minecraft Bedrock\\Users\\Shared\\games\\com.mojang',
            source: 'shared',
            sourceLabel: 'shared profile',
            exists: true,
            hasWorlds: false,
            worldCount: 0,
            lastModified: null,
            selected: false,
            reason: 'No minecraftWorlds folder.'
          },
          {
            path: 'C:\\Users\\You\\AppData\\Roaming\\Minecraft Bedrock\\games\\com.mojang',
            source: 'standalone',
            sourceLabel: 'Minecraft Bedrock data folder',
            exists: true,
            hasWorlds: false,
            worldCount: 0,
            lastModified: null,
            selected: false,
            reason: 'No minecraftWorlds folder.'
          }
        ],
        searched: [
          {
            path: 'C:\\Users\\You\\AppData\\Roaming\\Minecraft Bedrock\\Users\\13322503304483212848\\games\\com.mojang',
            source: 'user',
            sourceLabel: 'per-user profile',
            exists: true
          },
          {
            path: 'C:\\Users\\You\\AppData\\Roaming\\Minecraft Bedrock\\Users\\Shared\\games\\com.mojang',
            source: 'shared',
            sourceLabel: 'shared profile',
            exists: true
          },
          {
            path: 'C:\\Users\\You\\AppData\\Roaming\\Minecraft Bedrock\\games\\com.mojang',
            source: 'standalone',
            sourceLabel: 'Minecraft Bedrock data folder',
            exists: true
          },
          {
            path: 'C:\\Users\\You\\AppData\\Local\\Packages\\Microsoft.MinecraftUWP_8wekyb3d8bbwe\\LocalState\\games\\com.mojang',
            source: 'store',
            sourceLabel: 'Store package',
            exists: false
          }
        ],
        selectedDataRoot: 'C:\\Users\\You\\AppData\\Roaming\\Minecraft Bedrock\\Users\\13322503304483212848\\games\\com.mojang',
        selectedReason: 'Selected because it is the per-user profile with the most worlds (1) and the most recent world activity among 1 roots with worlds.',
        worldsPath: 'C:\\Users\\You\\AppData\\Roaming\\Minecraft Bedrock\\Users\\13322503304483212848\\games\\com.mojang\\minecraftWorlds',
        worldsPathExists: true,
        worldCount: 1,
        warnings: [],
        notes: ['Mocked probe for the browser preview.'],
        launch: {
          aumid: 'Microsoft.MinecraftUWP_8wekyb3d8bbwe!Game',
          executablePath: null,
          protocol: false
        }
      };
    case 'modrinth:search':
      try {
        return await realModrinthSearch(args[0]);
      } catch {
        return { hits: SAMPLE_HITS, total_hits: 1 };
      }
    case 'servers:software':
      return [
        { id: 'vanilla', label: 'Vanilla', blurb: 'The official Mojang server.', content: 'none' },
        { id: 'paper', label: 'Paper', blurb: 'Faster vanilla with plugins.', content: 'plugins' },
        { id: 'purpur', label: 'Purpur', blurb: 'Paper plus extra settings.', content: 'plugins' },
        { id: 'fabric', label: 'Fabric', blurb: 'Light mod loader.', content: 'mods' },
        { id: 'forge', label: 'Forge', blurb: 'The classic mod loader.', content: 'mods', installer: true },
        { id: 'neoforge', label: 'NeoForge', blurb: 'Modern Forge fork.', content: 'mods', installer: true },
        { id: 'velocity', label: 'Velocity', blurb: 'Proxy for several servers.', content: 'plugins', proxy: true }
      ];
    case 'servers:software-versions':
      return FALLBACK_VERSIONS.map((version) => version.id);
    case 'servers:stats':
      return Array.from({ length: 40 }, (_, index) => {
        const wobble = Math.sin(index / 3) * 0.6;
        return {
          t: Date.now() - (39 - index) * 3000,
          tps: Number((19.6 + wobble).toFixed(1)),
          mspt: Number((24 + wobble * 6).toFixed(1)),
          ramMb: Math.round(1050 + index * 6 + wobble * 20),
          cpuPct: Math.round(18 + wobble * 8),
          players: index > 20 ? 2 : 1
        };
      });
    case 'servers:content':
      return [
        {
          type: 'plugins',
          label: 'Plugins',
          loaders: ['paper', 'bukkit', 'spigot'],
          gameVersion: '1.21.4',
          files: [
            { name: 'LuckPerms-5.4.130.jar', size: 1_240_000, modified: now - 3_600_000 },
            { name: 'EssentialsX-2.20.1.jar', size: 2_100_000, modified: now - 7_200_000 }
          ]
        },
        { type: 'resourcepacks', label: 'Resource packs', loaders: [], gameVersion: null, files: [] }
      ];
    case 'servers:content-resolve': {
      const ids: string[] = args[0]?.projectIds || [];
      const nodes = ids.map((projectId, index) => ({
        projectId,
        slug: projectId,
        title: projectId === 'demo-luckperms' ? 'LuckPerms' : projectId,
        iconUrl: null,
        versionId: 'demo-version',
        versionName: '5.4.130',
        fileName: 'demo.jar',
        fileUrl: 'https://example.invalid/demo.jar',
        size: 1_240_000,
        requiredBy: null as string | null,
        depth: 0,
        status: 'install' as const
      }));
      nodes.push({
        projectId: 'demo-vault',
        slug: 'vault',
        title: 'Vault',
        iconUrl: null,
        versionId: 'demo-vault-version',
        versionName: '1.7.3',
        fileName: 'Vault-1.7.3.jar',
        fileUrl: 'https://example.invalid/vault.jar',
        size: 180_000,
        requiredBy: nodes[0]?.title || null,
        depth: 1,
        status: 'install' as const
      });
      return {
        nodes,
        warnings: ['Statecraft asks for a specific build of Vault, but 1.7.3 is the newest compatible one.'],
        installCount: nodes.length,
        alreadyCount: 0,
        missingCount: 0
      };
    }
    case 'servers:content-install-plan':
      return { installed: ['LuckPerms', 'Vault'], replaced: [], skipped: [], failed: [] };
    case 'servers:content-updates':
      return {
        type: args[0]?.type || 'plugins',
        rows: [
          {
            projectId: 'demo-luckperms',
            title: 'LuckPerms',
            iconUrl: null,
            file: 'plugins/LuckPerms-5.4.130.jar',
            name: 'LuckPerms-5.4.130.jar',
            currentVersion: '5.4.130',
            currentVersionId: 'v1',
            latestVersion: '5.5.71',
            latestVersionId: 'v2',
            fileUrl: 'https://example.invalid/LuckPerms-Bukkit-5.5.71.jar',
            fileName: 'LuckPerms-Bukkit-5.5.71.jar',
            size: 1_250_000,
            status: 'outdated' as const
          },
          {
            projectId: 'demo-essentialsx',
            title: 'EssentialsX',
            iconUrl: null,
            file: 'plugins/EssentialsX-2.20.1.jar',
            name: 'EssentialsX-2.20.1.jar',
            currentVersion: '2.20.1',
            currentVersionId: 'v3',
            latestVersion: '2.20.1',
            latestVersionId: 'v3',
            fileUrl: 'https://example.invalid/essentialsx.jar',
            fileName: 'EssentialsX-2.20.1.jar',
            size: 2_100_000,
            status: 'current' as const
          }
        ],
        outdated: 1,
        current: 1,
        unknown: ['local-plugin.jar'],
        checkedAt: Date.now()
      };
    case 'servers:content-update-all':
      return { updated: ['LuckPerms 5.4.130 → 5.5.71'], unchanged: ['EssentialsX'], failed: [] };
    case 'servers:content-repair':
      return {
        nodes: [
          {
            projectId: 'demo-vault',
            slug: 'vault',
            title: 'Vault',
            iconUrl: null,
            versionId: 'demo-vault-version',
            versionName: '1.7.3',
            fileName: 'Vault-1.7.3.jar',
            fileUrl: 'https://example.invalid/vault.jar',
            size: 180_000,
            requiredBy: 'LuckPerms',
            depth: 0,
            status: 'install' as const
          }
        ],
        warnings: [],
        installCount: 1,
        alreadyCount: 0,
        missingCount: 0,
        missing: ['demo-vault']
      };
    case 'ai:config':
      return {
        provider: 'ollama',
        model: 'llama3.1',
        ollamaUrl: 'http://127.0.0.1:11434',
        hasKey: false,
        status: { label: 'Ollama (local)', model: 'llama3.1', ok: true },
        profiles: [
          { id: 'ollama', label: 'Ollama (local)', needsKey: false, defaultModel: 'llama3.1', where: 'Local', models: ['llama3.1', 'qwen2.5:7b'] },
          { id: 'gemini', label: 'Gemini', needsKey: true, defaultModel: 'gemini-2.0-flash', where: 'aistudio.google.com/apikey', models: ['gemini-2.0-flash'] },
          { id: 'deepseek', label: 'DeepSeek', needsKey: true, defaultModel: 'deepseek-chat', where: 'platform.deepseek.com', models: ['deepseek-chat'] },
          { id: 'openrouter', label: 'OpenRouter', needsKey: true, defaultModel: 'meta-llama/llama-3.3-70b-instruct', where: 'openrouter.ai/keys', models: ['meta-llama/llama-3.3-70b-instruct'] }
        ]
      };
    case 'ai:save': {
      const patch = args[0] || {};
      if (patch.provider) state.settings = { ...state.settings, aiProvider: patch.provider };
      if (patch.model) state.settings = { ...state.settings, aiModel: patch.model };
      return mockCall('ai:config', []);
    }
    case 'ai:ask': {
      const history = (args[0] || []) as { role: string; content: string }[];
      const last = [...history].reverse().find((entry) => entry.role === 'user');
      return {
        text: `Preview reply to "${last?.content || ''}". In the desktop app this goes to your configured AI provider.`,
        provider: 'Ollama (local)'
      };
    }
    case 'ai:test':
      return { ok: true, provider: 'ollama', label: 'Ollama (local)', model: 'llama3.1', detail: 'Ollama (local) · llama3.1 answered' };
    case 'ai:targets':
      return [
        { kind: 'instance', id: 'demo-fabric', name: 'Survival Optimized', mcVersion: '1.21.4', software: 'fabric', type: 'mods', dir: 'C:\\demo\\mods' },
        { kind: 'server', id: 'demo-server', name: 'Paper 26.3 server', mcVersion: '26.3', software: 'paper', type: 'plugins', dir: 'C:\\demo\\plugins' }
      ];
    case 'ai:generate': {
      const kind = args[0]?.kind || 'modpack';
      const ids = ['AANobbMI', 'gvQqBUqZ', 'demo-vault'];
      const nodes = ids.map((projectId, index) => ({
        projectId,
        slug: projectId,
        title: ['Sodium', 'Lithium', 'Fabric API'][index] || projectId,
        iconUrl: null,
        versionId: `${projectId}-version`,
        versionName: 'mc1.21.4-0.9.3',
        fileName: `${projectId}.jar`,
        fileUrl: 'https://example.invalid/mod.jar',
        size: 420_000,
        requiredBy: index === 2 ? 'Sodium' : null,
        depth: index === 2 ? 1 : 0,
        status: 'install' as const
      }));
      return {
        kind,
        goal: args[0]?.goal || '',
        source: 'curated',
        intro: 'A dependable Fabric survival base: the mods that raise frame rate without changing how the game plays.',
        notes: ['Ollama is not running — using the built-in set instead.'],
        projects: [
          { projectId: 'AANobbMI', slug: 'sodium', title: 'Sodium', reason: 'Rendering engine replacement', iconUrl: null, found: true },
          { projectId: 'gvQqBUqZ', slug: 'lithium', title: 'Lithium', reason: 'Server-tick optimisation', iconUrl: null, found: true },
          { projectId: '', slug: 'made-up-mod', title: 'made-up-mod', reason: 'A hallucinated slug', iconUrl: null, found: false }
        ],
        notFound: ['made-up-mod'],
        steps: [],
        plan: { nodes, warnings: [], installCount: nodes.length, alreadyCount: 0, missingCount: 0 },
        target: args[0]?.targetId
          ? { kind: 'instance', id: args[0].targetId, name: 'Survival Optimized', mcVersion: '1.21.4', software: 'fabric', type: 'mods', dir: 'C:\\demo\\mods' }
          : null,
        type: 'mods',
        provider: 'Ollama (local)'
      };
    }
    case 'ai:install':
      return { installed: ['Sodium', 'Lithium', 'Fabric API'], replaced: [], skipped: [], failed: [] };
    case 'ai:doctor':
    case 'ai:advice':
      return {
        source: 'rules',
        summary: '2 findings from the console, the content folders and the live stats.',
        issues: [
          { severity: 'high', title: 'TPS is 14.2 — the server is behind', detail: 'Below 20 TPS the world runs slower than real time and players see rubber-banding.', fix: 'Check spark or the live dashboard for the entity or chunk load causing it, and lower view-distance.' },
          { severity: 'medium', title: 'Online mode is off', detail: 'Anyone can join with any username.', fix: 'Turn online mode on unless this server is only for people you trust on the LAN.' }
        ],
        facts: ['software: paper 26.3', 'running: yes', 'tps: 14.2'],
        provider: 'Ollama (local)',
        notes: ['Ollama is not running — these findings come from local rules.']
      };
    case 'ai:search':
      return {
        query: 'performance',
        categories: ['optimization'],
        source: 'dictionary',
        explanation: 'Matched against the built-in phrases.',
        hits: [SAMPLE_HITS[0]],
        relaxed: false
      };
    case 'aiprojects:generate': {
      const input = args[0] || {};
      const kind = input.kind || 'datapack';
      const name = String(input.name || input.brief || 'Infinity project').slice(0, 60);
      return {
        dir: 'C:\\demo\\ai-projects\\demo-project',
        kind,
        name,
        files: [{ path: 'pack.mcmeta', size: 120 }, { path: 'README.md', size: 300 }],
        summary: 'Demo project written by the studio (web preview — no files are written here).',
        notes: ['Web preview: no real folder is created.'],
        source: 'builtin',
        installable: kind !== 'mod' && kind !== 'plugin',
        installHint: 'Installs as a zip'
      };
    }
    case 'aiprojects:list':
      return [];
    case 'aiprojects:install':
    case 'aiprojects:install-modpack':
      return { placed: 'C:\\demo\\instances\\demo', installed: [], failed: [] };
    case 'servers:content-import':
      return { copied: 1, rejected: [] };
    case 'servers:content-search':
      return [
        {
          project_id: 'demo-luckperms',
          slug: 'luckperms',
          title: 'LuckPerms',
          description: 'A permissions plugin for Minecraft servers.',
          author: 'Luck',
          categories: ['paper'],
          versions: ['1.21.4'],
          downloads: 41_000_000,
          follows: 2400,
          icon_url: null,
          project_type: 'plugin',
          date_modified: new Date().toISOString()
        },
        {
          project_id: 'demo-essentialsx',
          slug: 'essentialsx',
          title: 'EssentialsX',
          description: 'Command essentials for your server.',
          author: 'EssentialsX',
          categories: ['paper'],
          versions: ['1.21.4'],
          downloads: 12_400_000,
          follows: 900,
          icon_url: null,
          project_type: 'plugin',
          date_modified: new Date().toISOString()
        }
      ];
    case 'servers:content-install':
      return { file: 'plugins/demo.jar', title: 'LuckPerms', versionName: '5.4.130', alreadyInstalled: false };
    case 'servers:content-remove':
      return true;
    case 'servers:online-mode': {
      const server = state.servers.find((entry) => entry.id === args[0]?.id);
      if (server) server.onlineMode = !!args[0]?.onlineMode;
      return server;
    }
    case 'servers:public-ip':
      return { ip: '203.0.113.24' };
    case 'servers:port-check':
      return {
        port: 25565,
        host: '192.168.1.20',
        local: 'open',
        lan: 'open',
        inUse: true,
        internet: 'unverified',
        summary: 'Reachable on this PC and on the LAN',
        hints: [
          'Windows Firewall: allow "Java(TM) Platform SE binary" on private networks if friends cannot join.',
          'Internet: add a TCP port forward for 25565 on your router to make it public.'
        ]
      };
    case 'modrinth:install':
      return { file: 'demo.jar', versionName: '1.0', title: 'Demo project' };
    case 'modrinth:install-modpack':
      return { files: 42, loader: 'fabric', mcVersion: '1.21.4', skipped: [], instance: state.instances[0] };
    case 'curseforge:search':
      throw new Error('CurseForge browsing needs the desktop app.');
    case 'accounts:add-offline': {
      const name = String(args[0] || 'Player');
      const account = {
        id: `offline-${Math.random().toString(36).slice(2)}`,
        type: 'offline' as const,
        name,
        uuid: '8667ba71-b85a-4004-af54-457a9734eed7'
      };
      state.accounts = [...state.accounts, account];
      state.activeAccountId = account.id;
      return account;
    }
    case 'accounts:remove':
      state.accounts = state.accounts.filter((a) => a.id !== args[0]);
      return state.accounts;
    case 'accounts:set-active':
      state.activeAccountId = args[0];
      return args[0];
    case 'accounts:ms-start':
      return {
        user_code: 'NMBS-4242',
        verification_uri: 'https://microsoft.com/link',
        device_code: 'demo',
        interval: 5,
        expires_in: 900,
        message: 'Preview mode – sign-in needs the desktop app.'
      };
    case 'skins:lookup': {
      const name = String(args[0] || 'Notch');
      return {
        profile: { uuid: '069a79f4-44e9-4726-a5be-fca90e38aaf5', name },
        textures: { skinUrl: null, capeUrl: null, model: 'classic' },
        preview: {
          head: 'https://mc-heads.net/avatar/069a79f444e94726a5befca90e38aaf5/128',
          body: 'https://mc-heads.net/body/069a79f444e94726a5befca90e38aaf5/180',
          full: 'https://mc-heads.net/player/069a79f444e94726a5befca90e38aaf5/256',
          skin: 'https://mc-heads.net/skin/069a79f444e94726a5befca90e38aaf5'
        },
        skinDataUrl: null,
        capeDataUrl: null
      };
    }
    case 'skins:textures':
      return {
        skins: Object.fromEntries((state.skins || []).map((entry: any) => [entry.id, entry.dataUrl])),
        capes: Object.fromEntries((state.capes || []).map((entry: any) => [entry.id, entry.dataUrl])),
        elytras: Object.fromEntries((state.elytras || []).map((entry: any) => [entry.id, entry.dataUrl]))
      };
    case 'skins:save': {
      const entry = args[0];
      const key = entry.kind === 'cape' ? 'capes' : entry.kind === 'elytra' ? 'elytras' : 'skins';
      state[key] = [entry, ...(state as any)[key]];
      return entry;
    }
    case 'skins:remove': {
      const { id, kind } = args[0];
      const key = kind === 'cape' ? 'capes' : kind === 'elytra' ? 'elytras' : 'skins';
      state[key] = (state as any)[key].filter((s: TextureEntry) => s.id !== id);
      return state[key];
    }
    case 'skins:skinmc':
      throw new Error('SkinMC browsing runs in the desktop app — the browser preview cannot reach it.');
    // SkinMC capes: the browser preview cannot scrape skinmc.net, so a small sample catalogue is
    // served instead. It exercises the same flow as the desktop app — resolve a texture, import
    // it, see it in the library — with local art rather than pretending to be live data.
        case 'skinmc:capes': {
      const source = args[0]?.source === 'official' ? 'official' : 'custom';
      const sort = String(args[0]?.sort || 'trending');
      return {
        items: [
          { id: '1001', title: 'Aurora Drift', pageUrl: 'https://skinmc.net/cape/1001', textureUrl: null, source: 'SkinMC' },
          { id: '1002', title: 'Emberfall', pageUrl: 'https://skinmc.net/cape/1002', textureUrl: null, source: 'SkinMC' },
          { id: '1003', title: 'Deep Current', pageUrl: 'https://skinmc.net/cape/1003', textureUrl: null, source: 'SkinMC' },
          { id: '1004', title: 'Sunset Vale', pageUrl: 'https://skinmc.net/cape/1004', textureUrl: null, source: 'SkinMC' }
        ],
        sort,
        source
      };
    }
    case 'skinmc:capep-texture': {
      const id = String(args[0] || '1001');
      const palette: Record<string, [string, string]> = {
        '1001': ['#7dd3fc', '#1e3a8a'],
        '1002': ['#fb923c', '#7f1d1d'],
        '1003': ['#5eead4', '#0f766e'],
        '1004': ['#fcd34d', '#9a3412']
      };
      const [from, to] = palette[id] || ['#c084fc', '#4c1d95'];
      const svg =
        '<svg xmlns="http://www.w3.org/2000/svg" width="64" height="32" viewBox="0 0 64 32">' +
        `<defs><linearGradient id="c" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${from}"/><stop offset="1" stop-color="${to}"/></linearGradient></defs>` +
        '<rect width="64" height="32" fill="url(#c)"/>' +
        '<path d="M14 6h12v20H14zM38 6h12v20H38z" fill="#ffffff" fill-opacity="0.22"/>' +
        '</svg>';
      return {
        dataUrl: `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`,
        pageUrl: `https://skinmc.net/cape/${id}`
      };
    }
    case 'server-compat:report': {
      const server = state.servers.find((s) => s.id === args[0]?.id);
      if (!server) return null;
      const checks = [
        {
          id: 'version-match',
          label: 'Java vs server version',
          ok: server.mcVersion.startsWith('26'),
          detail: `Launcher targets Java ${state.instances[0]?.mcVersion ?? '—'}; this server reports ${server.mcVersion}.`
        },
        {
          id: 'online-mode-account',
          label: 'Online mode + account',
          ok: server.onlineMode === false || !!state.activeAccountId,
          detail: server.onlineMode
            ? 'Online-mode servers need a signed-in Microsoft account to join.'
            : 'Offline-mode server — any profile can join.'
        },
        {
          id: 'port-open',
          label: 'Port reachable',
          ok: server.port === 25565,
          detail: `Port ${server.port} is the usual Minecraft port; confirm Windows Firewall allows Java on private networks.`
        },
        {
          id: 'max-players',
          label: 'Max players',
          ok: server.maxPlayers > 0,
          detail: `${server.maxPlayers} slots — ${server.players} currently online.`
        },
        {
          id: 'software-known',
          label: 'Server software known',
          ok: !!server.software,
          detail: server.software
            ? `${server.software} · ${server.gamemode || '—'} · ${server.difficulty || '—'}`
            : 'No software tag on this server entry.'
        }
      ];
      return {
        id: server.id,
        name: server.name,
        checkedAt: Date.now(),
        motd: server.motd,
        address: server.address,
        checks,
        summary: checks.filter((c) => !c.ok).length === 0
          ? 'Compatible — nothing blocks joining this server.'
          : `${checks.filter((c) => !c.ok).length} check(s) worth a look before you join.`
      };
    }
    case 'cosmetics:elytra-apply':
      throw new Error('Installing an elytra pack needs the desktop app (it writes into the instance folder).');
    case 'cosmetics:elytra-reset':
      throw new Error('Installing an elytra pack needs the desktop app (it writes into the instance folder).');
    case 'skins:apply':
      throw new Error('Uploading skins needs a signed-in Microsoft account in the desktop app.');
    case 'skins:apply-local': {
      const { accountId, kind, dataUrl, model } = args[0] || {};
      const account = state.accounts.find((a) => a.id === accountId);
      if (!account) throw new Error('Account not found');
      if (kind === 'cape') account.localCape = dataUrl;
      else {
        account.localSkin = dataUrl;
        account.localSkinModel = model === 'slim' ? 'slim' : 'classic';
      }
      return account;
    }
    case 'skins:clear-local': {
      const { accountId, kind } = args[0] || {};
      const account = state.accounts.find((a) => a.id === accountId);
      if (account) {
        if (kind === 'cape') account.localCape = undefined;
        else account.localSkin = undefined;
      }
      return account;
    }
    case 'skins:import':
      // No native file dialog in the browser preview, so a sample sheet stands in for the file.
      return { name: 'Sample skin (preview)', dataUrl: mockSkinSample };
    case 'settings:update':
      state.settings = { ...state.settings, ...args[0] };
      return state.settings;
    case 'java:check':
      return { ok: true, path: 'java', major: 21, raw: 'openjdk version "21.0.4" (preview)' };
    case 'runtimes:check':
      return [
        { kind: 'java', label: 'Java', available: true, command: 'java', version: '21.0.4' },
        { kind: 'python', label: 'Python', available: true, command: 'python', version: '3.12.4' },
        { kind: 'rust', label: 'Rust', available: true, command: 'rustc', version: '1.79.0' }
      ];
    case 'runtimes:scan':
      return {
        engine: 'python',
        totalMb: 1493.4,
        instances: [
          { name: 'Survival Optimized', sizeMb: 812.6, files: 4213 },
          { name: 'Tech & Magic', sizeMb: 512.1, files: 2604 },
          { name: 'Vanilla Snapshot', sizeMb: 168.7, files: 812 }
        ]
      };
    // Browser preview: there is no capture engine outside Electron, so these are empty and the
    // Studio reports that honestly instead of pretending a recording was saved.
    case 'recording:sources':
      return [];
    case 'recording:history':
      return [];
    case 'recording:state':
      return {
        settings: {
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
        },
        directory: 'C:\\Users\\You\\Videos\\Infinity Studio',
        freeBytes: 64 * 1024 ** 3,
        recording: false
      };
    case 'recording:save-settings':
      return mockCall('recording:state', []);
    case 'recording:begin':
      return { ok: false, error: 'Video recording is only available in the desktop app.' };
    case 'recording:open-video-folder':
      return { path: 'C:\\Users\\You\\Videos\\Infinity Studio', opened: false, error: 'Desktop app only' };
    case 'studio:visuals-get':
      return mockVisualStore();
    case 'studio:visuals-profile': {
      const profiles = { ...mockVisual.profiles };
      if (args[1]) profiles[args[0]] = args[1];
      else delete profiles[args[0]];
      mockVisual = { ...mockVisual, profiles };
      return mockVisualStore();
    }
    case 'studio:visuals-export': {
      const payload = { version: 1, exportedAt: Date.now(), profiles: mockVisual.profiles, presets: mockVisual.custom };
      return { ...payload, json: JSON.stringify(payload, null, 2) };
    }
    case 'studio:visuals-import': {
      let parsed: any = null;
      try {
        parsed = JSON.parse(String(args[0] || ''));
      } catch {
        throw new Error('That is not valid JSON');
      }
      const presets = Array.isArray(parsed?.presets) ? parsed.presets : [];
      if (!presets.length && !parsed?.profiles) throw new Error('No presets were found in that file');
      mockVisual = { ...mockVisual, custom: [...mockVisual.custom, ...presets].slice(0, 20) };
      return { store: mockVisualStore(), added: presets.length, profiles: 0 };
    }
    case 'mods:updates-check': {
      const instanceId = String(args[0] || '');
      const instance = (state.instances || []).find((row: any) => row.id === instanceId);
      if (!instance) throw new Error('Pick an instance first');
      return {
        instanceId,
        instanceName: instance.name,
        dir: `/instances/${instanceId}/mods`,
        report: {
          type: 'mods',
          rows: [
            { projectId: 'sodium', title: 'Sodium', currentVersion: '0.5.11', latestVersion: '0.6.5', status: 'outdated', file: 'sodium-fabric-0.5.11.jar' },
            { projectId: 'lithium', title: 'Lithium', currentVersion: '0.14.3', latestVersion: '0.14.3', status: 'current', file: 'lithium-fabric-0.14.3.jar' },
            { projectId: 'ferritecore', title: 'FerriteCore', currentVersion: '7.0.2', latestVersion: '7.1.0', status: 'outdated', file: 'ferritecore-7.0.2.jar' },
            { projectId: 'krypton', title: 'Krypton', currentVersion: '0.2.8', latestVersion: '0.2.8', status: 'current', file: 'krypton-0.2.8.jar' }
          ],
          outdated: 2,
          current: 2,
          unknown: ['my-handmade-mod.jar'],
          checkedAt: Date.now()
        }
      };
    }
    case 'studio:fsr-get':
      return mockFsrStore();
    case 'studio:fsr-save': {
      const [instanceId, settings] = args as [string, Record<string, any>];
      mockFsr = { ...mockFsr, [instanceId]: { ...(mockFsr[instanceId] || {}), ...(settings || {}) } };
      return mockFsrStore();
    }
    case 'studio:animations-get':
      return mockAnimationStore();
    case 'studio:animations-save':
      mockAnimation = { ...mockAnimationStore().current, ...(args[0] || {}) };
      return mockAnimationStore();
    case 'studio:animations-profile': {
      const base = mockAnimationStore().current as Record<string, any>;
      const profiles = { ...(base.profiles || {}) };
      if (args[1]) profiles[args[0]] = args[1];
      else delete profiles[args[0]];
      mockAnimation = { ...base, profiles };
      return mockAnimationStore();
    }
    case 'studio:emotes-get':
      return {
        enabled: true,
        showTitle: true,
        speed: 1,
        slots: ['wave', 'cheer', 'dance', 'bow', 'point', 'clap', 'shrug', 'salute']
      };
    case 'studio:emotes-save':
      return {
        enabled: Boolean((args[0] as any)?.enabled),
        showTitle: (args[0] as any)?.showTitle !== false,
        speed: Number((args[0] as any)?.speed) || 1,
        slots: ((args[0] as any)?.slots || []) as string[]
      };
    case 'studio:crosshair-get':
      return mockCrosshairStore();
    case 'studio:crosshair-save':
      mockCrosshair = { ...mockCrosshairStore().current, ...(args[0] as any) };
      return mockCrosshairStore();
    case 'studio:crosshair-preset':
      return mockCrosshairStore();
    case 'clients:status':
      return { installed: true, message: 'Infinity Client is installed in this instance (preview)' };
    case 'clients:launch':
      state.running = { instanceId: args[0]?.instanceId };
      setTimeout(() => (state.running = null), 4000);
      return { ok: true, pid: 4242, preview: true };
    case 'clients:install-mod':
      return { ready: true, message: 'Infinity Client mod installed', skin: true, cape: true };
    case 'system:info':
      return {
        platform: 'win32',
        arch: 'x64',
        release: '10.0.22631',
        cpuModel: 'Intel Core i5-12400',
        cpuCores: 12,
        memory: { totalMb: 16384, freeMb: 8192, totalGb: 16, freeGb: 8, maxMb: 8192, recommendedMb: 4096, reserveMb: 4096 },
        bedrock: { installed: true, path: 'C:\\Bedrock', note: 'Installed' },
        lanIp: '192.168.1.20',
        gpu: { hasAcceleration: true, hasWebgl2: true, weakForFsr: false, isLegacy: false, description: 'Intel UHD 730' }
      };
    case 'backups:list':
      return [];
    case 'backups:create':
      return { id: 'demo.zip', instanceId: 'demo', instanceName: 'demo', path: 'C:\\demo.zip', sizeBytes: 1024, createdAt: Date.now() };
    case 'backups:delete':
      return true;
    case 'social:session':
      return null;
    case 'social:sign-in':
    case 'social:sign-in-infinity':
    case 'social:send-file':
    case 'social:download-file':
      throw new Error('Social backend not available in browser preview');
    case 'social:sign-out':
      return true;
    case 'social:snapshot':
      return null;
    case 'social:request':
      throw new Error('Social backend not available in browser preview');
    case 'social:respond':
      return { status: 'ok' };
    case 'social:remove':
      return { ok: true };
    case 'social:messages':
      return [];
    case 'social:send':
      throw new Error('Social backend not available in browser preview');
    case 'music:library':
      return mockMusicLibrary();
    case 'music:playlists':
      return [];
    case 'music:playlist-create':
      return { id: 'mock-playlist', name: String(args[0] || 'Playlist'), tracks: [], createdAt: Date.now(), updatedAt: Date.now() };
    case 'music:playlist-delete':
      return [];
    case 'music:playlist-add':
      return { id: String(args[0]), name: '', tracks: [], createdAt: 0, updatedAt: 0 };
    case 'music:playlist-remove':
      return { id: String(args[0]), name: '', tracks: [], createdAt: 0, updatedAt: 0 };
    case 'music:playlist-rename':
      return { id: String(args[0]), name: String(args[1] || ''), tracks: [], createdAt: 0, updatedAt: 0 };
    case 'music:playlist-move':
      return { id: String(args[0]), name: '', tracks: [], createdAt: 0, updatedAt: 0 };
    case 'music:folders-add':
    case 'music:folders-remove':
    case 'music:add-files':
      return mockMusicLibrary();
    case 'music:toggle-favourite':
      return { favourites: [], isFavourite: false };
    case 'music:record-play':
      return { recent: [] };
    case 'music:clear-recent':
      return { recent: [] };
    case 'music:volume':
      return 0.7;
    default:
      return null;
    }
}
