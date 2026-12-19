import { useCallback, useEffect, useState } from 'react';
import { call } from '../lib/api';
import { useApp } from '../lib/app-context';
import {
  ACCENTS,
  BACKGROUNDS,
  FONT_PRESETS,
  THEME_PRESETS,
  applyTheme,
  resolveThemeMode,
  type ThemeSettings
} from '../lib/theme';
import { Icon } from '../components/Icons';
import { CUSTOMISABLE_NAV, NAV_ICON_CHOICES } from '../lib/nav-icons';

type Patch = Partial<ThemeSettings>;

const SPACING: { id: ThemeSettings['uiSpacing']; label: string }[] = [
  { id: 'compact', label: 'Compact' },
  { id: 'normal', label: 'Normal' },
  { id: 'relaxed', label: 'Relaxed' }
];

const MOTION: { id: ThemeSettings['animationIntensity']; label: string }[] = [
  { id: 'full', label: 'Full' },
  { id: 'subtle', label: 'Subtle' },
  { id: 'off', label: 'Off' }
];

const BUTTONS: { id: ThemeSettings['buttonShape']; label: string }[] = [
  { id: 'rounded', label: 'Rounded' },
  { id: 'pill', label: 'Pill' },
  { id: 'square', label: 'Square' }
];

const CURSORS: { id: ThemeSettings['cursorStyle']; label: string }[] = [
  { id: 'default', label: 'Default' },
  { id: 'crosshair', label: 'Crosshair' },
  { id: 'dot', label: 'Dot' }
];

