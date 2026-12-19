import { BrowserWindow, app } from 'electron';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { getState, updateState, type Account, type Settings } from '../store';

/**
 * Infinity Accounts that live on this PC.
 *
 * The Social backend is optional. When no server answers, an Infinity Account is still created
 * and signed in locally, so the name and password work at once. Friends and chat need the real
 * backend and say so, instead of every call failing with a fake "you are offline" message.
 */
interface LocalAccount {
  name: string;
  uuid: string;
  salt: string;
  hash: string;
  at: number;
}

function localAccountsFile(): string {
  return path.join(app.getPath('userData'), 'infinity', 'accounts-local.json');
}

function readLocalAccounts(): LocalAccount[] {
  try {
    const list = JSON.parse(fs.readFileSync(localAccountsFile(), 'utf8'));
    return Array.isArray(list) ? (list as LocalAccount[]) : [];
  } catch {
    return [];
  }
}

function writeLocalAccounts(list: LocalAccount[]): void {
  const file = localAccountsFile();
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(list.slice(0, 20), null, 2), 'utf8');
}

function hashSecret(password: string, salt: string): string {
  return crypto.scryptSync(password, salt, 32).toString('hex');
}

/** True when the failure is "no server answered", not a real answer from a server. */
function isTransportError(error: unknown): boolean {
  return /ENOTFOUND|EAI_AGAIN|ECONNREFUSED|ECONNRESET|ETIMEDOUT|EHOSTUNREACH|ENETUNREACH|EPIPE|fetch failed|network error|net::ERR_|socket hang up/i.test(
    String((error as Error)?.message || error || '')
  );
}

function localSession(account: LocalAccount): { token: string; user: SocialUser } {
  const token = `local:${account.uuid}`;
  updateState({ socialSession: { token, uuid: account.uuid, accountId: 'infinity' } });
  return { token, user: { uuid: account.uuid, name: account.name, online: true } };
}

function currentLocalAccount(): LocalAccount | null {
  const token = getState().socialSession?.token || '';
  if (!token.startsWith('local:')) return null;
  const uuid = token.slice(6);
  return readLocalAccounts().find((row) => row.uuid === uuid) || null;
}

function localOnlyError(): Error {
  return new Error(
    'Friends and chat need the Infinity Social server. This Infinity Account is saved on this PC only. Set the server URL in Settings → Social backend.'
  );
}

export interface SocialUser {
  uuid: string;
  name: string;
  online: boolean;
  lastSeenAt?: number;
}

export interface SocialSnapshot {
  me: SocialUser | null;
  friends: SocialUser[];
  incoming: { user: SocialUser; at: number }[];
  outgoing: { user: SocialUser; at: number }[];
}

export interface SocialMessage {
  id: string;
  from: string;
  to: string;
  body: string;
  at: number;
  /** A shared file, when the message carries one. */
  file?: { id: string; name: string; size: number };
}

function baseUrl(): string {
  // Friends works out of the box against a backend on this computer; a custom URL in Settings still overrides it.
  const configured = String(getState().settings.socialBackendUrl || '').trim();
  return (configured || 'http://127.0.0.1:8000').replace(/\/+$/, '');
}

function sessionToken(): string | null {
  return getState().socialSession?.token || null;
}

async function request(method: string, route: string, body?: any, token?: string | null): Promise<any> {
  const url = baseUrl();
  if (!url) throw new Error('Set the Social backend URL in Settings first.');
  const headers: Record<string, string> = {};
  if (token) headers.authorization = `Bearer ${token}`;
  if (body !== undefined) headers['content-type'] = 'application/json';
  const response = await fetch(url + route, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined
  });
  const text = await response.text();
  let json: any = null;
  try { json = text ? JSON.parse(text) : null; } catch { json = null; }
  if (!response.ok) {
    throw new Error((json && json.error) || `Social request failed (${response.status})`);
  }
  return json;
}

export async function signIn(account: Account): Promise<{ token: string; user: SocialUser }> {
  if (account.type !== 'microsoft' || !account.accessToken) {
    throw new Error('Sign in with a Microsoft account first.');
  }
  const result = await request('POST', '/api/session', undefined, account.accessToken);
  const token = String(result.token);
  updateState({
    socialSession: { token, uuid: result.user?.uuid || '', accountId: account.id }
  });
  return { token, user: result.user };
}

/**
 * Signs in with an Infinity Account: the name and password made on the website. No Microsoft
 * account is involved, so this works for players who only want chat and file sharing.
 */
