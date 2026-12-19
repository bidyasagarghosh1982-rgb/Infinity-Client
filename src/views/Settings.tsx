import { useEffect, useState } from 'react';
import { useApp } from '../lib/app-context';
import { call, isDesktop } from '../lib/api';
import { Icon } from '../components/Icons';
import { Spinner } from '../components/Modal';
import { ACCENTS, BACKGROUNDS, applyTheme } from '../lib/theme';
import type { SystemInfo } from '../lib/types';

const FPS_OPTIONS = [
  { value: 0, label: 'Unlimited' },
  { value: 60, label: '60 FPS' },
  { value: 120, label: '120 FPS' },
  { value: 144, label: '144 FPS' },
  { value: 240, label: '240 FPS' },
  { value: 260, label: '260 FPS' }
];

interface AiProfileInfo {
  id: string;
  label: string;
  needsKey: boolean;
  defaultModel: string;
  where: string;
  models: string[];
}

interface AiSummary {
  provider: string;
  model: string;
  ollamaUrl: string;
  hasKey: boolean;
  status: { label: string; model: string; ok: boolean; reason?: string };
  profiles: AiProfileInfo[];
}

export function SettingsView() {
  const { state, run, notify, refresh } = useApp();
  const [form, setForm] = useState(state.settings);
  const [java, setJava] = useState<{ ok: boolean; major: number | null; raw: string | null } | null>(null);
  const [testing, setTesting] = useState(false);
  const [runtimes, setRuntimes] = useState<any[] | null>(null);
  const [scan, setScan] = useState<any | null>(null);
  const [detecting, setDetecting] = useState(false);
  const [system, setSystem] = useState<SystemInfo | null>(null);
  const [ai, setAi] = useState<AiSummary | null>(null);
  const [aiTesting, setAiTesting] = useState(false);
  const [aiTest, setAiTest] = useState<{ ok: boolean; detail: string } | null>(null);
  const [musicVolume, setMusicVolume] = useState(0.7);

  useEffect(() => setForm(state.settings), [state.settings]);

  useEffect(() => {
    call<AiSummary>('ai:config')
      .then(setAi)
      .catch(() => setAi(null));
  }, []);

  useEffect(() => {
    call<{ volume: number }>('music:library')
      .then((library) => {
        if (library && Number.isFinite(library.volume)) setMusicVolume(library.volume);
      })
      .catch(() => {});
  }, []);

  useEffect(() => {
    call<SystemInfo>('system:info')
      .then(setSystem)
      .catch(() => setSystem(null));
  }, []);

  const budget = system?.memory;

  const update = (patch: Partial<typeof form>) => {
    const next = { ...form, ...patch };
    setForm(next);
    // Live preview of appearance changes before saving.
    applyTheme(next);
  };

  const save = async () => {
    const res = await run('Saving settings', () => call('settings:update', form));
    if (res) {
      notify('success', 'Settings saved');
      await refresh();
    }
  };

  const testJava = async () => {
    setTesting(true);
    const res = await call('java:check', form.javaPath).catch(() => null);
    setJava(res);
    setTesting(false);
    if (res?.ok) notify('success', `Found Java ${res.major}`);
    else notify('error', `Could not start "${form.javaPath}"`);
  };

  const detectRuntimes = async () => {
    setDetecting(true);
    const res = await call('runtimes:check', form.javaPath).catch(() => null);
    setRuntimes(Array.isArray(res) ? res : null);
    setDetecting(false);
  };

  const scanInstances = async () => {
    const res = await run('Scanning instance folders', () => call('runtimes:scan'));
    if (res) setScan(res);
  };

  const memoryMax = budget?.maxMb ?? 16384;
  const memoryGb = Math.round((form.memoryMb / 1024) * 10) / 10;

  const aiProfile = ai?.profiles.find((profile) => profile.id === form.aiProvider) || null;
  const keyField: 'geminiKey' | 'deepseekKey' | 'openrouterKey' =
    form.aiProvider === 'gemini' ? 'geminiKey' : form.aiProvider === 'deepseek' ? 'deepseekKey' : 'openrouterKey';

  /** Writes the AI fields straight away, so a key is stored without saving every other panel. */
  const saveAi = async (patch: Record<string, string>) => {
    setForm((prev) => ({ ...prev, ...patch }));
    try {
      const res = await call<AiSummary>('ai:save', patch);
      setAi(res);
      // The key now lives in the main process only — do not keep a plaintext copy in the renderer.
      const savedKeys = ['geminiKey', 'deepseekKey', 'openrouterKey'].filter((field) => field in patch);
      if (savedKeys.length) {
        setForm((prev) => ({ ...prev, ...Object.fromEntries(savedKeys.map((field) => [field, ''])) }));
      }
      await refresh();
    } catch (err) {
      notify('error', (err as Error).message.replace(/^Error invoking remote method '[^']+':\s*/, ''));
    }
  };

  const testAi = async () => {
    setAiTesting(true);
    setAiTest(null);
    try {
      // Keys are saved on blur; only send one that was typed but not yet saved.
      const patch: Record<string, string> = {
        provider: form.aiProvider,
        model: form.aiModel,
        ollamaUrl: form.ollamaUrl
      };
      if (form[keyField]) patch[keyField] = form[keyField];
      await call('ai:save', patch);
      const res = await call<{ ok: boolean; detail: string }>('ai:test');
      setAiTest(res);
      setAi(await call<AiSummary>('ai:config'));
      notify(res.ok ? 'success' : 'error', res.detail);
    } catch (err) {
      notify('error', (err as Error).message.replace(/^Error invoking remote method '[^']+':\s*/, ''));
    } finally {
      setAiTesting(false);
    }
  };

  const [settingsQuery, setSettingsQuery] = useState('');
  const [matchCount, setMatchCount] = useState<number | null>(null);

  // Settings Center: one search field filters every field and toggle on the page by its label.
  // The elements are plain markup, so filtering them directly keeps this small and exact.
  useEffect(() => {
    const grid = document.querySelector('.settings-grid');
    if (!grid) return;
    const query = settingsQuery.trim().toLowerCase();
    const items = Array.from(grid.querySelectorAll<HTMLElement>('.field, .toggle'));
    let visible = 0;
    items.forEach((item) => {
      const hit = !query || (item.textContent || '').toLowerCase().includes(query);
      item.style.display = hit ? '' : 'none';
      if (hit) visible += 1;
    });
    grid.querySelectorAll<HTMLElement>(':scope > .panel').forEach((panel) => {
      const hit = Array.from(panel.querySelectorAll<HTMLElement>('.field, .toggle')).some(
        (item) => item.style.display !== 'none'
      );
      panel.style.display = !query || hit ? '' : 'none';
    });
    setMatchCount(query ? visible : null);
  }, [settingsQuery]);

  return (
    <div className="page">
      <div className="page-head">
        <div>
          <h1>Settings</h1>
          <p className="muted">Appearance, memory and Java.</p>
        </div>
        <button className="primary" onClick={save}>
          <Icon.Check size={15} /> Save changes
        </button>
      </div>

      <div className="settings-search">
        <Icon.Search size={14} />
        <input
          value={settingsQuery}
          onChange={(e) => setSettingsQuery(e.target.value)}
          placeholder="Search settings (memory, audio, java, privacy…)"
          aria-label="Search settings"
        />
        {matchCount !== null && (
          <span className="count">
            {matchCount} {matchCount === 1 ? 'match' : 'matches'}
          </span>
        )}
        {settingsQuery && (
          <button className="icon-btn" onClick={() => setSettingsQuery('')} aria-label="Clear search">
            <Icon.Close size={13} />
          </button>
        )}
      </div>

      <div className="settings-grid">
        <section className="panel span-2">
          <div className="panel-head">
            <h3>
              <Icon.Palette size={15} /> Appearance
            </h3>
            <span className="muted">Applies instantly</span>
          </div>
          <div className="form">
            <div className="field">
              <span>Accent colour</span>
              <div className="swatch-row">
                {ACCENTS.map((accent) => (
                  <button
                    key={accent.id}
                    className={`accent-swatch ${form.accent === accent.id ? 'active' : ''}`}
                    style={{ background: `linear-gradient(135deg, ${accent.accent}, ${accent.accent2})` }}
                    onClick={() => update({ accent: accent.id })}
                    title={accent.label}
                  >
                    {form.accent === accent.id && <Icon.Check size={14} />}
                  </button>
                ))}
              </div>
            </div>

            <div className="field">
              <span>Background</span>
              <div className="background-row">
                {BACKGROUNDS.map((bg) => (
                  <button
                    key={bg.id}
                    className={`background-card ${form.background === bg.id ? 'active' : ''}`}
                    onClick={() => update({ background: bg.id })}
                  >
                    <span className="background-swatch" style={{ background: bg.swatch }} />
                    <span>{bg.label}</span>
                  </button>
                ))}
              </div>
            </div>

            <label className="field">
              <span>
                UI size <strong className="accent-text">{Math.round(form.guiScale ?? 80)}%</strong>
              </span>
              <input
                type="range"
                min={80}
                max={140}
                step={5}
                value={Math.round(form.guiScale ?? 80)}
                onChange={(e) => update({ guiScale: Number(e.target.value) })}
              />
              <div className="memory-scale">
                <span>Smaller UI</span>
                <span>Bigger UI</span>
              </div>
              <small className="hint">Scales launcher text and controls.</small>
            </label>

            <label className="field">
              <span>
                Icon size <strong className="accent-text">{Math.round(form.iconScale ?? 100)}%</strong>
              </span>
              <input
                type="range"
                min={80}
                max={140}
                step={5}
                value={Math.round(form.iconScale ?? 100)}
                onChange={(e) => update({ iconScale: Number(e.target.value) })}
              />
              <div className="memory-scale">
                <span>Smaller icons</span>
                <span>Bigger icons</span>
              </div>
              <small className="hint">
                Scales the sidebar, button and panel icons on their own, without changing the UI size.
              </small>
            </label>

            <div className="settings-group-head">
              <Icon.Music size={15} />
              <strong>Music</strong>
            </div>

            <label className="toggle">
              <input
                type="checkbox"
                checked={!!form.musicMiniPlayer}
                onChange={(e) => update({ musicMiniPlayer: e.target.checked })}
              />
              <span>
                <strong>Enable Floating Mini-player</strong>
                <small>
                  Keeps a small player on screen while you use other pages. It is off by default.
                </small>
              </span>
            </label>

            <label className="field">
              <span>Music visualizer</span>
              <select
                value={form.musicVisualizer || 'off'}
                onChange={(e) => update({ musicVisualizer: e.target.value as 'off' | 'waveform' | 'bars' | 'circle' })}
              >
                <option value="off">Off (lowest CPU)</option>
                <option value="waveform">Waveform</option>
                <option value="bars">Spectrum bars</option>
                <option value="circle">Circular</option>
              </select>
              <small className="hint">
                Draws real audio from the player. Off keeps it out of playback completely.
              </small>
            </label>

            <label className="toggle">
              <input
                type="checkbox"
                checked={form.musicAnimatedArtwork !== false}
                onChange={(e) => update({ musicAnimatedArtwork: e.target.checked })}
              />
              <span>
                <strong>Animated album artwork</strong>
                <small>A soft movement on the playing artwork. Reduced-motion settings turn it off.</small>
              </span>
            </label>

            <label className="toggle">
              <input
                type="checkbox"
                checked={!!form.musicPvpAuto}
                onChange={(e) => update({ musicPvpAuto: e.target.checked })}
              />
              <span>
                <strong>Automatic PvP music</strong>
                <small>
                  Starts your PvP playlist when the PvP Soundtrack tab opens. Only local tracks from
                  that playlist play.
                </small>
              </span>
            </label>

            <label className="toggle">
              <input
                type="checkbox"
                checked={!!form.musicStartup}
                onChange={(e) => update({ musicStartup: e.target.checked })}
              />
              <span>
                <strong>Startup music</strong>
                <small>Resumes the last played track when the launcher starts.</small>
              </span>
            </label>

            <label className="field">
              <span>
                Music volume <strong className="accent-text">{Math.round(musicVolume * 100)}%</strong>
              </span>
              <input
                type="range"
                min={0}
                max={1}
                step={0.01}
                value={musicVolume}
                onChange={(e) => setMusicVolume(Number(e.target.value))}
                onPointerUp={(e) => {
                  const next = Number((e.target as HTMLInputElement).value);
                  void call('music:volume', next).catch(() => {});
                }}
                onKeyUp={(e) => {
                  const next = Number((e.target as HTMLInputElement).value);
                  void call('music:volume', next).catch(() => {});
                }}
              />
              <small className="hint">Saved with your music library and used for every track.</small>
            </label>

            <label className="toggle">
              <input
                type="checkbox"
                checked={!!form.lowMemoryMode}
                onChange={(e) => update({ lowMemoryMode: e.target.checked })}
              />
              <span>
                <strong>Low-memory mode</strong>
                <small>
                  Turns off hardware acceleration, folds the audio helper into the launcher process and
                  trims image caches. Scrolling and animations are drawn on the CPU. Restart Infinity to
                  apply.
                </small>
              </span>
            </label>

            <label className="toggle">
              <input
                type="checkbox"
                checked={form.performanceMode}
                onChange={(e) => update({ performanceMode: e.target.checked })}
              />
              <span>
                <strong>Performance mode</strong>
                <small>
                  Removes blur, glow and background animation. Turn this on if the launcher feels sluggish on a
                  low-end GPU or laptop.
                </small>
              </span>
            </label>
          </div>
        </section>

        <section className="panel">
          <div className="panel-head">
            <h3>
              <Icon.Bolt size={15} /> Memory
            </h3>
            {budget && <span className="muted">{budget.totalGb} GB installed</span>}
          </div>
          <div className="form">
            <label className="field">
              <span>
                Default memory <strong className="accent-text">{memoryGb} GB</strong>
              </span>
              <input
                type="range"
                min={1024}
                max={memoryMax}
                step={512}
                value={Math.min(form.memoryMb, memoryMax)}
                onChange={(e) => update({ memoryMb: Number(e.target.value) })}
              />
              <div className="memory-scale">
                <span>1 GB</span>
                <span>{Math.round(memoryMax / 1024)} GB max on this PC</span>
              </div>
              <small className="hint">
                {budget
                  ? `Detected ${budget.totalGb} GB RAM (${budget.freeGb} GB free). Minecraft can safely use up to ${Math.round(
                      budget.maxMb / 1024
                    )} GB here; Infinity never lets you pick more than that.`
                  : 'Reading your installed memory…'}
              </small>
            </label>
            {budget && (
              <div className="inline-form">
                <button
                  className="ghost small"
                  onClick={() => update({ memoryMb: budget.recommendedMb })}
                  type="button"
                >
                  <Icon.Check size={13} /> Use recommended ({Math.round(budget.recommendedMb / 1024)} GB)
                </button>
                <button className="ghost small" onClick={() => refresh()} type="button">
                  <Icon.Refresh size={13} /> Re-check RAM
                </button>
              </div>
            )}
            <label className="field">
              <span>In-game FPS cap</span>
              <select value={form.maxFps} onChange={(e) => update({ maxFps: Number(e.target.value) })}>
                {FPS_OPTIONS.map((option) => (
                  <option key={option.value} value={option.value}>
                    {option.label}
                  </option>
                ))}
              </select>
              <small className="hint">
                Written to each instance's options.txt on launch. The real frame rate still depends on your GPU and
                which performance mods are installed.
              </small>
            </label>
          </div>
        </section>

        <section className="panel">
          <div className="panel-head">
            <h3>Game</h3>
          </div>
          <div className="form">
            <label className="field">
              <span>Game directory</span>
              <input
                className="mono"
                value={form.gameDir}
                onChange={(e) => update({ gameDir: e.target.value })}
              />
              <small className="hint">Versions, libraries, assets and instance folders live here.</small>
            </label>
            <div className="field">
              <span>Window size</span>
              <div className="inline-form">
                <input
                  type="number"
                  min={640}
                  max={7680}
                  value={form.gameWidth}
                  onChange={(e) => update({ gameWidth: Number(e.target.value) || 1280 })}
                />
                <span className="muted">×</span>
                <input
                  type="number"
                  min={480}
                  max={4320}
                  value={form.gameHeight}
                  onChange={(e) => update({ gameHeight: Number(e.target.value) || 720 })}
                />
              </div>
            </div>
            <label className="toggle">
              <input
                type="checkbox"
                checked={form.fullscreen}
                onChange={(e) => update({ fullscreen: e.target.checked })}
              />
              <span>
                <strong>Start games fullscreen</strong>
                <small>Launch every instance borderless fullscreen instead of a window.</small>
              </span>
            </label>
            <label className="field">
              <span>Graphics API</span>
              <select value={form.graphicsApi || 'opengl'} onChange={(e) => update({ graphicsApi: e.target.value as any })}>
                <option value="opengl">OpenGL (default)</option>
                <option value="frozen">Frozen (OpenGL 2.2, max FPS)</option>
                <option value="vulkan">Vulkan</option>
                <option value="directx">DirectX 11</option>
              </select>
              <small className="hint">
                Frozen is a lightweight renderer on OpenGL 2.2. It targets the highest frame rate on old GPUs.
              </small>
              {system?.gpu && (
                <small className="hint">
                  This PC: {system.gpu.description}.{' '}
                  {system.gpu.hasWebgl2 && system.gpu.hasAcceleration && !system.gpu.isLegacy
                    ? 'Vulkan is available, so Rust Edition can use it.'
                    : 'Vulkan is not available here, so Rust Edition will use OpenGL.'}
                </small>
              )}
            </label>
            <label className="toggle">
              <input
                type="checkbox"
                checked={!!form.distantHorizons}
                onChange={(e) => update({ distantHorizons: e.target.checked })}
              />
              <span>
                <strong style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
                  <svg width="22" height="22" viewBox="0 0 24 24" aria-hidden="true" style={{ flex: '0 0 auto' }}>
                    <rect x="1" y="1" width="22" height="22" rx="6" fill="#1b1236" stroke="#8b5cf6" strokeWidth="1.2" />
                    <circle cx="17.2" cy="7.4" r="2" fill="#f6c453" />
                    <path d="M3.5 18 L9 10 L12.2 14.2 L15 9.5 L20.5 18 Z" fill="#6ee7b7" />
                    <path d="M12.2 14.2 L15 9.5 L20.5 18 L15.5 18 Z" fill="#34d399" />
                    <rect x="3.5" y="18" width="17" height="1.6" rx="0.8" fill="#a78bfa" />
                  </svg>
                  Infinity Horizons
                </strong>
                <small>Built into Infinity Client, no outside mod. It draws saved singleplayer chunks past your render distance, sharp where you look. Turn it off if FPS drops.</small>
              </span>
            </label>
            {form.distantHorizons && (
              <div className="form" style={{ paddingLeft: 12 }}>
                <label className="field">
                  <span>Far view distance (chunks)</span>
                  <input
                    type="number"
                    min={8}
                    max={64}
                    value={Math.min(64, Math.max(8, form.dhLodDistance ?? 32))}
                    onChange={(e) => update({ dhLodDistance: Math.min(64, Math.max(8, Number(e.target.value) || 32)) })}
                  />
                </label>
                <label className="field">
                  <span>LOD quality</span>
                  <select value={form.dhQuality || 'medium'} onChange={(e) => update({ dhQuality: e.target.value as any })}>
                    <option value="low">Low</option>
                    <option value="medium">Medium</option>
                    <option value="high">High</option>
                    <option value="ultra">Ultra</option>
                  </select>
                </label>
                <label className="field">
                  <span>Worker threads</span>
                  <input
                    type="number"
                    min={1}
                    max={4}
                    value={Math.min(4, Math.max(1, form.dhThreads ?? 2))}
                    onChange={(e) => update({ dhThreads: Math.min(4, Math.max(1, Number(e.target.value) || 2)) })}
                  />
                </label>
              </div>
            )}
            <label className="field">
              <span>JVM arguments</span>
              <input
                className="mono"
                value={form.jvmArgs}
                onChange={(e) => update({ jvmArgs: e.target.value })}
              />
            </label>
          </div>
        </section>

        <section className="panel">
          <div className="panel-head">
            <h3>Java runtime</h3>
          </div>
          <div className="form">
            <label className="field">
              <span>Java executable</span>
              <input
                className="mono"
                value={form.javaPath}
                onChange={(e) => update({ javaPath: e.target.value })}
                placeholder="java"
              />
              <small className="hint">
                Use `java` from PATH or an absolute path to javaw.exe. Java 21+ runs every modern version.
              </small>
            </label>
            <div className="inline-form">
              <button className="ghost" onClick={testJava} disabled={testing}>
                {testing ? <Spinner size={14} /> : <Icon.Terminal size={15} />} Test runtime
              </button>
              {java && (
                <span className={java.ok ? 'good' : 'bad'}>
                  {java.ok ? `Java ${java.major} detected` : 'Not found'}
                </span>
              )}
            </div>
            {java?.raw && <pre className="java-raw">{java.raw.split('\n').slice(0, 3).join('\n')}</pre>}
          </div>
        </section>

        <section className="panel">
          <div className="panel-head">
            <h3>Runtimes &amp; tools</h3>
          </div>
          <div className="form">
            <div className="inline-form">
              <button className="ghost" onClick={detectRuntimes} disabled={detecting}>
                {detecting ? <Spinner size={14} /> : <Icon.Terminal size={15} />} Detect Java, Python &amp; Rust
              </button>
            </div>
            {runtimes && (
              <ul className="kv">
                {runtimes.map((r) => (
                  <li key={r.kind}>
                    <span>{r.label}</span>
                    <strong className={r.available ? 'good' : 'bad'}>
                      {r.available ? r.version || 'detected' : 'not found'}
                    </strong>
                  </li>
                ))}
              </ul>
            )}
            <div className="inline-form">
              <button className="ghost" onClick={scanInstances}>
                <Icon.Refresh size={15} /> Scan instance folders
              </button>
              {scan && (
                <span className="muted">
                  {scan.totalMb} MB across {scan.instances.length} instance(s) · {scan.engine} engine
                </span>
              )}
            </div>
            <small className="hint">
              Java launches the game and the built-in server host. Python and Rust power the optional instance
              scanners in <code>tools/</code>.
            </small>
          </div>
        </section>

        <section className="panel span-2">
          <div className="panel-head">
            <h3>
              <Icon.Bolt size={15} /> AI
            </h3>
            <span className={ai?.status.ok ? 'good' : 'muted'}>
              {ai?.status.ok ? `${ai.status.label} · ${ai.status.model}` : ai?.status.reason || 'Not configured'}
            </span>
          </div>
          <div className="form ai-settings">
            <div className="ai-row">
              <label className="field">
                <span>Provider</span>
                <select
                  value={form.aiProvider}
                  onChange={(e) => saveAi({ provider: e.target.value })}
                >
                  {(ai?.profiles || [{ id: 'ollama', label: 'Ollama (local)', needsKey: false, defaultModel: 'llama3.1', where: '', models: [] }]).map(
                    (profile) => (
                      <option key={profile.id} value={profile.id}>
                        {profile.label}
                      </option>
                    )
                  )}
                </select>
              </label>
              <label className="field">
                <span>Model</span>
                <input
                  list="ai-models"
                  value={form.aiModel}
                  placeholder={aiProfile?.defaultModel || 'llama3.1'}
                  onChange={(e) => setForm({ ...form, aiModel: e.target.value })}
                  onBlur={(e) => saveAi({ model: e.target.value })}
                />
                <datalist id="ai-models">
                  {(aiProfile?.models || []).map((model) => (
                    <option key={model} value={model} />
                  ))}
                </datalist>
              </label>
            </div>

            {form.aiProvider === 'ollama' ? (
              <label className="field">
                <span>Ollama address</span>
                <input
                  className="mono"
                  value={form.ollamaUrl}
                  placeholder="http://127.0.0.1:11434"
                  onChange={(e) => setForm({ ...form, ollamaUrl: e.target.value })}
                  onBlur={(e) => saveAi({ ollamaUrl: e.target.value })}
                />
                <small className="hint">
                  Local only: another address is refused and nothing is sent off this PC.
                </small>
              </label>
            ) : (
              <label className="field">
                <span>{aiProfile?.label || 'Provider'} API key</span>
                <input
                  type="password"
                  autoComplete="off"
                  value={form[keyField]}
                  placeholder={aiProfile?.needsKey ? 'Paste the key — it stays on this PC' : 'No key needed'}
                  onChange={(e) => setForm({ ...form, [keyField]: e.target.value })}
                  onBlur={(e) => saveAi({ [keyField]: e.target.value })}
                />
                <small className="hint">
                  {aiProfile?.where || 'The key is stored in state.json on this PC and never shown to the UI again.'}
                </small>
              </label>
            )}

            <div className="inline-form">
              <button className="ghost" onClick={testAi} disabled={aiTesting}>
                {aiTesting ? <Spinner size={14} /> : <Icon.Bolt size={15} />} Test connection
              </button>
              {aiTest && <span className={aiTest.ok ? 'good' : 'bad'}>{aiTest.detail}</span>}
            </div>
            <small className="hint">
              AI only proposes projects — Infinity checks every one against Modrinth and shows the plan before
              anything is installed. Without a provider the AI pages fall back to built-in sets.
            </small>
          </div>
        </section>


        <section className="panel">
          <div className="panel-head">
            <h3>About</h3>
          </div>
          <div className="form">
            <ul className="kv">
              <li>
                <span>Infinity Launcher</span>
                <strong>1.1.0</strong>
              </li>
              <li>
                <span>Mode</span>
                <strong>{isDesktop ? 'Electron desktop' : 'Browser preview'}</strong>
              </li>
              {system && (
                <li>
                  <span>CPU</span>
                  <strong className="ellipsis" title={system.cpuModel}>
                    {system.cpuCores}× {system.cpuModel}
                  </strong>
                </li>
              )}
              {system && (
                <li>
                  <span>RAM</span>
                  <strong>
                    {system.memory.totalGb} GB ({system.memory.freeGb} GB free)
                  </strong>
                </li>
              )}
              <li>
                <span>Content sources</span>
                <strong>Modrinth · CurseForge</strong>
              </li>
              <li>
                <span>Version support</span>
                <strong>All release / snapshot / old builds</strong>
              </li>
            </ul>
            <button
              className="ghost"
              onClick={async () => {
                await refresh();
                notify('info', 'State reloaded');
              }}
            >
              <Icon.Refresh size={15} /> Reload state
            </button>
          </div>
        </section>

        <section className="panel">
          <div className="panel-head">
            <h3>
              <Icon.Cube size={15} /> Bedrock offhand
            </h3>
            <span className="muted">Launcher-side setting only</span>
          </div>
          <div className="form">
            <label className="field">
              <span>Offhand swap keybind</span>
              <input
                className="mono"
                value={form.offhandSwapKeybind}
                onChange={(e) => update({ offhandSwapKeybind: e.target.value })}
                placeholder="e.g. Right Shift, F5"
              />
              <small className="hint">
                The key you want to use to swap the offhand item. It is stored in this launcher and shown on the
                Bedrock dashboard; it is not injected into the game.
              </small>
            </label>
            <p className="hint">
              The offhand slot itself works in vanilla Bedrock (items placed there are retained and usable in-game).
              Bedrock has no in-game key to swap hands, and this launcher does not inject input into the game or read
              its inventory, so this field is a configuration setting, not a swap mechanism.
            </p>
          </div>
        </section>
      </div>
    </div>
  );
}
