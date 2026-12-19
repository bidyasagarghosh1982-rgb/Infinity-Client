import { useEffect, useState } from 'react';
import { useApp } from '../lib/app-context';
import { call, loaderLabel } from '../lib/api';
import { Icon } from '../components/Icons';
import { SkinHead } from '../components/SkinRender';

type ClientId = 'infinity' | 'fast';

/** What the main process found in mods/ for FSR Reloaded, verified against Modrinth metadata. */
interface FsrStatus {
  status: 'ok' | 'missing' | 'incompatible' | 'unverified' | 'unavailable' | 'unsupported-loader';
  statusLabel: string;
  installed: boolean;
  compatible: boolean;
  version: string | null;
  reason: string;
  requested: boolean;
  candidate: { versionNumber: string; versionType: string } | null;
  /** GPU info from the host, or null when not yet probed. May be absent in older builds. */
  gpu?: { description: string; weakForFsr: boolean } | null;
}

/** What the built-in performance pack installs into a Fabric/Quilt instance. */
const PERF_MODS = [
  'Sodium',
  'Sodium Extra',
  'Lithium',
  'FerriteCore',
  'Krypton',
  'ModernFix',
  'EntityCulling',
  'ImmediatelyFast',
  'Dynamic FPS',
  'MemoryLeakFix'
];
// FSR Reloaded is not listed here: it has its own verified row below, because whether it can be
// installed at all depends on the instance's exact Minecraft version and loader.

const CLIENTS: { id: ClientId; name: string; tagline: string }[] = [
  { id: 'infinity', name: 'Infinity Client', tagline: 'The official client' },
  { id: 'fast', name: 'FastClient', tagline: 'Lightweight & Fast' }
];

