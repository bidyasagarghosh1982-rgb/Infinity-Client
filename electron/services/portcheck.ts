import net from 'node:net';
import { lanIp } from './system';

/**
 * Port diagnostics for hosted servers.
 *
 * What we can prove from this PC: whether something accepts connections on the port locally and
 * over the LAN address. Whether the router forwards that port to the internet cannot be proven
 * from inside the network — a host testing its own public IP usually just bounces off the router —
 * so we say so instead of guessing "reachable".
 */
export type PortState = 'open' | 'closed' | 'unknown';

export interface PortStatus {
  port: number;
  host: string;
  local: PortState;
  lan: PortState;
  /** Something already holds the port, even if it never accepted a connection. */
  inUse: boolean;
  /** The router decides this; we cannot test it from this machine. */
  internet: 'unverified';
  summary: string;
  hints: string[];
}

function probe(host: string, port: number, timeoutMs = 1200): Promise<PortState> {
  return new Promise((resolve) => {
    const socket = net.connect({ host, port });
    const done = (state: PortState) => {
      socket.removeAllListeners();
      socket.destroy();
      resolve(state);
    };
    socket.setTimeout(timeoutMs);
    socket.once('connect', () => done('open'));
    socket.once('timeout', () => done('closed'));
    socket.once('error', (err: NodeJS.ErrnoException) => {
      // ECONNREFUSED means nothing is listening; other errors mean we could not tell.
      done(err.code === 'ECONNREFUSED' || err.code === 'EHOSTUNREACH' ? 'closed' : 'unknown');
    });
  });
}

/** True when a listener already owns the port on this machine. */
function portInUse(port: number): Promise<boolean> {
  return new Promise((resolve) => {
    const server = net.createServer();
    server.once('error', (err: NodeJS.ErrnoException) => resolve(err.code === 'EADDRINUSE'));
    server.once('listening', () => server.close(() => resolve(false)));
    server.listen(port, '0.0.0.0');
  });
}

let cachedIp: { ip: string; at: number } | null = null;

/**
 * The router's public address, so a friend can be sent "ip:port" instead of just the LAN one.
 * Best effort: when the lookup fails we say so rather than inventing an address.
 */
export async function publicIp(): Promise<{ ip: string | null; error?: string }> {
  if (cachedIp && Date.now() - cachedIp.at < 10 * 60_000) return { ip: cachedIp.ip };
  try {
    const res = await fetch('https://api.ipify.org?format=json', {
      headers: { Accept: 'application/json' },
      signal: AbortSignal.timeout(8000)
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = (await res.json()) as { ip?: string };
    const ip = String(data.ip || '').trim();
    if (!ip) throw new Error('No address returned');
    cachedIp = { ip, at: Date.now() };
    return { ip };
  } catch (err) {
    return { ip: null, error: (err as Error).message };
  }
}

export async function checkPort(port: number): Promise<PortStatus> {
  const host = lanIp();
  const [local, lan, inUse] = await Promise.all([probe('127.0.0.1', port), probe(host, port), portInUse(port)]);

  const hints: string[] = [];
  if (local === 'closed') hints.push('Nothing is listening yet — start the server first.');
  if (local === 'open' || lan === 'open') {
    hints.push('Windows Firewall: allow "Java(TM) Platform SE binary" on private networks if friends cannot join.');
    hints.push('Internet: add a TCP port forward for ' + port + ' on your router to make it public.');
    hints.push('Double NAT (router behind another router) blocks forwards; check the WAN address.');
  }

  const summary =
    local === 'open' && lan === 'open'
      ? 'Reachable on this PC and on the LAN'
      : local === 'open'
        ? 'Reachable locally, not on the LAN address'
        : local === 'closed'
          ? `Nothing is listening on port ${port}`
          : 'Could not determine';

  return { port, host, local, lan, inUse, internet: 'unverified', summary, hints };
}
