import crypto from 'node:crypto';
import { sleep } from '../http';

const DEVICE_CODE_URL = 'https://login.microsoftonline.com/consumers/oauth2/v2.0/devicecode';
const TOKEN_URL = 'https://login.microsoftonline.com/consumers/oauth2/v2.0/token';
const XBL_URL = 'https://user.auth.xboxlive.com/user/authenticate';
const XSTS_URL = 'https://xsts.auth.xboxlive.com/xsts/authorize';
const MC_LOGIN_URL = 'https://api.minecraftservices.com/authentication/login_with_xbox';
const MC_PROFILE_URL = 'https://api.minecraftservices.com/minecraft/profile';

// The Microsoft-account (Xbox) client that supports the public device-code flow. It is the same
// public client the Xbox apps use, so sign-in works with no Azure registration. Anyone who owns an
// Azure app can override it in Settings; the override always takes the v2.0 endpoint path.
const BUILT_IN_CLIENT_ID = '00000000402b5328';
const MSA_DEVICE_URL = 'https://login.live.com/oauth20_connect.srf';
const MSA_TOKEN_URL = 'https://login.live.com/oauth20_token.srf';

/** An Azure application (client) ID is a GUID. */
const CLIENT_ID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Returns the configured Azure client ID only when it is a real GUID. A mistyped or made-up value
 * (for example "bchjfgtrs") makes Microsoft answer AADSTS700016, so such a value is ignored and the
 * built-in Xbox client is used instead. No random ID is ever sent.
 */
export function validClientId(value: string | undefined): string | undefined {
  const clean = String(value || '').trim();
  return CLIENT_ID_PATTERN.test(clean) ? clean : undefined;
}

const SCOPES = 'XboxLive.signin offline_access';

export function offlineUuid(name: string): string {
  const hash = crypto.createHash('md5').update(`OfflinePlayer:${name}`, 'utf8').digest();
  hash[6] = (hash[6] & 0x0f) | 0x30;
  hash[8] = (hash[8] & 0x3f) | 0x80;
  const hex = hash.toString('hex');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

export interface DeviceCodeInfo {
  device_code: string;
  user_code: string;
  verification_uri: string;
  expires_in: number;
  interval: number;
  message: string;
  /** True when the built-in client was used, so the UI can say no setup was needed. */
  built_in: boolean;
}

/** Xbox User ID (XUID) from the Xbox Live authentication response. */
export interface XboxAuthResult {
  accessToken: string;
  uuid: string;
  name: string;
  xuid: string;
  expiresIn: number;
  refreshToken?: string;
}

/**
 * Starts a Microsoft device-code sign-in. With no client ID configured this uses the built-in
 * public Xbox client, which needs no Azure app; a configured client ID switches to its v2.0 app.
 */
export async function startDeviceCode(clientId?: string): Promise<DeviceCodeInfo> {
  const configured = validClientId(clientId);
  if (configured) return startAzureDeviceCode(configured);

  const res = await fetch(MSA_DEVICE_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      client_id: BUILT_IN_CLIENT_ID,
      scope: SCOPES,
      response_type: 'device_code'
    })
  });
  const data: any = await res.json().catch(() => ({}));
  if (!res.ok || !data.device_code) {
    throw new Error(
      data.error_description || data.error || `Microsoft sign-in could not start (${res.status})`
    );
  }
  return {
    device_code: data.device_code,
    user_code: data.user_code,
    verification_uri: data.verification_uri || 'https://microsoft.com/link',
    expires_in: data.expires_in ?? 900,
    interval: data.interval ?? 5,
    message: data.message || 'Enter the code above at microsoft.com/link to sign in.',
    built_in: true
  };
}

