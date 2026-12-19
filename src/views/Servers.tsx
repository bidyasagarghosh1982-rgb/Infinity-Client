import { useEffect, useRef, useState } from 'react';
import { useApp } from '../lib/app-context';
import { call, formatNumber, onEvent, relativeTime } from '../lib/api';
import { Icon } from '../components/Icons';
import { Modal, Spinner } from '../components/Modal';
import { BedrockServersView } from './BedrockServers';
import type {
  ContentSort,
  InstallOutcome,
  ModrinthHit,
  PortStatus,
  ResolvePlan,
  SearchPlan,
  ServerContentGroup,
  ServerContentType,
  ServerEntry,
  ServerSample,
  ServerSoftware,
  ServerSoftwareInfo,
  SystemInfo,
  UpdateOutcome,
  UpdateReport,
  VersionInfo
} from '../lib/types';

const SORTS: { id: ContentSort; label: string }[] = [
  { id: 'relevance', label: 'Relevance' },
  { id: 'downloads', label: 'Downloads' },
  { id: 'follows', label: 'Followers' },
  { id: 'newest', label: 'Newest' },
  { id: 'updated', label: 'Recently updated' }
];

type Gamemode = NonNullable<ServerEntry['gamemode']>;
type Difficulty = NonNullable<ServerEntry['difficulty']>;

const GAMEMODES: { id: Gamemode; label: string; hint: string }[] = [
  { id: 'survival', label: 'Survival', hint: 'Gather, craft and fight' },
  { id: 'creative', label: 'Creative', hint: 'Unlimited blocks' },
  { id: 'adventure', label: 'Adventure', hint: 'Explore, no breaking' },
  { id: 'spectator', label: 'Spectator', hint: 'Fly through walls' }
];

const DIFFICULTIES: { id: Difficulty; label: string }[] = [
  { id: 'peaceful', label: 'Peaceful' },
  { id: 'easy', label: 'Easy' },
  { id: 'normal', label: 'Normal' },
  { id: 'hard', label: 'Hard' }
];

