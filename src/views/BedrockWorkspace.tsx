import { useCallback, useEffect, useMemo, useState } from 'react';
import { useApp } from '../lib/app-context';
import { call } from '../lib/api';
import { Icon } from '../components/Icons';

// ---------------------------------------------------------------------------
// The Bedrock workspace. Every panel works on the real com.mojang folders on this
// PC: worlds, packs, textures, animations, backups, options.txt, profiles and a
// diagnostic report. Nothing here is a placeholder - a panel that cannot read the
// data root says why instead of showing invented rows.
// ---------------------------------------------------------------------------

interface PackRef {
  uuid: string;
  version: number[];
}

interface World {
  id: string;
  name: string;
  sizeBytes: number;
  modified: number;
  icon: boolean;
  resource: PackRef[];
  behavior: PackRef[];
  hasBackup: boolean;
}

interface Pack {
  kind: 'resource' | 'behavior';
  id: string;
  folder: string;
  path: string;
  name: string;
  version: string;
  description: string;
  sizeBytes: number;
  valid: boolean;
  error: string | null;
  enabledIn: string[];
  textures: number;
  animations: number;
  uiTextures: number;
  hud: boolean;
}

interface Texture {
  pack: string;
  path: string;
  relative: string;
  bytes: number;
  width: number;
  height: number;
}

interface Animation {
  pack: string;
  file: string;
  name: string;
  length: number;
  loop: string;
}

interface Backup {
  file: string;
  name: string;
  sizeBytes: number;
  created: number;
}

interface OptionFile {
  available: boolean;
  path: string;
  values: Record<string, string>;
  error: string | null;
}

interface OptionResult {
  ok: boolean;
  changed: string[];
  skipped: string[];
  backup: string | null;
  error: string | null;
}

interface Profile {
  name: string;
  performance: string;
  resource: PackRef[];
  behavior: PackRef[];
  created: number;
}

interface Issues {
  issues: Array<{ level: 'error' | 'warn' | 'info'; area: string; message: string }>;
  counts: Record<string, number>;
  text: string;
}

type Tab =
  | 'worlds'
  | 'backups'
  | 'packs'
  | 'appearance'
  | 'textures'
  | 'animations'
  | 'performance'
  | 'profiles'
  | 'diagnostics'
  | 'settings';

const TABS: Array<{ id: Tab; label: string }> = [
  { id: 'worlds', label: 'Worlds' },
  { id: 'backups', label: 'Backups' },
  { id: 'packs', label: 'Packs' },
  { id: 'appearance', label: 'Appearance & HUD' },
  { id: 'textures', label: 'Textures' },
  { id: 'animations', label: 'Animations' },
  { id: 'performance', label: 'Performance' },
  { id: 'profiles', label: 'Profiles' },
  { id: 'diagnostics', label: 'Diagnostics' },
  { id: 'settings', label: 'Settings' }
];

interface Paths {
  root: string;
  worlds: string;
  resources: string;
  behaviors: string;
  backups: string;
  options: string;
  profiles: string;
}