async function startAzureDeviceCode(clientId: string): Promise<DeviceCodeInfo> {
  const res = await fetch(DEVICE_CODE_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ client_id: clientId, scope: SCOPES })
  });
  const data: any = await res.json();
  if (!res.ok) {
    const raw = data.error_description || data.error || 'Could not start Microsoft sign-in';
    // AADSTS700016 means the application ID is not registered in the tenant that was asked.
    if (data.error === 'invalid_client' || /AADSTS700016/.test(String(raw))) {
      throw new Error(
        'Microsoft does not know this Azure application (client) ID. Check it in Advanced, or clear it to sign in with the built-in Xbox sign-in.'
      );
    }
    throw new Error(raw);
  }
  return { ...data, built_in: false } as DeviceCodeInfo;
}

async function xboxToMinecraft(msAccessToken: string): Promise<XboxAuthResult> {
  const xblRes = await fetch(XBL_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify({
      Properties: { AuthMethod: 'RPS', SiteName: 'user.auth.xboxlive.com', RpsTicket: `d=${msAccessToken}` },
      RelyingParty: 'http://auth.xboxlive.com',
      TokenType: 'JWT'
    })
  });
  let xbl: any = {};
  try { xbl = await xblRes.json(); } catch { xbl = {}; }
  if (!xblRes.ok || !xbl.Token) {
    const desc = xbl.error_description || xbl.error || `Xbox Live returned ${xblRes.status}`;
    if (xblRes.status === 400 && (xbl.error === 'invalid_grant' || desc.toLowerCase().includes('invalid session'))) {
      throw new Error(
        'Sign-in code is invalid or has expired. Close this dialog and sign in again with a fresh code.'
      );
    }
    throw new Error(`Xbox Live sign-in failed: ${desc}`);
  }

  // Xbox User ID (numeric string) — needed by some servers for session verification.
  const xuid = String(xbl.xuid ?? xbl.DisplayClaims?.xui?.[0]?.xuid ?? '');

  const xstsRes = await fetch(XSTS_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify({
      Properties: { SandboxId: 'RETAIL', UserTokens: [xbl.Token] },
      RelyingParty: 'rp://api.minecraftservices.com/',
      TokenType: 'JWT'
    })
  });
  let xsts: any = {};
  try { xsts = await xstsRes.json(); } catch { xsts = {}; }
  if (!xstsRes.ok) {
    const code = xsts.XErr;
    if (code === 2148916233) throw new Error('This Microsoft account has no Xbox profile. Create one at xbox.com first.');
    if (code === 2148916238) throw new Error('This account is a child account. Add it to a family group that can play games.');
    if (code === 2148916234) throw new Error('This account is blocked from signing in. Try again later or use an offline account.');
    const desc = xsts.error_description || xsts.error || `Xbox authorization returned ${xstsRes.status}`;
    if (desc.toLowerCase().includes('invalid session') || desc.toLowerCase().includes('token')) {
      throw new Error('The Xbox sign-in session is no longer valid. Sign in again with a fresh code.');
    }
    throw new Error(`Xbox authorization failed: ${desc}`);
  }
  const uhs = xsts.DisplayClaims?.xui?.[0]?.uhs;
  if (!uhs) throw new Error('Xbox authorization returned an unexpected response. Try again.');

  const mcRes = await fetch(MC_LOGIN_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ identityToken: `XBL3.0 x=${uhs};${xsts.Token}` })
  });
  let mc: any = {};
  try { mc = await mcRes.json(); } catch { mc = {}; }
  if (!mcRes.ok) {
    const desc = mc.error_description || mc.error || mc.message || `Minecraft login returned ${mcRes.status}`;
    if (mcRes.status === 400 && (mc.error === 'invalid_grant' || desc.toLowerCase().includes('invalid session'))) {
      throw new Error(
        'The Xbox session could not be exchanged for a Minecraft session. Sign in again with a fresh code.'
      );
    }
    throw new Error(`Minecraft sign-in failed: ${desc}`);
  }
  if (!mc.access_token) throw new Error('Minecraft sign-in succeeded but no session token was returned. Try again.');

  const profileRes = await fetch(MC_PROFILE_URL, {
    headers: { Authorization: `Bearer ${mc.access_token}` }
  });
  if (profileRes.status === 404) {
    throw new Error('This Microsoft account does not own Minecraft: Java Edition.');
  }
  if (!profileRes.ok) {
    const desc = `Minecraft profile lookup returned ${profileRes.status}`;
    throw new Error(desc);
  }
  const profile: any = await profileRes.json();
  if (!profile?.id) throw new Error('Minecraft profile was returned but had no UUID. Try again.');
  return { accessToken: mc.access_token, uuid: profile.id, name: profile.name || profile.id, xuid, expiresIn: mc.expires_in };
}

