import { useCallback, useEffect, useState } from 'react';
import { useApp } from '../lib/app-context';
import { call } from '../lib/api';
import type { SafeLaunchPlan, SafeLaunchSession } from '../lib/types';
import { Icon } from '../components/Icons';
import { Spinner } from '../components/Modal';

export function SafeLaunchView() {
  const { state, notify, run } = useApp();
  const [instanceId, setInstanceId] = useState(state.instances[0]?.id || '');
  const [plan, setPlan] = useState<SafeLaunchPlan | null>(null);
  const [session, setSession] = useState<SafeLaunchSession | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const instance = state.instances.find((entry) => entry.id === instanceId);

  const load = useCallback(async () => {
    if (!instanceId) {
      setPlan(null);
      setSession(null);
      return;
    }
    setError('');
    try {
      const [nextPlan, nextSession] = await Promise.all([
        call<SafeLaunchPlan>('safelaunch:plan', instanceId),
        call<SafeLaunchSession | null>('safelaunch:status', instanceId)
      ]);
      setPlan(nextPlan);
      setSession(nextSession);
    } catch (err) {
      setError((err as Error).message);
    }
  }, [instanceId]);

  useEffect(() => {
    void load();
  }, [load]);

  const start = async () => {
    setBusy(true);
    const result = await run('Safe launch', () => call('safelaunch:start', instanceId));
    setBusy(false);
    if (result) {
      notify('success', `Launched with ${plan?.disable.length ?? 0} mods disabled — restore them any time`);
      await load();
    }
  };

  const restore = async () => {
    setBusy(true);
    const result = await run<{ restored: string[]; missing: string[] }>('Restoring mods', () =>
      call('safelaunch:restore', instanceId)
    );
    setBusy(false);
    if (result) {
      notify(
        result.missing.length ? 'warn' : 'success',
        result.missing.length
          ? `${result.restored.length} mods restored, ${result.missing.length} could not be renamed`
          : `${result.restored.length} mod${result.restored.length === 1 ? '' : 's'} restored`
      );
      await load();
    }
  };

  return (
    <div className="page">
      <div className="page-head">
        <div>
          <h1>Safe Launch</h1>
          <p className="muted">
            Start an instance with the mods that are not libraries temporarily disabled. Nothing is
            deleted, and every rename is recorded so it can be undone exactly.
          </p>
        </div>
        {plan && plan.disable.length > 0 && !session && (
          <button className="primary" disabled={busy} onClick={() => void start()}>
            {busy ? <Spinner size={14} /> : <Icon.Check size={14} />} Start with {plan.disable.length} disabled
          </button>
        )}
      </div>

      {error && (
        <div className="inline-error">
          <Icon.Close size={14} /> {error}
        </div>
      )}

      <section className="panel tool-panel">
        <div className="panel-head">
          <h3>
            <Icon.Cube size={15} /> Instance
          </h3>
          <span className="muted">{state.instances.length} available</span>
        </div>
        {state.instances.length === 0 ? (
          <div className="big-empty">
            <Icon.Layers size={26} />
            <strong>No instances yet</strong>
            <p>Create one first — Safe Launch needs an instance with mods to diagnose.</p>
          </div>
        ) : (
          <label className="tool-select">
            <span>Choose the instance to diagnose</span>
            <select value={instanceId} onChange={(event) => setInstanceId(event.target.value)}>
              {state.instances.map((entry) => (
                <option key={entry.id} value={entry.id}>
                  {entry.name} · {entry.mcVersion} · {entry.loader}
                </option>
              ))}
            </select>
          </label>
        )}
      </section>

      {session && (
        <div className="banner warn">
          <Icon.Bolt size={16} />
          <div>
            <strong>Safe launch is active</strong>
            <span>
              {session.disabled.length} mod{session.disabled.length === 1 ? '' : 's'} disabled since{' '}
              {new Date(session.startedAt).toLocaleTimeString()}. Play, then restore them below.
            </span>
          </div>
          <button className="primary small" disabled={busy} onClick={() => void restore()}>
            {busy ? <Spinner size={13} /> : <Icon.Refresh size={13} />} Restore all mods
          </button>
        </div>
      )}

      {plan && (
        <>
          <div className="tool-stat-row">
            <div className="panel tool-stat">
              <span>Enabled mods</span>
              <strong>{plan.total}</strong>
              <small>in the folder right now</small>
            </div>
            <div className="panel tool-stat">
              <span>Kept libraries</span>
              <strong>{plan.keep.length}</strong>
              <small>APIs and dependencies stay on</small>
            </div>
            <div className="panel tool-stat">
              <span>Disabled for the test</span>
              <strong>{plan.disable.length}</strong>
              <small>renamed to .disabled</small>
            </div>
            <div className="panel tool-stat">
              <span>Already disabled</span>
              <strong>{plan.alreadyDisabled}</strong>
              <small>left untouched</small>
            </div>
          </div>

          <section className="panel tool-panel">
            <div className="panel-head">
              <h3>What gets disabled</h3>
              <span className="muted">Gameplay mods, kept out of the way for one launch</span>
            </div>
            {plan.disable.length === 0 ? (
              <p className="muted small-text">
                Nothing to disable — every jar in this instance is a library. Safe Launch is meant for
                builds with gameplay mods.
              </p>
            ) : (
              <div className="mod-chip-list">
                {plan.disable.map((name) => (
                  <span key={name} className="mod-chip">
                    {name}
                  </span>
                ))}
              </div>
            )}
          </section>

          <section className="panel tool-panel">
            <div className="panel-head">
              <h3>Libraries that stay enabled</h3>
              <span className="muted">Disabling these breaks the launch itself</span>
            </div>
            {plan.keep.length === 0 ? (
              <p className="muted small-text">No known libraries found in this instance.</p>
            ) : (
              <div className="mod-chip-list">
                {plan.keep.map((name) => (
                  <span key={name} className="mod-chip keep">
                    <Icon.Lock size={11} /> {name}
                  </span>
                ))}
              </div>
            )}
          </section>

          <p className="health-disclaimer">
            Saves, options, configs and resource packs are never touched. The manifest{' '}
            <span className="mono">{instance ? `${instance.name}/.infinity-safe-launch.json` : '.infinity-safe-launch.json'}</span>{' '}
            is written before the first rename, so a crash still leaves a restore path.
          </p>
        </>
      )}
    </div>
  );
}
