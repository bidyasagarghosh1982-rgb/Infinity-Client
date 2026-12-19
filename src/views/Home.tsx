import { useCallback, useEffect, useState } from 'react';
import heroArt from '../assets/hero.jpg';
import { useApp } from '../lib/app-context';
import { call, formatNumber, relativeTime } from '../lib/api';
import { Icon } from '../components/Icons';
import { SkinHead } from '../components/SkinRender';
import type { Instance, Loader, ModrinthHit, ProjectType } from '../lib/types';

function loaderGradient(loader: string): string {
  switch (loader) {
    case 'fabric':
      return 'linear-gradient(140deg,#f5c542,#c98f18)';
    case 'quilt':
      return 'linear-gradient(140deg,#b06ef5,#6d33c7)';
    case 'forge':
      return 'linear-gradient(140deg,#4a7bd8,#274a94)';
    case 'neoforge':
      return 'linear-gradient(140deg,#f08a3c,#b8511a)';
    default:
      return 'linear-gradient(140deg,#5eead4,#22a3a3)';
  }
}

export function InstanceTile({ instance, size = 'md' }: { instance: Instance; size?: 'sm' | 'md' | 'lg' }) {
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setFailed(false);
  }, [instance.icon]);

  const showImage = !!instance.icon && !failed;

  return (
    <div
      className={`instance-tile ${size} ${showImage ? 'has-icon' : ''}`}
      style={{ background: showImage ? undefined : loaderGradient(instance.loader) }}
    >
      {showImage ? (
        <img src={instance.icon} alt="" onError={() => setFailed(true)} />
      ) : (
        <span className="tile-letters">{instance.name.slice(0, 2).toUpperCase()}</span>
      )}
    </div>
  );
}

const MOD_TABS: { id: ProjectType; label: string }[] = [
  { id: 'mod', label: 'Mods' },
  { id: 'resourcepack', label: 'Resource Packs' },
  { id: 'shader', label: 'Shaders' },
  { id: 'modpack', label: 'Modpacks' },
  { id: 'plugin', label: 'Plugins' },
  { id: 'datapack', label: 'Data Packs' }
];

interface Preset {
  key: string;
  title: string;
  sub: string;
  loader: Loader;
  version?: string;
  tone: string;
}

