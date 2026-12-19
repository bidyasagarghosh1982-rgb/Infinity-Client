import { useCallback, useMemo, useState } from 'react';
import { call } from '../lib/api';
import { useApp } from '../lib/app-context';
import { Icon } from '../components/Icons';

interface UpdateRow {
  projectId: string;
  title: string;
  currentVersion: string;
  latestVersion: string;
  status: 'outdated' | 'current';
  file: string;
}

interface Report {
  type: string;
  rows: UpdateRow[];
  outdated: number;
  current: number;
  unknown: string[];
  checkedAt: number;
}

interface Result {
  instanceId: string;
  instanceName: string;
  dir: string;
  report: Report;
}

/** Mod update checker: hash the installed jars, ask Modrinth, list what is old. Read-only. */
export function ModUpdatesView() {
  const { state, notify } = useApp();
  const [selected, setSelected] = useState(state.selectedInstanceId || state.instances[0]?.id || '');
  const [result, setResult] = useState<Result | null>(null);
  const [busy, setBusy] = useState(false);

  const instance = useMemo(
    () => state.instances.find((row) => row.id === selected) || state.instances[0] || null,
    [state.instances, selected]
  );

  const check = useCallback(async () => {
    if (!instance) return;
    setBusy(true);
    try {
      const next = await call<Result>('mods:updates-check', instance.id);
      setResult(next);
      const report = next.report;
      if (report.outdated) {
        notify('success', `${report.outdated} update${report.outdated === 1 ? '' : 's'} found in ${next.instanceName}`);
      } else if (report.rows.length) {
        notify('success', `All ${report.current} recognised mods are current in ${next.instanceName}`);
      } else {
        notify(
          'success',
          `No mod in ${next.instanceName} has a Modrinth record (${report.unknown.length} file${report.unknown.length === 1 ? '' : 's'} checked)`
        );
      }
    } catch (err) {
      notify('error', (err as Error).message);
    } finally {
      setBusy(false);
    }
  }, [instance, notify]);

  const shown = result && instance && result.instanceId === instance.id ? result : null;

  return (
    <div className="page modupdates">
      <div className="page-head">
        <div>
          <h1>Mod Updates</h1>
          <p>
            Hash each mod file, ask Modrinth for the newest build for this loader and game version, and list what is
            old. Nothing is downloaded or replaced.
          </p>
        </div>
        <div className="page-head-actions">
          <button className="ghost" onClick={check} disabled={!instance || busy}>
            <Icon.Refresh size={14} /> {busy ? 'Checking…' : 'Check updates'}
          </button>
        </div>
      </div>

      {state.instances.length === 0 ? (
        <section className="panel">
          <p className="muted">No instances yet. Create one on the Instances page first.</p>
        </section>
      ) : (
        <>
          <div className="segmented vp-instances">
            {state.instances.map((row) => (
              <button
                key={row.id}
                className={row.id === instance?.id ? 'active' : ''}
                onClick={() => {
                  setSelected(row.id);
                  setResult(null);
                }}
                title={row.name}
              >
                {row.name}
              </button>
            ))}
          </div>

          {instance && (
            <section className="panel">
              <div className="panel-head">
                <h3>{instance.name}</h3>
                <span className="muted">
                  {instance.mcVersion} · {instance.loader}
                </span>
              </div>
              {!shown ? (
                <p className="muted">
                  Click “Check updates” to read the mod folder. The check needs an internet connection for Modrinth.
                </p>
              ) : (
                <>
                  <div className="mu-counts">
                    <span className="mu-count warn">{shown.report.outdated} outdated</span>
                    <span className="mu-count ok">{shown.report.current} current</span>
                    <span className="muted small">
                      Checked {new Date(shown.report.checkedAt).toLocaleTimeString()}
                    </span>
                  </div>

                  {shown.report.rows.length === 0 ? (
                    <p className="muted">No mod files in this instance, or none that Modrinth recognises.</p>
                  ) : (
                    <ul className="mu-list">
                      {shown.report.rows.map((row) => (
                        <li key={row.projectId} className={row.status === 'outdated' ? 'outdated' : ''}>
                          <span className="mu-title">
                            <strong>{row.title}</strong>
                            <span className="muted small">{row.file}</span>
                          </span>
                          <span className="mu-versions">
                            {row.status === 'outdated' ? (
                              <>
                                <span className="muted">{row.currentVersion}</span>
                                <span aria-hidden>→</span>
                                <strong>{row.latestVersion}</strong>
                              </>
                            ) : (
                              <span className="muted">{row.currentVersion}</span>
                            )}
                          </span>
                          <span className={`mu-state ${row.status}`}>
                            {row.status === 'outdated' ? 'Update' : 'Current'}
                          </span>
                        </li>
                      ))}
                    </ul>
                  )}

                  {shown.report.unknown.length > 0 && (
                    <div className="mu-unknown">
                      <span className="vp-pool-head">Not on Modrinth ({shown.report.unknown.length})</span>
                      <p className="muted small">
                        These files have no Modrinth record, so no update can be found for them. A jar built by hand
                        or taken from another site always lands here.
                      </p>
                      <div className="vp-chips">
                        {shown.report.unknown.slice(0, 12).map((name) => (
                          <span className="vp-chip" key={name}>
                            {name}
                          </span>
                        ))}
                      </div>
                    </div>
                  )}
                </>
              )}
            </section>
          )}
        </>
      )}

      <section className="panel">
        <div className="panel-head">
          <h3>What this check does not do</h3>
        </div>
        <p className="muted small">
          It does not download the new jars and it does not delete the old ones. Install updates from the Mods page.
          A mod that is not on Modrinth is listed as unknown, not as up to date.
        </p>
      </section>
    </div>
  );
}
