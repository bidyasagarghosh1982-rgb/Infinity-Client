import { useEffect, useRef, useState } from 'react';
import { useApp } from '../lib/app-context';
import { call } from '../lib/api';
import { Icon } from '../components/Icons';
import { Spinner } from '../components/Modal';
import type { Instance } from '../lib/types';

type Tab = 'mods' | 'voice' | 'screenshots' | 'friends' | 'updates' | 'hosted';

export function ClientHubView() {
  const { state, run, notify, refresh, busy } = useApp();
  const [installTab, setInstallTab] = useState<Tab>('mods');
  const [instanceId, setInstanceId] = useState(state.selectedInstanceId || state.instances[0]?.id || '');
  const instance = state.instances.find((e) => e.id === instanceId) || null;

  const [mods, setMods] = useState<any[]>([]);
  const [modsDir, setModsDir] = useState<string | null>(null);
  const [modsBusy, setModsBusy] = useState(false);

  const [updates, setUpdates] = useState<any | null>(null);
  const [updatesBusy, setUpdatesBusy] = useState(false);
  const [applyingUpdate, setApplyingUpdate] = useState<string | null>(null);

  const [screenshots, setScreenshots] = useState<any[]>([]);
  const [screenshotDataUrl, setScreenshotDataUrl] = useState<string | null>(null);
  const [screenshotEditing, setScreenshotEditing] = useState(false);
  const [screenshotName, setScreenshotName] = useState('');
  const [screenshotError, setScreenshotError] = useState('');
  const [screenshotBusy, setScreenshotBusy] = useState(false);

  const [friends, setFriends] = useState<any[]>([]);
  const [friendName, setFriendName] = useState('');
  const [friendNote, setFriendNote] = useState('');
  const [addingFriendBusy, setAddingFriendBusy] = useState(false);

  const [voice, setVoice] = useState<any | null>(null);

  const [worlds, setWorlds] = useState<any[]>([]);
  const [hosting, setHosting] = useState(false);
  const [hostName, setHostName] = useState('');
  const [hostPort, setHostPort] = useState(25565);
  const [hostMemory, setHostMemory] = useState(2048);

  const editorRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    if (!instanceId) return;
    pickMods();
    pickScreenshots();
    pickFriends();
    pickVoice();
    pickWorlds();
    pickUpdates();
  }, [instanceId]);

  const pickMods = async () => {
    try {
      const { mods, dir } = await call<{ mods: any[]; dir: string }>('clienthub:mods', instanceId);
      setMods(mods);
      setModsDir(dir);
    } catch {
      setMods([]);
    }
  };

  const pickScreenshots = async () => {
    try {
      const list = await call<any[]>('clienthub:screenshots', instanceId);
      setScreenshots(list);
    } catch {
      setScreenshots([]);
    }
  };

  const pickFriends = async () => {
    try {
      const list = await call<any[]>('clienthub:friends');
      setFriends(list);
    } catch {
      setFriends([]);
    }
  };

  const pickVoice = async () => {
    try {
      const prefs = await call<any>('clienthub:voice');
      setVoice(prefs);
    } catch {
      setVoice(null);
    }
  };

  const pickWorlds = async () => {
    try {
      const list = await call<any[]>('clienthub:worlds', instanceId);
      setWorlds(list);
    } catch {
      setWorlds([]);
    }
  };

  const pickUpdates = async () => {
    if (!instanceId) { setUpdates(null); return; }
    try {
      setUpdates(await call<any>('clienthub:updates', instanceId));
    } catch {
      setUpdates(null);
    }
  };

  const toggleMod = async (file: string) => {
    if (!instanceId) return;
    setModsBusy(true);
    try {
      setMods(await call<any[]>('clienthub:toggle-mod', instanceId, file));
    } catch (err) {
      notify('error', (err as Error).message);
    } finally {
      setModsBusy(false);
    }
  };

  const deleteMod = async (file: string) => {
    if (!instanceId) return;
    setModsBusy(true);
    try {
      await call('clienthub:delete-mod', instanceId, file);
      const next = await call<{ mods: any[] }>('clienthub:mods', instanceId);
      setMods(next.mods);
      notify('success', `Removed ${file}`);
    } catch (err) {
      notify('error', (err as Error).message);
    } finally {
      setModsBusy(false);
    }
  };

  const applyUpdate = async (row: any) => {
    if (!instanceId) return;
    setApplyingUpdate(row.file);
    try {
      await call<string>('clienthub:apply-update', instanceId, row.downloadUrl, row.fileName);
      notify('success', `Updated ${row.title}`);
      pickUpdates();
    } catch (err) {
      notify('error', (err as Error).message);
    } finally {
      setApplyingUpdate(null);
    }
  };

  const addFriend = async () => {
    if (!friendName.trim()) { notify('info', 'Type a Minecraft username'); return; }
    setAddingFriendBusy(true);
    try {
      const list = await call<any[]>('clienthub:add-friend', { name: friendName.trim(), note: friendNote.trim() || '' });
      setFriends(list);
      setFriendName('');
      setFriendNote('');
      notify('success', `Added ${list.find((f: any) => f.uuid === friendName.trim())?.name || friendName.trim()}`);
    } catch (err) {
      notify('error', (err as Error).message);
    } finally {
      setAddingFriendBusy(false);
    }
  };

  const removeFriend = async (id: string, name: string) => {
    setFriends((prev) => prev.filter((f) => f.id !== id));
    try {
      await call('clienthub:remove-friend', id);
      notify('success', `Removed ${name}`);
    } catch {
      setFriends((prev) => prev.filter((f) => f.id !== id));
    }
  };

  const updateFriendNote = async (id: string, note: string) => {
    try {
      setFriends(await call<any[]>('clienthub:update-friend', id, note));
    } catch {
      setFriends((prev) => prev.map((f) => (f.id === id ? { ...f, note: String(note || '').slice(0, 120) } : f)));
    }
  };

  const exportFriendsText = async () => {
    try {
      const data = await call<{ text: string; count: number }>('clienthub:export-friends');
      await run('Copying friends list', async () => {
        (window as any).require('electron').clipboard.writeText(data.text);
        return true;
      });
      notify('success', `${data.count} friend${data.count === 1 ? '' : 's'} copied to the clipboard`);
    } catch {
      notify('error', 'Could not copy the friends list');
    }
  };

  const setVoiceField = async (key: string, value: any) => {
    try {
      setVoice(await call<any>('clienthub:voice-set', { [key]: value }));
      notify('success', 'Voice preferences saved');
    } catch {
      notify('error', 'Could not save that voice setting');
    }
  };

  const hostWorld = async () => {
    if (!instanceId || !worlds.length) { notify('info', 'Pick a world and an instance first'); return; }
    setHosting(true);
    try {
      const result = await call<any>('clienthub:host-world', {
        instanceId,
        world: worlds[0].name,
        name: hostName.trim() || `Hosted ${worlds[0].name}`,
        port: hostPort,
        memoryMb: hostMemory,
        onlineMode: true
      });
      notify('success', `Hosted ${result?.world} on port ${result?.port}`);
      pickWorlds();
    } catch (err) {
      notify('error', (err as Error).message);
    } finally {
      setHosting(false);
    }
  };

  return (
    <div className="page">
      <div className="page-head">
        <div>
          <h1>Infinity Client</h1>
          <p className="muted">The launcher-side client hub — your mods, screenshots, friends, voice, updates and hosted worlds, for one instance.</p>
        </div>
        {instance ? <span className="pill">{instance.name}</span> : <span className="pill warn">No instance</span>}
      </div>

      <div className="panel grid-strip">
        {state.instances.map((e: Instance) => (
          <button
            key={e.id}
            className={`panel-block instance-pick ${instanceId === e.id ? 'active' : ''}`}
            onClick={() => {
              setInstanceId(e.id);
              refresh().catch(() => {});
            }}
          >
            <Icon.Cube size={20} />
            <span>
              <strong>{e.name}</strong>
              <span className="muted small-text">{e.mcVersion} · {e.loader}</span>
            </span>
          </button>
        ))}
        {!instance ? (
          <div className="big-empty">
            <Icon.Cube size={24} />
            <strong>Pick an instance</strong>
            <p>Switch the instance on the left to see its mods, screenshots, friends and hosted worlds.</p>
          </div>
        ) : (
          <div className="client-tabs">
            {(['mods', 'voice', 'screenshots', 'friends', 'updates', 'hosted'] as Tab[]).map((t) => (
              <button key={t} className={installTab === t ? 'active' : ''} onClick={() => setInstallTab(t)}>
                {t === 'mods' && <Icon.Folder size={13} />}
                {t === 'voice' && <Icon.Mic size={13} />}
                {t === 'screenshots' && <Icon.Eye size={13} />}
                {t === 'friends' && <Icon.User size={13} />}
                {t === 'updates' && <Icon.Refresh size={13} />}
                {t === 'hosted' && <Icon.Server size={13} />}
                {t.charAt(0).toUpperCase() + t.slice(1)}
              </button>
            ))}
          </div>
        )}
      </div>

      {installTab === 'mods' && instance ? (
        <div className="panel mods-panel">
          <div className="panel-head">
            <h3>
              <Icon.Folder size={15} />
              <span>Mods</span>
            </h3>
            <span className="muted">{modsDir ? `Folder: ${modsDir}` : '—'}</span>
          </div>
          <div className="panel-body">
            <div className="mods-toolbar">
              <button className="ghost small" disabled={modsBusy} onClick={() => window.open(modsDir || '', '_blank')}><Icon.Folder size={13} /> Open folder</button>
              <button className="ghost small" disabled={modsBusy} onClick={pickMods}><Icon.Refresh size={13} /> Refresh</button>
            </div>
            {mods.length === 0 ? (
              <div className="big-empty">
                <Icon.Folder size={30} />
                <strong>No mods yet</strong>
                <p>Install a mod into this instance to manage it from here.</p>
                <button className="ghost" onClick={() => setInstallTab('updates')}><Icon.Link size={13} /> Check for updates</button>
              </div>
            ) : (
              <table className="mods-table">
                <thead>
                  <tr>
                    <th style={{ width: 24 }} />
                    <th style={{ width: 32 }} />
                    <th>Mod</th>
                    <th>Size</th>
                    <th>Status</th>
                    <th style={{ width: 120 }} />
                  </tr>
                </thead>
                <tbody>
                  {mods.map((mod: any) => (
                    <tr key={mod.file}>
                      <td />
                      <td>
                        <button className={`icon-btn ${mod.enabled ? '' : 'muted'}`} title="Open file location" onClick={() => {
                          const full = modsDir ? `${modsDir}/${mod.file}` : '';
                          if (full && mod.enabled) window.open(full, '_blank');
                        }}>
                          <Icon.Square size={12} />
                        </button>
                      </td>
                      <td>
                        <div className="mod-cell">
                          <strong>{mod.name}</strong>
                          <span className="muted small-text">{mod.file}</span>
                        </div>
                      </td>
                      <td>{mod.size ? ((mod.size / 1024 / 1024).toFixed(2)) : '—'} MB</td>
                      <td>
                        {mod.enabled ? <span className="pill ok">Enabled</span> : <span className="pill warn">Disabled</span>}
                        <span className="muted small-text">{mod.sha1.slice(0, 9)}</span>
                      </td>
                      <td>
                        <div className="actions">
                          <button className="ghost small" onClick={() => toggleMod(mod.file)} title={mod.enabled ? 'Disable' : 'Enable'}>
                            {mod.enabled ? <Icon.Eye size={13} /> : <Icon.Lock size={13} />}
                          </button>
                          <button className="ghost small" onClick={() => deleteMod(mod.file)} title="Remove">
                            <Icon.Trash size={13} />
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
          {mods.length > 0 && (
            <div className="panel-foot">
              <p className="hint">A disabled mod has a <code>.jar.disabled</code> suffix — Minecraft itself ignores it. Use that instead of deleting it when you are not sure.</p>
            </div>
          )}
        </div>
      ) : null}

      {installTab === 'voice' ? (
        <div className="panel">
          <div className="panel-head">
            <h3>
              <Icon.Mic size={15} />
              <span>Voice</span>
            </h3>
            <span className="muted">Push-to-talk, device and gain</span>
          </div>
          <div className="panel-body">
            <div className="voice-meter">
              <span className="volume-label">Input level</span>
              <div className="meter">
                <div className={`meter-fill ${voice?.muted ? 'muted' : ''}`} style={{ width: `${(voice?.gain || 1) * 50}%` }} />
              </div>
              <span className="volume-value">{(voice?.gain || 1) * 100 | 0}%</span>
            </div>
            <div className="voice-row">
              <label>
                Input device
                <select value={voice?.inputDeviceId || ''} onChange={(e) => setVoice(e.target.value as any)}>
                  <option value="">System default</option>
                  <option value="mic-1">Infinity Mic (Front)</option>
                </select>
              </label>
              <label>
                Gain
                <input type="range" min={0} max={2} step={0.05} value={voice?.gain ?? 1} onChange={(e) => { setVoice((e.target as HTMLInputElement).value as any); setVoiceField('gain', parseFloat((e.target as HTMLInputElement).value)); }} />
                <span className="muted small-text">{(voice?.gain ?? 1) * 100 | 0}%</span>
              </label>
            </div>
            <div className="voice-row">
              <label>
                Push to talk
                <select value={voice?.pushToTalk ? 'ptt' : 'always'} onChange={(e) => { setVoice(e.target.value === 'ptt' ? { pushToTalk: true } : { pushToTalk: false }); setVoiceField('pushToTalk', e.target.value === 'ptt'); }}>
                  <option value="ptt">Push to talk</option>
                  <option value="always">Always on</option>
                </select>
              </label>
              <label>
                Mute
                <select value={voice?.muted ? 'muted' : 'open'} onChange={(e) => { setVoice(e.target.value === 'muted' ? { muted: true } : { muted: false }); setVoiceField('muted', e.target.value === 'muted'); }}>
                  <option value="muted">Muted</option>
                  <option value="open">Not muted</option>
                </select>
              </label>
              <label>
                Echo cancellation
                <input type="checkbox" checked={voice?.echoCancellation ?? true} onChange={(e) => { setVoice(e.target.checked ? { echoCancellation: true } : { echoCancellation: false }); setVoiceField('echoCancellation', e.target.checked); }} />
              </label>
            </div>
            <div className="panel-foot">
              <p className="hint">One save button writes device and echo settings back to the launcher. Gain, push-to-talk and mute update live.</p>
            </div>
          </div>
          <p className="muted small-text">These preferences are stored for the launcher. To actually hear or send voice, start a game or a server that supports voice, and this launcher keeps the mic setting aligned with it.</p>
        </div>
      ) : null}

      {installTab === 'screenshots' && instance ? (
        <div className="panel">
          <div className="panel-head">
            <h3>
              <Icon.Eye size={15} />
              <span>Screenshots</span>
            </h3>
            <span className="muted">{screenshots.length} screenshot{screenshots.length === 1 ? '' : 's'}</span>
          </div>
          <div className="screenshots-grid">
            {screenshots.length === 0 ? (
              <div className="big-empty">
                <Icon.Eye size={30} />
                <strong>No screenshots yet</strong>
                <p>Take a picture in-game or restart the game to see captures here.</p>
                <button className="ghost" onClick={() => window.open(`${modsDir || ''}`, '_blank')}><Icon.Folder size={13} /> Open folder</button>
              </div>
            ) : (
              screenshots.map((sc: any) => (
                <div key={sc.file} className="screenshot-tile">
                  <div className="screenshot-art" style={{ backgroundImage: sc.dataUrl ? `url(${sc.dataUrl})` : `linear-gradient(135deg,#2a2a2a,#1a1a1a)` }}>
                    <Icon.Eye size={22} />
                  </div>
                  <div className="screenshot-meta">
                    <strong>{sc.file}</strong>
                    <span className="muted small-text">{(sc.size / 1024).toFixed(1)} KB</span>
                  </div>
                  <div className="actions">
                    <button className="ghost small" title="Edit" onClick={() => { setScreenshotDataUrl(sc.dataUrl || ''); setScreenshotName(sc.file.replace(/\.[^.]+$/, '') || 'Screenshot'); setScreenshotEditing(true); }}><Icon.Palette size={13} /></button>
                    <button className="ghost small" title="Delete" onClick={() => {
                      if (!confirm(`Delete ${sc.file}?`)) return;
                      setScreenshots((prev) => prev.filter((s) => s.file !== sc.file));
                    }}><Icon.Trash size={13} /></button>
                  </div>
                </div>
              ))
            )}
          </div>

          {screenshotEditing && screenshotDataUrl ? (
            <div className="panel editor-panel">
              <div className="panel-head">
                <h3>
                  <Icon.Palette size={15} />
                  <span>Edit screenshot</span>
                </h3>
                <span className="muted">{screenshotName}</span>
              </div>
              <div className="panel-body editor-body">
                <canvas ref={editorRef} width={640} height={640} className="editor-canvas" />
                <div className="editor-tools">
                  <button
                    className="ghost small"
                    disabled={screenshotBusy}
                    title="Rotate 90°"
                    onClick={() => {
                      const canvas = editorRef.current;
                      if (!canvas) return;
                      const ctx = canvas.getContext('2d');
                      if (!ctx) return;
                      const keep = new Promise<HTMLImageElement>((resolve) => {
                        const img = new Image();
                        img.onload = () => resolve(img);
                        img.src = screenshotDataUrl;
                      });
                      keep.then((img) => {
                        const nd = Math.max(canvas.width, canvas.height);
                        canvas.width = nd;
                        canvas.height = nd;
                        ctx.clearRect(0, 0, nd, nd);
                        ctx.save();
                        ctx.translate(nd / 2, nd / 2);
                        ctx.rotate(Math.PI / 2);
                        ctx.drawImage(img, -(img.naturalWidth || nd) / 2, -(img.naturalHeight || nd) / 2);
                        ctx.restore();
                      });
                    }}
                  ><Icon.Refresh size={13} /> Rotate</button>
                  <button
                    className="ghost small"
                    disabled={screenshotBusy}
                    onClick={async () => {
                      const canvas = editorRef.current;
                      if (!canvas) return;
                      try {
                        const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'));
                        if (!blob) { setScreenshotError('Could not read the picture'); return; }
                        const dataUrl = await new Promise<string>((resolve, reject) => {
                          const reader = new FileReader();
                          reader.onload = () => resolve(String(reader.result));
                          reader.onerror = () => reject(new Error('Could not read the picture'));
                          reader.readAsDataURL(blob);
                        });
                        setScreenshotBusy(true);
                        setScreenshotError('');
                        call<any[]>('clienthub:save-screenshot', { dataUrl, fileName: `${screenshotName}-edited.png` })
                          .then((next) => {
                            setScreenshots(next);
                            setScreenshotEditing(false);
                            setScreenshotDataUrl(null);
                            notify('success', 'Saved');
                          })
                          .catch((err) => setScreenshotError((err as Error).message))
                          .finally(() => setScreenshotBusy(false));
                      } catch (err) {
                        setScreenshotError((err as Error).message);
                      }
                    }}
                  ><Icon.Download size={13} /> Save</button>
                  <button className="ghost small" onClick={() => { setScreenshotEditing(false); setScreenshotDataUrl(null); }}><Icon.Close size={13} /> Close</button>
                </div>
                {screenshotError && <div className="inline-error">{screenshotError}</div>}
              </div>
            </div>
          ) : null}

          <div className="panel-foot">
            <button className="ghost small" onClick={pickScreenshots}><Icon.Refresh size={13} /> Refresh</button>
            <button className="ghost" onClick={() => window.open(`${modsDir || ''}`, '_blank')}><Icon.Folder size={13} /> Open screenshots folder</button>
          </div>
        </div>
      ) : null}

      {installTab === 'friends' ? (
        <div className="panel">
          <div className="panel-head">
            <h3>
              <Icon.User size={15} />
              <span>Friends</span>
            </h3>
            <span className="muted">{friends.length} friend{friends.length === 1 ? '' : 's'}</span>
          </div>
          <div className="panel-body">
            <div className="friends-add">
              <input placeholder="Minecraft username" value={friendName} onChange={(e) => setFriendName(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && addFriend()} />
              <input placeholder="Note (optional)" value={friendNote} onChange={(e) => setFriendNote(e.target.value)} />
              <button className="primary small" disabled={addingFriendBusy} onClick={addFriend}>
                {addingFriendBusy ? <Spinner size={13} /> : <Icon.Plus size={13} />} Add
              </button>
            </div>
            {friends.length === 0 ? (
              <div className="big-empty">
                <Icon.User size={30} />
                <strong>No friends yet</strong>
                <p>Add a Minecraft username to share worlds and servers with.</p>
              </div>
            ) : (
              <ul className="friends-list">
                {friends.map((friend: any) => (
                  <li key={friend.id} className="friend-row">
                    <div className="friend-avatar">
                      <div className="skin-head">
                        <img src={`https://mc-heads.net/avatar/${friend.uuid.replace(/-/g, '')}/64`} alt="" />
                      </div>
                      <div>
                        <strong>{friend.name}</strong>
                        <span className="muted small-text">{friend.uuid.slice(0, 8)}</span>
                      </div>
                    </div>
                    <div className="friend-note">
                      <input value={friend.note} onChange={(e) => updateFriendNote(friend.id, e.target.value)} placeholder="Add a note" />
                    </div>
                    <div className="actions">
                      <button className="ghost small" onClick={() => removeFriend(friend.id, friend.name)}><Icon.Trash size={13} /> Remove</button>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </div>
          <div className="panel-foot">
            <button className="ghost small" onClick={exportFriendsText}><Icon.Download size={13} /> Copy friends list</button>
          </div>
        </div>
      ) : null}

      {installTab === 'updates' && instance ? (
        <div className="panel">
          <div className="panel-head">
            <h3>
              <Icon.Refresh size={15} />
              <span>Updates</span>
            </h3>
            <span className="muted">{updates?.scanned || 0} scanned · {updates?.unknown || 0} untracked</span>
          </div>
          <div className="panel-body">
            <div className="updates-toolbar">
              <button className="ghost small" disabled={updatesBusy} onClick={pickUpdates}><Icon.Refresh size={13} /> Check all</button>
            </div>
            {updatesBusy ? (
              <div className="big-empty"><Spinner size={24} /><span>Checking Modrinth…</span></div>
            ) : updates?.rows?.length ? (
              <ul className="updates-list">
                {updates.rows.map((row: any) => (
                  <li key={row.file} className="update-row">
                    <div className="update-art">{row.iconUrl ? <img src={row.iconUrl} alt="" /> : <Icon.Cube size={18} />}</div>
                    <div className="update-info">
                      <strong>{row.title}</strong>
                      <span className="muted small-text">{row.file} · {row.currentVersion} → {row.latestVersion}</span>
                      <span className="muted small-text">{row.size ? ` · ${(row.size / 1024 / 1024).toFixed(2)} MB` : ''}</span>
                    </div>
                    <span className={row.sha1 ? 'pill warn' : 'pill ok'}>{row.status || 'outdated'}</span>
                    <button className="primary small" disabled={applyingUpdate === row.file} onClick={() => applyUpdate(row)}>
                      {applyingUpdate === row.file ? <Spinner size={13} /> : <Icon.Download size={13} />}
                      Update
                    </button>
                  </li>
                ))}
              </ul>
            ) : (updates && updates.scanned > 0) ? (
              <div className="big-empty">
                <Icon.Check size={28} />
                <strong>All tracked mods are current</strong>
                <p>{updates?.note || 'No newer build is available for this instance.'}</p>
              </div>
            ) : (
              <div className="big-empty">
                <Icon.Refresh size={28} />
                <strong>Press "Check all"</strong>
                <p>Modrinth is asked once, for every enabled mod in this instance.</p>
              </div>
            )}
          </div>
          <div className="panel-foot">
            <p className="hint">"Untracked" means Modrinth does not host that file, so no update check applies — it may be a file you installed by hand.</p>
          </div>
        </div>
      ) : null}

      {installTab === 'hosted' && instance ? (
        <div className="panel">
          <div className="panel-head">
            <h3>
              <Icon.Server size={15} />
              <span>Hosted worlds</span>
            </h3>
            <span className="muted">{worlds.length} world{worlds.length === 1 ? '' : 's'}</span>
          </div>
          <div className="panel-body">
            {worlds.length === 0 ? (
              <div className="big-empty">
                <Icon.Server size={30} />
                <strong>No worlds to host</strong>
                <p>Create an instance with a singleplayer world, or wait for the game to write one.</p>
                <button className="ghost" onClick={() => setInstallTab('mods')}><Icon.Link size={13} /> Back to mods</button>
              </div>
            ) : (
              <>
                <div className="worlds-list">
                  {worlds.map((world: any) => (
                    <div key={world.name} className="world-row">
                      <div className="world-art" style={{ backgroundImage: `linear-gradient(135deg,#2a2a2a,#1a1a1a)` }}>
                        <Icon.Cube size={22} />
                      </div>
                      <div className="world-info">
                        <strong>{world.name}</strong>
                        <span className="muted small-text">{world.sizeMb} MB · {new Date(world.lastPlayed).toLocaleDateString()}</span>
                      </div>
                      <span className="pill">{world.sizeMb > 100 ? 'Large' : world.sizeMb > 40 ? 'Medium' : 'Small'}</span>
                    </div>
                  ))}
                </div>
                <div className="host-form">
                  <label>World
                    <select disabled={worlds.length === 0}>
                      {worlds.map((w: any) => <option key={w.name} value={w.name}>{w.name} ({w.sizeMb} MB)</option>)}
                    </select>
                  </label>
                  <label>Server name
                    <input value={hostName} onChange={(e) => setHostName(e.target.value)} placeholder={`${worlds[0]?.name || 'World'} (hosted)`} />
                  </label>
                  <label>Port
                    <input type="number" min={1} max={65535} value={hostPort} onChange={(e) => setHostPort(Number((e.target as HTMLInputElement).value))} />
                  </label>
                  <label>Memory (MB)
                    <input type="number" min={1024} max={8192} step={256} value={hostMemory} onChange={(e) => setHostMemory(Number((e.target as HTMLInputElement).value))} />
                  </label>
                  <button className="primary" disabled={hosting || !worlds.length} onClick={hostWorld}>
                    {hosting ? <Spinner size={14} /> : <Icon.Server size={14} />}
                    {hosting ? 'Hosting…' : 'Host world'}
                  </button>
                </div>
              </>
            )}
          </div>
          <div className="panel-foot">
            <p className="hint">Hosting a world copies it into a fresh server folder and starts it through the launcher's server service, so the world opens as a multiplayer server on the chosen port.</p>
          </div>
        </div>
      ) : null}
    </div>
  );
}
