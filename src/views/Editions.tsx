import { useEffect, useState } from 'react';
import { useApp } from '../lib/app-context';
import { call } from '../lib/api';
import { Icon } from '../components/Icons';
import { BedrockStatus } from '../components/BedrockStatus';
import { Spinner } from '../components/Modal';

// Edition marks, drawn as pixel blocks on a 64×64 grid so they read like in-game icons:
// Java Edition is the grass block, Bedrock is the stone block, and Rust is a machined gear.
// Every mark is original vector art, not a copied logo.

const JAVA_ICON = (
  <svg className="edition-mark" viewBox="0 0 64 64" role="img" aria-label="Java Edition">
    {/* grass block: green top, dirt sides, grass lip, pixel speckles */}
    <path d="M32 6 58 19 32 32 6 19z" fill="#63c74d" />
    <path d="M6 19 32 32v26L6 45z" fill="#8b5a2b" />
    <path d="M58 19 32 32v26l26-13z" fill="#6d4420" />
    <path d="M6 19 32 32v6L6 25z" fill="#4fae3c" />
    <path d="M58 19 32 32v6l26-13z" fill="#3f8f2f" />
    <path d="M14 12 24 7l4 2-10 5zM36 8l8 4-6 3-8-4zM40 22l7-3 5 3-7 4z" fill="#7ed957" opacity=".75" />
    <path d="M14 33l5-2v4l-5 2zM24 39l4-2v5l-4 2zM12 42l4-2v4l-4 2zM30 47l6-3v4l-6 3z" fill="#a06a34" />
    <path d="M38 34l5-2v4l-5 3zM46 38l5-3v4l-5 3zM44 43l6-3v4l-6 3z" fill="#573516" />
    <path d="M6 19 32 32l26-13" fill="none" stroke="#2f6b23" strokeWidth="1.4" opacity=".45" />
  </svg>
);

const BEDROCK_ICON = (
  <svg className="edition-mark" viewBox="0 0 64 64" role="img" aria-label="Bedrock Edition">
    {/* bedrock block: dark stone cube with blotchy texture */}
    <path d="M32 6 58 19 32 32 6 19z" fill="#7d7d86" />
    <path d="M6 19 32 32v26L6 45z" fill="#4d4d56" />
    <path d="M58 19 32 32v26l26-13z" fill="#38383f" />
    <path d="M12 12l7-3 5 3-7 3zM30 8l8 4-6 3-8-4zM40 14l6-2 4 3-6 2z" fill="#a3a3ad" opacity=".7" />
    <path d="M12 30l6-3v4l-6 3zM22 36l5-3v5l-5 3zM10 40l5-3v4l-5 3zM30 45l7-4v4l-7 4z" fill="#6a6a74" />
    <path d="M38 32l5-3v4l-5 3zM48 36l5-3v4l-5 3zM42 43l6-3v3l-6 3z" fill="#24242a" />
    <path d="M6 19 32 32l26-13" fill="none" stroke="#1f1f24" strokeWidth="1.4" opacity=".5" />
  </svg>
);

const RUST_ICON = (
  <svg className="edition-mark" viewBox="0 0 64 64" role="img" aria-label="Rust Edition">
    {/* machined gear: eight teeth around a hub */}
    <g transform="translate(32 32)" fill="#e2673b">
      <rect x="-5" y="-30" width="10" height="14" rx="1.5" />
      <rect x="-5" y="-30" width="10" height="14" rx="1.5" transform="rotate(45)" />
      <rect x="-5" y="-30" width="10" height="14" rx="1.5" transform="rotate(90)" />
      <rect x="-5" y="-30" width="10" height="14" rx="1.5" transform="rotate(135)" />
      <rect x="-5" y="-30" width="10" height="14" rx="1.5" transform="rotate(180)" />
      <rect x="-5" y="-30" width="10" height="14" rx="1.5" transform="rotate(225)" />
      <rect x="-5" y="-30" width="10" height="14" rx="1.5" transform="rotate(270)" />
      <rect x="-5" y="-30" width="10" height="14" rx="1.5" transform="rotate(315)" />
      <circle r="21" />
    </g>
    <circle cx="32" cy="32" r="10" fill="#2a1208" />
    <circle cx="32" cy="32" r="4" fill="#f8b48c" />
    <path d="M32 12a20 20 0 0 1 14 6l-5 5a13 13 0 0 0-9-4z" fill="#f4905f" opacity=".8" />
  </svg>
);