function size(bytes: number): string {
  if (!bytes) return '—';
  if (bytes >= 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

function when(ms: number): string {
  if (!ms) return '—';
  const date = new Date(ms);
  return date.toLocaleDateString(undefined, { month: 'short', day: 'numeric' }) + ' ' +
    date.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' });
}

function refVersion(version: string): number[] {
  const parts = version.split('.').map((part) => Number(part));
  return parts.length && parts.every((part) => Number.isFinite(part)) ? parts : [1, 0, 0];
}

/** The workspace handlers return arrays; a missing or failed one must not blank the page. */
function asArray<T>(value: unknown): T[] {
  return Array.isArray(value) ? (value as T[]) : [];
}

export function BedrockWorkspaceView({ initialTab }: { initialTab?: Tab }) {
  const { notify } = useApp();
  const [tab, setTab] = useState<Tab>(() => {
    if (initialTab) return initialTab;
    const saved = sessionStorage.getItem('infinity.bedrock.tab');
    return (TABS.some((item) => item.id === saved) ? saved : 'worlds') as Tab;
  });
  const [worlds, setWorlds] = useState<World[]>([]);
  const [packs, setPacks] = useState<Pack[]>([]);
  const [backups, setBackups] = useState<Backup[]>([]);
  const [textures, setTextures] = useState<Texture[]>([]);
  const [animations, setAnimations] = useState<Animation[]>([]);
  const [options, setOptions] = useState<OptionFile | null>(null);
  const [presets, setPresets] = useState<{ names: string[]; presets: Record<string, Record<string, string>> } | null>(null);
  const [profiles, setProfiles] = useState<Profile[]>([]);
  const [diagnostics, setDiagnostics] = useState<Issues | null>(null);
  const [paths, setPaths] = useState<Paths | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [managed, setManaged] = useState<string | null>(null);
  const [profileName, setProfileName] = useState('');
  const [profileWorld, setProfileWorld] = useState('');
  const [applyTarget, setApplyTarget] = useState<Record<string, string>>({});

  const run = useCallback(async (action: string, extra: Record<string, unknown> = {}) => {
    return call<unknown>('bedrockworkspace:run', { action, ...extra });
  }, []);

  const refresh = useCallback(async () => {
    try {
      setWorlds(asArray<World>(await run('worlds')));
      setPacks(asArray<Pack>(await run('packs')));
      setBackups(asArray<Backup>(await run('backups')));
      setProfiles(asArray<Profile>(await run('profiles')));
      setOptions((await run('options')) as OptionFile);
      setPresets((await run('presets')) as { names: string[]; presets: Record<string, Record<string, string>> });
      setDiagnostics((await run('diagnose')) as Issues);
      setPaths((await run('paths')) as Paths);
      setError('');
    } catch (err) {
      setError((err as Error).message);
    }
  }, [run]);

  useEffect(() => {
    refresh();
  }, [refresh]);

  useEffect(() => {
    if (tab === 'textures' && textures.length === 0) {
      run('textures').then((value) => setTextures(asArray<Texture>(value))).catch(() => {});
    }
    if (tab === 'animations' && animations.length === 0) {
      run('animations').then((value) => setAnimations(asArray<Animation>(value))).catch(() => {});
    }
  }, [tab, textures.length, animations.length, run]);

  useEffect(() => {
    if (!profileWorld && worlds.length) setProfileWorld(worlds[0].id);
  }, [worlds, profileWorld]);

  const act = async (message: string, fn: () => Promise<unknown>) => {
    setBusy(true);
    setError('');
    try {
      await fn();
      await refresh();
      notify('info', message);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  /** One row of the appearance tables: pick a world, then switch the pack on or off for it. */
  const applyRow = (pack: Pack) => {
    const target = applyTarget[pack.id] ?? worlds[0]?.id ?? '';
    const set = (enabled: boolean) =>
      act(`${enabled ? 'Enabled' : 'Disabled'} ${pack.name}`, () =>
        run('set-pack', {
          worldId: target,
          kind: pack.kind,
          packId: pack.id,
          version: refVersion(pack.version),
          enabled
        })
      );
    return (
      <tr key={`${pack.kind}-${pack.id}`}>
        <td>
          <strong>{pack.name}</strong>
          <div className="muted" style={{ fontSize: 11 }}>
            {pack.uiTextures} UI texture(s){pack.hud ? ' · HUD art' : ''}
          </div>
        </td>
        <td>
          <select value={target} onChange={(e) => setApplyTarget({ ...applyTarget, [pack.id]: e.target.value })}>
            {worlds.map((world) => (
              <option key={world.id} value={world.id}>{world.name}</option>
            ))}
          </select>
        </td>
        <td style={{ textAlign: 'right', whiteSpace: 'nowrap' }}>
          <button className="ghost small" disabled={busy || !target} onClick={() => set(true)}>Enable</button>
          <button className="ghost small" disabled={busy || !target} onClick={() => set(false)}>Disable</button>
        </td>
      </tr>
    );
  };

  const sortedPacks = useMemo(() => [...packs].sort((a, b) => a.kind.localeCompare(b.kind) || a.name.localeCompare(b.name)), [packs]);
  const broken = packs.filter((pack) => !pack.valid);

  return (
    <div className="page">
      <div className="page-head">
        <div>
          <h1>Bedrock Workspace</h1>
          <p className="muted">
            Worlds, packs, textures, animations, backups, performance and diagnostics for the
            Bedrock install this PC already has. Every change is written to the real com.mojang
            folders, and every destructive action keeps a backup first.
          </p>
        </div>
        <button className="ghost small" disabled={busy} onClick={() => refresh()}>
          <Icon.Refresh size={13} /> Rescan
        </button>
      </div>

      {error && (
        <div className="inline-error">
          <Icon.Close size={14} />
          <span>{error}</span>
        </div>
      )}

      <div className="bedrock-nav-grid" style={{ marginBottom: 14 }}>
        {TABS.map((item) => (
          <button
            key={item.id}
            className={`bedrock-nav-item ${tab === item.id ? 'real' : ''}`}
            onClick={() => setTab(item.id)}
          >
            {item.label}
          </button>
        ))}
      </div>

      {options && !options.available && (
        <p className="hint">{options.error}</p>
      )}

      {tab === 'worlds' && (
        <div className="bedrock-grid">
          <div className="bedrock-card bedrock-card-real">
            <div className="bedrock-card-head">
              <span className="bedrock-card-icon"><Icon.Folder size={22} /></span>
              <div>
                <h3>Worlds</h3>
                <span className="pill ok">{worlds.length}</span>
              </div>
            </div>
            <div className="bedrock-card-body">
              {worlds.length === 0 ? (
                <p className="hint">No worlds in minecraftWorlds. Start Bedrock once and create or download a world.</p>
              ) : (
                <table className="mono small-text" style={{ width: '100%' }}>
                  <thead>
                    <tr>
                      <th style={{ textAlign: 'left' }}>World</th>
                      <th>Size</th>
                      <th>Packs</th>
                      <th>Last played</th>
                      <th />
                    </tr>
                  </thead>
                  <tbody>
                    {worlds.map((world) => (
                      <tr key={world.id}>
                        <td title={world.id}>{world.name}{world.hasBackup ? ' ·' : ''}</td>
                        <td style={{ textAlign: 'right' }}>{size(world.sizeBytes)}</td>
                        <td style={{ textAlign: 'center' }}>{world.resource.length}r / {world.behavior.length}b</td>
                        <td style={{ textAlign: 'right' }}>{when(world.modified)}</td>
                        <td style={{ textAlign: 'right', whiteSpace: 'nowrap' }}>
                          <button
                            className="ghost small"
                            disabled={busy}
                            onClick={() => act(`Backed up ${world.name}`, () => run('backup', { worldId: world.id }))}
                          >
                            Back up
                          </button>
                          <button
                            className="ghost small"
                            disabled={busy}
                            title="Moves the world into the backup folder instead of erasing it"
                            onClick={() => {
                              if (!window.confirm(`Delete "${world.name}"? A backup is made first.`)) return;
                              act(`Deleted ${world.name} (backup kept)`, () => run('delete-world', { worldId: world.id }));
                            }}
                          >
                            Delete
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
              <p className="hint">
                A dot after a name means at least one backup exists for that world. Delete always
                writes a backup into the backup folder before the folder is removed.
              </p>
            </div>
          </div>
        </div>
      )}

      {tab === 'backups' && (
        <div className="bedrock-grid">
          <div className="bedrock-card bedrock-card-real">
            <div className="bedrock-card-head">
              <span className="bedrock-card-icon"><Icon.Folder size={22} /></span>
              <div>
                <h3>Backups</h3>
                <span className="pill ok">{backups.length}</span>
              </div>
            </div>
            <div className="bedrock-card-body">
              <div className="bedrock-actions" style={{ marginBottom: 8 }}>
                <button className="primary small" disabled={busy} onClick={() => act('Backed up all packs', () => run('backup', { name: 'packs' }))}>
                  <Icon.Plus size={13} /> Back up all packs
                </button>
              </div>
              {backups.length === 0 ? (
                <p className="hint">No backups yet. Use Back up on a world, or Back up all packs.</p>
              ) : (
                <table className="mono small-text" style={{ width: '100%' }}>
                  <thead>
                    <tr>
                      <th style={{ textAlign: 'left' }}>Backup</th>
                      <th>Size</th>
                      <th>Created</th>
                      <th />
                    </tr>
                  </thead>
                  <tbody>
                    {backups.map((backup) => (
                      <tr key={backup.file}>
                        <td title={backup.file}>{backup.name}</td>
                        <td style={{ textAlign: 'right' }}>{size(backup.sizeBytes)}</td>
                        <td style={{ textAlign: 'right' }}>{when(backup.created)}</td>
                        <td style={{ textAlign: 'right', whiteSpace: 'nowrap' }}>
                          <button
                            className="ghost small"
                            disabled={busy}
                            title="Extracts into a new world folder; the original is never overwritten"
                            onClick={() => act('Restored into a new world', () => run('restore', { file: backup.file }))}
                          >
                            Restore
                          </button>
                          <button
                            className="ghost small"
                            disabled={busy}
                            onClick={() => act('Backup deleted', () => run('delete-backup', { file: backup.file }))}
                          >
                            Delete
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
              <p className="hint">
                Restore never overwrites a world: the archive is extracted into a new
                <code> -restored-</code> folder, so a bad backup cannot destroy a good save.
              </p>
            </div>
          </div>
        </div>
      )}

      {tab === 'packs' && (
        <div className="bedrock-grid">
          <div className="bedrock-card bedrock-card-real">
            <div className="bedrock-card-head">
              <span className="bedrock-card-icon"><Icon.Cube size={22} /></span>
              <div>
                <h3>Resource &amp; behavior packs</h3>
                <span className={`pill ${broken.length ? 'warn' : 'ok'}`}>
                  {packs.filter((p) => p.kind === 'resource').length}r / {packs.filter((p) => p.kind === 'behavior').length}b
                </span>
              </div>
            </div>
            <div className="bedrock-card-body">
              {packs.length === 0 ? (
                <p className="hint">
                  No packs installed. Import .mcpack / .mcaddon files on the Bedrock Add-ons page;
                  they land in resource_packs and behavior_packs.
                </p>
              ) : (
                <table className="small-text" style={{ width: '100%' }}>
                  <thead>
                    <tr>
                      <th style={{ textAlign: 'left' }}>Pack</th>
                      <th>Type</th>
                      <th>Enabled in</th>
                      <th>Content</th>
                      <th />
                    </tr>
                  </thead>
                  <tbody>
                    {sortedPacks.map((pack) => (
                      <tr key={`${pack.kind}-${pack.id}`}>
                        <td>
                          <strong>{pack.name}</strong>
                          <div className="muted mono" style={{ fontSize: 11 }}>{pack.version || '—'} · {size(pack.sizeBytes)}</div>
                          {!pack.valid && <div className="inline-error"><Icon.Close size={11} /><span>{pack.error}</span></div>}
                        </td>
                        <td>{pack.kind}</td>
                        <td style={{ textAlign: 'center' }}>{pack.enabledIn.length}</td>
                        <td className="muted" style={{ fontSize: 11 }}>{pack.textures} tex · {pack.animations} anim</td>
                        <td style={{ textAlign: 'right', whiteSpace: 'nowrap' }}>
                          <button className="ghost small" onClick={() => setManaged(managed === pack.id ? null : pack.id)}>
                            {managed === pack.id ? 'Close' : 'Worlds'}
                          </button>
                          <button className="ghost small" onClick={() => call('bedrockworkspace:reveal', pack.path)}>
                            Reveal
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
              {managed && (() => {
                const pack = packs.find((item) => item.id === managed);
                if (!pack) return null;
                return (
                  <div style={{ marginTop: 10 }}>
                    <h4 style={{ marginBottom: 6 }}>{pack.name} — enable per world</h4>
                    {worlds.length === 0 && <p className="hint">No worlds to apply this pack to.</p>}
                    {worlds.map((world) => {
                      const on = world[pack.kind].some((ref) => ref.uuid === pack.id);
                      return (
                        <label key={world.id} className="bedrock-row" style={{ cursor: 'pointer' }}>
                          <span className="bedrock-label">{world.name}</span>
                          <input
                            type="checkbox"
                            checked={on}
                            disabled={busy}
                            onChange={() =>
                              act(`${on ? 'Disabled' : 'Enabled'} ${pack.name} for ${world.name}`, () =>
                                run('set-pack', {
                                  worldId: world.id,
                                  kind: pack.kind,
                                  packId: pack.id,
                                  version: refVersion(pack.version),
                                  enabled: !on
                                })
                              )
                            }
                          />
                        </label>
                      );
                    })}
                  </div>
                );
              })()}
              <p className="hint">
                Enabling a pack rewrites that world's world_resource_packs.json or
                world_behavior_packs.json — the same files Bedrock reads.
              </p>
            </div>
          </div>
        </div>
      )}

      {tab === 'textures' && (
        <div className="bedrock-grid">
          <div className="bedrock-card bedrock-card-real">
            <div className="bedrock-card-head">
              <span className="bedrock-card-icon"><Icon.Cube size={22} /></span>
              <div>
                <h3>Textures</h3>
                <span className="pill ok">{textures.length}</span>
              </div>
            </div>
            <div className="bedrock-card-body">
              {textures.length === 0 ? (
                <p className="hint">No PNG files inside any installed resource pack's textures folder.</p>
              ) : (
                <table className="mono small-text" style={{ width: '100%' }}>
                  <thead>
                    <tr>
                      <th style={{ textAlign: 'left' }}>Texture</th>
                      <th>Dimensions</th>
                      <th>Size</th>
                      <th />
                    </tr>
                  </thead>
                  <tbody>
                    {textures.slice(0, 150).map((texture) => (
                      <tr key={texture.path}>
                        <td title={texture.path}>{texture.relative}<div className="muted" style={{ fontSize: 10 }}>{texture.pack}</div></td>
                        <td style={{ textAlign: 'center' }}>{texture.width}×{texture.height}</td>
                        <td style={{ textAlign: 'right' }}>{size(texture.bytes)}</td>
                        <td style={{ textAlign: 'right' }}>
                          <button className="ghost small" onClick={() => call('bedrockworkspace:reveal', texture.path)}>Reveal</button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
              <p className="hint">Dimensions are read from each PNG header, so what is listed is what the file really is.</p>
            </div>
          </div>
        </div>
      )}

      {tab === 'animations' && (
        <div className="bedrock-grid">
          <div className="bedrock-card bedrock-card-real">
            <div className="bedrock-card-head">
              <span className="bedrock-card-icon"><Icon.Bolt size={22} /></span>
              <div>
                <h3>Animations</h3>
                <span className="pill ok">{animations.length}</span>
              </div>
            </div>
            <div className="bedrock-card-body">
              {animations.length === 0 ? (
                <p className="hint">
                  No *.animation.json files in any installed resource pack. Animations are only
                  listed from packs that ship them.
                </p>
              ) : (
                <table className="mono small-text" style={{ width: '100%' }}>
                  <thead>
                    <tr>
                      <th style={{ textAlign: 'left' }}>Animation</th>
                      <th>Length</th>
                      <th>Mode</th>
                      <th />
                    </tr>
                  </thead>
                  <tbody>
                    {animations.map((animation, index) => (
                      <tr key={`${animation.file}-${animation.name}-${index}`}>
                        <td>{animation.name}<div className="muted" style={{ fontSize: 10 }}>{animation.pack} · {animation.file}</div></td>
                        <td style={{ textAlign: 'center' }}>{animation.length ? `${animation.length}s` : '—'}</td>
                        <td style={{ textAlign: 'center' }}>{animation.loop}</td>
                        <td style={{ textAlign: 'right' }}>
                          <button className="ghost small" onClick={() => call('bedrockworkspace:reveal', animation.file)}>Reveal</button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
          </div>
        </div>
      )}

      {tab === 'performance' && (
        <div className="bedrock-grid">
          <div className="bedrock-card bedrock-card-real">
            <div className="bedrock-card-head">
              <span className="bedrock-card-icon"><Icon.Bolt size={22} /></span>
              <div>
                <h3>Performance</h3>
                <span className={`pill ${options?.available ? 'ok' : 'warn'}`}>{options?.available ? 'options.txt' : 'not found'}</span>
              </div>
            </div>
            <div className="bedrock-card-body">
              {!options?.available ? (
                <p className="hint">{options?.error}</p>
              ) : (
                <>
                  <div className="bedrock-actions" style={{ marginBottom: 8, flexWrap: 'wrap' }}>
                    {presets?.names.map((name) => (
                      <button
                        key={name}
                        className="ghost small"
                        disabled={busy}
                        onClick={() =>
                          act(`Applied ${name}`, async () => {
                            const result = (await run('apply-options', { values: presets?.presets[name] ?? {} })) as OptionResult;
                            if (!result.ok) throw new Error(result.error ?? 'Could not write options.txt');
                            if (result.skipped.length) {
                              notify('info', `Skipped settings this build does not expose: ${result.skipped.join(', ')}`);
                            }
                          })
                        }
                      >
                        {name}
                      </button>
                    ))}
                  </div>
                  <table className="mono small-text" style={{ width: '100%' }}>
                    <thead>
                      <tr>
                        <th style={{ textAlign: 'left' }}>Setting</th>
                        <th style={{ textAlign: 'right' }}>Value</th>
                      </tr>
                    </thead>
                    <tbody>
                      {Object.entries(options.values)
                        .filter(([key]) => key.startsWith('gfx_'))
                        .sort(([a], [b]) => a.localeCompare(b))
                        .map(([key, value]) => (
                          <tr key={key}>
                            <td>{key}</td>
                            <td style={{ textAlign: 'right' }}>{value}</td>
                          </tr>
                        ))}
                    </tbody>
                  </table>
                </>
              )}
              <p className="hint">
                A preset only writes keys this build already has in
                <code> minecraftpe/options.txt</code>, and keeps
                <code> options.txt.infinity-backup</code> first. Start Bedrock once if the file is
                missing.
              </p>
            </div>
          </div>
        </div>
      )}

      {tab === 'profiles' && (
        <div className="bedrock-grid">
          <div className="bedrock-card bedrock-card-real">
            <div className="bedrock-card-head">
              <span className="bedrock-card-icon"><Icon.User size={22} /></span>
              <div>
                <h3>Profiles</h3>
                <span className="pill ok">{profiles.length}</span>
              </div>
            </div>
            <div className="bedrock-card-body">
              <div className="bedrock-row">
                <span className="bedrock-label">Name</span>
                <input value={profileName} placeholder="PvP" onChange={(e) => setProfileName(e.target.value)} />
              </div>
              <div className="bedrock-row">
                <span className="bedrock-label">From world</span>
                <select value={profileWorld} onChange={(e) => setProfileWorld(e.target.value)}>
                  {worlds.map((world) => (
                    <option key={world.id} value={world.id}>{world.name}</option>
                  ))}
                </select>
              </div>
              <div className="bedrock-actions">
                <button
                  className="primary small"
                  disabled={busy || !profileName.trim() || !profileWorld}
                  onClick={() => {
                    const source = worlds.find((world) => world.id === profileWorld);
                    if (!source) return;
                    act(`Saved profile ${profileName}`, () => run('save-profile', {
                      profile: {
                        name: profileName.trim(),
                        performance: '',
                        resource: source.resource,
                        behavior: source.behavior,
                        created: Date.now()
                      }
                    })).then(() => setProfileName(''));
                  }}
                >
                  <Icon.Plus size={13} /> Save from world
                </button>
              </div>
              {profiles.length > 0 && (
                <table className="small-text" style={{ width: '100%', marginTop: 10 }}>
                  <thead>
                    <tr>
                      <th style={{ textAlign: 'left' }}>Profile</th>
                      <th>Packs</th>
                      <th>Apply to</th>
                      <th />
                    </tr>
                  </thead>
                  <tbody>
                    {profiles.map((profile) => (
                      <tr key={profile.name}>
                        <td>{profile.name}</td>
                        <td style={{ textAlign: 'center' }}>{profile.resource.length}r / {profile.behavior.length}b</td>
                        <td>
                          <select
                            value={applyTarget[profile.name] ?? worlds[0]?.id ?? ''}
                            onChange={(e) => setApplyTarget({ ...applyTarget, [profile.name]: e.target.value })}
                          >
                            {worlds.map((world) => (
                              <option key={world.id} value={world.id}>{world.name}</option>
                            ))}
                          </select>
                        </td>
                        <td style={{ textAlign: 'right', whiteSpace: 'nowrap' }}>
                          <button
                            className="ghost small"
                            disabled={busy}
                            onClick={() => act(`Applied ${profile.name}`, () => run('apply-profile', {
                              name: profile.name,
                              worldId: applyTarget[profile.name] ?? worlds[0]?.id ?? ''
                            }))}
                          >
                            Apply
                          </button>
                          <button
                            className="ghost small"
                            disabled={busy}
                            onClick={() => act('Profile deleted', () => run('delete-profile', { name: profile.name }))}
                          >
                            Delete
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
              <p className="hint">
                A profile is the pair of pack lists of a world. Applying it rewrites the target
                world's pack lists; it does not move or delete any pack files.
              </p>
            </div>
          </div>
        </div>
      )}

      {tab === 'appearance' && (
        <div className="bedrock-grid">
          <div className="bedrock-card bedrock-card-real">
            <div className="bedrock-card-head">
              <span className="bedrock-card-icon"><Icon.Shirt size={22} /></span>
              <div>
                <h3>Appearance Studio</h3>
                <span className="pill ok">{packs.filter((pack) => pack.uiTextures > 0).length} pack(s)</span>
              </div>
            </div>
            <div className="bedrock-card-body">
              {packs.filter((pack) => pack.uiTextures > 0).length === 0 ? (
                <p className="hint">
                  No installed resource pack contains interface art under <code>textures/ui</code>.
                  Import one on the Bedrock Add-ons page first.
                </p>
              ) : (
                <table className="small-text" style={{ width: '100%' }}>
                  <thead>
                    <tr>
                      <th style={{ textAlign: 'left' }}>Pack</th>
                      <th>World</th>
                      <th />
                    </tr>
                  </thead>
                  <tbody>{packs.filter((pack) => pack.uiTextures > 0).map(applyRow)}</tbody>
                </table>
              )}
              <p className="hint">
                Bedrock appearance work is resource-pack work: this enables or disables an existing
                pack per world. It never edits a pack's files.
              </p>
            </div>
          </div>

          <div className="bedrock-card bedrock-card-real">
            <div className="bedrock-card-head">
              <span className="bedrock-card-icon"><Icon.Bolt size={22} /></span>
              <div>
                <h3>HUD &amp; Interface</h3>
                <span className="pill ok">{packs.filter((pack) => pack.hud).length} pack(s)</span>
              </div>
            </div>
            <div className="bedrock-card-body">
              {packs.filter((pack) => pack.hud).length === 0 ? (
                <p className="hint">
                  No installed pack restyles the crosshair, hotbar or HUD. Packs that do are listed
                  here with a one-click apply.
                </p>
              ) : (
                <table className="small-text" style={{ width: '100%' }}>
                  <thead>
                    <tr>
                      <th style={{ textAlign: 'left' }}>Pack</th>
                      <th>World</th>
                      <th />
                    </tr>
                  </thead>
                  <tbody>{packs.filter((pack) => pack.hud).map(applyRow)}</tbody>
                </table>
              )}
              <p className="hint">
                A pack counts as HUD art when it ships a crosshair, hotbar, hearts or hunger
                texture — the same files Bedrock draws the interface from.
              </p>
            </div>
          </div>
        </div>
      )}

      {tab === 'settings' && (
        <div className="bedrock-grid">
          <div className="bedrock-card bedrock-card-real">
            <div className="bedrock-card-head">
              <span className="bedrock-card-icon"><Icon.Gear size={22} /></span>
              <div>
                <h3>Settings</h3>
                <span className={`pill ${paths?.root ? 'ok' : 'warn'}`}>{paths?.root ? 'detected' : 'not found'}</span>
              </div>
            </div>
            <div className="bedrock-card-body">
              {[
                ['Data folder', paths?.root],
                ['Worlds', paths?.worlds],
                ['Resource packs', paths?.resources],
                ['Behavior packs', paths?.behaviors],
                ['Backups', paths?.backups],
                ['options.txt', paths?.options],
                ['Profiles file', paths?.profiles]
              ].map(([label, value]) => (
                <div className="bedrock-row" key={label}>
                  <span className="bedrock-label">{label}</span>
                  <span className="mono folder-path" title={value || ''}>{value || '—'}</span>
                  {value && (
                    <button className="ghost small" onClick={() => call('bedrockworkspace:reveal', value)}>
                      Reveal
                    </button>
                  )}
                </div>
              ))}
              <div className="bedrock-actions">
                <button className="ghost small" disabled={busy} onClick={() => refresh()}>
                  <Icon.Refresh size={13} /> Re-read folders
                </button>
              </div>
              <p className="hint">
                These paths come from the Bedrock install Infinity detects. Back up all packs before
                a large import if you are unsure — the backup folder above is the one used.
              </p>
            </div>
          </div>
        </div>
      )}

      {tab === 'diagnostics' && (
        <div className="bedrock-grid">
          <div className="bedrock-card bedrock-card-real">
            <div className="bedrock-card-head">
              <span className="bedrock-card-icon"><Icon.Bolt size={22} /></span>
              <div>
                <h3>Diagnostics</h3>
                <span className={`pill ${diagnostics?.issues.some((i) => i.level === 'error') ? 'warn' : 'ok'}`}>
                  {diagnostics?.issues.length ?? 0} issue(s)
                </span>
              </div>
            </div>
            <div className="bedrock-card-body">
              {diagnostics && (
                <>
                  <ul className="kv">
                    {Object.entries(diagnostics.counts).map(([key, value]) => (
                      <li key={key}><span>{key}</span><span className="mono">{value}</span></li>
                    ))}
                  </ul>
                  {diagnostics.issues.length === 0 ? (
                    <p className="hint">No problems found.</p>
                  ) : (
                    <ul className="kv">
                      {diagnostics.issues.map((issue, index) => (
                        <li key={index}>
                          <span className={`pill ${issue.level === 'error' ? 'warn' : ''}`}>{issue.level}</span>
                          <span>{issue.area}: {issue.message}</span>
                        </li>
                      ))}
                    </ul>
                  )}
                  <div className="bedrock-actions">
                    <button className="ghost small" onClick={() => call('bedrockworkspace:copy-report', diagnostics.text)}>
                      <Icon.Folder size={13} /> Copy report
                    </button>
                  </div>
                </>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
