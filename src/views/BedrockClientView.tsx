import { useCallback, useEffect, useState } from 'react';
import { useApp } from '../lib/app-context';
import { call } from '../lib/api';
import { Icon } from '../components/Icons';
import { Spinner } from '../components/Modal';

/** What the main process detected on this PC (bedrockclient:info). */
interface Detection {
  status: string;
  statusLabel: string;
  installed: boolean;
  version: string | null;
  installType: string;
  dataPath: string | null;
  worldsPath: string | null;
  worldCount: number;
  trialNote: string;
  warnings: string[];
  launch: { aumid: string | null; executablePath: string | null; protocol: boolean };
}

/** The client pack on disk (clientbedrock:status). */
interface PackStatus {
  found: boolean;
  dataRoot: string | null;
  packDir: string | null;
  installed: boolean;
  active: boolean;
  packId: string | null;
  version: string;
  files: { path: string; size: number }[];
  activationFile: string | null;
  note: string;
}

interface LaunchResult {
  launched: boolean;
  packActive: boolean;
  packs: string[];
  via?: string;
  error?: string;
}

interface WorldsFolder {
  ok: boolean;
  path: string | null;
  worldsPath: string | null;
  worldCount: number;
  error: string | null;
}

function pillFor(status: string): string {
  switch (status) {
    case 'ready':
    case 'detected':
      return 'ok';
    case 'update-available':
      return 'accent';
    case 'not-installed':
    case 'missing-dependency':
    case 'gaming-services-error':
    case 'launch-failed':
      return 'bad';
    default:
      return '';
  }
}