export async function signInInfinity(name: string, password: string): Promise<{ token: string; user: SocialUser }> {
  const clean = name.trim();
  if (!clean) throw new Error('Type your Infinity Account name first.');
  if (!password) throw new Error('Type your password first.');
  try {
    const result = await request('POST', '/api/account/login', { name: clean, password });
    const token = String(result.token);
    updateState({ socialSession: { token, uuid: result.user?.uuid || '', accountId: 'infinity' } });
    return { token, user: result.user };
  } catch (err) {
    if (!isTransportError(err)) throw err;
    const account = readLocalAccounts().find((row) => row.name.toLowerCase() === clean.toLowerCase());
    if (!account) {
      throw new Error(
        `No Infinity Account called "${clean}" on this PC yet. Type a password and press Create to make one.`
      );
    }
    if (hashSecret(password, account.salt) !== account.hash) throw new Error('That password is not right.');
    return localSession(account);
  }
}

/**
 * Creates a new Infinity Account on the backend and signs in with it. The same name and password
 * then work on the website and in every launcher that signs in with them.
 */
export async function registerInfinity(name: string, password: string): Promise<{ token: string; user: SocialUser }> {
  const clean = name.trim();
  if (!/^[A-Za-z0-9_]{3,20}$/.test(clean)) {
    throw new Error('Use 3 to 20 letters, numbers or underscores for the name.');
  }
  if (password.length < 4) throw new Error('Use at least 4 characters for the password.');
  try {
    const result = await request('POST', '/api/account/register', { name: clean, password });
    const token = String(result.token);
    updateState({ socialSession: { token, uuid: result.user?.uuid || '', accountId: 'infinity' } });
    return { token, user: result.user };
  } catch (err) {
    if (!isTransportError(err)) throw err;
    const list = readLocalAccounts();
    if (list.some((row) => row.name.toLowerCase() === clean.toLowerCase())) {
      throw new Error(`An Infinity Account called "${clean}" already exists on this PC. Press Sign in.`);
    }
    const salt = crypto.randomBytes(16).toString('hex');
    const account: LocalAccount = {
      name: clean,
      uuid: crypto.randomUUID(),
      salt,
      hash: hashSecret(password, salt),
      at: Date.now()
    };
    writeLocalAccounts([account, ...list]);
    return localSession(account);
  }
}

export function signOut(): void {
  const token = sessionToken();
  if (token) {
    request('POST', '/api/logout', undefined, token).catch(() => {});
  }
  updateState({ socialSession: null });
}

export async function snapshot(): Promise<SocialSnapshot> {
  const local = currentLocalAccount();
  if (local) {
    return {
      me: { uuid: local.uuid, name: local.name, online: true },
      friends: [],
      incoming: [],
      outgoing: []
    };
  }
  const token = sessionToken();
  if (!token) throw new Error('Not signed in to Social.');
  return request('GET', '/api/snapshot', undefined, token);
}

export async function requestFriend(name: string): Promise<{ status: string }> {
  if (currentLocalAccount()) throw localOnlyError();
  const token = sessionToken();
  if (!token) throw new Error('Not signed in to Social.');
  return request('POST', '/api/friends/request', { name }, token);
}

export async function respondFriend(uuid: string, accept: boolean): Promise<{ status: string }> {
  if (currentLocalAccount()) throw localOnlyError();
  const token = sessionToken();
  if (!token) throw new Error('Not signed in to Social.');
  return request('POST', '/api/friends/respond', { uuid, accept }, token);
}

export async function removeFriend(uuid: string): Promise<{ ok: boolean }> {
  if (currentLocalAccount()) throw localOnlyError();
  const token = sessionToken();
  if (!token) throw new Error('Not signed in to Social.');
  return request('DELETE', `/api/friends/${encodeURIComponent(uuid)}`, undefined, token);
}

export async function listMessages(friendUuid: string, after = 0): Promise<SocialMessage[]> {
  if (currentLocalAccount()) throw localOnlyError();
  const token = sessionToken();
  if (!token) throw new Error('Not signed in to Social.');
  const result = await request('GET', `/api/messages/${encodeURIComponent(friendUuid)}?after=${after}`, undefined, token);
  return Array.isArray(result?.messages) ? result.messages : [];
}

export async function sendMessage(
  friendUuid: string,
  body: string,
  file?: { id: string; name: string; size: number }
): Promise<SocialMessage> {
  if (currentLocalAccount()) throw localOnlyError();
  const token = sessionToken();
  if (!token) throw new Error('Not signed in to Social.');
  const result = await request(
    'POST',
    `/api/messages/${encodeURIComponent(friendUuid)}`,
    file ? { body, file } : { body },
    token
  );
  return result.message;
}

