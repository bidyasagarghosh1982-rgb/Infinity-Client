import { useEffect, useMemo, useState } from 'react';
import { useApp } from '../lib/app-context';
import { call, loaderLabel, relativeTime } from '../lib/api';
import { Icon } from '../components/Icons';
import { BedrockStatus } from '../components/BedrockStatus';
import { Modal, Spinner } from '../components/Modal';
import { InstanceTile } from './Home';
import type { Instance, Loader, LoaderVersion, VersionInfo } from '../lib/types';

const LOADERS: { id: Loader; label: string; hint: string }[] = [
  { id: 'vanilla', label: 'Vanilla', hint: 'No mods' },
  { id: 'fabric', label: 'Fabric', hint: 'Fast, modern' },
  { id: 'quilt', label: 'Quilt', hint: 'Fabric fork' },
  { id: 'forge', label: 'Forge', hint: 'Classic mods' },
  { id: 'neoforge', label: 'NeoForge', hint: 'Modern Forge' },
  { id: 'horizon', label: 'Horizon', hint: 'Rust Edition' }
];

/** Preset instance icons: small inline SVGs, so they render anywhere and cost a few hundred bytes. */
function presetIcon(from: string, to: string, label: string): string {
  const svg =
    `<svg xmlns="http://www.w3.org/2000/svg" width="128" height="128" viewBox="0 0 128 128">` +
    `<defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1">` +
    `<stop offset="0" stop-color="${from}"/><stop offset="1" stop-color="${to}"/></linearGradient></defs>` +
    `<rect width="128" height="128" rx="28" fill="url(#g)"/>` +
    `<text x="64" y="68" font-family="Segoe UI, Arial, sans-serif" font-size="44" font-weight="700" ` +
    `fill="#ffffff" fill-opacity="0.94" text-anchor="middle" dominant-baseline="middle">${label}</text></svg>`;
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}

const ICON_PRESETS: { id: string; label: string; src: string }[] = [
  { id: 'grass', label: 'Grass', src: presetIcon('#5eead4', '#15803d', 'GR') },
  { id: 'diamond', label: 'Diamond', src: presetIcon('#67e8f9', '#0e7490', 'DM') },
  { id: 'nether', label: 'Nether', src: presetIcon('#fb923c', '#b91c1c', 'NT') },
  { id: 'end', label: 'End', src: presetIcon('#c084fc', '#4c1d95', 'EN') },
  { id: 'forge', label: 'Forge', src: presetIcon('#93c5fd', '#1d4ed8', 'FG') },
  { id: 'fabric', label: 'Fabric', src: presetIcon('#fde68a', '#b45309', 'FB') },
  { id: 'pvp', label: 'PvP', src: presetIcon('#fda4af', '#9f1239', 'PV') },
  { id: 'speed', label: 'Speed', src: presetIcon('#fcd34d', '#d97706', 'SP') }
];

const INSTANCE_TYPES: { id: 'java' | 'bedrock' | 'horizon'; label: string; hint: string }[] = [
  { id: 'java', label: 'Java Edition', hint: 'Mods, skins, all versions' },
  { id: 'bedrock', label: 'Bedrock Edition', hint: 'Windows, cross-play' },
  { id: 'horizon', label: 'Rust Edition', hint: 'Horizon launcher' }
];