export function HomeView() {
  const { state, setPage, run, notify } = useApp();
  const [java, setJava] = useState<{ ok: boolean; major: number | null } | null>(null);
  const [latest, setLatest] = useState('1.21.1');
  const [sys, setSys] = useState<any>(null);
  const [perf, setPerf] = useState<any>(null);
  const [modTab, setModTab] = useState<ProjectType>('mod');
  const [hits, setHits] = useState<ModrinthHit[]>([]);
  const [hitBusy, setHitBusy] = useState<string | null>(null);
  const [busyPreset, setBusyPreset] = useState<string | null>(null);

  const instances = state.instances;
  const selected = instances.find((i) => i.id === state.selectedInstanceId) || instances[0] || null;
  const account = state.accounts.find((a) => a.id === state.activeAccountId);
  const running = state.running;
  const recentlyPlayed = [...instances]
    .filter((i) => i.lastPlayed != null)
    .sort((a, b) => (b.lastPlayed ?? 0) - (a.lastPlayed ?? 0))
    .slice(0, 5);

  const downloads = state.downloads || [];

  const loaderLabelLoc = (loader: string): string => loader === 'vanilla' ? 'Vanilla' : loader.charAt(0).toUpperCase() + loader.slice(1);

  useEffect(() => {
    call('java:check').then((res: any) => setJava(res)).catch(() => setJava(null));
    call('system:info').then(setSys).catch(() => setSys(null));
    call<{ versions: { id: string; type: string }[] }>('app:versions')
      .then((d) => {
        const release = d.versions.find((v) => v.type === 'release');
        if (release) setLatest(release.id);
      })
      .catch(() => {});
    const samplePerf = () => call('perf:sample').then(setPerf).catch(() => {});
    samplePerf();
    const timer = window.setInterval(samplePerf, 5000);
    return () => window.clearInterval(timer);
  }, []);

  const target = selected;
  const browseLoader = target && target.loader !== 'vanilla' ? target.loader : 'fabric';
  const browseVersion = target?.mcVersion || latest;

  useEffect(() => {
    let live = true;
    const type = modTab;
    call<{ hits: ModrinthHit[] }>('modrinth:search', {
      query: type === 'mod' ? 'performance' : '',
      type,
      index: 'downloads',
      limit: 12,
      loader: type === 'mod' || type === 'modpack' ? browseLoader : '',
      gameVersion: type === 'plugin' || type === 'datapack' ? '' : browseVersion
    })
      .then((data) => {
        if (!live) return;
        setHits((data.hits || []).filter((h) => h.icon_url).slice(0, 4));
      })
      .catch(() => live && setHits([]));
    return () => {
      live = false;
    };
  }, [modTab, browseLoader, browseVersion]);

  const installHit = async (hit: ModrinthHit) => {
    if (!target) {
      notify('error', 'Create an instance first, then install straight from here');
      setPage('instances');
      return;
    }
    setHitBusy(hit.project_id);
    const res = await run(`Installing ${hit.title}`, () =>
      call('modrinth:install', { instanceId: target.id, slug: hit.slug, type: modTab })
    );
    setHitBusy(null);
    if (res) notify('success', `${hit.title} installed into ${target.name}`);
  };

  const presets: Preset[] = [
    { key: 'release', title: 'Latest Release', sub: `Minecraft ${latest}`, loader: 'vanilla', version: latest, tone: 'green' },
    { key: 'fabric', title: 'Fabric', sub: `${latest} · Sodium ready`, loader: 'fabric', version: latest, tone: 'amber' },
    { key: 'forge', title: 'Forge', sub: '1.20.1 · modded', loader: 'forge', version: '1.20.1', tone: 'blue' },
    { key: 'bmc', title: 'Modpack', sub: 'Better MC · CurseForge', loader: 'vanilla', tone: 'pink' }
  ];

  const findPreset = useCallback(
    (preset: Preset): Instance | undefined => {
      if (preset.key === 'bmc') {
        return instances.find((i) => i.name.toLowerCase().includes('better mc'));
      }
      return instances.find((i) => i.loader === preset.loader && i.mcVersion === preset.version);
    },
    [instances]
  );

  const playPreset = async (preset: Preset) => {
    if (preset.key === 'bmc') {
      setPage('modpacks');
      return;
    }
    if (!account) {
      notify('error', 'Create an offline account or sign in with Microsoft first');
      setPage('accounts');
      return;
    }
    setBusyPreset(preset.key);
    let instance = findPreset(preset);
    if (!instance) {
      instance = await run(`Creating ${preset.title}`, () =>
        call<Instance>('instances:create', {
          name: preset.key === 'release' ? 'Minecraft' : preset.title,
          mcVersion: preset.version,
          loader: preset.loader,
          memoryMb: state.settings.memoryMb,
          optimized: true
        })
      );
    } else {
      await call('state:update', { selectedInstanceId: instance.id }).catch(() => {});
    }
    if (instance) {
      const res = await run(`Launching ${instance.name}`, () => call('instances:play', instance.id));
      if (res) notify('success', `${instance.name} is starting — check the console`);
    }
    setBusyPreset(null);
  };

  const playSelected = async () => {
    if (!selected) {
      setPage('instances');
      return;
    }
    if (!account) {
      notify('error', 'Create an offline account or sign in with Microsoft first');
      setPage('accounts');
      return;
    }
    const res = await run(`Launching ${selected.name}`, () => call('instances:play', selected.id));
    if (res) notify('success', `${selected.name} is starting — check the console`);
  };

  const openModsFolder = async () => {
    if (!selected) {
      notify('error', 'Create an instance first');
      setPage('instances');
      return;
    }
    await call('instances:open-folder', selected.id).catch(() => {});
  };

  const external = (url: string) => call('app:external', url).catch(() => {});

  return (
    <div className="page home dashboard">
      <header className="dash-header">
        <div className="dash-header-copy">
          <h1>Dashboard</h1>
          <p>
            Welcome back! · {instances.length} instance{instances.length === 1 ? '' : 's'}
          </p>
        </div>
        <div className="dash-header-actions">
          <button className="ghost small" onClick={() => setPage('instances')}>
            <Icon.Layers size={13} /> Instances
          </button>
          <button className="ghost small" onClick={() => setPage('settings')}>
            <Icon.Gear size={13} /> Settings
          </button>
        </div>
      </header>

      <div className="dash-grid">
        <section className="dash-card dash-quick-launch">
          <div className="dash-card-head">
            <h2>Quick Launch</h2>
            <button className="ghost small" onClick={() => setPage('instances')}>
              View All <Icon.Link size={13} />
            </button>
          </div>
          <div className="quick-row">
            {presets.map((preset) => {
              const existing = findPreset(preset);
              const art = existing?.icon ? (
                <img src={existing.icon} alt="" />
              ) : preset.key === 'bmc' ? (
                <span className="quick-badge">BMC</span>
              ) : null;
              return (
                <div key={preset.key} className="quick-tile">
                  {art && <div className={`quick-art ${preset.tone}`}>{art}</div>}
                  <div className="quick-text">
                    <strong>{preset.title}</strong>
                    <span>{preset.sub}</span>
                  </div>
                  <button
                    className="primary block"
                    disabled={!!running || busyPreset === preset.key}
                    onClick={() => playPreset(preset)}
                  >
                    {busyPreset === preset.key ? 'WORKING…' : preset.key === 'bmc' ? 'Browse' : 'Play'}
                  </button>
                </div>
              );
            })}
            <button className="quick-tile create" onClick={() => setPage('instances')}>
              <div className="quick-art dashed">
                <Icon.Plus size={20} />
              </div>
              <div className="quick-text">
                <strong>Custom Instance</strong>
                <span>Pick version and loader</span>
              </div>
              <span className="quick-create">
                <Icon.Plus size={13} /> Create
              </span>
            </button>
          </div>
        </section>

        <section className="dash-card dash-account">
          <div className="dash-card-head">
            <h2>Account</h2>
            <button className="icon-btn" onClick={() => setPage('accounts')} aria-label="Account settings">
              <Icon.Gear size={15} />
            </button>
          </div>
          <div className="side-account">
            {account ? (
              account.localSkin ? (
                <SkinHead src={account.localSkin} size={44} className="side-avatar" />
              ) : (
                <img
                  className="side-avatar"
                  src={`https://mc-heads.net/avatar/${account.uuid.replace(/-/g, '')}/96`}
                  alt=""
                />
              )
            ) : (
              <span className="side-avatar placeholder">
                <Icon.User size={22} />
              </span>
            )}
            <div>
              <strong>{account ? account.name : 'Not signed in'}</strong>
              <span className="dim">
                <i className={account ? 'status-dot on' : 'status-dot'} />
                {account ? (account.type === 'microsoft' ? 'Microsoft account' : 'Offline Account') : 'No account'}
              </span>
            </div>
          </div>
          <div className="side-account-actions">
            <button className="ghost small" onClick={() => setPage('skins')}>
              <Icon.Shirt size={13} /> Change Skin
            </button>
            <button className="ghost small" onClick={() => setPage('accounts')}>
              <Icon.User size={13} /> Manage
            </button>
          </div>
          {selected && (
            <p className="side-hint">
              Playing <strong>{selected.name}</strong> · {selected.mcVersion} · {selected.memoryMb / 1024} GB
              {selected.lastPlayed ? ` · played ${relativeTime(selected.lastPlayed)}` : ''}
            </p>
          )}
        </section>

        <section className="dash-card dash-recent wide2">
          <div className="dash-card-head">
            <h2>Recently Played</h2>
            {recentlyPlayed.length > 0 && (
              <button className="ghost small" onClick={() => setPage('instances')}>
                View All <Icon.Link size={13} />
              </button>
            )}
          </div>
          {recentlyPlayed.length === 0 ? (
            <span className="muted small-text">No instances played yet.</span>
          ) : (
            <div className="recent-row">
              {recentlyPlayed.map((i) => (
                <button
                  key={i.id}
                  className="ghost block recent-tile"
                  onClick={() => call('state:update', { selectedInstanceId: i.id }).then(() => setPage('instances')).catch(() => {})}
                >
                  <div className="recent-art">
                    {i.icon ? <img src={i.icon} alt="" /> : <Icon.Cube size={20} />}
                  </div>
                  <div className="recent-text">
                    <strong>{i.name}</strong>
                    <span className="dim">{i.mcVersion} · {loaderLabelLoc(i.loader)}</span>
                  </div>
                </button>
              ))}
            </div>
          )}
        </section>

        <section className="dash-card dash-system">
          <div className="dash-card-head">
            <h2>System & Performance</h2>
            <button className="ghost small" onClick={() => setPage('performance')}>
              Details <Icon.Link size={13} />
            </button>
          </div>
          <div className="sys-list">
            <div><dt>CPU</dt><dd>{perf ? `${perf.cpuPercent}% · ${perf.cores} cores` : '…'}</dd></div>
            <div><dt>RAM</dt><dd>{perf ? `${perf.ramUsedMb} / ${perf.ramTotalMb} MB` : '…'}</dd></div>
            <div><dt>Launcher RAM</dt><dd>{perf ? `${perf.launcherMemMb} MB` : '…'}</dd></div>
            <div><dt>Java</dt><dd>{java ? (java.ok ? `Java ${java.major}` : 'Not found') : '…'}</dd></div>
            <div><dt>OS</dt><dd>{sys ? `${sys.platform} ${sys.release}` : '…'}</dd></div>
            <div><dt>GPU</dt><dd>{sys?.gpu?.description || '…'}</dd></div>
          </div>
        </section>

        <section className="dash-card dash-actions">
          <div className="dash-card-head">
            <h2>Quick Actions</h2>
          </div>
          <div className="side-actions">
            <button className="primary block" onClick={playSelected} disabled={!!running}>
              <Icon.Play size={15} /> {running ? 'Running…' : 'Launch Game'}
            </button>
            <button className="ghost block" onClick={() => setPage('instances')}>
              <Icon.Plus size={15} /> Create Instance
            </button>
            <button className="ghost block" onClick={() => setPage('servers')}>
              <Icon.Server size={15} /> Host Server
            </button>
            <button className="ghost block" onClick={openModsFolder}>
              <Icon.Folder size={15} /> Open Mods Folder
            </button>
            <button className="ghost block" onClick={() => setPage('browse')}>
              <Icon.Compass size={15} /> Browse Mods
            </button>
          </div>
        </section>

        <section className="dash-card dash-activity">
          <div className="dash-card-head">
            <h2>Recent Activity</h2>
            <button className="ghost small" onClick={() => setPage('instances')}>
              View All <Icon.Link size={13} />
            </button>
          </div>
          {downloads.length === 0 ? (
            <span className="muted small-text">No recent downloads.</span>
          ) : (
            <ul className="activity-list">
              {downloads.slice(0, 6).map((d: any) => (
                <li key={d.id}>
                  <Icon.Download size={13} />
                  <span className="activity-title">{d.title}</span>
                  <span className="activity-meta">{relativeTime(d.at)}</span>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section className="dash-card dash-browse wide">
          <div className="dash-card-head">
            <h2>Browse Mods</h2>
            <div className="h-head-actions">
              <span className="source-pill modrinth">Modrinth</span>
              <button className="ghost small" onClick={() => setPage('browse')}>
                View More <Icon.Link size={13} />
              </button>
            </div>
          </div>
          <div className="h-tabs">
            {MOD_TABS.map((tab) => (
              <button
                key={tab.id}
                className={modTab === tab.id ? 'active' : ''}
                onClick={() => setModTab(tab.id)}
              >
                {tab.label}
              </button>
            ))}
          </div>
          <div className="mod-row">
            {hits.length === 0 && <span className="muted small-text">Loading projects…</span>}
            {hits.map((hit) => (
              <article key={hit.project_id} className="mod-card">
                <header>
                  <span className="mod-icon">
                    {hit.icon_url ? <img src={hit.icon_url} alt="" /> : <Icon.Cube size={18} />}
                  </span>
                  <div>
                    <strong>{hit.title}</strong>
                    <span className="dim">by {hit.author}</span>
                  </div>
                </header>
                <p>{hit.description}</p>
                <div className="mod-meta">
                  <span>
                    <Icon.Download size={12} /> {formatNumber(hit.downloads)}
                  </span>
                  <span>
                    <Icon.Check size={12} /> {formatNumber(hit.follows)}
                  </span>
                </div>
                <button className="primary block" disabled={hitBusy === hit.project_id} onClick={() => installHit(hit)}>
                  {hitBusy === hit.project_id ? 'Installing…' : 'Install'}
                </button>
              </article>
            ))}
          </div>
        </section>
      </div>
    </div>
  );
}