function uptime(ms?: number): string {
  if (!ms || ms < 1000) return 'just started';
  const seconds = Math.floor(ms / 1000);
  if (seconds < 60) return `${seconds}s`;
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes}m ${seconds % 60}s`;
  return `${Math.floor(minutes / 60)}h ${minutes % 60}m`;
}

export function ServersView() {
  const { state, run, notify, refresh } = useApp();
  const [creating, setCreating] = useState(false);
  const [tab, setTab] = useState<'java' | 'bedrock'>('java');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [logs, setLogs] = useState<Record<string, string[]>>({});
  const [command, setCommand] = useState('');
  const [system, setSystem] = useState<SystemInfo | null>(null);
  const [stats, setStats] = useState<Record<string, ServerSample[]>>({});
  const [port, setPort] = useState<PortStatus | null>(null);
  const [checkingPort, setCheckingPort] = useState(false);
  const [content, setContent] = useState<ServerContentGroup[]>([]);
  const [busyContent, setBusyContent] = useState<ServerContentType | null>(null);
  const [queries, setQueries] = useState<Record<string, string>>({});
  const [results, setResults] = useState<Record<string, ModrinthHit[]>>({});
  const [searching, setSearching] = useState<ServerContentType | null>(null);
  const [installingId, setInstallingId] = useState<string | null>(null);
  const [sorts, setSorts] = useState<Record<string, ContentSort>>({});
  const [versionFilters, setVersionFilters] = useState<Record<string, string>>({});
  const [loaderFilters, setLoaderFilters] = useState<Record<string, string>>({});
  const [plan, setPlan] = useState<{ type: ServerContentType; title: string; plan: ResolvePlan } | null>(null);
  const [resolving, setResolving] = useState<string | null>(null);
  const [installingPlan, setInstallingPlan] = useState(false);
  const [updates, setUpdates] = useState<Record<string, UpdateReport>>({});
  const [checkingUpdates, setCheckingUpdates] = useState<ServerContentType | null>(null);
  const [updatingAll, setUpdatingAll] = useState<ServerContentType | null>(null);
  const [repairing, setRepairing] = useState<ServerContentType | null>(null);
  const [aiPhrase, setAiPhrase] = useState('');
  const [aiType, setAiType] = useState<ServerContentType | ''>('');
  const [aiBusy, setAiBusy] = useState(false);
  const [aiNote, setAiNote] = useState('');
  const [publicIp, setPublicIp] = useState<{ ip: string | null; error?: string } | null>(null);
  const logRef = useRef<HTMLDivElement | null>(null);

  const servers = state.servers || [];
  const active = servers.find((s) => s.id === selectedId) || servers[0] || null;
  const history = (active && stats[active.id]) || [];
  const latest = history[history.length - 1];

  useEffect(() => {
    call<SystemInfo>('system:info')
      .then(setSystem)
      .catch(() => {});
    call<{ ip: string | null; error?: string }>('servers:public-ip')
      .then(setPublicIp)
      .catch(() => setPublicIp({ ip: null, error: 'Lookup unavailable' }));
  }, []);

  useEffect(() => {
    if (active && !logs[active.id]) {
      call<string[]>('servers:logs', active.id)
        .then((lines) => setLogs((prev) => ({ ...prev, [active.id]: Array.isArray(lines) ? lines : [] })))
        .catch(() => {});
    }
  }, [active?.id, logs]);

  useEffect(() => {
    return onEvent(({ type, payload }) => {
      if (type === 'server:log' && payload?.id) {
        setLogs((prev) => ({
          ...prev,
          [payload.id]: [...(prev[payload.id] || []).slice(-500), String(payload.line)]
        }));
      } else if (type === 'server:state') {
        refresh().catch(() => {});
      } else if (type === 'server:stats' && payload) {
        setStats((prev) => {
          const next = { ...prev };
          for (const [id, value] of Object.entries(payload as Record<string, { samples: ServerSample[] }>)) {
            next[id] = value?.samples || [];
          }
          return next;
        });
      }
    });
  }, [refresh]);

  useEffect(() => {
    const el = logRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [active?.id, logs]);

  const loadStats = async (id: string) => {
    try {
      const samples = await call<ServerSample[]>('servers:stats', id);
      setStats((prev) => ({ ...prev, [id]: Array.isArray(samples) ? samples : [] }));
    } catch {
      /* the server service is not up yet */
    }
  };

  const refreshPort = async (id: string) => {
    setCheckingPort(true);
    try {
      setPort(await call<PortStatus>('servers:port-check', id));
    } catch {
      setPort(null);
    } finally {
      setCheckingPort(false);
    }
  };

  useEffect(() => {
    if (!active) {
      setPort(null);
      setContent([]);
      return;
    }
    void loadStats(active.id);
    void refreshPort(active.id);
    void loadContent(active.id);
  }, [active?.id, active?.running]);

  const loadContent = async (id: string) => {
    try {
      const groups = await call<ServerContentGroup[]>('servers:content', id);
      setContent(Array.isArray(groups) ? groups : []);
    } catch {
      setContent([]);
    }
  };

  const addContent = async (type: ServerContentType) => {
    if (!active) return;
    setBusyContent(type);
    try {
      const res = await call<{ copied: number; rejected: string[] }>('servers:content-import', {
        id: active.id,
        type
      });
      if (res?.copied) {
        notify('success', `Added ${res.copied} file${res.copied === 1 ? '' : 's'}`);
        if (active.running) notify('info', 'Restart the server to load them');
      } else if (res?.rejected?.length) {
        notify('error', `Skipped ${res.rejected.length} file(s) with the wrong file type`);
      }
      await loadContent(active.id);
    } catch (err) {
      notify('error', (err as Error).message.replace(/^Error invoking remote method '[^']+':\s*/, ''));
    } finally {
      setBusyContent(null);
    }
  };

  const searchModrinth = async (type: ServerContentType) => {
    if (!active) return;
    setSearching(type);
    try {
      const hits = await call<ModrinthHit[]>('servers:content-search', {
        id: active.id,
        type,
        query: queries[type] || '',
        options: {
          sort: sorts[type] || 'relevance',
          gameVersion: versionFilters[type] || undefined,
          loader: loaderFilters[type] || undefined
        }
      });
      const list = Array.isArray(hits) ? hits : [];
      setResults((prev) => ({ ...prev, [type]: list }));
      if (list.length === 0) notify('info', `Nothing on Modrinth matches that for this server`);
    } catch (err) {
      notify('error', (err as Error).message.replace(/^Error invoking remote method '[^']+':\s*/, ''));
    } finally {
      setSearching(null);
    }
  };

  /** Resolves the project and everything it requires, then shows the plan for approval. */
  const openInstall = async (type: ServerContentType, hit: ModrinthHit) => {
    if (!active) return;
    setInstallingId(hit.project_id);
    try {
      const resolved = await call<ResolvePlan>('servers:content-resolve', {
        id: active.id,
        type,
        projectIds: [hit.project_id]
      });
      setPlan({ type, title: hit.title, plan: resolved });
    } catch (err) {
      notify('error', (err as Error).message.replace(/^Error invoking remote method '[^']+':\s*/, ''));
    } finally {
      setInstallingId(null);
    }
  };

  const installPlanNow = async () => {
    if (!active || !plan) return;
    setInstallingPlan(true);
    try {
      // Send the approved project ids; the main process resolves every file it writes.
      const outcome = await call<InstallOutcome>('servers:content-install-plan', {
        id: active.id,
        type: plan.type,
        projectIds: plan.plan.nodes
          .filter((node) => node.status === 'install' && node.projectId)
          .map((node) => node.projectId)
      });
      const parts = [`${outcome.installed.length} installed`];
      if (outcome.replaced.length) parts.push(`${outcome.replaced.length} replaced`);
      if (outcome.skipped.length) parts.push(`${outcome.skipped.length} already present`);
      if (outcome.failed.length) parts.push(`${outcome.failed.length} failed`);
      notify(outcome.failed.length ? 'error' : 'success', `${plan.title}: ${parts.join(' · ')}`);
      if (outcome.failed.length) {
        notify('info', outcome.failed.slice(0, 3).map((item) => `${item.title} — ${item.error}`).join('; '));
      }
      if (active.running) notify('info', 'Restart the server to load them');
      const type = plan.type;
      setPlan(null);
      setResults((prev) => ({ ...prev, [type]: [] }));
      setUpdates((prev) => ({ ...prev, [type]: undefined as unknown as UpdateReport }));
      await loadContent(active.id);
    } catch (err) {
      notify('error', (err as Error).message.replace(/^Error invoking remote method '[^']+':\s*/, ''));
    } finally {
      setInstallingPlan(false);
    }
  };

  const checkContentUpdates = async (type: ServerContentType) => {
    if (!active) return;
    setCheckingUpdates(type);
    try {
      const report = await call<UpdateReport>('servers:content-updates', { id: active.id, type });
      setUpdates((prev) => ({ ...prev, [type]: report }));
      notify(
        report.outdated ? 'info' : 'success',
        report.outdated
          ? `${report.outdated} update${report.outdated === 1 ? '' : 's'} available`
          : `Everything is up to date${report.unknown.length ? ` (${report.unknown.length} file(s) not on Modrinth)` : ''}`
      );
    } catch (err) {
      notify('error', (err as Error).message.replace(/^Error invoking remote method '[^']+':\s*/, ''));
    } finally {
      setCheckingUpdates(null);
    }
  };

  const applyContentUpdates = async (type: ServerContentType, projectIds?: string[]) => {
    if (!active) return;
    setUpdatingAll(type);
    try {
      const outcome = await call<UpdateOutcome>('servers:content-update-all', {
        id: active.id,
        type,
        projectIds: projectIds || []
      });
      notify(
        outcome.failed.length ? 'error' : 'success',
        outcome.updated.length
          ? `Updated ${outcome.updated.length} file${outcome.updated.length === 1 ? '' : 's'}`
          : 'Nothing needed an update'
      );
      if (outcome.failed.length) {
        notify('info', outcome.failed.slice(0, 3).map((item) => `${item.title} — ${item.error}`).join('; '));
      }
      if (active.running && outcome.updated.length) notify('info', 'Restart the server to load the new builds');
      const report = await call<UpdateReport>('servers:content-updates', { id: active.id, type });
      setUpdates((prev) => ({ ...prev, [type]: report }));
      await loadContent(active.id);
    } catch (err) {
      notify('error', (err as Error).message.replace(/^Error invoking remote method '[^']+':\s*/, ''));
    } finally {
      setUpdatingAll(null);
    }
  };

  const repairDependencies = async (type: ServerContentType) => {
    if (!active) return;
    setRepairing(type);
    try {
      const resolved = await call<ResolvePlan>('servers:content-repair', { id: active.id, type });
      if (!resolved.nodes.length) {
        notify('success', 'Every installed file has its required dependencies');
        return;
      }
      setPlan({ type, title: 'Missing dependencies', plan: resolved });
    } catch (err) {
      notify('error', (err as Error).message.replace(/^Error invoking remote method '[^']+':\s*/, ''));
    } finally {
      setRepairing(null);
    }
  };

  /** Versions to offer in the picker: the server's own first, then whatever the results mention. */
  const versionOptions = (type: ServerContentType) => {
    const group = content.find((entry) => entry.type === type);
    const options = new Set<string>();
    if (active?.mcVersion) options.add(active.mcVersion);
    if (group?.gameVersion) options.add(group.gameVersion);
    for (const hit of results[type] || []) {
      for (const version of (hit.versions || []).slice(0, 3)) options.add(version);
    }
    return [...options].slice(0, 12);
  };

  const toggleLoader = (type: ServerContentType, loader: string) => {
    setLoaderFilters((prev) => ({ ...prev, [type]: prev[type] === loader ? '' : loader }));
  };

  /** Reads a sentence into search terms, then fills the column with real Modrinth results. */
  const askAi = async () => {
    if (!active || !aiPhrase.trim()) return;
    const type =
      aiType || (content.find((group) => group.type !== 'resourcepacks')?.type as ServerContentType) || 'plugins';
    setAiBusy(true);
    try {
      const res = await call<SearchPlan & { hits: ModrinthHit[]; relaxed: boolean }>('ai:search', {
        id: active.id,
        type,
        phrase: aiPhrase
      });
      setResults((prev) => ({ ...prev, [type]: res.hits || [] }));
      setQueries((prev) => ({ ...prev, [type]: res.query }));
      setAiNote(
        `${res.source === 'ai' ? 'AI' : 'Built-in'} → “${res.query}”${
          res.categories.length ? ` · ${res.categories.join(', ')}` : ''
        }${res.relaxed ? ' · category filter relaxed' : ''}`
      );
      if (!(res.hits || []).length) notify('info', 'Nothing on Modrinth matches that for this server');
    } catch (err) {
      notify('error', (err as Error).message.replace(/^Error invoking remote method '[^']+':\s*/, ''));
    } finally {
      setAiBusy(false);
    }
  };

  const removeContent = async (type: ServerContentType, name: string) => {
    if (!active) return;
    try {
      await call('servers:content-remove', { id: active.id, type, name });
      await loadContent(active.id);
    } catch (err) {
      notify('error', (err as Error).message.replace(/^Error invoking remote method '[^']+':\s*/, ''));
    }
  };

  const setOnlineMode = async (onlineMode: boolean) => {
    if (!active) return;
    try {
      await call('servers:online-mode', { id: active.id, onlineMode });
      await refresh();
      notify('info', onlineMode ? 'Online mode on' : 'Online mode off');
      if (active.running) notify('info', 'Restart the server to apply it');
    } catch (err) {
      notify('error', (err as Error).message.replace(/^Error invoking remote method '[^']+':\s*/, ''));
    }
  };

  const start = async (server: ServerEntry) => {
    setSelectedId(server.id);
    const res = await run(`Starting ${server.name}`, () => call('servers:start', server.id));
    if (res) notify('success', `${server.name} is starting on localhost:${server.port}`);
  };

  const stop = async (server: ServerEntry) => {
    await run(`Stopping ${server.name}`, () => call('servers:stop', server.id));
    notify('info', `${server.name} stopped`);
  };

  const sendCommand = async () => {
    if (!active || !command.trim()) return;
    try {
      await call('servers:command', { id: active.id, command });
      setCommand('');
    } catch (err) {
      notify('error', (err as Error).message.replace(/^Error invoking remote method '[^']+':\s*/, ''));
    }
  };

  const copyAddress = async (address: string) => {
    try {
      await navigator.clipboard.writeText(address);
      notify('success', `Copied ${address}`);
    } catch {
      notify('error', 'Could not copy the address');
    }
  };

  return (
    <div className="page">
      <div className="page-head">
        <div>
          <h1>Servers</h1>
          <p className="muted">
            Host a Minecraft server on this PC and join it without leaving the launcher.
          </p>
        </div>
        <div className="page-head-actions">
          <button className="primary" onClick={() => setCreating(true)}>
            <Icon.Plus size={16} /> Host a server
          </button>
        </div>
      </div>

      <div className="seg-tabs server-tabs" role="tablist" aria-label="Server edition">
        <button
          role="tab"
          aria-selected={tab === 'java'}
          className={`seg-tab ${tab === 'java' ? 'on' : ''}`}
          onClick={() => setTab('java')}
        >
          <Icon.Chip size={14} /> Java Edition
        </button>
        <button
          role="tab"
          aria-selected={tab === 'bedrock'}
          className={`seg-tab ${tab === 'bedrock' ? 'on' : ''}`}
          onClick={() => setTab('bedrock')}
        >
          <Icon.Block size={14} /> Bedrock Edition
        </button>
      </div>

      {tab === 'bedrock' ? (
        <BedrockServersView embedded />
      ) : (
        <>
      {servers.length === 0 ? (
        <div className="panel big-empty">
          <Icon.Server size={34} />
          <strong>No servers yet</strong>
          <p>
            Create one and Infinity downloads the official server jar, writes the config and starts it. Vanilla
            servers run on Java 17+; players join with <span className="mono">localhost:port</span>.
          </p>
          <button className="primary" onClick={() => setCreating(true)}>
            <Icon.Plus size={16} /> Host my first server
          </button>
        </div>
      ) : (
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
                    {softwareLabel(server.software)} {server.mcVersion} · {server.memoryMb / 1024} GB RAM
                    {server.gamemode ? ` · ${server.gamemode}` : ''}
                  </span>
                </div>
                <span className={`pill ${server.running ? 'ok' : ''}`}>
                  {server.running ? 'Online' : 'Offline'}
                </span>
              </div>
              <div className="server-facts">
                <div>
                  <span>IP address</span>
                  <strong className="mono">{server.lanAddress || server.address || `localhost:${server.port}`}</strong>
                </div>
                <div>
                  <span>Port</span>
                  <strong className="mono">{server.port}</strong>
                </div>
                <div>
                  <span>Players</span>
                  <strong>{server.running ? `${server.players ?? 0}/${server.maxPlayers}` : server.maxPlayers}</strong>
                </div>
                <div>
                  <span>Auth</span>
                  <strong className={`mono ${server.onlineMode ? 'good' : 'warn'}`}>
                    {server.onlineMode ? 'Online' : 'Offline'}
                  </strong>
                </div>
                <div>
                  <span>TPS</span>
                  <strong>{server.running && server.tps != null ? server.tps.toFixed(1) : server.onlineMode ? 'Online' : 'Offline'}</strong>
                </div>
              </div>
              <div className="server-card-meta">
                <button
                  className="server-join"
                  onClick={(e) => {
                    e.stopPropagation();
                    copyAddress(server.lanAddress || `localhost:${server.port}`);
                  }}
                  title="Copy this address and send it to a friend"
                >
                  <Icon.Link size={12} />
                  {server.lanAddress || `localhost:${server.port}`}
                </button>
                <span className="spacer" />
                <span>{server.running ? uptime(server.uptimeMs) : relativeTime(server.lastStarted)}</span>
              </div>
              <div className="server-card-actions" onClick={(e) => e.stopPropagation()}>
                {server.running ? (
                  <button className="ghost small danger" onClick={() => stop(server)}>
                    <Icon.Close size={13} /> Stop
                  </button>
                ) : (
                  <button className="primary small" onClick={() => start(server)}>
                    <Icon.Play size={13} /> Start
                  </button>
                )}
                <button
                  className="ghost small"
                  onClick={() => run('Opening server folder', () => call('servers:open-folder', server.id))}
                >
                  <Icon.Folder size={13} /> Files
                </button>
                <button
                  className="icon-btn"
                  title="Delete server"
                  onClick={async () => {
                    if (!confirm(`Delete "${server.name}" and its world from this PC?`)) return;
                    await run('Deleting server', () => call('servers:delete', server.id));
                  }}
                >
                  <Icon.Trash size={15} />
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      {active && (
        <section className="panel server-dashboard">
          <div className="panel-head">
            <h3>
              <Icon.Server size={15} /> {active.name} performance
            </h3>
            <span className="muted">
              {active.running
                ? latest
                  ? 'Live · sampled every 3 s'
                  : 'Waiting for the first sample…'
                : 'Start the server to see live numbers'}
            </span>
          </div>

          <div className="dash-grid">
            <div className="dash-tile">
              <span>TPS</span>
              <strong className={latest?.tps != null && latest.tps < 18 ? 'warn' : 'good'}>
                {latest?.tps != null ? latest.tps.toFixed(1) : '—'}
              </strong>
              <small>
                {latest?.mspt == null
                  ? 'from the server tick report'
                  : latest.mspt < 1
                    ? 'under 1 ms per tick'
                    : `${latest.mspt.toFixed(1)} ms per tick`}
              </small>
            </div>
            <div className="dash-tile">
              <span>RAM</span>
              <strong>{latest ? `${latest.ramMb} MB` : '—'}</strong>
              <small>{active.memoryMb} MB heap limit</small>
            </div>
            <div className="dash-tile">
              <span>CPU</span>
              <strong>{latest?.cpuPct != null ? `${latest.cpuPct}%` : '—'}</strong>
              <small>of all cores</small>
            </div>
            <div className="dash-tile">
              <span>Players</span>
              <strong>{latest ? latest.players : active.players ?? 0}</strong>
              <small>of {active.maxPlayers} slots</small>
            </div>
          </div>

          <div className="dash-charts">
            <div className="dash-chart">
              <header>
                <span>TPS over time</span>
                <strong>target 20.0</strong>
              </header>
              <Sparkline values={history.map((sample) => sample.tps)} max={20} tone="ok" />
            </div>
            <div className="dash-chart">
              <header>
                <span>Memory over time</span>
                <strong>{active.memoryMb} MB limit</strong>
              </header>
              <Sparkline values={history.map((sample) => sample.ramMb)} max={Math.max(512, active.memoryMb)} tone="accent" />
            </div>
          </div>

          <div className="port-block">
            <header>
              <h4>Port status</h4>
              <button className="ghost small" onClick={() => refreshPort(active.id)} disabled={checkingPort}>
                {checkingPort ? <Spinner size={12} /> : <Icon.Link size={12} />} Recheck
              </button>
            </header>
            <div className="port-row">
              <span>Local {`localhost:${active.port}`}</span>
              <Pill state={port?.local} />
            </div>
            <div className="port-row">
              <span>LAN {port?.host ? `${port.host}:${active.port}` : `port ${active.port}`}</span>
              <Pill state={port?.lan} />
            </div>
            <div className="port-row">
              <span>Internet</span>
              <strong className="muted">Not testable from this PC</strong>
            </div>
            <div className="port-row">
              <span>Public IP</span>
              {publicIp?.ip ? (
                <button
                  className="server-join"
                  title="Copy the address to send to friends"
                  onClick={() => copyAddress(`${publicIp.ip}:${active.port}`)}
                >
                  <Icon.Link size={12} /> {publicIp.ip}:{active.port}
                </button>
              ) : (
                <strong className="muted">{publicIp?.error ? 'Lookup failed' : 'Checking…'}</strong>
              )}
            </div>
            <label className="port-row toggle-row">
              <span>Online mode (Mojang auth)</span>
              <input
                type="checkbox"
                checked={active.onlineMode}
                onChange={(event) => setOnlineMode(event.target.checked)}
              />
            </label>
            {port?.hints?.length ? (
              <ul className="port-hints">
                {port.hints.map((hint) => (
                  <li key={hint}>{hint}</li>
                ))}
              </ul>
            ) : null}
          </div>
        </section>
      )}

      {active && (
        <section className="panel server-content">
          <div className="panel-head">
            <h3>
              <Icon.Folder size={15} /> Content
            </h3>
            <span className="muted">
              Files go into the server folder
              {active.running ? ' — restart to load them' : ''}
            </span>
          </div>
          <div className="content-ai">
            <Icon.Bolt size={14} />
            <input
              placeholder="Describe it — “optimization mods”, “essential SMP plugins”"
              value={aiPhrase}
              onChange={(event) => setAiPhrase(event.target.value)}
              onKeyDown={(event) => event.key === 'Enter' && askAi()}
            />
            <select value={aiType} onChange={(event) => setAiType(event.target.value as ServerContentType | '')}>
              <option value="">Auto</option>
              {content
                .filter((group) => group.type !== 'resourcepacks')
                .map((group) => (
                  <option key={group.type} value={group.type}>
                    {group.label}
                  </option>
                ))}
            </select>
            <button className="ghost small" onClick={askAi} disabled={aiBusy || !aiPhrase.trim()}>
              {aiBusy ? <Spinner size={12} /> : 'Ask'}
            </button>
          </div>
          {aiNote && <p className="content-note">{aiNote}</p>}
          <div className="content-grid">
            {content.map((group) => (
              <div className="content-col" key={group.type}>
                <header>
                  <strong>{group.label}</strong>
                  <button
                    className="ghost small"
                    onClick={() => addContent(group.type)}
                    disabled={busyContent === group.type}
                  >
                    {busyContent === group.type ? <Spinner size={12} /> : <Icon.Plus size={12} />} Add
                  </button>
                </header>
                <div className="content-search">
                  <input
                    placeholder={`Search Modrinth ${group.type === 'resourcepacks' ? 'packs' : group.type}`}
                    value={queries[group.type] || ''}
                    onChange={(event) => setQueries((prev) => ({ ...prev, [group.type]: event.target.value }))}
                    onKeyDown={(event) => event.key === 'Enter' && searchModrinth(group.type)}
                  />
                  <button
                    className="ghost small"
                    title="Search Modrinth"
                    onClick={() => searchModrinth(group.type)}
                    disabled={searching === group.type}
                  >
                    {searching === group.type ? <Spinner size={12} /> : <Icon.Search size={12} />}
                  </button>
                </div>
                <div className="content-filters">
                  <select
                    className="content-version"
                    value={versionFilters[group.type] || group.gameVersion || ''}
                    onChange={(event) => {
                      setVersionFilters((prev) => ({ ...prev, [group.type]: event.target.value }));
                      void searchModrinth(group.type);
                    }}
                    title="Minecraft version"
                  >
                    {versionOptions(group.type).map((version) => (
                      <option key={version} value={version}>
                        {version}
                      </option>
                    ))}
                    {!group.gameVersion && <option value="">Any version</option>}
                  </select>
                  <select
                    className="content-sort"
                    value={sorts[group.type] || 'relevance'}
                    onChange={(event) => {
                      setSorts((prev) => ({ ...prev, [group.type]: event.target.value as ContentSort }));
                      void searchModrinth(group.type);
                    }}
                    title="Sort results"
                  >
                    {SORTS.map((option) => (
                      <option key={option.id} value={option.id}>
                        {option.label}
                      </option>
                    ))}
                  </select>
                </div>
                {(group.loaders || []).length > 0 && (
                  <div className="content-chips">
                    {(group.loaders || []).map((loader) => (
                      <button
                        key={loader}
                        className={`chip ${loaderFilters[group.type] === loader ? 'active' : ''}`}
                        onClick={() => {
                          toggleLoader(group.type, loader);
                          void searchModrinth(group.type);
                        }}
                        title={`Only ${loader} builds`}
                      >
                        {loader}
                      </button>
                    ))}
                  </div>
                )}
                {(results[group.type] || []).length > 0 && (
                  <ul className="content-results">
                    {(results[group.type] || []).map((hit) => (
                      <li key={hit.project_id}>
                        <span title={hit.description}>{hit.title}</span>
                        <small>{formatNumber(hit.downloads)}</small>
                        <button
                          className="ghost small"
                          onClick={() => openInstall(group.type, hit)}
                          disabled={installingId === hit.project_id}
                        >
                          {installingId === hit.project_id ? <Spinner size={11} /> : 'Install'}
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
                {group.type === 'resourcepacks' && (
                  <p className="content-hint content-note">
                    Servers hand packs to clients by URL, so a zip here is only kept with the server. Set{' '}
                    <span className="mono">resource-pack=</span> in server.properties to actually send one.
                  </p>
                )}
                {group.files.length === 0 ? (
                  <p className="content-empty">No {group.label.toLowerCase()} yet.</p>
                ) : (
                  <ul className="content-list">
                    {group.files.map((file) => (
                      <li key={file.name}>
                        <span className="mono" title={file.name}>
                          {file.name}
                        </span>
                        <small>{formatBytes(file.size)}</small>
                        <button
                          className="icon-btn"
                          title={`Remove ${file.name}`}
                          onClick={() => removeContent(group.type, file.name)}
                        >
                          <Icon.Trash size={13} />
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            ))}
          </div>
          {content.some((group) => group.type === 'plugins' || group.type === 'mods') ? null : (
            <p className="content-hint">
              Vanilla loads neither plugins nor mods — create a Paper, Fabric, Forge or NeoForge server for those.
            </p>
          )}
        </section>
      )}

      {active && (
        <section className="panel server-console">
          <div className="panel-head">
            <h3>
              <Icon.Terminal size={15} /> {active.name} console
            </h3>
            <span className={active.running ? 'good' : 'muted'}>
              {active.running
                ? `Running · ${active.lanAddress || `localhost:${active.port}`} (LAN) · localhost:${active.port}`
                : `Stopped · port ${active.port} · ${active.maxPlayers} max players`}
            </span>
          </div>
          <div className="server-log" ref={logRef}>
            {(logs[active.id] || []).length === 0 ? (
              <span className="muted">Start the server to see its log here.</span>
            ) : (
              (logs[active.id] || []).map((line, index) => (
                <div
                  key={index}
                  className={`console-line ${/error|exception|failed/i.test(line) ? 'err' : ''}`}
                >
                  {line}
                </div>
              ))
            )}
          </div>
          <div className="inline-form server-command">
            <input
              className="mono"
              placeholder={active.running ? 'say hello, op Steve, whitelist add …' : 'Start the server to send commands'}
              value={command}
              disabled={!active.running}
              onChange={(e) => setCommand(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && sendCommand()}
            />
            <button className="ghost" onClick={sendCommand} disabled={!active.running || !command.trim()}>
              Send
            </button>
          </div>
        </section>
      )}

      {active && content.some((group) => group.type !== 'resourcepacks') && (
        <section className="panel server-updates">
          <div className="panel-head">
            <h3>
              <Icon.Refresh size={15} /> Updates
            </h3>
            <span className="muted">Every jar is checked against Modrinth for this server's loader and version</span>
          </div>
          {content
            .filter((group) => group.type !== 'resourcepacks')
            .map((group) => {
              const report = updates[group.type];
              const busy = checkingUpdates === group.type || updatingAll === group.type || repairing === group.type;
              return (
                <div className="update-block" key={group.type}>
                  <header>
                    <strong>{group.label}</strong>
                    <span className="muted">{group.files.length} file(s)</span>
                    <div className="spacer" />
                    <button
                      className="ghost small"
                      onClick={() => checkContentUpdates(group.type)}
                      disabled={busy}
                    >
                      {checkingUpdates === group.type ? <Spinner size={12} /> : <Icon.Refresh size={12} />} Check
                    </button>
                    <button
                      className="ghost small"
                      onClick={() => applyContentUpdates(group.type)}
                      disabled={!report?.outdated || busy}
                    >
                      {updatingAll === group.type ? <Spinner size={12} /> : null} Update all
                    </button>
                    <button className="ghost small" onClick={() => repairDependencies(group.type)} disabled={busy}>
                      {repairing === group.type ? <Spinner size={12} /> : null} Fix dependencies
                    </button>
                  </header>
                  {report ? (
                    report.rows.length === 0 ? (
                      <p className="content-empty">
                        {report.unknown.length
                          ? `${report.unknown.length} file(s) Modrinth does not host — nothing to compare those to.`
                          : `Nothing installed in ${group.label.toLowerCase()} yet.`}
                      </p>
                    ) : (
                      <ul className="content-list update-list">
                        {report.rows.map((row) => (
                          <li key={row.projectId}>
                            <span title={row.name}>{row.title}</span>
                            <small className={row.status === 'outdated' ? 'update-warn' : ''}>
                              {row.status === 'outdated'
                                ? `${row.currentVersion} → ${row.latestVersion}`
                                : row.currentVersion}
                            </small>
                            {row.status === 'outdated' && (
                              <button
                                className="ghost small"
                                onClick={() => applyContentUpdates(group.type, [row.projectId])}
                                disabled={busy}
                              >
                                Update
                              </button>
                            )}
                          </li>
                        ))}
                      </ul>
                    )
                  ) : (
                    <p className="content-empty">
                      Check for updates to compare the installed jars with the newest compatible builds.
                    </p>
                  )}
                  {report?.unknown.length ? (
                    <p className="content-hint content-note">Not on Modrinth: {report.unknown.join(', ')}</p>
                  ) : null}
                </div>
              );
            })}
        </section>
      )}

        </>
      )}

      {plan && (
        <Modal
          title={`Install ${plan.title}`}
          subtitle={`${plan.plan.installCount} to install · ${plan.plan.alreadyCount} already present${
            plan.plan.missingCount ? ` · ${plan.plan.missingCount} unavailable` : ''
          }`}
          onClose={() => setPlan(null)}
          width={660}
          footer={
            <>
              <button className="ghost" onClick={() => setPlan(null)}>
                Cancel
              </button>
              <button
                className="primary"
                onClick={installPlanNow}
                disabled={installingPlan || plan.plan.installCount === 0}
              >
                {installingPlan ? <Spinner size={14} /> : <Icon.Download size={15} />} Install{' '}
                {plan.plan.installCount || 'nothing'}
              </button>
            </>
          }
        >
          <ul className="dep-tree">
            {plan.plan.nodes.map((node) => (
              <li
                key={node.projectId || node.slug}
                className={`dep-node ${node.status}`}
                style={{ marginLeft: node.depth * 18 }}
              >
                {node.iconUrl ? <img src={node.iconUrl} alt="" /> : <span className="dep-dot" />}
                <div className="dep-text">
                  <strong>{node.title}</strong>
                  <small>
                    {node.requiredBy ? `required by ${node.requiredBy}` : 'requested'}
                    {node.status === 'missing' ? ` · ${node.note || 'no compatible build'}` : ` · ${node.versionName}`}
                  </small>
                </div>
                <span className={`pill ${node.status === 'install' ? 'accent' : node.status === 'already' ? 'ok' : 'bad'}`}>
                  {node.status === 'install' ? 'install' : node.status === 'already' ? 'present' : 'not found'}
                </span>
                {node.conflicts?.includes('version-conflict') && <span className="pill warn">build conflict</span>}
                {node.conflicts?.includes('incompatible') && <span className="pill bad">incompatible</span>}
              </li>
            ))}
          </ul>
          {plan.plan.warnings.length > 0 && (
            <ul className="dep-warnings">
              {plan.plan.warnings.map((warning) => (
                <li key={warning}>{warning}</li>
              ))}
            </ul>
          )}
          {plan.plan.missingCount > 0 && (
            <p className="content-note">
              Unavailable builds are left out — install them by hand or pick another Minecraft version.
            </p>
          )}
        </Modal>
      )}

      {creating && (
        <CreateServerModal
          maxMemoryMb={system?.memory.maxMb ?? 4096}
          totalMemoryGb={system?.memory.totalGb}
          initialEdition={tab === 'bedrock' ? 'bedrock' : 'java'}
          onCreated={(server) => {
            if (tab === 'java') setSelectedId(server.id);
          }}
          onClose={() => setCreating(false)}
        />
      )}
    </div>
  );
}

function softwareLabel(id?: string): string {
  const labels: Record<string, string> = {
    vanilla: 'Vanilla',
    paper: 'Paper',
    purpur: 'Purpur',
    fabric: 'Fabric',
    forge: 'Forge',
    neoforge: 'NeoForge',
    velocity: 'Velocity'
  };
  return id ? labels[id] || id : 'Vanilla';
}

/** Small line chart drawn from the samples the server service collects every 3 s. */
function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 KB';
  if (bytes >= 1048576) return `${(bytes / 1048576).toFixed(1)} MB`;
  return `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