export function BedrockClientView() {
  const { run, notify, busy, setPage } = useApp();
  const [detection, setDetection] = useState<Detection | null>(null);
  const [pack, setPack] = useState<PackStatus | null>(null);
  const [loading, setLoading] = useState(true);
  const [launching, setLaunching] = useState(false);
  const [lastLaunch, setLastLaunch] = useState<LaunchResult | null>(null);
  const [packing, setPacking] = useState(false);
  const [error, setError] = useState('');

  const refresh = useCallback(async () => {
    const [nextDetection, nextPack] = await Promise.all([
      call<Detection>('bedrockclient:info', { force: false }).catch(() => null),
      call<PackStatus>('clientbedrock:status', false).catch(() => null)
    ]);
    if (nextDetection) setDetection(nextDetection);
    if (nextPack) setPack(nextPack);
    setLoading(false);
    return { detection: nextDetection, pack: nextPack };
  }, []);

  useEffect(() => {
    refresh().catch(() => setLoading(false));
  }, [refresh]);

  const installPack = async () => {
    setPacking(true);
    setError('');
    try {
      await call('clientbedrock:install', { force: true });
      await call('clientbedrock:active', true);
      // Re-read the pack: the install result lists file names, while the status has sizes and the
      // real active flag, so the card always shows what is on disk.
      await refresh();
      notify('success', 'Infinity Bedrock Client pack is installed and active');
    } catch (err) {
      const message = (err as Error).message;
      setError(message);
      notify('error', message);
    } finally {
      setPacking(false);
    }
  };

  const togglePack = async (active: boolean) => {
    setPacking(true);
    setError('');
    try {
      await call('clientbedrock:active', active);
      await refresh();
      notify(active ? 'success' : 'info', active ? 'Infinity Bedrock Client is active on the next launch' : 'Infinity Bedrock Client was switched off');
    } catch (err) {
      const message = (err as Error).message;
      setError(message);
      notify('error', message);
    } finally {
      setPacking(false);
    }
  };

  const launchWithPack = async () => {
    if (!detection?.installed) {
      notify('error', 'Install Bedrock Edition first — the Bedrock page shows what was detected');
      return;
    }
    setLaunching(true);
    setError('');
    try {
      const result = await call<LaunchResult>('clientbedrock:launch');
      setLastLaunch(result ?? null);
      if (result?.launched) {
        notify('success', result.packActive ? 'Infinity Bedrock Client is starting with the pack' : 'Bedrock is starting — the client pack is off');
      } else {
        notify('error', result?.error || 'Bedrock did not start');
      }
      await refresh();
    } catch (err) {
      const message = (err as Error).message;
      setError(message);
      notify('error', message);
    } finally {
      setLaunching(false);
    }
  };

  const openWorldsFolder = async () => {
    const result = await call<WorldsFolder>('bedrock:open-folder').catch(() => null);
    if (result?.ok) notify('info', `Opened ${result.path}`);
    else notify('error', result?.error || 'Could not open the Bedrock folder');
  };

  const openPackFolder = async () => {
    if (!pack?.packDir) return;
    const ok = await call<boolean>('bedrockworkspace:reveal', pack.packDir).catch(() => false);
    if (!ok) notify('error', 'Could not open the pack folder');
  };

  const status = detection?.status || '';
  const packInstalled = !!pack?.installed;
  const packActive = !!pack?.active;

  return (
    <div className="page">
      <div className="page-head">
        <div>
          <h1>Infinity Bedrock Client</h1>
          <p className="muted">
            A Bedrock client profile inside Infinity — detects your copy, applies the client pack, and launches through
            the same path Windows uses for Play.
          </p>
        </div>
        <span className={`pill ${pillFor(status)}`} title={status}>
          {loading ? 'Checking…' : detection?.statusLabel || '—'}
        </span>
      </div>

      {error && (
        <div className="inline-error">
          <Icon.Close size={14} />
          <span>{error}</span>
        </div>
      )}

      <div className="panel grid-strip">
        <div className="panel-block grow-pack">
          <div className="tile-art">{detection?.installed ? <Icon.Cube size={34} /> : <Icon.Lock size={30} />}</div>
          <div>
            <strong>{detection?.installed ? 'Minecraft: Bedrock Edition' : 'Bedrock not detected'}</strong>
            <span className="muted small-text">
              {detection?.version
                ? ` · ${detection.version}`
                : detection?.installed
                  ? ' · version not reported'
                  : ' · detected only if Bedrock is on this PC'}
            </span>
          </div>
          <div className="status-meta">
            {detection?.installed ? (
              <span>
                {detection.worldCount} world{detection.worldCount === 1 ? '' : 's'} · {detection.installType}
              </span>
            ) : (
              <span>Nothing to launch yet</span>
            )}
            {detection?.installed && detection?.dataPath ? (
              <button className="ghost small" onClick={openWorldsFolder}>
                <Icon.Folder size={13} /> Open folder
              </button>
            ) : (
              <button className="ghost small" onClick={() => call<boolean>('bedrock:open-store').catch(() => false)}>
                <Icon.Link size={13} /> Open store
              </button>
            )}
          </div>
        </div>

        <div className="panel-block pack-block">
          <div className="tile-art">
            {packActive ? <Icon.Check size={24} /> : packInstalled ? <Icon.Close size={24} /> : <Icon.Square size={24} />}
          </div>
          <div>
            <strong>Client pack</strong>
            <span className="muted small-text">
              {packActive
                ? 'Active on the next launch'
                : packInstalled
                  ? 'Installed, switched off'
                  : 'Switch it on to add splashes & language tweaks'}
            </span>
          </div>
          <div className="actions">
            {packActive ? (
              <button className="ghost small" disabled={!!(busy || packing)} onClick={() => togglePack(false)}>
                <Icon.Close size={13} /> Switch off
              </button>
            ) : (
              <button className="primary small" disabled={!!(busy || packing)} onClick={installPack}>
                {packing ? <Spinner size={13} /> : <Icon.Download size={13} />} {packInstalled ? 'Activate' : 'Install'}
              </button>
            )}
          </div>
        </div>

        <div className="panel-block launch-block">
          <div className="tile-art">
            <Icon.Play size={32} />
          </div>
          <div>
            <strong>Launch Bedrock</strong>
            <span className="muted small-text">Starts the client pack, then the game</span>
          </div>
          <div className="actions">
            {detection?.installed ? (
              <button className="primary" disabled={!!(busy || launching)} onClick={launchWithPack}>
                {launching ? <Spinner size={14} /> : <Icon.Play size={14} />}
                {lastLaunch?.launched ? 'Play again' : 'Play'}
              </button>
            ) : (
              <button className="ghost" onClick={() => call<boolean>('bedrock:open-store').catch(() => false)}>
                <Icon.Link size={13} /> Open store
              </button>
            )}
          </div>
        </div>
      </div>

      {packInstalled ? (
        <section className="panel">
          <div className="panel-head">
            <h3>
              <Icon.Folder size={15} /> Infinity Bedrock Client pack
            </h3>
            <span className="muted">
              {packActive ? 'Active' : 'Installed'} · {pack?.files?.length ? pack.files.length : 0} file
              {pack?.files?.length === 1 ? '' : 's'}
              {pack?.version ? ` · v${pack.version}` : ''}
            </span>
          </div>
          <div className="panel-body">
            {pack?.files && pack.files.length > 0 ? (
              <ul className="file-list">
                {pack.files.map((file) => (
                  <li key={file.path} className="mono">
                    {file.path}
                    <span className="muted small-text">{file.size ? ` · ${(file.size / 1024).toFixed(1)} KB` : ''}</span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="hint">The pack folder contains no files — install it first.</p>
            )}
          </div>
          <div className="panel-foot">
            <button className="ghost small" onClick={openPackFolder}>
              <Icon.Folder size={13} /> Open pack folder
            </button>
            <button className="ghost" onClick={() => setPage('bedrock')}>
              <Icon.Link size={13} /> Bedrock dashboard
            </button>
          </div>
        </section>
      ) : (
        <section className="panel">
          <div className="big-empty">
            <Icon.Cube size={32} />
            <strong>Install the Infinity Bedrock Client pack</strong>
            <p>
              When installed, the pack adds custom main-menu splashes and language strings to Bedrock on the next
              launch.
            </p>
            <button className="primary" disabled={!!(busy || packing || !pack?.found)} onClick={installPack}>
              {packing ? <Spinner size={14} /> : <Icon.Download size={14} />} Install client pack
            </button>
            {!loading && !pack?.found && <p className="hint">{pack?.note || 'Bedrock data folder not found.'}</p>}
          </div>
        </section>
      )}

      {lastLaunch && (
        <section className="panel">
          <div className="panel-head">
            <h3>
              <Icon.Play size={15} /> Last launch
            </h3>
            <span className="muted">{lastLaunch.launched ? 'Started' : 'Did not start'}</span>
          </div>
          <div className="panel-body">
            <p className="mono small-text">
              {lastLaunch.error || (lastLaunch.via ? `Started via ${lastLaunch.via}` : 'Started')}
              {lastLaunch.packActive ? ' · client pack active' : ' · client pack off'}
            </p>
          </div>
        </section>
      )}

      {detection && (
        <section className="panel">
          <div className="panel-head">
            <h3>
              <Icon.Cube size={15} /> Status
            </h3>
            <span className="muted">What the launcher detected</span>
          </div>
          <div className="panel-body">
            <dl className="sys-list">
              <div>
                <dt>Status</dt>
                <dd>{detection.statusLabel || '—'}</dd>
              </div>
              {detection.dataPath && (
                <div title={detection.dataPath}>
                  <dt>Data folder</dt>
                  <dd>{detection.dataPath}</dd>
                </div>
              )}
              {detection.worldsPath && (
                <div title={detection.worldsPath}>
                  <dt>Worlds folder</dt>
                  <dd>{detection.worldsPath}</dd>
                </div>
              )}
              {detection.version && (
                <div>
                  <dt>Version</dt>
                  <dd>{detection.version}</dd>
                </div>
              )}
              {detection.installType && (
                <div>
                  <dt>Install type</dt>
                  <dd>{detection.installType}</dd>
                </div>
              )}
              {detection.launch && (
                <div>
                  <dt>Launch target</dt>
                  <dd>{detection.launch.aumid || detection.launch.executablePath || 'minecraft://'}</dd>
                </div>
              )}
              {detection.trialNote && (
                <div>
                  <dt>Note</dt>
                  <dd>{detection.trialNote}</dd>
                </div>
              )}
              {detection.warnings?.length > 0 && (
                <div>
                  <dt>Warnings</dt>
                  <dd>{detection.warnings.join(' · ')}</dd>
                </div>
              )}
            </dl>
          </div>
          <div className="panel-foot">
            <button className="ghost small" onClick={() => refresh()}>
              <Icon.Refresh size={13} /> Refresh
            </button>
            <button className="ghost small" onClick={() => setPage('bedrock')}>
              <Icon.Link size={13} /> Bedrock dashboard
            </button>
          </div>
        </section>
      )}

      <div className="panel">
        <div className="panel-head">
          <h3>
            <Icon.Link size={15} /> What the client pack does
          </h3>
          <span className="muted">No Mojang textures are redistributed</span>
        </div>
        <div className="panel-body">
          <p>The Infinity Bedrock Client pack adds only a few things that don't require shipping any Minecraft art:</p>
          <ul>
            <li>A generated pack icon in the Bedrock pack picker.</li>
            <li>
              Custom main-menu <strong>splashes</strong> — the little launch-day lines under the version number.
            </li>
            <li>
              A few renamed translation strings (for example the names of the diamond, netherite ingot and beacon
              blocks) so the pack is visibly yours without touching vanilla textures.
            </li>
          </ul>
          <p className="hint">
            Bedrock only reads global packs at startup, so the new splashes appear on the next launch after the pack
            is switched on.
          </p>
        </div>
      </div>
    </div>
  );
}