const HORIZON_ICON = (
  <svg className="icon-mark" viewBox="0 0 64 64" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round">
    <path d="M8 56 L20 12 L44 12 L56 56 Z" />
    <path d="M20 12 L44 12" opacity="0.5" />
    <path d="M26 28 L38 28" opacity="0.6" />
    <path d="M22 40 L42 40" opacity="0.6" />
    <circle cx="32" cy="40" r="3" fill="currentColor" stroke="none" />
  </svg>
);

const EDITIONS = [
  {
    id: 'java',
    name: 'Minecraft: Java Edition',
    kind: 'Java Edition (Java-only)',
    status: 'supported',
    accent: 'java',
    clientKind: 'Java-only — not compatible with Bedrock',
    icon: JAVA_ICON,
    blurb:
      'Fully supported. Any version from 1.0 to the newest snapshot, every mod loader, offline and Microsoft accounts, skins, capes and content from Modrinth and CurseForge.',
    detail: 'Launch · Installs · Mods · Worlds · Skins',
  },
  {
    id: 'bedrock',
    name: 'Minecraft: Bedrock Edition',
    kind: 'Bedrock Edition',
    status: 'supported',
    accent: 'bedrock',
    icon: BEDROCK_ICON,
    blurb:
      'Supported on Windows. Infinity detects your Bedrock installation (Microsoft Store, trial, or standalone) and can launch it. Bedrock is a separate game engine from Java Edition — it does not support Java mods, skins from this launcher, or offline accounts.',
    detail: 'Detects · Launches · Worlds folder · Telemetry (replay, FPS, CPS, keystrokes — estimated, not engine readings)',
    hasStatus: true,
    clientKind: 'Bedrock-compatible',
  },
  {
    id: 'rust',
    name: 'Minecraft Rust Edition (Horizon)',
    kind: 'Rust Edition',
    status: 'supported',
    accent: 'rust',
    icon: RUST_ICON,
    blurb:
      'Supported via Horizon — a Rust rewrite of the Minecraft Java client. Horizon uses your own Minecraft: Java Edition files and provides an optimized renderer. Install Horizon from the releases, prepare the game files, and launch from Infinity.',
    detail: 'Horizon Launch API · Requires Minecraft: Java Edition',
  },
];

interface HorizonStatus {
  installed: boolean;
  buildTag?: string;
  mcVersion?: string;
  prepareStatus?: 'ready' | 'stale' | 'missing';
  prepareDir?: string;
  error?: string;
}

interface HorizonBuildRow {
  tag: string;
  mcVersion?: string;
  publishedAt?: string;
}

/**
 * The Rust Edition controls. Without a build there is nothing to launch, so this panel shows the
 * builds the launcher can install, the Prepare step and the launch button in one place.
 */
