import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { app } from 'electron';
import { javaVersion } from './launcher';

export interface RuntimeStatus {
  kind: 'java' | 'python' | 'rust';
  label: string;
  available: boolean;
  command: string | null;
  version: string | null;
  note: string;
}

export interface ScanResult {
  engine: 'rust' | 'python' | 'node';
  totalMb: number;
  instances: { name: string; sizeMb: number; files: number }[];
}

function firstLine(text: string): string {
  return (
    text
      .split(/\r?\n/)
      .map((line) => line.trim())
      .find((line) => line.length > 0) || ''
  ).slice(0, 120);
}

function run(command: string, args: string[], timeout = 8000): Promise<string | null> {
  return new Promise((resolve) => {
    let out = '';
    let child: ReturnType<typeof spawn>;
    try {
      child = spawn(command, args, { windowsHide: true, timeout });
    } catch {
      resolve(null);
      return;
    }
    child.stdout?.on('data', (d) => (out += d));
    child.stderr?.on('data', (d) => (out += d));
    child.on('error', () => resolve(null));
    child.on('close', () => resolve(out));
  });
}

async function probe(command: string, args: string[]): Promise<string | null> {
  const out = await run(command, args, 6000);
  if (!out) return null;
  const line = firstLine(out);
  return line.length > 0 ? line : null;
}

export function toolsDir(): string {
  return path.join(app.getAppPath(), 'tools');
}

/** Detects the Java runtime the launcher spawns, plus the Python and Rust tooling. */
export async function check(javaPath?: string): Promise<RuntimeStatus[]> {
  const javaCommand = javaPath || 'java';
  const java = await javaVersion(javaCommand);

  let pythonCommand: string | null = null;
  let pythonVersion: string | null = null;
  for (const candidate of ['python', 'python3', 'py']) {
    const version = await probe(candidate, ['--version']);
    if (version) {
      pythonCommand = candidate;
      pythonVersion = version.replace(/^Python\s*/i, '');
      break;
    }
  }

  const rustVersion = await probe('rustc', ['--version']);

  return [
    {
      kind: 'java',
      label: 'Java',
      available: !!java,
      command: java ? javaCommand : null,
      version: java ? `${java.major}` : null,
      note: java ? firstLine(java.raw) : 'Needed to launch any Minecraft Java instance.'
    },
    {
      kind: 'python',
      label: 'Python',
      available: !!pythonCommand,
      command: pythonCommand,
      version: pythonVersion,
      note: 'Runs tools/infinity_tool.py for instance inventory scans.'
    },
    {
      kind: 'rust',
      label: 'Rust',
      available: !!rustVersion,
      command: rustVersion ? 'rustc' : null,
      version: rustVersion ? rustVersion.replace(/^rustc\s*/i, '') : null,
      note: 'Optional: tools/infinity-tool is a native scanner built with cargo.'
    }
  ];
}

async function runJson(command: string, args: string[]): Promise<ScanResult | null> {
  const out = await run(command, args, 20000);
  if (!out) return null;
  try {
    const start = out.indexOf('{');
    const end = out.lastIndexOf('}');
    if (start === -1 || end <= start) return null;
    const parsed = JSON.parse(out.slice(start, end + 1));
    if (!parsed || !Array.isArray(parsed.instances)) return null;
    return parsed as ScanResult;
  } catch {
    return null;
  }
}

function nodeScan(gameDir: string): ScanResult {
  const root = path.join(gameDir, 'instances');
  const instances: ScanResult['instances'] = [];
  let names: string[] = [];
  try {
    names = fs.readdirSync(root);
  } catch {
    names = [];
  }
  for (const name of names.sort()) {
    const dir = path.join(root, name);
    let size = 0;
    let files = 0;
    try {
      if (!fs.statSync(dir).isDirectory()) continue;
    } catch {
      continue;
    }
    const walk = (current: string) => {
      let entries: fs.Dirent[] = [];
      try {
        entries = fs.readdirSync(current, { withFileTypes: true });
      } catch {
        return;
      }
      for (const entry of entries) {
        const target = path.join(current, entry.name);
        if (entry.isDirectory()) walk(target);
        else {
          try {
            size += fs.statSync(target).size;
            files += 1;
          } catch {
            /* skip unreadable file */
          }
        }
      }
    };
    walk(dir);
    instances.push({ name, sizeMb: Math.round((size / 1048576) * 10) / 10, files });
  }
  const totalMb = Math.round(instances.reduce((sum, i) => sum + i.sizeMb, 0) * 10) / 10;
  return { engine: 'node', totalMb, instances };
}

/**
 * Inventories the instance folders. Prefers the compiled Rust tool, then the Python
 * helper, then a plain Node fallback so the feature works on a bare machine.
 */
export async function scanInstances(gameDir: string): Promise<ScanResult> {
  const binary = path.join(
    toolsDir(),
    'infinity-tool',
    'target',
    'release',
    process.platform === 'win32' ? 'infinity-tool.exe' : 'infinity-tool'
  );
  if (fs.existsSync(binary)) {
    const result = await runJson(binary, ['scan', gameDir]);
    if (result) return { ...result, engine: 'rust' };
  }

  const script = path.join(toolsDir(), 'infinity_tool.py');
  if (fs.existsSync(script)) {
    for (const python of ['python', 'python3', 'py']) {
      const result = await runJson(python, [script, 'scan', gameDir]);
      if (result) return { ...result, engine: 'python' };
    }
  }

  return nodeScan(gameDir);
}