export function ClientsView() {
  const { state, setPage, run, notify } = useApp();
  const instances = state.instances;
  const [instanceId, setInstanceId] = useState(state.selectedInstanceId || instances[0]?.id || '');
  const [launching, setLaunching] = useState<ClientId | null>(null);
  const [optimizing, setOptimizing] = useState(false);
  const [modBusy, setModBusy] = useState(false);
  const [modStatus, setModStatus] = useState<{ message: string; ready: boolean; skin: boolean; cape: boolean } | null>(
    null
  );
  const [perfNote, setPerfNote] = useState('');
  const [fsr, setFsr] = useState<FsrStatus | null>(null);
  const [fsrBusy, setFsrBusy] = useState(false);
  const [clientInstalled, setClientInstalled] = useState<boolean | null>(null);

  const instance = instances.find((i) => i.id === instanceId) || instances[0] || null;
  const account = state.accounts.find((a) => a.id === state.activeAccountId);
  const running = state.running;

  const launch = async (client: ClientId) => {
    if (!instance) {
      notify('error', 'Create an instance first');
      setPage('instances');
      return;
    }
    if (!account) {
      notify('error', 'Create an offline account or sign in with Microsoft first');
      setPage('accounts');
      return;
    }
    setLaunching(client);
    const label = client === 'fast' ? 'Fast Client' : 'Infinity Client';
    const res = await run(`Starting ${label}`, () =>
      call('clients:launch', { instanceId: instance.id, client })
    );
    setLaunching(null);
    if (res) notify('success', `${label} is starting ${instance.name} — watch the console for the log`);
  };

  useEffect(() => {
    let cancelled = false;
    if (!instance) {
      setFsr(null);
      setClientInstalled(null);
      return;
    }
    call<FsrStatus>('instances:fsr-status', instance.id)
      .then((status) => {
        if (!cancelled) setFsr(status);
      })
      .catch(() => {
        if (!cancelled) setFsr(null);
      });
    call<{ installed: boolean }>('clients:status', instance.id)
      .then((status) => {
        if (!cancelled) setClientInstalled(!!status?.installed);
      })
      .catch(() => {
        if (!cancelled) setClientInstalled(null);
      });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [instance?.id]);

  const optimize = async () => {
    if (!instance) return;
    setOptimizing(true);
    const res = await run('Installing performance mods', () => call('instances:optimize', instance.id));
    setOptimizing(false);
    if (res) {
      const failed: string[] = res.failed || [];
      const details: { slug: string; reason: string }[] = res.failedDetails || [];
      notify(
        'success',
        `Performance pack: ${res.installed.length} mods installed${failed.length ? ` · ${failed.length} skipped` : ''}`
      );
      // A skipped mod used to be invisible, which made the FSR switch look broken.
      setPerfNote(details.length ? details.map((entry) => `${entry.slug}: ${entry.reason}`).join(' · ') : '');
      call<FsrStatus>('instances:fsr-status', instance.id)
        .then(setFsr)
        .catch(() => {});
    }
  };

  const installFsr = async () => {
    if (!instance) return;
    setFsrBusy(true);
    const res = await run('Checking FSR Upscaler', () => call('instances:install-fsr', instance.id));
    setFsrBusy(false);
    if (res) {
      if (res.state) setFsr(res.state);
      notify(res.ok ? 'success' : 'error', res.message || 'FSR Upscaler could not be verified');
    }
  };

  const installMod = async () => {
    if (!instance) return;
    if (!account) {
      notify('error', 'Create an offline account or sign in with Microsoft first');
      setPage('accounts');
      return;
    }
    setModBusy(true);
    const res = await run('Installing Infinity Client mod', () => call('clients:install-mod', instance.id));
    setModBusy(false);
    if (res) {
      setModStatus(res);
      setClientInstalled(!!res.ready);
      notify(res.ready ? 'success' : 'error', res.message);
    }
  };

  return (
    <div className="page clients-page">
      <section className="clients-hub">
        <div className="clients-hub-bg" />
        <div className="clients-hub-veil" />

        <div className="clients-hub-head">
          <span className="clients-hub-mark">
            <Icon.Gamepad size={20} />
          </span>
          <div>
            <h1>Clients</h1>
            <p>Choose your client to play Minecraft</p>
          </div>
          <div className="clients-hub-actions">
            {instances.length > 0 && (
              <select value={instance?.id || ''} onChange={(e) => setInstanceId(e.target.value)}>
                {instances.map((i) => (
                  <option key={i.id} value={i.id}>
                    {i.name} · {i.mcVersion}
                  </option>
                ))}
              </select>
            )}
            {running && <span className="pill ok">Running</span>}
          </div>
        </div>

        {!instance ? (
          <div className="clients-hub-empty">
            <Icon.Layers size={28} />
            <strong>No instance yet</strong>
            <p>Both clients launch one of your instances. Create one first, then come back here.</p>
            <button className="primary" onClick={() => setPage('instances')}>
              <Icon.Plus size={15} /> Create instance
            </button>
          </div>
        ) : (
          <div className="clients-cards">
            {CLIENTS.map((client) => (
              <article key={client.id} className={`client-hero ${client.id}`}>
                <span className="client-hero-logo">
                  {client.id === 'infinity' ? <Icon.Infinity size={84} /> : <span className="fast-mark">F</span>}
                </span>
                <h3>{client.name}</h3>
                <p>{client.tagline}</p>
                <span className={`client-hero-state ${client.id === 'infinity' && clientInstalled ? 'on' : ''}`}>
                  <i />
                  {client.id === 'fast'
                    ? 'Profile ready'
                    : clientInstalled == null
                      ? 'Checking…'
                      : clientInstalled
                        ? 'Installed'
                        : 'Not installed — install below'}
                </span>
                <button
                  className="client-hero-launch"
                  onClick={() => launch(client.id)}
                  disabled={!!launching || !!running}
                >
                  <Icon.Play size={15} />
                  {launching === client.id ? 'Starting…' : running ? 'Running' : 'Launch'}
                </button>
              </article>
            ))}
          </div>
        )}

        {instance && (
          <p className="clients-hub-foot">
            {account ? (
              <>
                {account.localSkin ? <SkinHead src={account.localSkin} size={18} /> : <Icon.User size={14} />}
                Playing as <strong>{account.name}</strong> · {instance.name} · {instance.mcVersion} ·{' '}
                {loaderLabel(instance.loader)} · {instance.memoryMb / 1024} GB
              </>
            ) : (
              <>
                <Icon.User size={14} /> No account yet — add one to launch
              </>
            )}
          </p>
        )}
      </section>

      {instance && (
        <section className="panel perf-panel">
          <div className="panel-head">
            <div>
              <h3>Built-in performance</h3>
              <p className="muted small-text">
                These mods live in <strong>{instance.name}</strong> and are loaded by both clients. The first
                launch of a Fabric instance installs them automatically.
              </p>
            </div>
            <button
              className="primary"
              onClick={optimize}
              disabled={optimizing || instance.loader === 'vanilla'}
            >
              <Icon.Bolt size={15} />
              {optimizing ? 'Installing…' : instance.optimized ? 'Repair pack' : 'Install pack'}
            </button>
          </div>
          <div className="perf-chips">
            {PERF_MODS.map((mod) => (
              <span key={mod} className="perf-chip">
                <Icon.Check size={12} /> {mod}
              </span>
            ))}
          </div>
          <div className="perf-fsr">
            <span className={`perf-chip ${fsr && fsr.status !== 'ok' ? 'warn' : ''}`}>
              {fsr?.status === 'ok' ? <Icon.Check size={12} /> : <Icon.Close size={12} />} FSR Upscaler
            </span>
            {fsr && (
              <span className="muted small-text">
                {fsr.statusLabel}
                {fsr.version ? ` · build ${fsr.version}` : ''} · {instance.mcVersion} / {loaderLabel(instance.loader)}
              </span>
            )}
            {fsr?.status === 'unsupported-loader' ? (
              <button className="ghost small" disabled={fsrBusy}>
                <Icon.Close size={13} /> Can't install here
              </button>
            ) : (
              <button
                className="ghost small"
                onClick={installFsr}
                disabled={fsrBusy || !fsr || fsr.status === 'unavailable' || instance.instanceType === 'bedrock'}
              >
                <Icon.Download size={13} />
                {fsrBusy
                  ? 'Working…'
                  : fsr?.status === 'ok'
                    ? 'Reinstall'
                    : fsr?.status === 'incompatible'
                      ? 'Fix mismatch'
                      : fsr?.status === 'unverified'
                        ? 'Replace with verified build'
                        : 'Install FSR Upscaler'}
              </button>
            )}
          </div>
          {fsr && (
            <p className="hint">
              {fsr.reason}
              {fsr.status === 'unsupported-loader' ? `
                The launcher can only install FSR Reloaded on Fabric/Quilt instances. OpenGL 2.1 support
                depends on the FSR build and the game renderer, not on this launcher.` : ''}
              {fsr.status !== 'unsupported-loader' && fsr.gpu ? `
                GPU: ${fsr.gpu.description}${fsr.gpu.weakForFsr ? ' — may be too weak for FSR' : ''}` : ''}
            </p>
          )}
          {fsr?.status === 'unsupported-loader' && (
            <p className="hint">
              FSR Reloaded is a Fabric/Quilt client mod. It cannot be installed on a {instance.loader} instance,
              including on legacy OpenGL 2.1 contexts — whether it runs on a given GPU is decided by the FSR
              build and the game renderer, not by this launcher.
            </p>
          )}
          {perfNote && <p className="hint">{perfNote}</p>}
          {instance.loader === 'vanilla' && (
            <p className="hint">
              This instance is <strong>Vanilla</strong>, so Minecraft will not load Sodium or any other mod.
              Create a Fabric instance (Instances → New instance → Fabric) to use the performance pack.
            </p>
          )}
        </section>
      )}

      {instance && (
        <section className="panel perf-panel">
          <div className="panel-head">
            <div>
              <h3>Infinity Client mod</h3>
              <p className="muted small-text">
                The real client: a Fabric mod dropped into <strong>{instance.name}</strong>. Press{' '}
                <kbd>Right Shift</kbd> in game for the client menu and HUD, and your own skin and cape are
                applied to your player.
              </p>
            </div>
            <button className="primary" onClick={installMod} disabled={modBusy || instance.loader === 'vanilla'}>
              <Icon.Bolt size={15} />
              {modBusy ? 'Installing…' : modStatus ? 'Reinstall mod' : 'Install mod'}
            </button>
          </div>
          <div className="perf-chips">
            {['Infinity HUD', 'Right Shift menu', 'Custom skin', 'Cape', 'Fabric API'].map((item) => (
              <span key={item} className="perf-chip">
                <Icon.Check size={12} /> {item}
              </span>
            ))}
          </div>
          {modStatus && <p className="hint">{modStatus.message}</p>}
          {instance.loader === 'vanilla' && (
            <p className="hint">
              This instance is <strong>Vanilla</strong>, so Minecraft cannot load mods. Create a Fabric
              instance to use the Infinity Client.
            </p>
          )}
        </section>
      )}

      <p className="hint">
        Fast Client does not modify your instance: it only writes the lean graphics options into
        <code> options.txt </code> and adds the performance JVM flags for that launch. Infinity Client keeps your
        normal settings.
      </p>
    </div>
  );
}