function HorizonPanel() {
  const { state, run, notify } = useApp();
  const [status, setStatus] = useState<HorizonStatus | null>(null);
  const [releases, setReleases] = useState<HorizonBuildRow[]>([]);
  const [platform, setPlatform] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [pick, setPick] = useState('');
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState<string | null>(null);

  const load = async () => {
    try {
      const current = await call<HorizonStatus>('horizon:status');
      setStatus(current);
    } catch (err) {
      setError((err as Error).message);
    }
    try {
      const list = await call<{ releases: HorizonBuildRow[]; platform?: string; error?: string }>(
        'horizon:releases'
      );
      setReleases(list?.releases || []);
      setPlatform(list?.platform || '');
      if (list?.error) setError(list.error);
      setPick((prev) => prev || list?.releases?.[0]?.tag || '');
    } catch (err) {
      setError((err as Error).message);
    }
    setLoading(false);
  };

  useEffect(() => {
    load();
  }, []);

  const install = async () => {
    const tag = pick || releases[0]?.tag;
    if (!tag) return;
    setBusy('Installing the build');
    const res = await run('Installing Horizon build', () => call('horizon:install', tag));
    if (res) notify('success', `Horizon ${res.buildTag || tag} installed`);
    setBusy(null);
    await load();
  };

  const prepare = async () => {
    setBusy('Preparing game files');
    const res = await run('Preparing Horizon files', () => call('horizon:prepare'));
    if (res) notify('success', 'Horizon files are ready');
    setBusy(null);
    await load();
  };

  const launch = async () => {
    setBusy('Launching Rust Edition');
    // Horizon crashes on legacy GPUs (e.g. Intel HD Graphics 2500). Fall back to Java Edition there.
    let legacy = false;
    try { legacy = await call<boolean>('system:legacy-gpu-for-horizon'); } catch { legacy = false; }
    if (legacy) {
      setBusy(null);
      notify('info', 'Rust Edition needs a newer GPU on this PC. Launching Java Edition instead.');
      const javaInstance = state.instances.find((i) => i.loader !== 'horizon' && i.instanceType !== 'bedrock');
      if (javaInstance) {
        const res = await run('Launching Java Edition', () => call('instances:play', javaInstance.id));
        if (res) notify('success', 'Java Edition is starting — check the console');
      } else {
        notify('error', 'No Java Edition instance found. Create one first.');
      }
      return;
    }
    const existing = state.instances.find((i) => i.loader === 'horizon' || i.instanceType === 'horizon');
    let id = existing?.id;
    if (!id) {
      const created = await run('Creating the Rust Edition instance', () =>
        call<any>('instances:create', {
          name: `Rust Edition (${status?.buildTag || 'Horizon'})`,
          mcVersion: status?.mcVersion || '',
          loader: 'horizon',
          instanceType: 'horizon',
          memoryMb: state.settings.memoryMb,
          horizonBuild: status?.buildTag
        })
      );
      id = created?.id;
    }
    if (id) {
      const res = await run('Launching Rust Edition', () => call('instances:play', id));
      if (res) {
        notify(
          'success',
          'Rust Edition is starting — the launcher picks Vulkan or OpenGL automatically. Check the console for the line that says which one it used.'
        );
      }
    }
    setBusy(null);
  };

  const prepared = status?.installed && status.prepareStatus === 'ready';

  return (
    <section className="hz-panel">
      <div className="hz-head">
        <span className="hz-mark">{HORIZON_ICON}</span>
        <div>
          <strong>Minecraft Rust Edition</strong>
          <small>Horizon {status?.buildTag ? `· ${status.buildTag}` : '· no build installed'}</small>
        </div>
        <span className={`hz-state ${prepared ? 'ok' : status?.installed ? 'warn' : ''}`}>
          {prepared ? 'Ready to play' : status?.installed ? 'Needs prep' : 'Not installed'}
        </span>
      </div>

      <div className="hz-steps">
        <div className={`hz-step ${status?.installed ? 'done' : ''}`}>
          <b>1</b>
          <div>
            <strong>Install a Horizon build</strong>
            <small>{status?.installed ? `Installed ${status.buildTag || ''}` : 'Download the newest build for this PC'}</small>
            {!status?.installed && (
              <div className="hz-actions">
                {releases.length > 0 && (
                  <select value={pick} onChange={(e) => setPick(e.target.value)}>
                    {releases.map((row) => (
                      <option key={row.tag} value={row.tag}>
                        {row.tag}
                        {row.mcVersion ? ` · MC ${row.mcVersion}` : ''}
                      </option>
                    ))}
                  </select>
                )}
                <button className="primary small" onClick={install} disabled={!!busy || (!pick && !releases.length)}>
                  {busy === 'Installing the build' ? <Spinner size={13} /> : <Icon.Play size={13} />} Install
                </button>
              </div>
            )}
          </div>
        </div>

        <div className={`hz-step ${prepared ? 'done' : ''}`}>
          <b>2</b>
          <div>
            <strong>Prepare the game files</strong>
            <small>
              {prepared
                ? 'Files checked and ready'
                : status?.prepareStatus === 'stale'
                  ? 'Files are older than the build — prepare again'
                  : 'Reads your Minecraft files once, then prepares Horizon'}
            </small>
            {status?.installed && !prepared && (
              <div className="hz-actions">
                <button className="ghost small" onClick={prepare} disabled={!!busy}>
                  {busy === 'Preparing game files' ? <Spinner size={13} /> : <Icon.Refresh size={13} />} Prepare files
                </button>
              </div>
            )}
          </div>
        </div>

        <div className={`hz-step ${prepared ? '' : 'locked'}`}>
          <b>3</b>
          <div>
            <strong>Launch Rust Edition</strong>
            <small>Plays with the selected account; offline accounts play single-player.</small>
            <div className="hz-actions">
              <button className="primary small" onClick={launch} disabled={!status?.installed || !!busy}>
                {busy === 'Launching Rust Edition' ? <Spinner size={13} /> : <Icon.Play size={13} />} Launch
              </button>
              <button className="ghost small" onClick={() => call('horizon:open-folder')}>
                <Icon.Folder size={13} /> Open folder
              </button>
            </div>
          </div>
        </div>
      </div>

      {loading && <p className="hz-note"><Spinner size={12} /> Reading the build list…</p>}
      {error && <p className="hz-note warn">{error}</p>}
      {!loading && !error && platform && (
        <p className="hz-note">Builds for {platform}. Horizon needs Minecraft: Java Edition files on this PC.</p>
      )}
    </section>
  );
}