/**
 * Polls the device-code endpoint until the user finishes signing in. Returns null when the caller
 * cancelled, so the UI can close the dialog without a stray account appearing later.
 */
export async function completeDeviceCode(
  clientId: string | undefined,
  deviceCode: string,
  interval: number,
  timeoutMs = 300_000,
  isCancelled: () => boolean = () => false
  ): Promise<XboxAuthResult | null> {
  const deadline = Date.now() + timeoutMs;
  const configured = validClientId(clientId);
  const tokenUrl = configured ? TOKEN_URL : MSA_TOKEN_URL;
  const effectiveClientId = configured || BUILT_IN_CLIENT_ID;
  let wait = Math.max(1, interval) * 1000;
  while (Date.now() < deadline) {
    await sleep(wait);
    if (isCancelled()) return null;
    const res = await fetch(tokenUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        grant_type: 'urn:ietf:params:oauth:grant-type:device_code',
        client_id: effectiveClientId,
        device_code: deviceCode
      })
    });
    const data: any = await res.json();
    if (!res.ok) {
      if (data.error === 'authorization_pending') continue;
      if (data.error === 'slow_down') {
        wait += Math.min(5000, interval * 1000);
        continue;
      }
      if (data.error === 'expired_token' || data.error_description?.toLowerCase().includes('expired')) {
        throw new Error('The sign-in code has expired. Close this dialog and sign in again with a fresh code.');
      }
      if (data.error === 'invalid_device_code') {
        throw new Error('That sign-in code is not valid. Close this dialog and sign in again.');
      }
      throw new Error(data.error_description || data.error || 'Microsoft sign-in failed');
    }
    const mc = await xboxToMinecraft(data.access_token);
    return {
      accessToken: mc.accessToken,
      uuid: mc.uuid,
      name: mc.name,
      xuid: mc.xuid,
      refreshToken: data.refresh_token,
      expiresIn: mc.expiresIn ?? 86_400
    };
  }
  throw new Error('Microsoft sign-in timed out. Try again.');
}

/** Refreshes an existing Microsoft session, using the same client the account signed in with. */
export async function refreshMicrosoft(clientId: string | undefined, refreshToken: string): Promise<XboxAuthResult> {
  const configured = validClientId(clientId);
  const res = await fetch(configured ? TOKEN_URL : MSA_TOKEN_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      client_id: configured || BUILT_IN_CLIENT_ID,
      grant_type: 'refresh_token',
      refresh_token: refreshToken,
      scope: SCOPES
    })
  });
  const data: any = await res.json();
  if (!res.ok) {
    const desc = data.error_description || data.error || `Token refresh returned ${res.status}`;
    if (res.status === 400 && (data.error === 'invalid_grant' || desc.toLowerCase().includes('invalid session') || desc.toLowerCase().includes('expired'))) {
      throw new Error('The saved Microsoft session is no longer valid. Sign in with Microsoft again.');
    }
    throw new Error(`Token refresh failed: ${desc}`);
  }
  const minecraft = await xboxToMinecraft(data.access_token);
  // Microsoft rotates refresh tokens: hand the new one back so the caller can replace the stored
  // token. Keeping the old one is what made a saved session stop refreshing after a while.
  return { ...minecraft, refreshToken: data.refresh_token || refreshToken };
}

/**
 * Extracts the Xbox User ID (XUID) from a stored account if available.
 * Falls back to an empty string when the account was created before XUID capture.
 */
export function accountXuid(account: { xuid?: string | null }): string {
  return account.xuid ?? '';
}