export function InstancesView() {
  const { state, run, notify, refresh } = useApp();
  const [creating, setCreating] = useState(false);
  const [editing, setEditing] = useState<Instance | null>(null);
  const [query, setQuery] = useState('');

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return state.instances;
    return state.instances.filter(
      (i) => i.name.toLowerCase().includes(q) || i.mcVersion.includes(q) || i.loader.includes(q)
    );
  }, [state.instances, query]);

  const setSelected = (id: string) => call('state:update', { selectedInstanceId: id }).then(() => refresh());

  const play = async (instance: Instance) => {
    await setSelected(instance.id);
    let message: string;
    if (instance.loader === 'horizon') {
      message = `${instance.name} (Horizon) is starting`;
    } else if (instance.instanceType === 'bedrock') {
      message = `${instance.name} (Bedrock) is launching`;
    } else {
      message = `${instance.name} is starting`;
    }
    const res = await run(`Launching ${instance.name}`, () => call('instances:play', instance.id));
    if (res) notify('success', message);
  };

  return (
    <div className="page instances-page">
      <div className="page-head">
        <div>
          <h1>
            Instances
            {state.instances.length > 0 && <span className="count-pill">{state.instances.length}</span>}
          </h1>
          <p className="muted">Every version, every loader, fully isolated mod folders.</p>
        </div>
        <div className="page-head-actions">
          <label className="search">
            <Icon.Search size={15} />
            <input
              placeholder="Search instances"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
          </label>
          <button className="primary" onClick={() => setCreating(true)}>
            <Icon.Plus size={16} /> New instance
          </button>
        </div>
      </div>

      {filtered.length === 0 ? (
        <div className="panel big-empty">
          <Icon.Layers size={34} />
          <strong>
            {state.instances.length === 0 ? 'No instances yet' : `No instance matches “${query.trim()}”`}
          </strong>
          <p>
            {state.instances.length === 0
              ? 'Create one and Infinity will download the client, libraries and assets for you.'
              : 'Try a different name, Minecraft version or loader.'}
          </p>
          {state.instances.length === 0 ? (
            <button className="primary" onClick={() => setCreating(true)}>
              <Icon.Plus size={16} /> Create instance
            </button>
          ) : (
            <button className="ghost" onClick={() => setQuery('')}>
              Clear search
            </button>
          )}
        </div>
      ) : (
        <div className="instance-grid">
          {filtered.map((instance) => (
            <div
              key={instance.id}
              className={`instance-card ${instance.id === state.selectedInstanceId ? 'selected' : ''}`}
              role="button"
              tabIndex={0}
              aria-pressed={instance.id === state.selectedInstanceId}
              onClick={() => setSelected(instance.id)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  setSelected(instance.id);
                }
              }}
            >
              <div className="instance-card-top">
                <InstanceTile instance={instance} />
                <div className="instance-card-title">
                  <strong>{instance.name}</strong>
                  <div className="chips">
                    <span className="chip">{instance.mcVersion}</span>
                    <span className={`chip loader-${instance.loader}`}>{loaderLabel(instance.loader)}</span>
                  </div>
                </div>
                {instance.id === state.selectedInstanceId && <span className="selected-dot" />}
              </div>

              <div className="instance-card-meta">
                <span>{instance.memoryMb / 1024} GB RAM</span>
                <span>{instance.content?.mods ?? 0} mods</span>
                <span>{relativeTime(instance.lastPlayed)}</span>
              </div>

              <div className="instance-card-actions" onClick={(e) => e.stopPropagation()}>
                <button className="primary grow" onClick={() => play(instance)} disabled={!!state.running}>
                  <Icon.Play size={14} /> Play
                </button>
                <button
                  className="icon-btn"
                  title="Open folder"
                  onClick={() => run('Opening folder', () => call('instances:open-folder', instance.id))}
                >
                  <Icon.Folder size={16} />
                </button>
                <button
                  className="icon-btn"
                  title="Apply performance mods"
                  onClick={async () => {
                    const res = await run('Installing performance mods', () =>
                      call('instances:optimize', instance.id)
                    );
                    if (res) notify('success', `Installed ${res.installed.length} performance mods`);
                  }}
                >
                  <Icon.Bolt size={16} />
                </button>
                <button className="icon-btn" title="Settings" onClick={() => setEditing(instance)}>
                  <Icon.Gear size={16} />
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      {creating && <CreateInstanceModal onClose={() => setCreating(false)} />}
      {editing && <EditInstanceModal instance={editing} onClose={() => setEditing(null)} />}
    </div>
  );
}

/** Preset swatches plus an upload button; used by both the create and edit dialogs. */
function InstanceIconPicker({
  value,
  onChange,
  fallback
}: {
  value: string;
  onChange: (next: string) => void;
  fallback: string;
}) {
  const { notify } = useApp();
  const [uploading, setUploading] = useState(false);

  return (
    <div className="field">
      <span>Instance icon</span>
      <div className="icon-picker">
        <div className="icon-preview">
          {value ? <img src={value} alt="" /> : <span>{(fallback || 'MC').slice(0, 2).toUpperCase()}</span>}
        </div>
        <div className="icon-options">
          {ICON_PRESETS.map((preset) => (
            <button
              key={preset.id}
              className={`icon-swatch ${value === preset.src ? 'active' : ''}`}
              title={preset.label}
              aria-label={`${preset.label} icon`}
              onClick={() => onChange(preset.src)}
            >
              <img src={preset.src} alt="" />
            </button>
          ))}
          <button
            className="icon-upload"
            onClick={async () => {
              setUploading(true);
              try {
                const dataUrl = await call<string | null>('instances:choose-icon');
                if (dataUrl) onChange(dataUrl);
              } catch (err) {
                notify('error', (err as Error).message.replace(/^Error invoking remote method '[^']+':\s*/, ''));
              } finally {
                setUploading(false);
              }
            }}
            disabled={uploading}
          >
            <Icon.Folder size={15} />
            {uploading ? 'Opening…' : 'Upload image…'}
          </button>
        </div>
      </div>
      <small>
        Shown on the Instances page and the Home dashboard.
        {value && (
          <>
            {' '}
            <button className="link-btn" onClick={() => onChange('')}>
              Reset to initials
            </button>
          </>
        )}
      </small>
    </div>
  );
}

function CreateInstanceModal({ onClose }: { onClose: () => void }) {
  const { run, notify, state } = useApp();
  const [name, setName] = useState('');
  const [icon, setIcon] = useState('');
  const [instanceType, setInstanceType] = useState<'java' | 'bedrock' | 'horizon'>('java');
  const [versions, setVersions] = useState<VersionInfo[]>([]);
  const [loadingVersions, setLoadingVersions] = useState(true);
  const [versionQuery, setVersionQuery] = useState('');
  const [mcVersion, setMcVersion] = useState<string>('');
  const [loader, setLoader] = useState<Loader>('fabric');
  const [loaderVersions, setLoaderVersions] = useState<LoaderVersion[]>([]);
  const [loaderVersion, setLoaderVersion] = useState('');
  const [memory, setMemory] = useState(state.settings.memoryMb);
  const [optimized, setOptimized] = useState(true);
  const [horizonBuild, setHorizonBuild] = useState('');
  const [horizonReleases, setHorizonReleases] = useState<Array<{ tag: string; mcVersion?: string }>>([]);
  const [loadingHorizon, setLoadingHorizon] = useState(false);

  useEffect(() => {
    (async () => {
      try {
        const data = await call<{ versions: VersionInfo[] }>('app:versions');
        setVersions(data.versions);
        const release = data.versions.find((v) => v.type === 'release');
        if (release) setMcVersion(release.id);
      } catch {
        notify('error', 'Could not load the Minecraft version list');
      } finally {
        setLoadingVersions(false);
      }
    })();
  }, [notify]);

  useEffect(() => {
    if (!mcVersion || loader === 'vanilla') {
      setLoaderVersions([]);
      setLoaderVersion('');
      return;
    }
    let cancelled = false;
    (async () => {
      const list = await call<LoaderVersion[]>('loaders:list', { loader, mcVersion }).catch(() => []);
      if (cancelled) return;
      setLoaderVersions(list);
      setLoaderVersion(list[0]?.id || '');
    })();
    return () => {
      cancelled = true;
    };
  }, [loader, mcVersion]);

  useEffect(() => {
    if (instanceType !== 'horizon' && loader !== 'horizon') return;
    let cancelled = false;
    (async () => {
      setLoadingHorizon(true);
      try {
        const { releases } = await call<{ releases: Array<{ tag: string; mcVersion?: string }> }>('horizon:releases');
        if (cancelled) return;
        setHorizonReleases(releases.slice(0, 10));
        if (releases[0]) setHorizonBuild(releases[0].tag);
      } catch {
        if (!cancelled) notify('error', 'Could not load Horizon releases');
      } finally {
        if (!cancelled) setLoadingHorizon(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [instanceType, loader, notify]);

  const visibleVersions = useMemo(() => {
    const q = versionQuery.trim().toLowerCase();
    const list = q ? versions.filter((v) => v.id.toLowerCase().includes(q)) : versions;
    return list.slice(0, 60);
  }, [versions, versionQuery]);

  const create = async () => {
    if (instanceType === 'java' && !mcVersion) {
      notify('error', 'Pick a Minecraft version');
      return;
    }
    if (instanceType === 'horizon' && !horizonBuild) {
      notify('error', 'Select a Horizon build');
      return;
    }
    // Bedrock uses a default version
    const effectiveMcVersion = instanceType === 'bedrock' ? '1.21.5' : mcVersion;

    const instanceName = name.trim() || (instanceType === 'bedrock' ? 'Minecraft Bedrock' : instanceType === 'horizon' ? `Horizon ${horizonBuild}` : `Minecraft ${mcVersion}`);

    const result = await run(`Creating ${instanceName}`, () =>
      call('instances:create', {
        name: instanceName,
        mcVersion: effectiveMcVersion,
        loader: instanceType === 'horizon' ? 'horizon' : loader,
        loaderVersion: loaderVersion || undefined,
        memoryMb: memory,
        optimized: optimized && loader !== 'vanilla' && instanceType !== 'bedrock' && instanceType !== 'horizon',
        icon: icon || undefined,
        instanceType,
        horizonBuild: instanceType === 'horizon' ? horizonBuild : undefined
      })
    );
    if (result) {
      notify('success', 'Instance ready');
      onClose();
    }
  };

  return (
    <Modal
      title="New instance"
      subtitle="Any Minecraft version 1.0 → latest snapshot, any loader."
      onClose={onClose}
      width={720}
      footer={
        <>
          <button className="ghost" onClick={onClose}>
            Cancel
          </button>
          <button className="primary" onClick={create}>
            <Icon.Download size={15} /> Create &amp; install
          </button>
        </>
      }
    >
      <div className="form">
        <label className="field">
          <span>Edition type</span>
          <div className="loader-grid">
            {INSTANCE_TYPES.map((t) => (
              <button
                key={t.id}
                className={`loader-option ${instanceType === t.id ? 'active' : ''}`}
                onClick={() => {
                  setInstanceType(t.id);
                  if (t.id === 'horizon') setLoader('horizon');
                  if (t.id === 'bedrock') {
                    setLoader('vanilla');
                    setMcVersion('1.21.5');
                  }
                }}
              >
                <strong>{t.label}</strong>
                <span>{t.hint}</span>
              </button>
            ))}
          </div>
        </label>

        <label className="field">
          <span>Instance name</span>
          <input
            placeholder={`Minecraft ${instanceType === 'bedrock' ? 'Bedrock' : instanceType === 'horizon' ? 'Rust Edition' : mcVersion || ''}`}
            value={name}
            onChange={(e) => setName(e.target.value)}
          />
        </label>

        <InstanceIconPicker
          value={icon}
          onChange={setIcon}
          fallback={name || (instanceType === 'bedrock' ? 'Minecraft Bedrock' : instanceType === 'horizon' ? 'Horizon' : mcVersion)}
        />

        {/* Java Edition: version picker */}
        {instanceType === 'java' && (
          <div className="field">
            <span>Minecraft version</span>
            <div className="version-picker">
              <label className="search full">
                <Icon.Search size={14} />
                <input
                  placeholder={loadingVersions ? 'Loading…' : 'Search 800+ versions'}
                  value={versionQuery}
                  onChange={(e) => setVersionQuery(e.target.value)}
                />
              </label>
              <div className="version-list">
                {loadingVersions && (
                  <div className="loading-row">
                    <Spinner /> Loading version manifest…
                  </div>
                )}
                {visibleVersions.map((v) => (
                  <button
                    key={v.id}
                    className={`version-item ${mcVersion === v.id ? 'active' : ''} ${v.type}`}
                    onClick={() => setMcVersion(v.id)}
                  >
                    <span>{v.id}</span>
                    <span className="tag">{v.type.replace('old_', '')}</span>
                  </button>
                ))}
              </div>
            </div>
          </div>
        )}

        {/* Horizon: build picker */}
        {instanceType === 'horizon' && (
          <div className="field">
            <span>Horizon build</span>
            {loadingHorizon ? (
              <div className="loading-row"><Spinner /> Loading releases…</div>
            ) : (
              <select value={horizonBuild} onChange={(e) => setHorizonBuild(e.target.value)}>
                {horizonReleases.map((r) => (
                  <option key={r.tag} value={r.tag}>
                    {r.tag} {r.mcVersion ? `(MC ${r.mcVersion})` : ''}
                  </option>
                ))}
              </select>
            )}
            <small>Horizon is Minecraft Rust Edition - a Rust rewrite of the Java client.</small>
          </div>
        )}

        {/* Java Edition: mod loader picker */}
        {instanceType === 'java' && (
          <div className="field">
            <span>Mod loader</span>
            <div className="loader-grid">
              {LOADERS.filter(l => l.id !== 'horizon').map((l) => (
                <button
                  key={l.id}
                  className={`loader-option ${loader === l.id ? 'active' : ''}`}
                  onClick={() => setLoader(l.id)}
                >
                  <strong>{l.label}</strong>
                  <span>{l.hint}</span>
                </button>
              ))}
            </div>
          </div>
        )}

        {/* Mod loader build version */}
        {loader !== 'vanilla' && loader !== 'horizon' && (
          <label className="field">
            <span>Loader build</span>
            <select value={loaderVersion} onChange={(e) => setLoaderVersion(e.target.value)}>
              {loaderVersions.length === 0 && <option value="">Latest (auto-detect)</option>}
              {loaderVersions.map((v) => (
                <option key={v.id} value={v.id}>
                  {v.id}
                </option>
              ))}
            </select>
          </label>
        )}

        <label className="field">
          <span>
            Memory <strong className="accent-text">{memory / 1024} GB</strong>
          </span>
          <input
            type="range"
            min={1024}
            max={16384}
            step={512}
            value={memory}
            onChange={(e) => setMemory(Number(e.target.value))}
          />
        </label>

        {/* Performance pack option - only for Java mod loaders */}
        {loader !== 'vanilla' && loader !== 'horizon' && instanceType !== 'bedrock' && (
          <label className="toggle">
            <input type="checkbox" checked={optimized} onChange={(e) => setOptimized(e.target.checked)} />
            <span>
              <strong>Install performance pack</strong>
              <small>Sodium, Lithium, FerriteCore and friends for this version.</small>
            </span>
          </label>
        )}

        {/* Bedrock info */}
        {instanceType === 'bedrock' && (
          <div className="info-box">
            <p>
              Infinity finds your installed copy — Microsoft Store, the free trial or Minecraft for Windows — and opens it
              exactly as the Start menu would.
            </p>
            <BedrockStatus />
          </div>
        )}

        {/* Horizon info */}
        {instanceType === 'horizon' && (
          <div className="info-box">
            <strong>About Horizon (Minecraft Rust Edition)</strong>
            <p>Horizon is a Rust rewrite of the Minecraft Java client. It requires your own copy of Minecraft: Java Edition.</p>
            <p>After creating this instance, install a Horizon build and run Prepare to set up the game files.</p>
          </div>
        )}
      </div>
    </Modal>
  );
}

function EditInstanceModal({ instance, onClose }: { instance: Instance; onClose: () => void }) {
  const { run, notify } = useApp();
  const [name, setName] = useState(instance.name);
  const [memory, setMemory] = useState(instance.memoryMb);
  const [jvmArgs, setJvmArgs] = useState(instance.jvmArgs || '');
  const [icon, setIcon] = useState(instance.icon || '');

  const instanceSubtitle = instance.instanceType === 'bedrock' ? 'Bedrock Edition' :
    instance.instanceType === 'horizon' ? 'Horizon (Rust Edition)' :
    `${instance.mcVersion} · ${loaderLabel(instance.loader)}`;

  const save = async () => {
    const res = await run('Saving instance', () =>
      call('instances:update', { id: instance.id, patch: { name, memoryMb: memory, jvmArgs, icon: icon || undefined } })
    );
    if (res) {
      notify('success', 'Instance updated');
      onClose();
    }
  };

  return (
    <Modal
      title={instance.name}
      subtitle={instanceSubtitle}
      onClose={onClose}
      footer={
        <>
          <button
            className="danger ghost"
            onClick={async () => {
              if (!confirm(`Delete "${instance.name}"? Its mods and worlds folder will be removed.`)) return;
              await run('Deleting instance', () => call('instances:delete', instance.id));
              onClose();
            }}
          >
            <Icon.Trash size={15} /> Delete
          </button>
          <div className="spacer" />
          <button className="ghost" onClick={onClose}>
            Cancel
          </button>
          <button className="primary" onClick={save}>
            Save
          </button>
        </>
      }
    >
      <div className="form">
        <InstanceIconPicker value={icon} onChange={setIcon} fallback={name || instance.name} />

        <label className="field">
          <span>Name</span>
          <input value={name} onChange={(e) => setName(e.target.value)} />
        </label>
        <label className="field">
          <span>
            Memory <strong className="accent-text">{memory / 1024} GB</strong>
          </span>
          <input
            type="range"
            min={1024}
            max={16384}
            step={512}
            value={memory}
            onChange={(e) => setMemory(Number(e.target.value))}
          />
        </label>
        <label className="field">
          <span>Extra JVM arguments</span>
          <input
            className="mono"
            placeholder="-XX:+UseG1GC"
            value={jvmArgs}
            onChange={(e) => setJvmArgs(e.target.value)}
          />
        </label>
      </div>
    </Modal>
  );
}
