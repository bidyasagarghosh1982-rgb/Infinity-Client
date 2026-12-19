import { useCallback, useEffect, useState } from 'react';
import { useApp } from '../lib/app-context';
import { call } from '../lib/api';
import { applyPluginStyles, type LauncherPlugin } from '../lib/launcherPlugins';
import { Icon } from '../components/Icons';
import { Spinner } from '../components/Modal';

export function LauncherPluginsView() {
  const { notify, run, setPage } = useApp();
  const [plugins, setPlugins] = useState<LauncherPlugin[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    try {
      const list = await call<LauncherPlugin[]>('launcherplugins:list');
      setPlugins(list);
      applyPluginStyles(list);
      setError('');
    } catch (err) {
      setError((err as Error).message);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const importPlugin = async () => {
    setBusy(true);
    const result = await run('Importing plugin', () => call<{ plugins: LauncherPlugin[]; message: string }>('launcherplugins:import'));
    setBusy(false);
    if (result) {
      setPlugins(result.plugins);
      applyPluginStyles(result.plugins);
      notify('success', result.message);
    }
  };

  const createExample = async () => {
    setBusy(true);
    const result = await run('Creating example plugin', () => call<LauncherPlugin[]>('launcherplugins:example'));
    setBusy(false);
    if (result) {
      setPlugins(result);
      applyPluginStyles(result);
      notify('success', 'Example plugin created and enabled');
    }
  };

  const toggle = async (plugin: LauncherPlugin) => {
    const result = await run(plugin.enabled ? 'Disabling plugin' : 'Enabling plugin', () =>
      call<LauncherPlugin[]>('launcherplugins:toggle', plugin.id, !plugin.enabled)
    );
    if (result) {
      setPlugins(result);
      applyPluginStyles(result);
    }
  };

  const remove = async (plugin: LauncherPlugin) => {
    const result = await run('Removing plugin', () => call<LauncherPlugin[]>('launcherplugins:remove', plugin.id));
    if (result) {
      setPlugins(result);
      applyPluginStyles(result);
      notify('success', `${plugin.name} removed`);
    }
  };

  return (
    <div className="page">
      <div className="page-head">
        <div>
          <h1>Launcher Plugins</h1>
          <p className="muted">
            Change how the launcher looks and what it shows. A plugin can add cards, links, an accent
            colour, a background and safe CSS.
          </p>
        </div>
        <div className="row-actions">
          <button className="ghost" disabled={busy} onClick={() => void call('launcherplugins:folder')}>
            <Icon.Folder size={14} /> Open folder
          </button>
          <button className="ghost" disabled={busy} onClick={() => void createExample()}>
            {busy ? <Spinner size={14} /> : <Icon.Plus size={14} />} Example
          </button>
          <button className="primary" disabled={busy} onClick={() => void importPlugin()}>
            {busy ? <Spinner size={14} /> : <Icon.Puzzle size={14} />} Import plugin
          </button>
        </div>
      </div>

      <div className="banner">
        <Icon.Shield size={16} />
        <div>
          <strong>The one rule is enforced by the launcher.</strong>
          <p className="muted">
            Plugins are data only. They cannot run programs, read or change files, use the network,
            start a shell, or see your accounts and logins. CSS is filtered to remove imports and
            remote URLs. A plugin that breaks this rule is skipped.
          </p>
        </div>
      </div>

      {error && (
        <div className="inline-error">
          <Icon.Close size={14} /> {error}
        </div>
      )}

      {plugins.length === 0 ? (
        <div className="big-empty">
          <Icon.Puzzle size={26} />
          <strong>No launcher plugins yet</strong>
          <p>Create the example plugin, or import a plugin.json file. You can turn each plugin off at any time.</p>
        </div>
      ) : (
        <div className="plugin-grid">
          {plugins.map((plugin) => (
            <section className="panel plugin-card" key={plugin.id}>
              <div className="plugin-card-head">
                <div>
                  <h3>{plugin.name}</h3>
                  <span className="muted">
                    v{plugin.version} · {plugin.author}
                  </span>
                </div>
                <span className={`pill ${plugin.enabled ? 'ok' : ''}`}>{plugin.enabled ? 'ENABLED' : 'DISABLED'}</span>
              </div>
              <p className="muted">{plugin.description || 'No description.'}</p>
              {plugin.cards.length > 0 && (
                <div className="plugin-cards">
                  {plugin.cards.map((card) => (
                    <div className="plugin-mini" key={card.title}>
                      <strong>{card.title}</strong>
                      <span>{card.text}</span>
                    </div>
                  ))}
                </div>
              )}
              {plugin.links.length > 0 && (
                <div className="row-actions">
                  {plugin.links.map((link) => (
                    <button className="ghost small" key={`${link.label}-${link.page}`} onClick={() => setPage(link.page as never)}>
                      {link.label}
                    </button>
                  ))}
                </div>
              )}
              <div className="plugin-card-actions">
                <button className={plugin.enabled ? 'ghost' : 'primary'} onClick={() => void toggle(plugin)}>
                  {plugin.enabled ? 'Disable' : 'Enable'}
                </button>
                <button className="ghost danger" onClick={() => void remove(plugin)}>
                  Remove
                </button>
              </div>
            </section>
          ))}
        </div>
      )}
    </div>
  );
}
