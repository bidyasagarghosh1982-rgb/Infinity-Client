import { useEffect, useRef, useState } from 'react';

import { call, onEvent, relativeTime } from '../lib/api';

import { useApp } from '../lib/app-context';

import { Icon } from '../components/Icons';

import { Modal, Spinner } from '../components/Modal';



interface BdsServer {

  id: string;

  name: string;

  mcVersion: string;

  port: number;

  memoryMb: number;

  motd: string;

  maxPlayers: number;

  onlineMode: boolean;

  gamemode?: string;

  difficulty?: string;

  seed?: string;

  whitelist?: boolean;

  created: number;

  lastStarted?: number;

  running: boolean;

  pid?: number;

  startedAt?: number;

  address: string;

  lanAddress: string;

  uptimeMs: number;

  players: number;

  tps: number | null;

  mspt: number | null;

  hasServerFiles: boolean;

  version: string | null;

  installedBytes: number;

  worldCount: number;

  lastBackup: { name: string; createdAt: number } | null;

}



interface BdsWorld {

  id: string;

  name: string;

  path: string;

  sizeBytes: number;

  modified: number;

}



interface BackupSummary {

  name: string;

  createdAt: number;

  worldId?: string;

}



interface Properties {

  [key: string]: string | number | boolean;

}