/** Appearance Studio: live preview plus every launcher look control, saved as you change it. */
export function ThemesView() {
  const { state, refresh, notify } = useApp();
  const [draft, setDraft] = useState<ThemeSettings>(state.settings as ThemeSettings);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    setDraft(state.settings as ThemeSettings);
  }, [state.settings]);

  const persist = useCallback(
    async (patch: Patch) => {
      setSaving(true);
      try {
        await call('settings:update', patch);
        await refresh();
      } catch (err) {
        notify('error', (err as Error).message.replace(/^Error invoking remote method '[^']+':\s*/, ''));
      } finally {
        setSaving(false);
      }
    },
    [refresh, notify]
  );

  /** Preview at once, then write the value to disk. */
  const change = useCallback(
    (patch: Patch) => {
      const next = { ...draft, ...patch } as ThemeSettings;
      setDraft(next);
      applyTheme(next);
      void persist(patch);
    },
    [draft, persist]
  );

  /** Slider drags update the preview only; the value is written when the drag ends. */
  const preview = useCallback(
    (patch: Patch) => {
      const next = { ...draft, ...patch } as ThemeSettings;
      setDraft(next);
      applyTheme(next);
    },
    [draft]
  );

  const resolved = resolveThemeMode(draft.themeMode);
  const fontLabel = FONT_PRESETS.find((f) => f.id === draft.fontFamily)?.label || FONT_PRESETS[0].label;

  return (
    <div className="page themes">
      <div className="page-head">
        <div>
          <h1>Appearance Studio</h1>
          <p>Theme, colour, shape, type and motion. Every change previews live and saves at once.</p>
        </div>
        <span className="pill">{saving ? 'Saving…' : 'Saved'}</span>
      </div>

      <section className="panel theme-presets">
        <div className="panel-head">
          <h3>
            <Icon.Palette size={15} /> Theme presets
          </h3>
          <span className="muted">One click sets colour, background, shape and type</span>
        </div>
        <div className="theme-preset-grid">
          {THEME_PRESETS.map((preset) => {
            const background = BACKGROUNDS.find((b) => b.id === preset.settings.background) || BACKGROUNDS[0];
            const accent = ACCENTS.find((a) => a.id === preset.settings.accent) || ACCENTS[0];
            const active =
              draft.accent === preset.settings.accent &&
              draft.background === preset.settings.background &&
              (draft.themeMode || 'dark') === (preset.settings.themeMode || 'dark');
            return (
              <button
                key={preset.id}
                className={`theme-preset ${active ? 'active' : ''}`}
                onClick={() => change(preset.settings)}
                title={preset.note}
              >
                <span className="theme-preset-swatch" style={{ background: background.swatch }}>
                  <i style={{ background: accent.accent }} />
                </span>
                <strong>{preset.label}</strong>
                <span className="muted small">{preset.note}</span>
              </button>
            );
          })}
        </div>
      </section>

      <div className="appearance-grid">
        <div>
          <section className="panel">
            <div className="panel-head">
              <h3>
                <Icon.Palette size={15} /> Theme
              </h3>
            </div>
            <div className="appearance-row">
              <span>Mode</span>
              <div className="segmented">
                {(['dark', 'light', 'auto'] as const).map((id) => (
                  <button
                    key={id}
                    className={draft.themeMode === id ? 'active' : ''}
                    onClick={() => change({ themeMode: id })}
                  >
                    {id === 'auto' ? 'Auto (day/night)' : id === 'dark' ? 'Dark' : 'Light'}
                  </button>
                ))}
              </div>
            </div>
            <div className="appearance-row">
              <span>Accent colour</span>
              <div className="theme-swatches">
                {ACCENTS.map((a) => (
                  <button
                    key={a.id}
                    className={`theme-swatch ${draft.accent === a.id ? 'active' : ''}`}
                    style={{ background: a.accent }}
                    onClick={() => change({ accent: a.id })}
                    title={a.label}
                  >
                    <span>{a.label}</span>
                  </button>
                ))}
              </div>
            </div>
            <div className="appearance-row">
              <span>Background</span>
              <div className="theme-bg-grid">
                {BACKGROUNDS.map((b) => (
                  <button
                    key={b.id}
                    className={`theme-bg ${draft.background === b.id ? 'active' : ''}`}
                    style={{ background: b.swatch }}
                    onClick={() => change({ background: b.id })}
                  >
                    <span>{b.label}</span>
                  </button>
                ))}
              </div>
            </div>
            <div className={`wallpaper-preview ${draft.animatedBackground ? 'animated' : ''}`} aria-label="Background preview">
              <span>
                {BACKGROUNDS.find((b) => b.id === draft.background)?.label || 'Background'} · live preview
              </span>
            </div>
            <p className="muted">
              {draft.themeMode === 'auto'
                ? `Auto picks light from 07:00 to 19:00. Right now: ${resolved}.`
                : `Active theme: ${resolved}.`}
            </p>
          </section>

          <section className="panel">
            <div className="panel-head">
              <h3>Shape and density</h3>
            </div>
            <div className="appearance-row">
              <span>Corner radius</span>
              <div className="appearance-range">
                <input
                  type="range"
                  min={0}
                  max={20}
                  step={1}
                  value={draft.cornerRadius ?? 12}
                  onChange={(e) => preview({ cornerRadius: Number(e.target.value) })}
                  onPointerUp={(e) => change({ cornerRadius: Number((e.target as HTMLInputElement).value) })}
                  onKeyUp={(e) => change({ cornerRadius: Number((e.target as HTMLInputElement).value) })}
                />
                <b>{draft.cornerRadius ?? 12}px</b>
              </div>
            </div>
            <div className="appearance-row">
              <span>Panel transparency</span>
              <div className="appearance-range">
                <input
                  type="range"
                  min={0}
                  max={40}
                  step={2}
                  value={draft.uiTransparency ?? 0}
                  onChange={(e) => preview({ uiTransparency: Number(e.target.value) })}
                  onPointerUp={(e) => change({ uiTransparency: Number((e.target as HTMLInputElement).value) })}
                  onKeyUp={(e) => change({ uiTransparency: Number((e.target as HTMLInputElement).value) })}
                />
                <b>{draft.uiTransparency ?? 0}%</b>
              </div>
            </div>
            <div className="appearance-row">
              <span>Spacing</span>
              <div className="segmented">
                {SPACING.map((s) => (
                  <button
                    key={s.id}
                    className={draft.uiSpacing === s.id ? 'active' : ''}
                    onClick={() => change({ uiSpacing: s.id })}
                  >
                    {s.label}
                  </button>
                ))}
              </div>
            </div>
            <div className="appearance-row">
              <span>Button shape</span>
              <div className="segmented">
                {BUTTONS.map((b) => (
                  <button
                    key={b.id}
                    className={draft.buttonShape === b.id ? 'active' : ''}
                    onClick={() => change({ buttonShape: b.id })}
                  >
                    {b.label}
                  </button>
                ))}
              </div>
            </div>
            <label className="toggle">
              <input
                type="checkbox"
                checked={!!draft.glass}
                onChange={(e) => change({ glass: e.target.checked })}
              />
              <div>
                <strong>Glass panels</strong>
                <span>Blur the background behind panels. Turn it off if the launcher feels slow.</span>
              </div>
            </label>
            <label className="toggle">
              <input
                type="checkbox"
                checked={!!draft.animatedBackground}
                onChange={(e) => change({ animatedBackground: e.target.checked })}
              />
              <div>
                <strong>Animated background</strong>
                <span>The gradient drifts slowly. Motion off and performance mode stop it.</span>
              </div>
            </label>
            <label className="toggle">
              <input
                type="checkbox"
                checked={!!draft.compactMode}
                onChange={(e) => change({ compactMode: e.target.checked })}
              />
              <div>
                <strong>Compact interface</strong>
                <span>Tighter pages and panels, footer details hidden.</span>
              </div>
            </label>
          </section>

          <section className="panel">
            <div className="panel-head">
              <h3>Sidebar icons</h3>
              <span className="muted">Pick the icon for each main page</span>
            </div>
            {CUSTOMISABLE_NAV.map((item) => (
              <div className="appearance-row" key={item.page}>
                <span>{item.label}</span>
                <select
                  value={draft.sidebarIcons?.[item.page] || ''}
                  onChange={(e) =>
                    change({ sidebarIcons: { ...(draft.sidebarIcons || {}), [item.page]: e.target.value } })
                  }
                  aria-label={`${item.label} icon`}
                >
                  <option value="">Default</option>
                  {NAV_ICON_CHOICES.map((choice) => (
                    <option key={choice.id} value={choice.id}>
                      {choice.label}
                    </option>
                  ))}
                </select>
              </div>
            ))}
            <div className="appearance-row">
              <span>Loading screen</span>
              <div className="segmented">
                {(['drive', 'zoom', 'still'] as const).map((id) => (
                  <button
                    key={id}
                    className={(draft.bootAnimation || 'drive') === id ? 'active' : ''}
                    onClick={() => change({ bootAnimation: id })}
                  >
                    {id === 'drive' ? 'Drive' : id === 'zoom' ? 'Zoom' : 'Still'}
                  </button>
                ))}
              </div>
            </div>
            <div className="appearance-row">
              <span>Home layout</span>
              <div className="segmented">
                {(['comfortable', 'compact', 'focus'] as const).map((id) => (
                  <button
                    key={id}
                    className={(draft.homeLayout || 'comfortable') === id ? 'active' : ''}
                    onClick={() => change({ homeLayout: id })}
                  >
                    {id === 'comfortable' ? 'Comfortable' : id === 'compact' ? 'Compact' : 'Focus'}
                  </button>
                ))}
              </div>
            </div>
            <p className="muted">
              Compact hides the hero art. Focus also hides the side column. The loading screen uses the new motion at the next start.
            </p>
          </section>

          <section className="panel">
            <div className="panel-head">
              <h3>Type</h3>
            </div>
            <div className="appearance-row">
              <span>Font</span>
              <select
                value={draft.fontFamily || 'system'}
                onChange={(e) => change({ fontFamily: e.target.value as ThemeSettings['fontFamily'] })}
              >
                {FONT_PRESETS.map((f) => (
                  <option key={f.id} value={f.id}>
                    {f.label}
                  </option>
                ))}
              </select>
            </div>
            <div className="appearance-row">
              <span>Base text size</span>
              <div className="appearance-range">
                <input
                  type="range"
                  min={90}
                  max={120}
                  step={5}
                  value={draft.fontScale ?? 100}
                  onChange={(e) => preview({ fontScale: Number(e.target.value) })}
                  onPointerUp={(e) => change({ fontScale: Number((e.target as HTMLInputElement).value) })}
                  onKeyUp={(e) => change({ fontScale: Number((e.target as HTMLInputElement).value) })}
                />
                <b>{draft.fontScale ?? 100}%</b>
              </div>
            </div>
            <p className="muted">Base text size changes unstyled text and inherited controls. Use UI size in Settings for whole-window scaling.</p>
          </section>

          <section className="panel">
            <div className="panel-head">
              <h3>Motion and interaction</h3>
            </div>
            <div className="appearance-row">
              <span>Animation intensity</span>
              <div className="segmented">
                {MOTION.map((m) => (
                  <button
                    key={m.id}
                    className={draft.animationIntensity === m.id ? 'active' : ''}
                    onClick={() => change({ animationIntensity: m.id })}
                  >
                    {m.label}
                  </button>
                ))}
              </div>
            </div>
            <div className="appearance-row">
              <span>Cursor</span>
              <div className="segmented">
                {CURSORS.map((c) => (
                  <button
                    key={c.id}
                    className={draft.cursorStyle === c.id ? 'active' : ''}
                    onClick={() => change({ cursorStyle: c.id })}
                  >
                    {c.label}
                  </button>
                ))}
              </div>
            </div>
            <div className="appearance-row">
              <span>Notifications</span>
              <div className="segmented">
                <button
                  className={draft.notificationStyle === 'full' ? 'active' : ''}
                  onClick={() => change({ notificationStyle: 'full' })}
                >
                  Full
                </button>
                <button
                  className={draft.notificationStyle === 'compact' ? 'active' : ''}
                  onClick={() => change({ notificationStyle: 'compact' })}
                >
                  Compact
                </button>
              </div>
            </div>
            <label className="toggle">
              <input
                type="checkbox"
                checked={!!draft.uiSounds}
                onChange={(e) => change({ uiSounds: e.target.checked })}
              />
              <div>
                <strong>Interface sounds</strong>
                <span>A soft click for buttons and menu items.</span>
              </div>
            </label>
            <label className="toggle">
              <input
                type="checkbox"
                checked={!!draft.rememberTab}
                onChange={(e) => change({ rememberTab: e.target.checked })}
              />
              <div>
                <strong>Remember last page</strong>
                <span>Reopen the page you used last when the launcher starts.</span>
              </div>
            </label>
            <label className="toggle">
              <input
                type="checkbox"
                checked={!!draft.performanceMode}
                onChange={(e) => change({ performanceMode: e.target.checked })}
              />
              <div>
                <strong>Performance mode</strong>
                <span>Trims blur, shadows and heavy animation.</span>
              </div>
            </label>
          </section>
        </div>

        <aside className="appearance-preview" aria-label="Live preview">
          <div className="appearance-preview-head">
            <i />
            <i />
            <i />
            <span style={{ marginLeft: 'auto' }}>Live preview</span>
          </div>
          <div className="appearance-preview-body">
            <div className="appearance-preview-card">
              <strong>Infinity Launcher</strong>
              <span>{fontLabel.split(' (')[0]} · {resolved} · {draft.accent || 'violet'}</span>
              <div className="appearance-preview-buttons">
                <button className="primary" onClick={() => notify('info', 'Preview button')}>
                  Play
                </button>
                <button className="ghost" onClick={() => notify('info', 'Preview button')}>
                  Settings
                </button>
              </div>
            </div>
            <div className="appearance-preview-card" style={{ opacity: 0.92 }}>
              <strong>Home</strong>
              <span>News, instances and the last played world.</span>
            </div>
            <p className="muted" style={{ margin: 0, fontSize: 11.5 }}>
              Radius {draft.cornerRadius ?? 12}px · surfaces {100 - (draft.uiTransparency ?? 0)}% opaque · {draft.uiSpacing || 'normal'} spacing
            </p>
          </div>
        </aside>
      </div>
    </div>
  );
}
