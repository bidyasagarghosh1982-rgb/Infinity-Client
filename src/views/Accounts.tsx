import { useRef, useState } from 'react';
import { useApp } from '../lib/app-context';
import { call } from '../lib/api';
import { Icon } from '../components/Icons';
import { SkinHead } from '../components/SkinRender';
import { Modal, Spinner } from '../components/Modal';
import type { Account } from '../lib/types';

interface DeviceInfo {
  user_code: string;
  verification_uri: string;
  device_code: string;
  interval: number;
  message: string;
  built_in?: boolean;
}

const CLIENT_ID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function typeLabel(account: Account): string {
  if (account.type === 'microsoft') return 'Microsoft';
  if (account.type === 'infinity') return 'Infinity';
  return 'Offline';
}

function AccountAvatar({ account, size = 46 }: { account: Account; size?: number }) {
  if (account.localSkin) return <SkinHead src={account.localSkin} size={size} />;
  // An Infinity Account has no Minecraft texture until the player sets one.
  if (account.type === 'infinity') {
    return (
      <span
        className="am-letter"
        style={{ width: size, height: size, fontSize: Math.round(size * 0.42) }}
      >
        {account.name.slice(0, 1).toUpperCase()}
      </span>
    );
  }
  return (
    <img
      className="am-avatar"
      src={`https://mc-heads.net/avatar/${account.uuid.replace(/-/g, '')}/${size * 2}`}
      alt=""
      loading="lazy"
      style={{ width: size, height: size }}
    />
  );
}