/** Uploads one file to the backend. The caller sends the returned reference in a message. */
export async function uploadFile(filePath: string): Promise<{ id: string; name: string; size: number }> {
  const token = sessionToken();
  if (!token) throw new Error('Not signed in to Social.');
  const url = baseUrl();
  if (!url) throw new Error('Set the Social backend URL in Settings first.');
  const data = fs.readFileSync(filePath);
  if (data.length > 10 * 1024 * 1024) throw new Error('Files are limited to 10 MB');
  const response = await fetch(`${url}/api/files`, {
    method: 'POST',
    headers: {
      authorization: `Bearer ${token}`,
      'x-file-name': path.basename(filePath),
      'content-type': 'application/octet-stream'
    },
    body: data
  });
  const text = await response.text();
  let json: any = null;
  try { json = text ? JSON.parse(text) : null; } catch { json = null; }
  if (!response.ok) throw new Error((json && json.error) || `Upload failed (${response.status})`);
  return json.file;
}

/** Uploads a file and sends it in one message. */
export async function sendFileMessage(friendUuid: string, filePath: string): Promise<SocialMessage> {
  const file = await uploadFile(filePath);
  return sendMessage(friendUuid, '', file);
}

/** Saves a shared file to the Downloads folder and returns the path. */
export async function downloadFile(fileId: string, name: string): Promise<string> {
  const token = sessionToken();
  if (!token) throw new Error('Not signed in to Social.');
  const url = baseUrl();
  if (!url) throw new Error('Set the Social backend URL in Settings first.');
  const response = await fetch(`${url}/api/files/${encodeURIComponent(fileId)}`, {
    headers: { authorization: `Bearer ${token}` }
  });
  if (!response.ok) {
    let message = `Download failed (${response.status})`;
    try {
      const json: any = await response.json();
      if (json && json.error) message = json.error;
    } catch { /* no JSON body */ }
    throw new Error(message);
  }
  const bytes = Buffer.from(await response.arrayBuffer());
  const folder = app.getPath('downloads');
  const safe = path.basename(String(name || 'file')).replace(/[<>:"/\\|?*]/g, '_') || 'file';
  let target = path.join(folder, safe);
  if (fs.existsSync(target)) {
    const ext = path.extname(safe);
    target = path.join(folder, `${path.basename(safe, ext)}-${Date.now()}${ext}`);
  }
  fs.writeFileSync(target, bytes);
  return target;
}

export function currentSession() {
  return getState().socialSession || null;
}

/**
 * The main process's single live Social event stream. It is opened after a successful sign-in and
 * closed on sign-out, account switch and window close; events are broadcast to the window on the
 * existing `infinity:event` channel as `{ type: 'social:event', payload: { event, data } }`.
 * Returns the stop function for callers that own the connection.
 */
let liveController: AbortController | null = null;

/**
 * The main process's single live Social event stream. It is opened after a successful sign-in and
 * closed on sign-out, account switch and window close; events are broadcast to every window on the
 * existing `infinity:event` channel as `{ type: 'social:event', payload: { event, data } }`.
 */
export function openEventStream(): () => void {
  liveController?.abort();
  const token = sessionToken();
  const url = baseUrl();
  // A local Infinity Account has no server to listen to; presence is only "online" here.
  if (!token || !url || token.startsWith('local:')) return () => {};
  const controller = new AbortController();
  liveController = controller;
  void readEvents(token, url, controller);
  return () => controller.abort();
}

/** Reads one SSE connection and forwards each event to every window. */
async function readEvents(token: string, url: string, controller: AbortController): Promise<void> {
  try {
    const response = await fetch(url + '/api/events', {
      headers: { authorization: `Bearer ${token}` },
      signal: controller.signal
    });
    if (!response.ok || !response.body) return;
    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const separator = '\n\n';


      let index: number;
      while ((index = buffer.indexOf(separator)) >= 0) {
        const raw = buffer.slice(0, index);
        buffer = buffer.slice(index + 2);
        const eventLine = raw.split('\n').find((line) => line.startsWith('event: '));
        const dataLine = raw.split('\n').find((line) => line.startsWith('data: '));
        if (!eventLine) continue;
        const event = eventLine.slice(7).trim();
        let data: any = null;
        if (dataLine) {
          try {
            data = JSON.parse(dataLine.slice(6));
          } catch {
            data = null;
          }
        }
        for (const win of BrowserWindow.getAllWindows()) {
          try {
            win.webContents.send('infinity:event', { type: 'social:event', payload: { event, data } });
          } catch {
            /* the window went away */
          }
        }
      }
    }
  } catch {
    /* aborted or network error */
  }
}

/** Stops the main process's live stream and leaves the current session untouched. */
export function closeEventStream(): void {
  liveController?.abort();
  liveController = null;
}
