import { useCallback, useEffect, useMemo, useState } from 'react';
import { useApp } from '../lib/app-context';
import { call } from '../lib/api';
import type { ModFile } from '../lib/types';
import { Icon } from '../components/Icons';

interface Row {
  label: string;
  a: string;
  b: string;
}

function gb(mb?: number): string {
  return mb == null ? '—' : `${(mb / 1024).toFixed(1)} GB`;
}

export function CompareView() {
  const { state } = useApp();
  const [aId, setAId] = useState(state.instances[0]?.id || '');
  const [bId, setBId] = useState(state.instances[1]?.id || '');
  const [modsA, setModsA] = useState<ModFile[]>([]);
  const [modsB, setModsB] = useState<ModFile[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const a = state.instances.find((entry) => entry.id === aId);
  const b = state.instances.find((entry) => entry.id === bId);

  const load = useCallback(async () => {
    if (!aId || !bId) {
      setModsA([]);
      setModsB([]);
      return;
    }
    setLoading(true);
    setError('');
    try {
      const [nextA, nextB] = await Promise.all([
        call<ModFile[]>('instances:mods', aId),
        call<ModFile[]>('instances:mods', bId)
      ]);
      setModsA(nextA);
      setModsB(nextB);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setLoading(false);
    }
  }, [aId, bId]);

  useEffect(() => {
    void load();
  }, [load]);

  const rows: Row[] = useMemo(() => {
    if (!a || !b) return [];
    return [
      { label: 'Minecraft version', a: a.mcVersion, b: b.mcVersion },
      { label: 'Loader', a: a.loader, b: b.loader },
      { label: 'Loader version', a: a.loaderVersion || '—', b: b.loaderVersion || '—' },
      { label: 'Edition', a: a.instanceType || 'Java', b: b.instanceType || 'Java' },
      { label: 'Memory', a: gb(a.memoryMb), b: gb(b.memoryMb) },
      { label: 'Java override', a: a.javaPath || 'launcher default', b: b.javaPath || 'launcher default' },
      { label: 'JVM arguments', a: a.jvmArgs || 'default', b: b.jvmArgs || 'default' },
      { label: 'Mods', a: String(a.content?.mods ?? '—'), b: String(b.content?.mods ?? '—') },
      { label: 'Resource packs', a: String(a.content?.resourcepacks ?? '—'), b: String(b.content?.resourcepacks ?? '—') },
      { label: 'Shader packs', a: String(a.content?.shaderpacks ?? '—'), b: String(b.content?.shaderpacks ?? '—') },
      { label: 'Worlds', a: String(a.content?.worlds ?? '—'), b: String(b.content?.worlds ?? '—') }
    ];
  }, [a, b]);

  const diff = useMemo(() => {
    const enabledA = modsA.filter((mod) => mod.enabled);
    const enabledB = modsB.filter((mod) => mod.enabled);
    const byStemA = new Map(enabledA.map((mod) => [mod.stem, mod]));
    const byStemB = new Map(enabledB.map((mod) => [mod.stem, mod]));

    const onlyA = enabledA.filter((mod) => !byStemB.has(mod.stem));
    const onlyB = enabledB.filter((mod) => !byStemA.has(mod.stem));
    const changed = enabledA
      .filter((mod) => byStemB.has(mod.stem) && byStemB.get(mod.stem)!.name !== mod.name)
      .map((mod) => ({ a: mod, b: byStemB.get(mod.stem)! }));
    const shared = enabledA.filter((mod) => byStemB.has(mod.stem) && byStemB.get(mod.stem)!.name === mod.name);

    return { onlyA, onlyB, changed, shared, disabledA: modsA.length - enabledA.length, disabledB: modsB.length - enabledB.length };
  }, [modsA, modsB]);

  const different = rows.filter((row) => row.a !== row.b).length;

  if (state.instances.length < 2) {
    return (
      <div className="page">
        <div className="page-head">
          <div>
            <h1>Configuration Comparator</h1>
            <p className="muted">Compare two instances' settings, mods and configuration side by side.</p>
          </div>
        </div>
        <div className="big-empty wide">
          <Icon.Layers size={30} />
          <strong>Two instances needed</strong>
          <p>Create a second instance and this page will diff their settings and mod lists.</p>
        </div>
      </div>
    );
  }

  return (
    <div className="page">
      <div className="page-head">
        <div>
          <h1>Configuration Comparator</h1>
          <p className="muted">
            Two instances side by side — every setting, mod build and pack count that differs is marked.
          </p>
        </div>
        <button className="ghost" disabled={loading} onClick={() => void load()}>
          <Icon.Refresh size={14} /> Refresh mods
        </button>
      </div>

      {error && (
        <div className="inline-error">
          <Icon.Close size={14} /> {error}
        </div>
      )}

      <div className="compare-pickers">
        <label className="tool-select">
          <span>Instance A</span>
          <select value={aId} onChange={(event) => setAId(event.target.value)}>
            {state.instances.map((entry) => (
              <option key={entry.id} value={entry.id}>
                {entry.name}
              </option>
            ))}
          </select>
        </label>
        <label className="tool-select">
          <span>Instance B</span>
          <select value={bId} onChange={(event) => setBId(event.target.value)}>
            {state.instances.map((entry) => (
              <option key={entry.id} value={entry.id}>
                {entry.name}
              </option>
            ))}
          </select>
        </label>
      </div>

      <section className="panel tool-panel">
        <div className="panel-head">
          <h3>Settings</h3>
          <span className="muted">
            {different} difference{different === 1 ? '' : 's'}
          </span>
        </div>
        <div className="compare-table">
          <div className="compare-row head">
            <span>Setting</span>
            <span>{a?.name || 'A'}</span>
            <span>{b?.name || 'B'}</span>
          </div>
          {rows.map((row) => (
            <div key={row.label} className={`compare-row ${row.a === row.b ? 'same' : 'differs'}`}>
              <span>{row.label}</span>
              <span className="mono">{row.a}</span>
              <span className="mono">{row.b}</span>
            </div>
          ))}
        </div>
      </section>

      <section className="panel tool-panel">
        <div className="panel-head">
          <h3>Mods</h3>
          <span className="muted">
            {loading ? 'Reading folders…' : `${diff.shared.length} shared · ${diff.changed.length} different builds`}
          </span>
        </div>

        <div className="diff-row">
          <div className="diff-col">
            <header>
              <strong>Only in {a?.name || 'A'}</strong>
              <span className="health-filter-count">{diff.onlyA.length}</span>
            </header>
            {diff.onlyA.length === 0 ? (
              <p className="muted small-text">Nothing unique.</p>
            ) : (
              <ul>
                {diff.onlyA.slice(0, 14).map((mod) => (
                  <li key={mod.name}>{mod.name}</li>
                ))}
                {diff.onlyA.length > 14 && <li className="more">+{diff.onlyA.length - 14} more</li>}
              </ul>
            )}
          </div>

          <div className="diff-col">
            <header>
              <strong>Different build</strong>
              <span className="health-filter-count">{diff.changed.length}</span>
            </header>
            {diff.changed.length === 0 ? (
              <p className="muted small-text">Same build on both sides.</p>
            ) : (
              <ul>
                {diff.changed.slice(0, 10).map((pair) => (
                  <li key={pair.a.name}>
                    <span className="mono">{pair.a.name}</span>
                    <span className="diff-arrow">→</span>
                    <span className="mono">{pair.b.name}</span>
                  </li>
                ))}
                {diff.changed.length > 10 && <li className="more">+{diff.changed.length - 10} more</li>}
              </ul>
            )}
          </div>

          <div className="diff-col">
            <header>
              <strong>Only in {b?.name || 'B'}</strong>
              <span className="health-filter-count">{diff.onlyB.length}</span>
            </header>
            {diff.onlyB.length === 0 ? (
              <p className="muted small-text">Nothing unique.</p>
            ) : (
              <ul>
                {diff.onlyB.slice(0, 14).map((mod) => (
                  <li key={mod.name}>{mod.name}</li>
                ))}
                {diff.onlyB.length > 14 && <li className="more">+{diff.onlyB.length - 14} more</li>}
              </ul>
            )}
          </div>
        </div>

        <p className="muted small-text">
          {diff.disabledA} disabled in {a?.name || 'A'} · {diff.disabledB} disabled in {b?.name || 'B'}. Only
          enabled jars are compared, so a Safe Launch session is not counted as a removal.
        </p>
      </section>
    </div>
  );
}