function Sparkline({ values, max, tone }: { values: (number | null)[]; max: number; tone: 'ok' | 'accent' }) {
  const series = values.filter((value): value is number => typeof value === 'number' && Number.isFinite(value));
  if (series.length < 2) return <div className="sparkline empty">Not enough samples yet</div>;
  const points = series
    .map((value, index) => {
      const x = (index / (series.length - 1)) * 100;
      const y = 30 - Math.min(1, Math.max(0, value / max)) * 28;
      return `${x.toFixed(2)},${y.toFixed(2)}`;
    })
    .join(' ');
  return (
    <svg className={`sparkline ${tone}`} viewBox="0 0 100 30" preserveAspectRatio="none" aria-label="Recent values">
      <polyline points={points} />
    </svg>
  );
}

function Pill({ state }: { state?: 'open' | 'closed' | 'unknown' }) {
  if (!state) return <strong className="muted">Checking…</strong>;
  if (state === 'open') return <strong className="good">Reachable</strong>;
  if (state === 'closed') return <strong className="warn">Nothing listening</strong>;
  return <strong className="muted">Unknown</strong>;
}

function CreateServerModal({
  maxMemoryMb,
  totalMemoryGb,
  initialEdition,
  onCreated,
  onClose
}: {
  maxMemoryMb: number;
  totalMemoryGb?: number;
  initialEdition?: 'java' | 'bedrock';
  onCreated: (server: Pick<ServerEntry, 'id' | 'name' | 'port'>) => void;
  onClose: () => void;
}) {
  const { run, notify, state } = useApp();
  const activeAccount = state.accounts.find((a) => a.id === state.activeAccountId);
  const [name, setName] = useState('');
  const [versions, setVersions] = useState<VersionInfo[]>([]);
  const [mcVersion, setMcVersion] = useState('');
  const [software, setSoftware] = useState<ServerSoftware>('vanilla');
  const [softwareList, setSoftwareList] = useState<ServerSoftwareInfo[]>([]);
  /** null = use the launcher's own Mojang version list (vanilla). */
  const [supported, setSupported] = useState<string[] | null>(null);
  const [versionError, setVersionError] = useState('');
  const [port, setPort] = useState(25565);
  const [memory, setMemory] = useState(Math.min(2048, maxMemoryMb));
  // Match the signed-in account: an offline account cannot join an online-mode server.
  const [onlineMode, setOnlineMode] = useState(activeAccount?.type === 'microsoft');
  const [whitelist, setWhitelist] = useState(false);
  const [maxPlayers, setMaxPlayers] = useState(10);
  const [motd, setMotd] = useState('');
  const [gamemode, setGamemode] = useState<Gamemode>('survival');
  const [difficulty, setDifficulty] = useState<Difficulty>('easy');
  const [seed, setSeed] = useState('');
  const [loading, setLoading] = useState(true);
  const [edition, setEdition] = useState<'java' | 'bedrock'>(initialEdition === 'bedrock' ? 'bedrock' : 'java');
  const [bdsVersions, setBdsVersions] = useState<string[]>([]);
  const [bdsVersion, setBdsVersion] = useState('');
  const [submitting, setSubmitting] = useState<'create' | 'start' | null>(null);

  useEffect(() => {
    call<{ versions: VersionInfo[] }>('app:versions')
      .then((data) => {
        const releases = data.versions.filter((v) => v.type === 'release');
        setVersions(releases.slice(0, 60));
        setMcVersion(releases[0]?.id || '');
      })
      .catch(() => notify('error', 'Could not load the version list'))
      .finally(() => setLoading(false));
  }, [notify]);

  useEffect(() => {
    call<ServerSoftwareInfo[]>('servers:software')
      .then((list) => setSoftwareList(Array.isArray(list) ? list : []))
      .catch(() => {});
  }, []);

  useEffect(() => {
    let cancelled = false;
    setVersionError('');
    setSupported(null);
    call<string[]>('servers:software-versions', software)
      .then((list) => {
        if (cancelled) return;
        if (software === 'vanilla') {
          setSupported(null);
          return;
        }
        const options = Array.isArray(list) ? list : [];
        setSupported(options);
        if (options.length > 0) setMcVersion((current) => (options.includes(current) ? current : options[0]));
      })
      .catch((err) => {
        if (cancelled) return;
        setSupported([]);
        setVersionError((err as Error).message.replace(/^Error invoking remote method '[^']+':\s*/, ''));
      });
    return () => {
      cancelled = true;
    };
  }, [software]);

  // Bedrock has its own build list (Microsoft's download page); it is loaded the first time the
  // Bedrock edition is selected, so a Java-only host never waits on the network for it.
  useEffect(() => {
    if (edition !== 'bedrock') return;
    setPort((current) => (current === 25565 ? 19132 : current));
    if (bdsVersions.length > 0) return;
    call<{ versions: string[]; current: string }>('bds:versions')
      .then((data) => {
        const list = Array.isArray(data?.versions) && data.versions.length ? data.versions : [data?.current || '1.21.60'];
        setBdsVersions(list);
        setBdsVersion((current) => current || list[0]);
      })
      .catch(() => {
        setBdsVersions(['1.21.60']);
        setBdsVersion((current) => current || '1.21.60');
      });
  }, [edition, bdsVersions.length]);

  const memorySteps = [1024, 2048, 3072, 4096, 6144, 8192].filter((mb) => mb <= maxMemoryMb);

  const versionOptions = supported === null ? versions.map((version) => version.id) : supported;
  const selected = softwareList.find((entry) => entry.id === software);
  const noVersions = supported !== null && supported.length === 0;

  const submit = async (startNow: boolean) => {
    if (edition === 'bedrock') {
      if (!bdsVersion) {
        notify('error', 'Pick a Bedrock version to host');
        return;
      }
      setSubmitting(startNow ? 'start' : 'create');
      const created = await run('Creating Bedrock server', () =>
        call<ServerEntry>('bds:create', {
          name: name.trim() || `Bedrock ${bdsVersion} server`,
          version: bdsVersion,
          port,
          maxPlayers,
          onlineMode,
          gamemode,
          seed: seed.trim()
        })
      );
      if (!created) {
        setSubmitting(null);
        return;
      }
      onCreated(created);
      onClose();
      notify('success', `${created.name} created on port ${created.port}`);
      if (startNow) {
        const started = await run(`Starting ${created.name}`, () => call('bds:start', created.id));
        if (started) notify('success', `Join with localhost:${created.port} once the server finishes starting`);
      }
      return;
    }
    if (!mcVersion || noVersions) {
      notify('error', 'Pick a version this software actually supports');
      return;
    }
    setSubmitting(startNow ? 'start' : 'create');
    const res = await run('Creating server', () =>
      call<ServerEntry>('servers:create', {
        name: name.trim() || `${selected?.label || 'Minecraft'} ${mcVersion} server`,
        mcVersion,
        software,
        port,
        memoryMb: memory,
        maxPlayers,
        onlineMode,
        motd: motd.trim(),
        gamemode,
        difficulty,
        seed: seed.trim(),
        whitelist
      })
    );
    if (!res) {
      setSubmitting(null);
      return;
    }
    onCreated(res);
    onClose();
    notify('success', `${res.name} created on port ${res.port}`);
    if (startNow) {
      const started = await run(`Starting ${res.name}`, () => call('servers:start', res.id));
      if (started) notify('success', `Join with localhost:${res.port} once the world finishes loading`);
    }
  };

  return (
    <Modal
      title="Host a server"
      subtitle="Runs on this PC. Java uses your Java runtime; Bedrock Edition downloads Microsoft's Bedrock server."
      onClose={onClose}
      width={900}
      footer={
        <>
          <button className="ghost" onClick={onClose} disabled={!!submitting}>
            Cancel
          </button>
          <button className="ghost" onClick={() => submit(false)} disabled={!!submitting}>
            {submitting === 'create' ? <Spinner size={14} /> : <Icon.Download size={15} />} Create only
          </button>
          <button className="primary" onClick={() => submit(true)} disabled={!!submitting}>
            {submitting === 'start' ? <Spinner size={14} /> : <Icon.Play size={15} />} Create &amp; start
          </button>
        </>
      }
    >
      <div className="host-form">
        <section className="host-section">
          <header>
            <h4>Edition</h4>
            <span>Java and Bedrock servers run differently — pick the game your friends play.</span>
          </header>
          <div className="seg-row">
            <button
              className={`seg slim ${edition === 'java' ? 'active' : ''}`}
              onClick={() => setEdition('java')}
            >
              Java Edition
            </button>
            <button
              className={`seg slim ${edition === 'bedrock' ? 'active' : ''}`}
              onClick={() => setEdition('bedrock')}
            >
              Bedrock Edition
            </button>
          </div>
        </section>

        {edition === 'bedrock' ? (
          <>
            <div className="host-col">
              <section className="host-section">
                <header>
                  <h4>Bedrock server</h4>
                  <span>Microsoft's official Bedrock Dedicated Server is downloaded on the first start.</span>
                </header>
                <label className="field">
                  <span>Server name</span>
                  <input
                    placeholder={`Bedrock ${bdsVersion || '1.21'} server`}
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                  />
                </label>
                <div className="split-2">
                  <label className="field">
                    <span>Bedrock version</span>
                    <select value={bdsVersion} onChange={(e) => setBdsVersion(e.target.value)}>
                      {bdsVersions.length === 0 && <option value="">Loading…</option>}
                      {bdsVersions.map((version) => (
                        <option key={version} value={version}>
                          {version}
                        </option>
                      ))}
                    </select>
                    <small className="hint">Builds are read from Microsoft's Bedrock server downloads.</small>
                  </label>
                  <label className="field">
                    <span>Port</span>
                    <input
                      type="number"
                      min={1024}
                      max={65535}
                      value={port}
                      onChange={(e) => setPort(Number(e.target.value) || 19132)}
                    />
                  </label>
                </div>
              </section>

              <section className="host-section">
                <header>
                  <h4>World</h4>
                  <span>Applied the first time the world generates.</span>
                </header>
                <div className="field">
                  <span>Gamemode</span>
                  <div className="seg-grid">
                    {GAMEMODES.map((mode) => (
                      <button
                        key={mode.id}
                        className={`seg ${gamemode === mode.id ? 'active' : ''}`}
                        onClick={() => setGamemode(mode.id)}
                      >
                        <strong>{mode.label}</strong>
                        <small>{mode.hint}</small>
                      </button>
                    ))}
                  </div>
                </div>
                <label className="field">
                  <span>Seed</span>
                  <input
                    className="mono"
                    placeholder="Leave empty for a random world"
                    value={seed}
                    onChange={(e) => setSeed(e.target.value)}
                  />
                </label>
              </section>
            </div>

            <div className="host-col">
              <section className="host-section">
                <header>
                  <h4>Access</h4>
                  <span>Who is allowed in.</span>
                </header>
                <label className="toggle">
                  <input type="checkbox" checked={onlineMode} onChange={(e) => setOnlineMode(e.target.checked)} />
                  <span>
                    <strong>Online mode (Xbox Live auth)</strong>
                    <small>When it is off, offline accounts can join the Bedrock server too.</small>
                  </span>
                </label>
                <label className="field">
                  <span>Max players</span>
                  <input
                    type="number"
                    min={1}
                    max={100}
                    value={maxPlayers}
                    onChange={(e) => setMaxPlayers(Number(e.target.value) || 10)}
                  />
                </label>
                <p className="hint">
                  Bedrock's world options (difficulty, cheats, allow-list) are written to server.properties and can be
                  changed later from the Bedrock tab.
                </p>
              </section>
            </div>
          </>
        ) : (
          <>
        <div className="host-col">
          <section className="host-section">
            <header>
              <h4>Software</h4>
              <span>One click: the launcher fetches the official build.</span>
            </header>
            <div className="software-grid">
              {(softwareList.length > 0 ? softwareList : [{ id: 'vanilla' as ServerSoftware, label: 'Vanilla', blurb: 'Official Mojang server', content: 'none' as const }]).map(
                (entry) => (
                  <button
                    key={entry.id}
                    className={`seg ${software === entry.id ? 'active' : ''}`}
                    onClick={() => setSoftware(entry.id)}
                  >
                    <strong>{entry.label}</strong>
                    <small>{entry.blurb}</small>
                  </button>
                )
              )}
            </div>
            {selected?.installer && (
              <small className="hint">Installs itself on the first start — that run takes a few minutes.</small>
            )}
            {selected?.proxy && (
              <small className="hint">
                A proxy has no world of its own: point it at your other servers in <span className="mono">velocity.toml</span>.
              </small>
            )}
          </section>

          <section className="host-section">
            <header>
              <h4>Server</h4>
              <span>Name it after your world or your friends' group.</span>
            </header>
            <label className="field">
              <span>Server name</span>
              <input
                placeholder={`Minecraft ${mcVersion} server`}
                value={name}
                onChange={(e) => setName(e.target.value)}
              />
            </label>
            <div className="split-2">
              <label className="field">
                <span>{software === 'velocity' ? 'Velocity version' : 'Version'}</span>
                <select
                  value={mcVersion}
                  onChange={(e) => setMcVersion(e.target.value)}
                  disabled={loading || noVersions}
                >
                  {loading && <option>Loading…</option>}
                  {noVersions && <option value="">Not published yet</option>}
                  {versionOptions.map((version) => (
                    <option key={version} value={version}>
                      {version}
                    </option>
                  ))}
                </select>
                {versionError && <small className="hint">{versionError}</small>}
              </label>
              <label className="field">
                <span>Port</span>
                <input
                  type="number"
                  min={1024}
                  max={65535}
                  value={port}
                  onChange={(e) => setPort(Number(e.target.value) || 25565)}
                />
              </label>
            </div>
            <label className="field">
              <span>MOTD</span>
              <input placeholder="Welcome to my server" value={motd} onChange={(e) => setMotd(e.target.value)} />
            </label>
          </section>
        </div>

        <div className="host-col">
          <section className="host-section">
            <header>
              <h4>World</h4>
              <span>Applied the first time the world generates.</span>
            </header>
            <div className="field">
              <span>Gamemode</span>
              <div className="seg-grid">
                {GAMEMODES.map((mode) => (
                  <button
                    key={mode.id}
                    className={`seg ${gamemode === mode.id ? 'active' : ''}`}
                    onClick={() => setGamemode(mode.id)}
                  >
                    <strong>{mode.label}</strong>
                    <small>{mode.hint}</small>
                  </button>
                ))}
              </div>
            </div>
            <div className="field">
              <span>Difficulty</span>
              <div className="seg-row">
                {DIFFICULTIES.map((level) => (
                  <button
                    key={level.id}
                    className={`seg slim ${difficulty === level.id ? 'active' : ''}`}
                    onClick={() => setDifficulty(level.id)}
                  >
                    {level.label}
                  </button>
                ))}
              </div>
            </div>
            <label className="field">
              <span>Seed</span>
              <input
                className="mono"
                placeholder="Leave empty for a random world"
                value={seed}
                onChange={(e) => setSeed(e.target.value)}
              />
            </label>
          </section>
        </div>

        <div className="host-col">
          <section className="host-section">
            <header>
              <h4>Access</h4>
              <span>Who is allowed in.</span>
            </header>
            <label className="toggle">
              <input type="checkbox" checked={onlineMode} onChange={(e) => setOnlineMode(e.target.checked)} />
              <span>
                <strong>Online mode (Mojang auth)</strong>
                <small>
                  When it is on, players must sign in with a real Microsoft account. When it is off, offline ("cracked")
                  accounts can join — including {activeAccount?.type === 'microsoft' ? 'you, until you switch to an offline account' : 'you, since your active account is offline'}.
                  Your active account is {activeAccount?.type === 'microsoft' ? 'a Microsoft account' : 'an offline account'}.
                </small>
              </span>
            </label>
            <label className="toggle">
              <input type="checkbox" checked={whitelist} onChange={(e) => setWhitelist(e.target.checked)} />
              <span>
                <strong>Whitelist only</strong>
                <small>
                  Only names you add with <span className="mono">whitelist add</span> in the console can join.
                </small>
              </span>
            </label>
          </section>

          <section className="host-section">
            <header>
              <h4>Performance</h4>
              <span>Keep some RAM free for the game itself.</span>
            </header>
            <label className="field">
              <span>
                Memory <strong className="accent-text">{Math.round((memory / 1024) * 10) / 10} GB</strong>
              </span>
              <input
                type="range"
                min={1024}
                max={maxMemoryMb}
                step={512}
                value={Math.min(memory, maxMemoryMb)}
                onChange={(e) => setMemory(Number(e.target.value))}
              />
              <div className="chip-row">
                {memorySteps.map((mb) => (
                  <button
                    key={mb}
                    className={`chip soft clickable ${memory === mb ? 'on' : ''}`}
                    onClick={() => setMemory(mb)}
                  >
                    {mb / 1024} GB
                  </button>
                ))}
              </div>
              <small className="hint">
                {totalMemoryGb ? `This PC has ${totalMemoryGb} GB. ` : ''}
                Max {Math.round(maxMemoryMb / 1024)} GB here; a vanilla server is happy with 2 GB.
              </small>
            </label>
            <label className="field">
              <span>Max players</span>
              <input
                type="number"
                min={1}
                max={200}
                value={maxPlayers}
                onChange={(e) => setMaxPlayers(Number(e.target.value) || 10)}
              />
            </label>
          </section>
        </div>
          </>
        )}
      </div>
    </Modal>
  );
}