function size(bytes?: number): string {

  if (!bytes) return '—';

  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;

  if (bytes >= 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;

  return `${bytes} B`;

}



function uptime(ms?: number): string {

  if (!ms || ms < 1000) return 'just started';

  const seconds = Math.floor(ms / 1000);

  if (seconds < 60) return `${seconds}s`;

  const minutes = Math.floor(seconds / 60);

  if (minutes < 60) return `${minutes}m ${seconds % 60}s`;

  const hours = Math.floor(minutes / 60);

  return `${hours}h ${minutes % 60}m`;

}



const GAMEMODES = ['Survival', 'Creative', 'Adventure', 'Spectator'] as const;

// Mirrors the build the launcher downloads by default; the dropdown lists everything the server offers.
const BDS_VERSION = '1.21.60';



interface CreateForm {

  name: string;

  levelName: string;

  version: string;

  port: number;

  maxPlayers: number;

  motd: string;

  gamemode: (typeof GAMEMODES)[number];

  onlineMode: boolean;

  allowCheats: boolean;

  seed: string;

  memoryMb: number;

}



const EMPTY_CREATE: CreateForm = {

  name: '',

  levelName: 'world',

  version: '',

  port: 19132,

  maxPlayers: 10,

  motd: 'Welcome to my Bedrock server',

  gamemode: 'Survival',

  onlineMode: true,

  allowCheats: false,

  seed: '',

  memoryMb: 1024

};



/** Settings the UI edits, in the order they should be shown. */

const SETTING_ORDER = [

  'server-name',

  'level-name',

  'gamemode',

  'difficulty',

  'max-players',

  'online-mode',

  'allow-cheats',

  'default-player-permission-level',

  'server-port',

  'server-portv6',

  'view-distance',

  'tick-distance',

  'player-prediction-distance',

  'sync-chunk-writes',

  'entity-merge-distance',

  'max-entity-count',

  'disable-persona',

  'compression-threshold'

] as const;



export function BedrockServersView({ embedded = false }: { embedded?: boolean } = {}) {

  const { notify, run, refresh } = useApp();

  const [servers, setServers] = useState<BdsServer[]>([]);

  const [selectedId, setSelectedId] = useState<string | null>(null);

  const [logs, setLogs] = useState<string[]>([]);

  const [command, setCommand] = useState('');

  const [creating, setCreating] = useState(false);

  const [worlds, setWorlds] = useState<BdsWorld[]>([]);

  const [backups, setBackups] = useState<BackupSummary[]>([]);

  const [properties, setProperties] = useState<Properties | null>(null);

  const [busy, setBusy] = useState(false);

  const [savingSettings, setSavingSettings] = useState(false);

  const [downloadState, setDownloadState] = useState<{ downloading: boolean; message: string }>({

    downloading: false,

    message: ''

  });

  const [portStatus, setPortStatus] = useState<{ state?: string } | null>(null);

  const [versions, setVersions] = useState<string[]>([]);

  const [showCommandBar, setShowCommandBar] = useState(false);

  const logRef = useRef<HTMLDivElement | null>(null);



  const active = servers.find((server) => server.id === selectedId) || servers[0] || null;



  useEffect(() => {

    void refreshList();

    void call<{ versions?: string[] }>('bds:versions')
      .then((data) => {
        if (Array.isArray(data?.versions) && data.versions.length) setVersions(data.versions);
      })
      .catch(() => {});

    const timer = window.setInterval(() => void refreshList(), 4000);

    return () => window.clearInterval(timer);

    // refreshList is a stable closure over nothing but call()

    // eslint-disable-next-line react-hooks/exhaustive-deps

  }, []);



  useEffect(() => {

    return onEvent(({ type, payload }) => {

      if (type === 'bds:log' && payload?.id) {

        setLogs((prev) => [...prev.slice(-400), String(payload.line)]);

      } else if (type === 'bds:state') {

        setServers(Array.isArray(payload) ? (payload as BdsServer[]) : []);

      }

    });

  }, []);



  const refreshList = async () => {

    try {

      const list = await call<BdsServer[]>('bds:list');

      setServers(Array.isArray(list) ? list : []);

    } catch {

      /* the service is not available — the panel shows the error state */

    }

  };



  useEffect(() => {

    if (!active) {

      setWorlds([]);

      setBackups([]);

      setProperties(null);

      setPortStatus(null);

      return;

    }

    setLogs([]);

    void refreshDetails(active.id);

    void refreshWorlds(active.id);

    void refreshBackups(active.id);

    void refreshProperties(active.id);

  }, [active?.id]);



  useEffect(() => {

    const el = logRef.current;

    if (el) el.scrollTop = el.scrollHeight;

  }, [logs]);



  useEffect(() => {

    if (!active) {

      setPortStatus(null);

      return;

    }

    void call<{ state: string }>('bds:port-check', active.id)

      .then(setPortStatus)

      .catch(() => setPortStatus(null));

  }, [active?.id, active?.running]);



  const refreshDetails = async (id: string) => {

    try {

      setLogs(await call<string[]>('bds:logs', id));

    } catch {

      setLogs([]);

    }

  };



  const refreshWorlds = async (id: string) => {

    try {

      const list = await call<BdsWorld[]>('bds:worlds', id);

      setWorlds(Array.isArray(list) ? list : []);

    } catch {

      setWorlds([]);

    }

  };



  const refreshBackups = async (id: string) => {

    try {

      const list = await call<BackupSummary[]>('bds:backups', id);

      setBackups(Array.isArray(list) ? list : []);

    } catch {

      setBackups([]);

    }

  };



  const refreshProperties = async (id: string) => {

    try {

      const props = await call<Properties>('bds:properties', id);

      setProperties(props && typeof props === 'object' ? props : null);

    } catch {

      setProperties(null);

    }

  };



  const start = async (server: BdsServer) => {

    setBusy(true);

    try {

      const result = await call<{ ok: boolean; error?: string }>('bds:start', server.id);

      if (!result.ok) notify('error', result.error || 'The server did not start.');

      else notify('success', `${server.name} is starting…`);

      await refreshList();

    } catch (err) {

      notify('error', (err as Error).message.replace(/^Error invoking remote method '[^']+':\s*/, ''));

    } finally {

      setBusy(false);

    }

  };



  const stop = async (server: BdsServer, force = false) => {

    if (!force && !confirm(`Send /stop to "${server.name}"? It saves the world and shuts down.`)) return;

    await run('Stopping server', () => call('bds:stop', server.id));

    notify('info', `${server.name} stopped`);

  };



  const remove = async (server: BdsServer) => {

    const keep = confirm(

      `Remove "${server.name}" from Infinity?\n\n` +

        (server.worldCount

          ? 'Your worlds stay on disk and can be added back later.'

          : 'This server has no worlds yet. Its folder is kept anyway, so nothing is deleted.')

    );

    if (!keep) return;

    await run('Removing server', () => call('bds:delete', { id: server.id, keepWorlds: true }));

    notify('success', `${server.name} removed`);

  };



  const send = async () => {

    if (!active || !command.trim()) return;

    try {

      await call('bds:command', { id: active.id, command });

      setCommand('');

      await refreshDetails(active.id);

    } catch (err) {

      notify('error', (err as Error).message.replace(/^Error invoking remote method '[^']+':\s*/, ''));

    }

  };



  const saveSettings = async (patch: Properties) => {

    if (!active) return;

    setSavingSettings(true);

    try {

      await call('bds:update-settings', { id: active.id, values: patch });

      notify('success', 'Settings saved');

      await refreshProperties(active.id);

    } catch (err) {

      notify('error', (err as Error).message.replace(/^Error invoking remote method '[^']+':\s*/, ''));

    } finally {

      setSavingSettings(false);

    }

  };



  const backup = async (worldId?: string) => {

    if (!active) return;

    const label = worldId && worldId !== 'all' ? `world ${worldId}` : 'all worlds';

    await run('Creating backup', () => call('bds:backup', { id: active.id, worldId: worldId || 'all' }));

    notify('success', `Backed up ${label}`);

    if (active) await refreshBackups(active.id);

  };



  const restore = async (file: string) => {

    if (!active) return;

    if (!confirm('Restore this backup?\n\nThe current world folder is not overwritten — a new world is created from the backup.')) return;

    const result = await call<{ ok: boolean; worldId: string | null; error: string | null }>(

      'bds:restore-backup',

      { id: active.id, file }

    );

    notify(result.ok ? 'success' : 'error', result.ok ? `Restored into ${result.worldId}` : result.error || 'Restore failed');

    await refreshWorlds(active.id);

  };



  const download = async (server: BdsServer) => {

    setDownloadState({ downloading: true, message: 'Preparing the official build…' });

    try {

      await call('bds:download', server.id);

      notify('success', 'Bedrock server files downloaded');

      await refreshList();

      if (active) await refreshDetails(active.id);

    } catch (err) {

      notify('error', (err as Error).message.replace(/^Error invoking remote method '[^']+':\s*/, ''));

    } finally {

      setDownloadState({ downloading: false, message: '' });

    }

  };



  const openFolder = async (id: string) => {

    await call('bds:open-folder', id).catch(() => {});

  };



  if (!servers.length) {

    return (

      <div className={embedded ? 'page embedded' : 'page'}>

        <div className="page-head">

          <div>

            <h1>Servers (Bedrock)</h1>

            <p className="muted">

              Host Microsoft's official Bedrock Dedicated Server on this PC: download, create, start, configure,

              back up and watch it.

            </p>

          </div>

          <div className="page-head-actions">

            <button className="primary" onClick={() => setCreating(true)}>

              <Icon.Plus size={16} /> Create a Bedrock server

            </button>

          </div>

        </div>



        <div className="panel big-empty">

          <Icon.World size={34} />

          <strong>No Bedrock servers yet</strong>

          <p>

            A Bedrock server is one download of Microsoft's official build and a folder for its worlds. It runs on

            Windows only, does not need Java, and players join at <span className="mono">localhost:19132</span>.

          </p>

          <button className="primary" onClick={() => setCreating(true)}>

            <Icon.Plus size={16} /> Create my first server

          </button>

        </div>



        {creating && (

          <CreateBedrockModal
            versions={versions}

            maxMemoryMb={2048}

            onCreated={(server) => {

              setSelectedId(server.id);

              setCreating(false);

            }}

            onClose={() => setCreating(false)}

          />

        )}

      </div>

    );

  }



  return (

    <div className="page">

      <div className="page-head">

        <div>

          <h1>Servers (Bedrock)</h1>

          <p className="muted">

            Microsoft's official Bedrock Dedicated Server: created, started, configured, backed up and watched here.

          </p>

        </div>

        <div className="page-head-actions">

          <button className="ghost" onClick={() => void refreshList()}>

            <Icon.Refresh size={14} /> Refresh

          </button>

          <button className="primary" onClick={() => setCreating(true)}>

            <Icon.Plus size={16} /> Create server

          </button>

        </div>

      </div>



      {downloadState.message && (

        <div className="panel">

          <div className="row">

            {downloadState.downloading ? <Spinner size={14} /> : <Icon.Download size={14} />}

            <span>{downloadState.message}</span>

          </div>

        </div>

      )}



      <div className="server-grid">

        {servers.map((server) => (

          <div

            key={server.id}

            className={`server-card ${server.running ? 'running' : ''} ${active?.id === server.id ? 'active' : ''}`}

            onClick={() => setSelectedId(server.id)}

          >

            <div className="server-card-top">

              <span className={`server-status-dot ${server.running ? 'on' : ''}`} />

              <div>

                <strong>{server.name}</strong>

                <span className="muted">

                  Bedrock · {server.mcVersion} · {server.memoryMb / 1024} GB ·{' '}

                  {server.onlineMode ? 'online mode' : 'offline mode'}

                </span>

              </div>

              <span className={`pill ${server.running ? 'ok' : ''}`}>{server.running ? 'Online' : 'Offline'}</span>

            </div>

            <div className="server-facts">

              <div>

                <span>IP address</span>

                <strong className="mono">{server.lanAddress || `localhost:${server.port}`}</strong>

              </div>

              <div>

                <span>Port</span>

                <strong className="mono">{server.port}</strong>

              </div>

              <div>

                <span>Players</span>

                <strong>

                  {server.running ? `${server.players}/${server.maxPlayers}` : server.maxPlayers}

                </strong>

              </div>

              <div>

                <span>Version</span>

                <strong className="mono">{server.version || 'not checked'}</strong>

              </div>

            </div>

            <div className="server-card-meta">

              <span className="pill">{server.hasServerFiles ? 'Files ready' : 'Files needed'}</span>

              <span className="muted">{size(server.installedBytes)} · {server.worldCount} world(s)</span>

              <span className="spacer" />

              <span>{server.running ? uptime(server.uptimeMs) : relativeTime(server.created)}</span>

            </div>

            <div className="server-card-actions" onClick={(e) => e.stopPropagation()}>

              {server.running ? (

                <button className="ghost small danger" onClick={() => stop(server)}>

                  <Icon.Stop size={13} /> Stop

                </button>

              ) : (

                <button className="primary small" onClick={() => start(server)} disabled={busy}>

                  {!server.hasServerFiles && <Spinner size={12} />}

                  {server.hasServerFiles ? <><Icon.Play size={13} /> Start</> : 'Download & start'}

                </button>

              )}

              <button className="ghost small" onClick={() => void openFolder(server.id)}>

                <Icon.Folder size={13} /> Files

              </button>

              <button className="icon-btn" title="Delete from the list (keeps worlds)" onClick={() => void remove(server)}>

                <Icon.Trash size={15} />

              </button>

            </div>

          </div>

        ))}

      </div>



      {active && (

        <>

          <section className="panel server-dashboard">

            <div className="panel-head">

              <h3>

                <Icon.World size={15} /> {active.name}

              </h3>

              <div className="row">

                <span className={`pill ${active.running ? 'ok' : ''}`}>

                  {active.running ? 'Running' : 'Stopped'}

                </span>

                <span className="muted">

                  {active.running

                    ? `${active.address} · ${active.players}/${active.maxPlayers} players · ${uptime(active.uptimeMs)}`

                    : `starts on ${active.address}`}

                </span>

                <div className="spacer" />

                {active.running ? (

                  <button className="ghost small" onClick={() => setShowCommandBar((v) => !v)}>

                    <Icon.Terminal size={13} /> Console

                  </button>

                ) : (

                  <button className="primary small" onClick={() => void start(active)} disabled={busy}>

                    <Icon.Play size={13} /> Start

                  </button>

                )}

                <button className="ghost small" onClick={() => void stop(active)}>

                  <Icon.Stop size={13} /> Stop

                </button>

              </div>

            </div>



            <div className="dash-grid">

              <div className="dash-tile">

                <span>RAM</span>

                <strong>{active.running ? 'live' : '—'}</strong>

                <small>{active.memoryMb / 1024} GB limit · {size(active.installedBytes)} installed</small>

              </div>

              <div className="dash-tile">

                <span>Players</span>

                <strong>{active.running ? active.players : 0}</strong>

                <small>of {active.maxPlayers} slots</small>

              </div>

              <div className="dash-tile">

                <span>Port</span>

                <strong className="mono">{active.port}</strong>

                <small>{portStatus?.state === 'open' ? 'something is listening' : 'checked below'}</small>

              </div>

              <div className="dash-tile">

                <span>Worlds</span>

                <strong>{active.worldCount}</strong>

                <small>{active.lastBackup ? `last backup ${relativeTime(active.lastBackup.createdAt)}` : 'no backups yet'}</small>

              </div>

            </div>



            {portStatus && (

              <p className="content-hint">

                Port {active.port} is <strong>{portStatus.state}</strong>. For players off your network you need that

                port forwarded on your router, plus the LAN address above.

              </p>

            )}



            {showCommandBar && (

              <div className="server-command-bar">

                <div className="server-log" ref={logRef}>

                  {logs.length === 0 ? (

                    <span className="muted">

                      {active.running ? 'No log lines yet — the server is still starting.' : 'Start the server to see its log.'}

                    </span>

                  ) : (

                    logs.map((line, index) => (

                      <div key={index} className={`console-line ${/error|exception|failed/i.test(line) ? 'err' : ''}`}>

                        {line}

                      </div>

                    ))

                  )}

                </div>

                <div className="inline-form server-command">

                  <input

                    className="mono"

                    placeholder="say hello, whitelist add Steve, op Steve, /stop"

                    value={command}

                    disabled={!active.running}

                    onChange={(e) => setCommand(e.target.value)}

                    onKeyDown={(e) => e.key === 'Enter' && void send()}

                  />

                  <button className="ghost" onClick={send} disabled={!active.running || !command.trim()}>

                    Send

                  </button>

                </div>

              </div>

            )}

          </section>



          <section className="panel">

            <div className="panel-head">

              <h3>

                <Icon.Puzzle size={15} /> Server settings

              </h3>

              <span className="muted">

                {active.running ? 'Saved and sent to the running server where the build supports it' : 'Applied on the next start'}

              </span>

              <div className="spacer" />

              <button className="ghost small" onClick={() => (active ? void refreshProperties(active.id) : null)}>

                <Icon.Refresh size={13} /> Reload

              </button>

            </div>



            {properties ? (

              <div className="bds-settings-grid">

                {SETTING_ORDER.filter((key) => key in properties).map((key) => (

                  <SettingRow

                    key={key}

                    id={active.id}

                    properties={properties}

                    onSave={(patch) => void saveSettings(patch)}

                    disabled={savingSettings}

                  />

                ))}

              </div>

            ) : (

              <p className="muted">No settings readable yet — start the server once and this list fills in.</p>

            )}

          </section>



          <section className="panel">

            <div className="panel-head">

              <h3>

                <Icon.Database size={15} /> Worlds

              </h3>

              <span className="muted">{worlds.length} world(s) in this server</span>

              <div className="spacer" />

              <button className="ghost small" onClick={() => (active ? void backup() : null)}>

                <Icon.Archive size={13} /> Back up everything

              </button>

            </div>

            {worlds.length === 0 ? (

              <p className="content-empty">

                No worlds yet. The world is created the first time the server starts (or drop a world folder into

                <code> worlds/</code> and press Refresh).

              </p>

            ) : (

              <table className="table">

                <thead>

                  <tr>

                    <th>World</th>

                    <th>Size</th>

                    <th>Modified</th>

                    <th>

                      <div className="spacer" />

                    </th>

                  </tr>

                </thead>

                <tbody>

                  {worlds.map((world) => (

                    <tr key={world.id}>

                      <td>

                        <strong>{world.name}</strong>

                        <div className="muted mono small-text">{world.id}</div>

                      </td>

                      <td>{size(world.sizeBytes)}</td>

                      <td>{relativeTime(world.modified)}</td>

                      <td className="right">

                        <button className="ghost small" onClick={() => void backup(world.id)}>

                          Back up this world

                        </button>

                        <button

                          className="ghost small"

                          onClick={() => {

                            void call('bds:open-folder', active.id);

                          }}

                          title="Open the server folder"

                        >

                          <Icon.Folder size={13} />

                        </button>

                      </td>

                    </tr>

                  ))}

                </tbody>

              </table>

            )}

          </section>



          <section className="panel">

            <div className="panel-head">

              <h3>

                <Icon.Archive size={15} /> Backups

              </h3>

              <span className="muted">One zip per world, stored in the server folder</span>

              <div className="spacer" />

              <button className="ghost small" onClick={() => (active ? void backup() : null)}>

                <Icon.Archive size={13} /> New backup

              </button>

            </div>

            {backups.length === 0 ? (

              <p className="content-empty">No backups yet. Take one before changing a big setting or a world.</p>

            ) : (

              <table className="table">

                <thead>

                  <tr>

                    <th>Backup</th>

                    <th>Created</th>

                    <th />

                  </tr>

                </thead>

                <tbody>

                  {backups.map((item) => (

                    <tr key={item.name}>

                      <td>

                        <span className="mono">{item.name}</span>

                      </td>

                      <td>{relativeTime(item.createdAt)}</td>

                      <td className="right">

                        <button className="ghost small" onClick={() => void restore(item.name)}>

                          Restore

                        </button>

                        <button

                          className="icon-btn"

                          title="Delete this backup"

                          onClick={async () => {

                            if (!active) return;

                            if (!confirm(`Delete backup ${item.name}?`)) return;

                            await run('Deleting backup', () =>

                              call('bds:delete-backup', { id: active.id, file: item.name })

                            );

                            void refreshBackups(active.id);

                          }}

                        >

                          <Icon.Trash size={14} />

                        </button>

                      </td>

                    </tr>

                  ))}

                </tbody>

              </table>

            )}

          </section>



          <section className="panel">

            <div className="panel-head">

              <h3>

                <Icon.Terminal size={15} /> Console

              </h3>

              <span className="muted">

                Every line the server printed, and commands typed straight into it

              </span>

              <div className="spacer" />

              <button className="ghost small" onClick={() => (active ? void refreshDetails(active.id) : null)}>

                <Icon.Refresh size={13} /> Refresh

              </button>

            </div>

            <div className="server-log" ref={logRef}>

              {logs.length === 0 ? (

                <span className="muted">

                  {active.running ? 'Waiting for the server to print something…' : 'Start the server to see its log.'}

                </span>

              ) : (

                logs.map((line, index) => (

                  <div key={index} className={`console-line ${/error|exception|failed/i.test(line) ? 'err' : ''}`}>

                    {line}

                  </div>

                ))

              )}

            </div>

            <div className="inline-form server-command">

              <input

                className="mono"

                placeholder={active.running ? 'say hello, whitelist add Steve, op Steve' : 'Start the server to send commands'}

                value={command}

                disabled={!active.running}

                onChange={(e) => setCommand(e.target.value)}

                onKeyDown={(e) => e.key === 'Enter' && void send()}

              />

              <button className="ghost" onClick={send} disabled={!active.running || !command.trim()}>

                Send

              </button>

            </div>

          </section>



          <section className="panel">

            <div className="panel-head">

              <h3>

                <Icon.Refresh size={15} /> Files

              </h3>

              <span className="muted">

                {active.hasServerFiles

                  ? 'The official build is in this folder.'

                  : 'The server folder exists but has no official build in it yet.'}

              </span>

              <div className="spacer" />

              {!active.hasServerFiles && (

                <button className="primary small" onClick={() => void download(active)} disabled={downloadState.downloading}>

                  {downloadState.downloading ? <Spinner size={13} /> : <Icon.Download size={14} />} Download official build

                </button>

              )}

              <button className="ghost small" onClick={() => void openFolder(active.id)}>

                <Icon.Folder size={13} /> Open folder

              </button>

            </div>

            {!active.hasServerFiles && (

              <p className="content-hint content-note">

                If you already downloaded the official server, unzip it into the server folder and press Refresh —

                Infinity then starts whatever is there instead of downloading again.

              </p>

            )}

            <p className="content-hint">

              This page manages {active.name}'s folder and settings. Windows-only: the official build does not run

              on macOS or Linux, and Infinity does not ship a server binary of its own.

            </p>

          </section>

        </>

      )}



      {creating && (

        <CreateBedrockModal

          versions={versions}

          maxMemoryMb={2048}

          onCreated={(server) => {

            setSelectedId(server.id);

            setCreating(false);

          }}

          onClose={() => setCreating(false)}

        />

      )}

    </div>

  );

}



function SettingRow({

  id,

  properties,

  onSave,

  disabled

}: {

  id: string;

  properties: Properties;

  onSave: (patch: Properties) => void;

  disabled: boolean;

}) {

  const [value, setValue] = useState<string | number | boolean>(properties[id] as any);

  const [dirty, setDirty] = useState(false);



  useEffect(() => {

    setValue(properties[id] as any);

    setDirty(false);

  }, [properties, id]);



  const kind: 'text' | 'number' | 'boolean' | 'enum' =

    typeof properties[id] === 'boolean'

      ? 'boolean'

      : typeof properties[id] === 'number'

        ? 'number'

        : id === 'gamemode'

          ? 'enum'

          : id === 'difficulty'

            ? 'enum'

            : 'text';



  const options =

    kind === 'enum'

      ? id === 'gamemode'

        ? [...GAMEMODES]

        : id === 'difficulty'

          ? ['Peaceful', 'Easy', 'Normal', 'Hard']

          : ['Visitor', 'Member', 'Operator', 'Custom']

      : undefined;



  const apply = (next: string | number | boolean) => {

    setValue(next);

    setDirty(true);

  };



  return (

    <div className="setting-row">

      <div className="setting-label">

        <strong>{id.replace(/-/g, ' ')}</strong>

        <span className="muted">{kind === 'boolean' ? 'true / false' : 'saved to server.properties'}</span>

      </div>

      <div className="setting-control">

        {kind === 'boolean' ? (

          <label className="toggle">

            <input

              type="checkbox"

              checked={Boolean(value)}

              disabled={disabled}

              onChange={(e) => apply(e.target.checked)}

            />

            <span>

              {disabled ? 'Saving…' : 'Enabled'}

            </span>

          </label>

        ) : (

          <div className="inline-form">

            {kind === 'enum' ? (

              <select value={String(value)} disabled={disabled} onChange={(e) => apply(e.target.value)}>

                {(options || []).map((option) => (

                  <option key={option} value={option}>

                    {option}

                  </option>

                ))}

              </select>

            ) : (

              <input

                className="mono"

                type={kind === 'number' ? 'number' : 'text'}

                value={String(value ?? '')}

                disabled={disabled}

                onChange={(e) => apply(e.target.value)}

              />

            )}

            <button

              className="ghost small"

              disabled={!dirty || disabled}

              onClick={() => {

                onSave({ [id]: value });

                setDirty(false);

              }}

            >

              {dirty ? 'Save' : 'Saved'}

            </button>

          </div>

        )}

      </div>

    </div>

  );

}



function CreateBedrockModal({

  maxMemoryMb,

  versions,

  onCreated,

  onClose

}: {

  maxMemoryMb?: number;

  versions: string[];

  onCreated: (server: BdsServer) => void;

  onClose: () => void;

}) {

  const { notify } = useApp();

  const [form, setForm] = useState<CreateForm>(EMPTY_CREATE);

  const [submitting, setSubmitting] = useState(false);

  const [error, setError] = useState('');

  const patch = (key: keyof CreateForm, value: string | number | boolean) =>

    setForm((prev) => ({ ...prev, [key]: value }));



  const submit = async (startNow: boolean) => {

    setSubmitting(true);

    setError('');

    try {

      const server = await call<BdsServer>('bds:create', {

        name: form.name.trim() || `Bedrock ${form.levelName}`,

        levelName: form.levelName.trim() || 'world',

        version: form.version || BDS_VERSION,

        port: form.port,

        maxPlayers: form.maxPlayers,

        motd: form.motd.trim() || 'Welcome to my Bedrock server',

        gamemode: form.gamemode.toLowerCase(),

        onlineMode: form.onlineMode,

        allowCheats: form.allowCheats,

        seed: form.seed.trim(),

        memoryMb: form.memoryMb

      });

      if (startNow) {

        const started = await call<{ ok: boolean; error?: string }>('bds:start', server.id);

        if (!started.ok) {

          notify('error', started.error || 'The server was created but did not start.');

          onCreated(server);

          return;

        }

      }

      onCreated(server);

      notify('success', `${server.name} created on port ${server.port}`);

    } catch (err) {

      notify('error', (err as Error).message.replace(/^Error invoking remote method '[^']+':\s*/, ''));

    } finally {

      setSubmitting(false);

    }

  };



  return (

    <Modal

      title="Create a Bedrock server"

      subtitle="Microsoft's official build is downloaded into the server folder on first start."

      onClose={onClose}

      width={880}

      footer={

        <>

          <button className="ghost" onClick={onClose} disabled={submitting}>

            Cancel

          </button>

          <button className="primary" onClick={() => void submit(true)} disabled={submitting}>

            {submitting ? <Spinner size={14} /> : <Icon.Play size={15} />} Create &amp; start

          </button>

        </>

      }

    >

      {error && <div className="form-error" role="alert">{error}</div>}

      <div className="host-form">

        <div className="host-col">

          <section className="host-section">

            <header>

              <h4>Server</h4>

              <span>One server = one folder with its own worlds and backups.</span>

            </header>

            <label className="field">

              <span>Server name</span>

              <input placeholder="My Bedrock server" value={form.name} onChange={(e) => patch('name', e.target.value)} />

            </label>

            <div className="split-2">
              <label className="field">
                <span>Bedrock version</span>
                <select value={form.version || BDS_VERSION} onChange={(e) => patch('version', e.target.value)}>
                  {versions.length ? (
                    versions.map((version) => <option key={version} value={version}>{version}</option>)
                  ) : (
                    <option value={BDS_VERSION}>{BDS_VERSION}</option>
                  )}
                </select>
                <small className="field-hint">The build downloaded into the folder. Windows builds only.</small>
              </label>
              <label className="field">
                <span>World folder</span>
                <input placeholder="world" value={form.levelName} onChange={(e) => patch('levelName', e.target.value)} />
              </label>
            </div>
            <div className="split-2">
              <label className="field">
                <span>Port</span>
                <input
                  type="number"
                  min={1024}
                  max={65535}
                  value={form.port}
                  onChange={(e) => patch('port', Number(e.target.value) || 19132)}
                />
                <small className="field-hint">Used by a server on this computer, so it cannot start on this one.</small>
              </label>
            </div>
            <label className="field">
              <span>MOTD</span>
              <input placeholder="Welcome to my Bedrock server" value={form.motd} onChange={(e) => patch('motd', e.target.value)} />
            </label>

          </section>



          <section className="host-section">

            <header>

              <h4>World</h4>

              <span>The first start creates this world; the name must match the folder above.</span>

            </header>

            <label className="field">

              <span>Seed</span>

              <input

                className="mono"

                placeholder="Leave empty for a random world"

                value={form.seed}

                onChange={(e) => patch('seed', e.target.value)}

              />

            </label>

            <label className="field">

              <span>Game mode</span>

              <select value={form.gamemode} onChange={(e) => patch('gamemode', e.target.value)}>

                {GAMEMODES.map((mode) => (

                  <option key={mode} value={mode}>

                    {mode}

                  </option>

                ))}

              </select>

            </label>

          </section>

        </div>



        <div className="host-col">

          <section className="host-section">

            <header>

              <h4>Access</h4>

              <span>Who can join and what they can do.</span>

            </header>

            <label className="toggle">

              <input

                type="checkbox"

                checked={form.onlineMode}

                onChange={(e) => patch('onlineMode', e.target.checked)}

              />

              <span>

                <strong>Online mode (Xbox Live auth)</strong>

                <small>

                  On: players need a real Microsoft account. Off: offline accounts can join — including yours

                  until you switch to an offline account.

                </small>

              </span>

            </label>

            <label className="toggle">

              <input

                type="checkbox"

                checked={form.allowCheats}

                onChange={(e) => patch('allowCheats', e.target.checked)}

              />

              <span>

                <strong>Allow cheats</strong>

                <small>Turns on the cheats toggle and command access for players.</small>

              </span>

            </label>

          </section>



          <section className="host-section">

            <header>

              <h4>Performance &amp; limits</h4>

              <span>Bedrock has no heap limit; this box only carries over from the Java page.</span>

            </header>

            <label className="field">

              <span>Max players</span>

              <input

                type="number"

                min={1}

                max={100}

                value={form.maxPlayers}

                onChange={(e) => patch('maxPlayers', Number(e.target.value) || 10)}

              />

            </label>

            <label className="field">

              <span>Memory setting</span>

              <select

                value={Math.min(form.memoryMb, maxMemoryMb || 1024)}

                onChange={(e) => patch('memoryMb', Number(e.target.value))}

              >

                {[1024, 2048, 4096].filter((mb) => mb <= (maxMemoryMb || 1024)).map((mb) => (

                  <option key={mb} value={mb}>

                    {mb / 1024} GB (display only — BDS ignores it)

                  </option>

                ))}

              </select>

              <small className="hint">

                The official Bedrock server manages its own memory; this value is kept so the row matches the Java

                server list and never makes the server promise more than it has.

              </small>

            </label>

          </section>

        </div>

      </div>

    </Modal>

  );

}