export function AccountsView() {
  const { state, run, notify, refresh } = useApp();
  const [offlineName, setOfflineName] = useState('');
  const [adding, setAdding] = useState(false);
  const [infinityName, setInfinityName] = useState('');
  const [infinityPassword, setInfinityPassword] = useState('');
  const [infinityBusy, setInfinityBusy] = useState(false);
  const [device, setDevice] = useState<DeviceInfo | null>(null);
  const [polling, setPolling] = useState(false);
  const [clientId, setClientId] = useState(state.settings.msClientId);
  const cancelled = useRef(false);

  const saveClientId = async () => {
    const value = clientId.trim();
    if (value && !CLIENT_ID_PATTERN.test(value)) {
      notify('error', 'A Microsoft client ID is a long GUID. Clear the field to use the built-in Xbox sign-in.');
      return;
    }
    const saved = await run('Saving client ID', () =>
      call('settings:update', { msClientId: clientId.trim() })
    );
    if (saved) {
      await refresh();
      notify('success', clientId.trim() ? 'Microsoft client ID saved' : 'Microsoft client ID cleared');
    }
  };

  const active = state.accounts.find((a) => a.id === state.activeAccountId);

  const addOffline = async () => {
    setAdding(true);
    const res = await run('Creating offline account', () => call('accounts:add-offline', offlineName));
    setAdding(false);
    if (res) {
      setOfflineName('');
      notify('success', `Signed in as ${res.name} (offline)`);
    }
  };

  const startMicrosoft = async () => {
    cancelled.current = false;
    const info = await run('Contacting Microsoft', () => call<DeviceInfo>('accounts:ms-start'));
    if (!info) return;
    setDevice(info);
    setPolling(true);
    call('app:external', info.verification_uri).catch(() => {});
    let result: Account | null = null;
    try {
      result = await call<Account | null>('accounts:ms-complete', {
        deviceCode: info.device_code,
        interval: info.interval
      });
    } catch (err) {
      if (!cancelled.current) notify('error', (err as Error).message);
    }
    setPolling(false);
    if (cancelled.current) return;
    if (result) {
      setDevice(null);
      notify('success', `Signed in as ${result.name}`);
    }
  };

  /** Closing the dialog stops the waiting loop and releases the Microsoft code. */
  const closeDevice = () => {
    cancelled.current = true;
    if (device) call('accounts:ms-cancel', device.device_code).catch(() => {});
    setDevice(null);
    setPolling(false);
  };

  const copyCode = async () => {
    if (!device) return;
    try {
      await navigator.clipboard.writeText(device.user_code);
      notify('success', 'Code copied');
    } catch {
      notify('info', device.user_code);
    }
  };

  const createInfinity = async () => {
    setInfinityBusy(true);
    const res = await run('Creating Infinity Account', () =>
      call('social:register-infinity', { name: infinityName.trim(), password: infinityPassword })
    );
    setInfinityBusy(false);
    if (res) {
      setInfinityPassword('');
      notify('success', `Infinity Account ${res.user?.name || infinityName.trim()} is ready.`);
    }
  };

  const signInInfinity = async () => {
    setInfinityBusy(true);
    const res = await run('Signing in', () =>
      call('social:sign-in-infinity', { name: infinityName.trim(), password: infinityPassword })
    );
    setInfinityBusy(false);
    if (res) {
      setInfinityPassword('');
      notify('success', `Signed in as ${res.user?.name || infinityName.trim()}`);
    }
  };

  const canSubmitInfinity = !infinityBusy && infinityName.trim().length >= 3 && infinityPassword.length >= 4;

  return (
    <div className="page account-manager">
      <header className="am-head">
        <div>
          <h1>Accounts</h1>
          <p>Offline profiles play at once. Microsoft accounts add skins, capes and online servers.</p>
        </div>
        <div className="am-current">
          {active ? (
            <>
              <AccountAvatar account={active} size={34} />
              <div>
                <strong>{active.name}</strong>
                <small>{active.type === 'microsoft' ? 'Microsoft account' : active.type === 'infinity' ? 'Infinity Account' : 'Offline account'}</small>
              </div>
            </>
          ) : (
            <>
              <span className="am-current-empty">
                <Icon.User size={17} />
              </span>
              <div>
                <strong>No account yet</strong>
                <small>Add one on the right</small>
              </div>
            </>
          )}
        </div>
      </header>

      <div className="am-grid">
        <section className="am-card am-list">
          <div className="am-card-head">
            <h3>
              <Icon.Users size={15} /> Saved accounts
            </h3>
            <span className="am-count">{state.accounts.length}</span>
          </div>

          {state.accounts.length === 0 ? (
            <div className="am-empty">
              <Icon.User size={26} />
              <strong>No accounts yet</strong>
              <p>An offline account takes one second. Type a name on the right and press Add.</p>
            </div>
          ) : (
            <div className="am-rows">
              {state.accounts.map((account) => {
                const isActive = account.id === active?.id;
                return (
                  <article className={`am-row ${isActive ? 'on' : ''}`} key={account.id}>
                    <span className="am-row-avatar">
                      <AccountAvatar account={account} />
                      {isActive && <i className="am-online-dot" />}
                    </span>
                    <div className="am-row-main">
                      <div className="am-row-title">
                        <strong>{account.name}</strong>
                        <span className={`am-tag ${account.type}`}>
                          {typeLabel(account)}
                        </span>
                      </div>
                      <small>
                        {account.type === 'microsoft'
                          ? 'Online-mode servers · can host with online mode on'
                          : account.type === 'infinity'
                            ? 'Friends and chat · plays like an offline account'
                            : 'Single-player and offline-mode servers'}
                      </small>
                      <span className="am-uuid">{account.uuid.slice(0, 8)}</span>
                    </div>
                    <div className="am-row-actions">
                      {isActive ? (
                        <span className="am-pill">Active</span>
                      ) : (
                        <button
                          className="ghost small"
                          onClick={() => run('Switching account', () => call('accounts:set-active', account.id))}
                        >
                          Use
                        </button>
                      )}
                      {account.type === 'microsoft' && (
                        <button
                          className="am-icon"
                          title="Refresh session"
                          onClick={async () => {
                            const res = await run('Refreshing session', () => call('accounts:refresh', account.id));
                            if (res) {
                              await refresh();
                              notify('success', `${account.name}'s Microsoft session is refreshed`);
                            }
                          }}
                        >
                          <Icon.Refresh size={15} />
                        </button>
                      )}
                      <button
                        className="am-icon danger"
                        title="Remove account"
                        onClick={() => run('Removing account', () => call('accounts:remove', account.id))}
                      >
                        <Icon.Trash size={15} />
                      </button>
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </section>

        <div className="am-side">
          <section className="am-card">
            <div className="am-card-head">
              <h3>
                <Icon.User size={15} /> Offline account
              </h3>
              <span className="am-badge">Instant</span>
            </div>
            <p className="am-note">Single-player and offline-mode servers. Skins stay on this PC.</p>
            <div className="am-form">
              <input
                placeholder="Username"
                value={offlineName}
                maxLength={16}
                onChange={(e) => setOfflineName(e.target.value)}
                onKeyDown={(e) => e.key === 'Enter' && addOffline()}
              />
              <button className="primary" onClick={addOffline} disabled={adding || offlineName.trim().length < 3}>
                {adding ? <Spinner size={14} /> : <Icon.Plus size={15} />} Add
              </button>
            </div>
          </section>

          <section className="am-card">
            <div className="am-card-head">
              <h3>
                <Icon.Sparkles size={15} /> Infinity Account
              </h3>
            </div>
            <p className="am-note">
              For friends, chat and file sharing. Without a Social server the account is saved on this PC.
            </p>
            <div className="am-form">
              <input
                placeholder="Name"
                value={infinityName}
                maxLength={20}
                onChange={(e) => setInfinityName(e.target.value)}
                autoComplete="username"
              />
              <input
                type="password"
                placeholder="Password"
                value={infinityPassword}
                onChange={(e) => setInfinityPassword(e.target.value)}
                autoComplete="current-password"
                onKeyDown={(e) => e.key === 'Enter' && canSubmitInfinity && signInInfinity()}
              />
            </div>
            <div className="am-form-actions">
              <button className="primary" disabled={!canSubmitInfinity} onClick={createInfinity}>
                {infinityBusy ? <Spinner size={14} /> : <Icon.Plus size={14} />} Create
              </button>
              <button className="ghost" disabled={!canSubmitInfinity} onClick={signInInfinity}>
                Sign in
              </button>
            </div>
          </section>

          <section className="am-card">
            <div className="am-card-head">
              <h3>
                <Icon.User size={15} /> Microsoft account
              </h3>
            </div>
            <p className="am-note">
              One click starts sign-in. A short code appears, Microsoft opens in your browser, and the
              window finishes on its own when you approve.
            </p>
            <ol className="am-steps">
              <li>Press Sign in with Microsoft.</li>
              <li>Type the code at microsoft.com/link.</li>
              <li>Approve there — you are logged in.</li>
            </ol>
            <button className="primary wide" onClick={startMicrosoft} disabled={polling}>
              {polling ? <Spinner size={15} /> : <Icon.User size={15} />} Sign in with Microsoft
            </button>
            <details className="am-advanced">
              <summary>Advanced: use your own Azure app</summary>
              <div className="am-form">
                <input
                  className="mono"
                  placeholder="Azure Application (client) ID (optional)"
                  value={clientId}
                  onChange={(e) => setClientId(e.target.value)}
                  onKeyDown={(e) => e.key === 'Enter' && saveClientId()}
                />
                <button className="ghost small" onClick={saveClientId}>
                  Save
                </button>
              </div>
              <p className="am-hint">
                Leave this empty to sign in with the built-in Xbox client.
              </p>
            </details>
          </section>
        </div>
      </div>

      {device && (
        <Modal
          title="Microsoft sign-in"
          subtitle="Type this code at microsoft.com/link"
          onClose={closeDevice}
          width={460}
        >
          <div className="device-flow">
            <div className="device-code">{device.user_code}</div>
            <div className="device-actions">
              <button className="ghost small" onClick={copyCode}>
                <Icon.Check size={13} /> Copy code
              </button>
              <button className="primary small" onClick={() => call('app:external', device.verification_uri)}>
                <Icon.Link size={13} /> Open Browser
              </button>
            </div>
            <p className="muted">{device.message}</p>
            {polling && (
              <div className="loading-row">
                <Spinner /> Waiting for you to approve — this closes itself.
              </div>
            )}
          </div>
        </Modal>
      )}
    </div>
  );
}
