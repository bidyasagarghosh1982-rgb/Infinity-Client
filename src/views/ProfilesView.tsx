import { useCallback, useEffect, useState } from 'react';
import { call } from '../lib/api';
import { useApp } from '../lib/app-context';
import { Icon } from '../components/Icons';

interface Snapshot {
  appearance: Record<string, string | number | boolean>;
  crosshair: { shape: string; size: number; color: string; dynamic: boolean };
  controls: { mouseSensitivity: number; toggleSprint: boolean; invertMouse: boolean };
  emotes: { enabled: boolean; slots: string[] };
}

interface SmartProfile {
  id: string;
  name: string;
  description: string;
  tags: string[];
  builtin: boolean;
  updated: number;
  snapshot: Snapshot;
}

interface Store {
  current: string | null;
  profiles: SmartProfile[];
}

/** Smart Profiles: one profile switches look, crosshair, controls and emotes at the same time. */
export function ProfilesView() {
  const { state, refresh, notify } = useApp();
  const [store, setStore] = useState<Store | null>(null);
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [tags, setTags] = useState('');
  const [busy, setBusy] = useState('');
  const [exported, setExported] = useState('');
  const [importText, setImportText] = useState('');

  const load = useCallback(async () => {
    try {
      setStore(await call<Store>('studio:profiles-get'));
    } catch (err) {
      notify('error', (err as Error).message);
    }
  }, [notify]);

  useEffect(() => {
    load();
  }, [load]);

  const apply = async (profile: SmartProfile) => {
    setBusy(profile.id);
    try {
      const result = await call<{ ok: boolean; appearance: Snapshot['appearance'] | null }>(
        'studio:profiles-apply',
        profile.id
      );
      if (!result.ok) throw new Error('Profile not found');
      await refresh();
      await load();
      notify('success', `${profile.name} applied to look, crosshair, controls and emotes`);
    } catch (err) {
      notify('error', (err as Error).message);
    } finally {
      setBusy('');
    }
  };

  const capture = async () => {
    setBusy('capture');
    try {
      const next = await call<Store>('studio:profiles-capture', {
        name,
        description,
        tags: tags.split(',').map((tag) => tag.trim()).filter(Boolean)
      });
      setStore(next);
      setName('');
      setDescription('');
      setTags('');
      notify('success', 'Current setup saved as a profile');
    } catch (err) {
      notify('error', (err as Error).message);
    } finally {
      setBusy('');
    }
  };

  const remove = async (profile: SmartProfile) => {
    if (profile.builtin) return;
    setBusy(profile.id);
    try {
      setStore(await call<Store>('studio:profiles-delete', profile.id));
      notify('info', `${profile.name} deleted`);
    } catch (err) {
      notify('error', (err as Error).message);
    } finally {
      setBusy('');
    }
  };

  const duplicate = async (profile: SmartProfile) => {
    setBusy(profile.id);
    try {
      setStore(await call<Store>('studio:profiles-duplicate', profile.id));
      notify('success', `${profile.name} duplicated`);
    } catch (err) {
      notify('error', (err as Error).message);
    } finally {
      setBusy('');
    }
  };

  const exportAll = async () => {
    try {
      const result = await call<{ json: string; count: number }>('studio:profiles-export');
      setExported(result.json);
      notify(result.count ? 'info' : 'error', result.count ? `${result.count} profile(s) ready to copy` : 'There are no saved profiles to export');
    } catch (err) {
      notify('error', (err as Error).message);
    }
  };

  const copyExport = async () => {
    try {
      await navigator.clipboard.writeText(exported);
      notify('success', 'Copied to the clipboard');
    } catch {
      notify('error', 'Could not use the clipboard. Select the text and copy it.');
    }
  };

  const importAll = async () => {
    if (!importText.trim()) {
      notify('error', 'Paste profile JSON first');
      return;
    }
    setBusy('import');
    try {
      const result = await call<{ ok: boolean; added: number; skipped: number; error?: string }>(
        'studio:profiles-import',
        importText
      );
      await load();
      if (result.ok) {
        setImportText('');
        notify('success', `Imported ${result.added} profile(s)${result.skipped ? `, skipped ${result.skipped}` : ''}`);
      } else {
        notify('error', result.error || 'Import failed');
      }
    } catch (err) {
      notify('error', (err as Error).message);
    } finally {
      setBusy('');
    }
  };

  const profiles = store?.profiles || [];
  const settings = state.settings as unknown as { accent?: string; themeMode?: string; uiSounds?: boolean };

  return (
    <div className="page profiles">
      <div className="page-head">
        <div>
          <h1>Smart Profiles</h1>
          <p>Apply one profile to switch the launcher look, crosshair, controls and emote wheel together.</p>
        </div>
        <span className="pill">{store?.current ? 'Profile active' : 'No profile active'}</span>
      </div>

      <div className="profile-grid">
        {profiles.map((profile) => {
          const active = store?.current === profile.id;
          const crosshair = profile.snapshot.crosshair;
          const wheel = profile.snapshot.emotes.slots.slice(0, 8).join(' · ');
          return (
            <section className={`panel profile-card ${active ? 'active' : ''}`} key={profile.id}>
              <div className="profile-card-head">
                <div>
                  <h3>{profile.name}</h3>
                  <p className="muted">{profile.description || 'No description'}</p>
                </div>
                {profile.builtin && <span className="pill">Built-in</span>}
                {active && <span className="pill accent">Active</span>}
              </div>
              <ul className="profile-facts">
                <li>
                  <span>Look</span>
                  <b>
                    {String(profile.snapshot.appearance.themeMode)} · {String(profile.snapshot.appearance.accent)}
                  </b>
                </li>
                <li>
                  <span>Crosshair</span>
                  <b>
                    {crosshair.shape} {crosshair.size}px{crosshair.dynamic ? ' · dynamic' : ''}
                  </b>
                </li>
                <li>
                  <span>Controls</span>
                  <b>
                    mouse {profile.snapshot.controls.mouseSensitivity}%
                    {profile.snapshot.controls.toggleSprint ? ' · sprint toggle' : ''}
                  </b>
                </li>
                <li>
                  <span>Emotes</span>
                  <b>{profile.snapshot.emotes.enabled ? wheel : 'off'}</b>
                </li>
              </ul>
              {profile.tags.length > 0 && (
                <div className="profile-tags">
                  {profile.tags.map((tag) => (
                    <span key={tag}>{tag}</span>
                  ))}
                </div>
              )}
              <div className="profile-actions">
                <button className="primary" onClick={() => apply(profile)} disabled={busy === profile.id}>
                  <Icon.Check size={14} /> {busy === profile.id ? 'Applying…' : 'Apply'}
                </button>
                <button className="ghost small" onClick={() => duplicate(profile)} disabled={busy === profile.id}>
                  Duplicate
                </button>
                {!profile.builtin && (
                  <button className="ghost small danger" onClick={() => remove(profile)} disabled={busy === profile.id}>
                    Delete
                  </button>
                )}
              </div>
            </section>
          );
        })}
      </div>

      <div className="studio-grid">
        <section className="panel">
          <div className="panel-head">
            <h3>Save the current setup</h3>
            <span className="muted">Look · crosshair · controls · emotes</span>
          </div>
          <div className="profile-form">
            <label>
              <span>Name</span>
              <input value={name} maxLength={40} onChange={(e) => setName(e.target.value)} placeholder="e.g. My PvP setup" />
            </label>
            <label>
              <span>Description</span>
              <input
                value={description}
                maxLength={160}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="What this profile is for"
              />
            </label>
            <label>
              <span>Tags</span>
              <input value={tags} maxLength={80} onChange={(e) => setTags(e.target.value)} placeholder="pvp, night" />
            </label>
            <button className="primary" onClick={capture} disabled={busy === 'capture'}>
              <Icon.Check size={14} /> {busy === 'capture' ? 'Saving…' : 'Save current setup'}
            </button>
            <p className="muted">
              Current look: {settings.themeMode || 'dark'} · {settings.accent || 'violet'}. Profiles are stored in this
              launcher's data folder.
            </p>
          </div>
        </section>

        <section className="panel">
          <div className="panel-head">
            <h3>Export and import</h3>
            <span className="muted">Your own profiles only</span>
          </div>
          <div className="profile-form">
            <div className="profile-actions">
              <button className="ghost" onClick={exportAll}>Export profiles</button>
              {exported && (
                <button className="ghost" onClick={copyExport}>
                  <Icon.Share size={14} /> Copy JSON
                </button>
              )}
            </div>
            {exported && <textarea readOnly value={exported} rows={6} aria-label="Exported profiles JSON" />}
            <label>
              <span>Import JSON</span>
              <textarea
                value={importText}
                onChange={(e) => setImportText(e.target.value)}
                rows={6}
                placeholder='{"format":"infinity-profiles","version":1,"profiles":[...]}'
              />
            </label>
            <button className="primary" onClick={importAll} disabled={busy === 'import'}>
              {busy === 'import' ? 'Importing…' : 'Import profiles'}
            </button>
          </div>
        </section>
      </div>
    </div>
  );
}