export function EditionsView() {
  const { setPage, notify, state } = useApp();
  const javaInstances = state.instances.filter((i) => i.loader !== 'horizon' && i.instanceType !== 'bedrock');
  const horizonInstances = state.instances.filter((i) => i.loader === 'horizon');
  const bedrockInstances = state.instances.filter((i) => i.instanceType === 'bedrock');

  const playJava = () => {
    if (javaInstances.length) {
      setPage('instances');
    } else {
      call('app:external', 'https://www.minecraft.net/en-us/download').catch(() => {});
    }
  };

  const playHorizon = async () => {
    if (horizonInstances.length) {
      setPage('instances');
      return;
    }
    try {
      const builds = await call<{ releases: any[]; platform: string; error?: string }>('horizon:releases');
      if (!builds?.releases?.length) {
        call('app:external', 'https://playhorizon.dev').catch(() => {});
        return;
      }
      const latest = builds.releases[0];
      // Tell the user what the launcher picked before it starts the game.
      try {
        const flags = await call<any>('system:info');
        const gpu = flags?.gpu;
        const api =
          gpu?.hasWebgl2 && gpu?.hasAcceleration && !gpu?.isLegacy ? 'Vulkan' : 'OpenGL';
        notify(
          'info',
          `${api} will be used for Rust Edition (${gpu?.description || 'unknown GPU'}). The launcher re-checks the GPU when you press Play.`
        );
      } catch { /* the log line also says which one is used */ }
      const installed = await call<{ buildTag: string; mcVersion?: string }>('horizon:install', latest.tag);
      notify('success', `Horizon ${installed.buildTag || latest.tag} installed`);
      // Make the Rust Edition instance that plays this build, so Play is one click away.
      await call('instances:create', {
        name: `Rust Edition (${installed.buildTag || latest.tag})`,
        mcVersion: installed.mcVersion || '',
        loader: 'horizon',
        instanceType: 'horizon',
        memoryMb: state.settings.memoryMb,
        horizonBuild: latest.tag
      }).catch(() => null);
      setPage('instances');
    } catch {
      call('app:external', 'https://playhorizon.dev').catch(() => {});
    }
  };

  const playBedrock = () => {
    if (bedrockInstances.length) {
      setPage('instances');
      return;
    }
    call('bedrock:play').catch(() => {});
  };

  const playBedrockTelemetry = () => {
    // Telemetry is started automatically with a Bedrock session by the overlay host.
    call('bedrock:telemetry-start').catch(() => {});
  };

  return (
    <div className="page">
      <div className="page-head">
        <div>
          <h1>Editions</h1>
          <p className="muted">What Infinity can and cannot launch — each edition on its own terms.</p>
        </div>
      </div>

      <div className="editions-layout">
        <div className="edition-grid ed-grid">
          {EDITIONS.map((edition) => (
            <article key={edition.id} className={`edition-card ed-card ${edition.status} ${edition.accent}`}>
              <header className="ed-head">
                <span className={`ed-badge ${edition.accent}`}>{edition.icon}</span>
                <div className="ed-titles">
                  <small>{edition.kind}</small>
                  <strong>{edition.name}</strong>
                </div>
                <span className={`ed-state ${edition.status === 'supported' ? 'ok' : 'warn'}`}>
                  {edition.status === 'supported' ? 'Supported' : 'Not supported'}
                </span>
              </header>
              <p className="ed-blurb">{edition.blurb}</p>
              {edition.clientKind && <span className="ed-compat">{edition.clientKind}</span>}
              {edition.id === 'bedrock' && <BedrockStatus />}
              <div className="ed-foot">
                <span className="ed-tags">{edition.detail}</span>
                {edition.id === 'java' ? (
                  <button className="primary small" onClick={playJava}>
                    <Icon.Play size={13} /> {javaInstances.length ? 'Open instances' : 'Get Minecraft'}
                  </button>
                ) : edition.id === 'bedrock' ? (
                  <button className="primary small" onClick={playBedrock}>
                    <Icon.Play size={13} /> {bedrockInstances.length ? 'Open instance' : 'Launch Bedrock'}
                  </button>
                ) : edition.id === 'rust' ? (
                  <button className="primary small" onClick={playHorizon}>
                    <Icon.Play size={13} /> {horizonInstances.length ? 'Open instance' : 'Install + launch'}
                  </button>
                ) : null}
              </div>
            </article>
          ))}
        </div>

        <HorizonPanel />

        <section className="feature-card">
          <div className="obs-head" style={{ paddingBottom: 10, borderBottom: '1px solid var(--line)' }}>
            <Icon.Cube size={14} />
            <span>Feature coverage</span>
          </div>
          <ul className="feature-list">
            <li><Icon.Check size={14} /> All Java versions — release, snapshot, alpha &amp; beta</li>
            <li><Icon.Check size={14} /> Fabric, Quilt, Forge and NeoForge installers</li>
            <li><Icon.Check size={14} /> Per-instance memory, JVM args and isolated folders</li>
            <li><Icon.Check size={14} /> Offline accounts and Microsoft device-code sign-in</li>
            <li><Icon.Check size={14} /> Skin &amp; cape library with live Mojang lookups</li>
            <li><Icon.Check size={14} /> Modrinth mods, packs, shaders, packs &amp; plugins</li>
            <li><Icon.Check size={14} /> CurseForge browsing with your own API key</li>
            <li><Icon.Check size={14} /> One-click performance packs (Sodium, Lithium, FerriteCore…)</li>
            <li><Icon.Check size={14} /> Bedrock detection, launch and worlds folder</li>
            <li><Icon.Check size={14} /> Record Studio HUD with session journals</li>
          </ul>
        </section>
      </div>
    </div>
  );
}
