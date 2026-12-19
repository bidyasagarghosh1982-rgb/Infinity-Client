import { useEffect, useRef, useState } from 'react';
import { useApp } from '../lib/app-context';
import { call, onEvent } from '../lib/api';
import { Icon } from '../components/Icons';
import { Spinner } from '../components/Modal';

interface SocialUser {
  uuid: string;
  name: string;
  online: boolean;
  lastSeenAt?: number;
}

interface SocialSnapshot {
  me: SocialUser | null;
  friends: SocialUser[];
  incoming: { user: SocialUser; at: number }[];
  outgoing: { user: SocialUser; at: number }[];
}

interface SocialMessage {
  id: string;
  from: string;
  to: string;
  body: string;
  at: number;
  /** A shared file, when the message carries one. */
  file?: { id: string; name: string; size: number };
}

function fileSize(bytes: number): string {
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  if (bytes >= 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${bytes} B`;
}

function someId(list: SocialMessage[], id: string) {
  return list.some((message) => message.id === id);
}

function headUrl(uuid: string): string {
  return `https://mc-heads.net/avatar/${uuid.replace(/-/g, '')}/64`;
}

/** Merges one backend SSE event into a snapshot without touching data the event did not change. */
function applySocialEvent(
  prev: SocialSnapshot | null,
  event: string,
  data: any
): SocialSnapshot | null {
  if (!prev) return prev;
  switch (event) {
    case 'friend-request': {
      const user = data?.from;
      if (!user?.uuid) return prev;
      if (prev.incoming.some((request) => request.user.uuid === user.uuid)) return prev;
      return {
        ...prev,
        incoming: [...prev.incoming, { user, at: user.lastSeenAt || Date.now() }]
      };
    }
    case 'friend-accepted':
    case 'friend-request-accepted': {
      const user = data?.user;
      if (!user?.uuid) return prev;
      return {
        ...prev,
        friends: prev.friends.some((friend) => friend.uuid === user.uuid)
          ? prev.friends
          : [...prev.friends, user],
        outgoing: prev.outgoing.filter((request) => request.user.uuid !== user.uuid)
      };
    }
    case 'presence':
      return {
        ...prev,
        friends: prev.friends.map((friend) =>
          friend.uuid === data?.uuid
            ? { ...friend, online: Boolean(data.online), lastSeenAt: data.lastSeenAt }
            : friend
        )
      };
    case 'snapshot':
      return data ?? prev;
    default:
      return prev;
  }
}

export function SocialView() {
  const { state, notify, refresh: refreshApp } = useApp();
  const [session, setSession] = useState<any>(null);
  const [snapshot, setSnapshot] = useState<SocialSnapshot | null>(null);
  const [loading, setLoading] = useState(false);
  const [addName, setAddName] = useState('');
  const [chatWith, setChatWith] = useState<string | null>(null);
  const [messages, setMessages] = useState<SocialMessage[]>([]);
  const [draft, setDraft] = useState('');
  const [accountName, setAccountName] = useState('');
  const [accountPassword, setAccountPassword] = useState('');
  const [accountBusy, setAccountBusy] = useState(false);
  const [fileBusy, setFileBusy] = useState(false);
  const streamStop = useRef<(() => void) | null>(null);

  const refresh = async () => {
    try {
      const s = await call<SocialSnapshot>('social:snapshot');
      setSnapshot(s);
    } catch (err) {
      // not signed in or backend down
    }
  };

  const loadSession = async () => {
    const s = await call<any>('social:session');
    setSession(s);
    if (s) await refresh();
  };

  useEffect(() => {
    loadSession();
  }, []);

  /**
   * The main process holds one SSE connection to the Social backend for this window and forwards
   * every event here as `social:event`. Requests, presence and chat therefore arrive as soon as the
   * backend emits them; we patch the local lists instead of re-fetching the whole snapshot.
   */
  useEffect(() => {
    if (!session) return;
    const off = onEvent(({ type, payload }) => {
      if (type !== 'social:event') return;
      const event = payload?.event;
      const data = payload?.data ?? payload;
      setSnapshot((prev) => applySocialEvent(prev, event, data));
      switch (event) {
        case 'message':
          setMessages((prev) => (someId(prev, data.id) ? prev : [...prev, data]));
          break;
        case 'snapshot':
          setSnapshot(data);
          break;
        default:
          refresh();
          break;
      }
    });
    return () => off();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [session]);

  const signIn = async () => {
    const account = state.accounts.find((a) => a.id === state.activeAccountId);
    if (!account || account.type !== 'microsoft') {
      notify('error', 'Sign in with a Microsoft account first.');
      return;
    }
    setLoading(true);
    try {
      const res = await call('social:sign-in', account.id);
      setSession(res);
      await refresh();
      notify('success', `Signed in to Social as ${res.user?.name || account.name}`);
    } catch (err) {
      notify('error', (err as Error).message);
    } finally {
      setLoading(false);
    }
  };

  /** Name style: the first letter is big and all other letters are small. */
  const formatAccountName = (value: string) => value.charAt(0).toUpperCase() + value.slice(1).toLowerCase();

  /** Infinity Account sign-in: the name and password made on the website. */
  const signInInfinity = async () => {
    if (!accountName.trim() || !accountPassword) return;
    setAccountBusy(true);
    try {
      const res = await call<any>('social:sign-in-infinity', {
        name: accountName.trim(),
        password: accountPassword
      });
      setSession(res);
      setAccountPassword('');
      await refresh();
      await refreshApp().catch(() => {});
      notify('success', `Signed in as ${res.user?.name || accountName.trim()}`);
    } catch (err) {
      notify('error', (err as Error).message);
    } finally {
      setAccountBusy(false);
    }
  };

  const createInfinity = async () => {
    if (!accountName.trim() || !accountPassword) return;
    setAccountBusy(true);
    try {
      const res = await call<any>('social:register-infinity', {
        name: accountName.trim(),
        password: accountPassword
      });
      setSession(res);
      setAccountPassword('');
      await refresh();
      await refreshApp().catch(() => {});
      notify('success', `Infinity Account ${res.user?.name || accountName.trim()} is ready`);
    } catch (err) {
      notify('error', (err as Error).message);
    } finally {
      setAccountBusy(false);
    }
  };

  const signOut = async () => {
    await call('social:sign-out').catch(() => {});
    setSession(null);
    setSnapshot(null);
    setChatWith(null);
    setMessages([]);
  };

  const sendRequest = async () => {
    if (!addName.trim()) return;
    try {
      const res = await call<{ status: string }>('social:request', addName.trim());
      notify('success', res.status === 'accepted' ? 'You are now friends' : 'Friend request sent');
      setAddName('');
      await refresh();
    } catch (err) {
      notify('error', (err as Error).message);
    }
  };

  const respond = async (uuid: string, accept: boolean) => {
    try {
      await call('social:respond', { uuid, accept });
      notify('success', accept ? 'Friend request accepted' : 'Friend request declined');
      await refresh();
    } catch (err) {
      notify('error', (err as Error).message);
    }
  };

  const remove = async (uuid: string) => {
    try {
      await call('social:remove', uuid);
      if (chatWith === uuid) {
        setChatWith(null);
        setMessages([]);
      }
      await refresh();
    } catch (err) {
      notify('error', (err as Error).message);
    }
  };

  const openChat = async (uuid: string) => {
    setChatWith(uuid);
    try {
      const list = await call<SocialMessage[]>('social:messages', { uuid, after: 0 });
      setMessages(Array.isArray(list) ? list : []);
    } catch (err) {
      notify('error', (err as Error).message);
    }
  };

  const send = async () => {
    if (!chatWith || !draft.trim()) return;
    try {
      const msg = await call<SocialMessage>('social:send', { uuid: chatWith, body: draft.trim() });
      setMessages((prev) => [...prev, msg]);
      setDraft('');
    } catch (err) {
      notify('error', (err as Error).message);
    }
  };

  /** Picks one file in the main process, uploads it and sends it as a message. */
  const sendFile = async () => {
    if (!chatWith) return;
    setFileBusy(true);
    try {
      const msg = await call<SocialMessage | null>('social:send-file', chatWith);
      if (msg) setMessages((prev) => [...prev, msg]);
    } catch (err) {
      notify('error', (err as Error).message);
    } finally {
      setFileBusy(false);
    }
  };

  const saveFile = async (file: { id: string; name: string }) => {
    try {
      const saved = await call<string>('social:download-file', { id: file.id, name: file.name });
      notify('success', `Saved to ${saved}`);
    } catch (err) {
      notify('error', (err as Error).message);
    }
  };

  const backendUrl = state.settings.socialBackendUrl || 'http://127.0.0.1:8000';
  const friend = snapshot?.friends.find((f) => f.uuid === chatWith) || null;
  const localOnly = String(session?.token || '').startsWith('local:');
  const canSubmit = !accountBusy && accountName.trim().length >= 3 && accountPassword.length >= 4;

  return (
    <div className="page friends-page">
      <header className="fr-head">
        <div>
          <h1>Friends</h1>
          <p>Presence, requests and private chat. Needs a Social server; a local Infinity Account works alone.</p>
        </div>
        {session ? (
          <div className="fr-head-actions">
            <span className="fr-me">
              <span className="fr-me-dot" />
              {session.user?.name || snapshot?.me?.name || 'Signed in'}
            </span>
            <button className="ghost small" onClick={signOut}>
              <Icon.Close size={14} /> Sign out
            </button>
          </div>
        ) : null}
      </header>

      {!session && (
        <div className="fr-signin">
          <section className="fr-signin-card">
            <h3>
              <Icon.Sparkles size={16} /> Infinity Account
            </h3>
            <p>
              The same name and password work on the website and here. With no Social server the account
              is kept on this PC.
            </p>
            <div className="am-form">
              <input
                placeholder="Infinity Account name"
                value={accountName}
                maxLength={20}
                onChange={(e) => setAccountName(formatAccountName(e.target.value))}
                autoComplete="username"
              />
              <input
                type="password"
                placeholder="Password"
                value={accountPassword}
                onChange={(e) => setAccountPassword(e.target.value)}
                autoComplete="current-password"
                onKeyDown={(e) => e.key === 'Enter' && canSubmit && signInInfinity()}
              />
            </div>
            <div className="am-form-actions">
              <button className="primary" onClick={createInfinity} disabled={!canSubmit}>
                {accountBusy ? <Spinner size={14} /> : <Icon.Plus size={14} />} Create
              </button>
              <button className="ghost" onClick={signInInfinity} disabled={!canSubmit}>
                Sign in
              </button>
            </div>
            <p className="fr-fine">
              No account yet? Press Create. Or make one on the website:{' '}
              <button
                className="ghost tiny"
                onClick={() => call('app:external', `${backendUrl.replace(/\/+$/, '')}/account`)}
              >
                open website
              </button>
            </p>
          </section>

          <section className="fr-signin-card">
            <h3>
              <Icon.User size={16} /> Microsoft account
            </h3>
            <p>Use the active Microsoft account for Social. It joins online-mode servers too.</p>
            <button className="primary wide" onClick={signIn} disabled={loading}>
              {loading ? <Spinner size={15} /> : <Icon.User size={15} />} Sign in
            </button>
            {!backendUrl && (
              <p className="fr-fine">
                No backend URL set. Open Settings → Social backend and paste your server URL.
              </p>
            )}
          </section>
        </div>
      )}

      {session && localOnly && (
        <div className="fr-notice">
          <Icon.Sparkles size={15} />
          <div>
            <strong>Saved on this PC</strong>
            <p>
              Friends, requests and chat need the Infinity Social server. Set its URL in Settings → Social
              backend to use them.
            </p>
          </div>
        </div>
      )}

      {session && snapshot && (
        <div className="fr-layout">
          <aside className="fr-side">
            <div className="fr-side-head">
              <h3>Friends</h3>
              <span className="am-count">{snapshot.friends.length}</span>
            </div>

            <div className="fr-add">
              <input
                placeholder="Add by Minecraft name"
                value={addName}
                onChange={(e) => setAddName(e.target.value)}
                onKeyDown={(e) => e.key === 'Enter' && sendRequest()}
              />
              <button className="fr-add-btn" onClick={sendRequest} disabled={!addName.trim()} aria-label="Add friend">
                <Icon.Plus size={15} />
              </button>
            </div>

            {snapshot.friends.length === 0 ? (
              <div className="fr-empty">
                <Icon.Users size={24} />
                <strong>No friends yet</strong>
                <span>Add someone by their Minecraft name.</span>
              </div>
            ) : (
              <ul className="fr-list">
                {snapshot.friends.map((f) => (
                  <li key={f.uuid}>
                    <button
                      className={`fr-friend ${chatWith === f.uuid ? 'on' : ''}`}
                      onClick={() => openChat(f.uuid)}
                    >
                      <span className="fr-avatar">
                        <img src={headUrl(f.uuid)} alt="" loading="lazy" />
                        <i className={`fr-dot ${f.online ? 'on' : ''}`} />
                      </span>
                      <span className="fr-friend-text">
                        <strong>{f.name}</strong>
                        <small>{f.online ? 'Online' : 'Offline'}</small>
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            )}

            {snapshot.incoming.length > 0 && (
              <div className="fr-requests">
                <h4>Requests ({snapshot.incoming.length})</h4>
                {snapshot.incoming.map((r) => (
                  <div className="fr-request" key={r.user.uuid}>
                    <span className="fr-avatar small">
                      <img src={headUrl(r.user.uuid)} alt="" loading="lazy" />
                    </span>
                    <strong>{r.user.name}</strong>
                    <button className="fr-mini ok" onClick={() => respond(r.user.uuid, true)} aria-label="Accept">
                      <Icon.Check size={13} />
                    </button>
                    <button className="fr-mini" onClick={() => respond(r.user.uuid, false)} aria-label="Decline">
                      <Icon.Close size={13} />
                    </button>
                  </div>
                ))}
              </div>
            )}

            {snapshot.outgoing.length > 0 && (
              <div className="fr-requests">
                <h4>Sent ({snapshot.outgoing.length})</h4>
                {snapshot.outgoing.map((r) => (
                  <div className="fr-request" key={r.user.uuid}>
                    <span className="fr-avatar small">
                      <img src={headUrl(r.user.uuid)} alt="" loading="lazy" />
                    </span>
                    <strong>{r.user.name}</strong>
                    <span className="fr-pending">pending</span>
                  </div>
                ))}
              </div>
            )}
          </aside>

          <section className="fr-main">
            {chatWith ? (
              <>
                <div className="fr-chat-head">
                  <span className="fr-avatar">
                    {friend ? (
                      <img src={headUrl(friend.uuid)} alt="" loading="lazy" />
                    ) : (
                      <Icon.User size={18} />
                    )}
                    <i className={`fr-dot ${friend?.online ? 'on' : ''}`} />
                  </span>
                  <div>
                    <strong>{friend?.name || chatWith}</strong>
                    <small>{friend?.online ? 'Online' : 'Offline'}</small>
                  </div>
                  <button className="ghost small" onClick={() => remove(chatWith)}>
                    <Icon.Trash size={13} /> Remove
                  </button>
                  <button
                    className="am-icon"
                    onClick={() => {
                      setChatWith(null);
                      setMessages([]);
                    }}
                    aria-label="Close chat"
                  >
                    <Icon.Close size={15} />
                  </button>
                </div>

                <div className="fr-messages">
                  {messages.length === 0 ? (
                    <div className="fr-empty">
                      <Icon.Sparkles size={22} />
                      <strong>No messages yet</strong>
                      <span>Say hello to {friend?.name || 'your friend'}.</span>
                    </div>
                  ) : (
                    messages.map((m) => {
                      const mine = m.from === session?.user?.uuid;
                      return (
                        <div key={m.id} className={`fr-bubble ${mine ? 'mine' : ''}`}>
                          <span className="fr-bubble-text">{m.body}</span>
                          {m.file && (
                            <span className="fr-file">
                              <Icon.Folder size={13} />
                              <span className="mono">{m.file.name}</span>
                              <span className="muted small">{fileSize(m.file.size)}</span>
                              <button className="ghost tiny" onClick={() => saveFile(m.file!)}>
                                <Icon.Download size={12} /> Save
                              </button>
                            </span>
                          )}
                        </div>
                      );
                    })
                  )}
                </div>

                <div className="fr-composer">
                  <input
                    placeholder="Write a message…"
                    value={draft}
                    onChange={(e) => setDraft(e.target.value)}
                    onKeyDown={(e) => e.key === 'Enter' && send()}
                  />
                  <button className="am-icon" onClick={sendFile} disabled={fileBusy} title="Send a file (10 MB max)">
                    {fileBusy ? <Spinner size={14} /> : <Icon.Folder size={15} />}
                  </button>
                  <button className="primary small" onClick={send} disabled={!draft.trim()}>
                    Send
                  </button>
                </div>
              </>
            ) : (
              <div className="fr-welcome">
                <div className="fr-welcome-orb">∞</div>
                <h2>Your friends, one click away</h2>
                <p>Pick a friend on the left to chat, or add someone new with their Minecraft name.</p>
                <div className="fr-stats">
                  <div>
                    <strong>{snapshot.friends.length}</strong>
                    <span>Friends</span>
                  </div>
                  <div>
                    <strong>{snapshot.friends.filter((f) => f.online).length}</strong>
                    <span>Online</span>
                  </div>
                  <div>
                    <strong>{snapshot.incoming.length}</strong>
                    <span>Requests</span>
                  </div>
                </div>
              </div>
            )}
          </section>
        </div>
      )}
    </div>
  );
}
