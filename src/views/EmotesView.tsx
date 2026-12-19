import { useCallback, useEffect, useRef, useState } from 'react';
import { call } from '../lib/api';
import { useApp } from '../lib/app-context';
import { Icon } from '../components/Icons';
import { SkinFigure3D } from '../components/SkinRender';
import { BEDROCK_SKIN_SRC, equippedCape, equippedLook } from '../lib/cosmetics';

type EmoteId = 'wave' | 'cheer' | 'dance' | 'run' | 'point' | 'clap' | 'shrug' | 'salute' | 'laugh' | 'cry' | 'sit' | 'jump';

interface EmoteInfo {
  id: EmoteId;
  label: string;
  description: string;
  icon: string;
}

interface Store {
  enabled: boolean;
  showTitle: boolean;
  speed: number;
  slots: EmoteId[];
}

const EMOTES: EmoteInfo[] = [
  { id: 'wave', label: 'Wave', description: 'Right arm up, hand sways side to side.', icon: '👋' },
  { id: 'cheer', label: 'Cheer', description: 'Both arms raised with a small bounce.', icon: '🙌' },
  { id: 'dance', label: 'Dance', description: 'Arms swing while the body sways.', icon: '💃' },
  { id: 'run', label: 'Run', description: 'Arms pump while the legs run.', icon: '🏃' },
  { id: 'point', label: 'Point', description: 'Right arm points forward.', icon: '👉' },
  { id: 'clap', label: 'Clap', description: 'Hands meet in front of the chest.', icon: '👏' },
  { id: 'shrug', label: 'Shrug', description: 'Both arms out, palms up.', icon: '🤷' },
  { id: 'salute', label: 'Salute', description: 'Right hand to the head.', icon: '🫡' },
  { id: 'laugh', label: 'Laugh', description: 'Both arms shake with a big smile.', icon: '😂' },
  { id: 'cry', label: 'Cry', description: 'Head down, arms cover the face.', icon: '😢' },
  { id: 'sit', label: 'Sit', description: 'Legs bend and the body lowers.', icon: '🧎' },
  { id: 'jump', label: 'Jump', description: 'Both legs push off the ground.', icon: '🦘' }
];

const DEFAULT_SLOTS: EmoteId[] = ['wave', 'cheer', 'dance', 'run', 'point', 'clap', 'shrug', 'salute'];

function labelOf(id: EmoteId): string {
  return EMOTES.find((emote) => emote.id === id)?.label || id;
}

function descriptionOf(id: EmoteId): string {
  return EMOTES.find((emote) => emote.id === id)?.description || '';
}

/** Emotes: preview, the emote grid, the eight keybinds and the emote settings. */
export function EmotesView() {
  const { state, notify } = useApp();
  const [store, setStore] = useState<Store | null>(null);
  const [slots, setSlots] = useState<EmoteId[]>(DEFAULT_SLOTS);
  const [enabled, setEnabled] = useState(true);
  const [showTitle, setShowTitle] = useState(true);
  const [speed, setSpeed] = useState(1);
  const [playing, setPlaying] = useState<EmoteId | null>(null);
  // Restarts the same animation when the same emote is picked twice.
  const [run, setRun] = useState(0);
  const [adding, setAdding] = useState(false);
  const [addEmote, setAddEmote] = useState<EmoteId>('run');
  const [addKey, setAddKey] = useState(0);
  const saveTimer = useRef<number | null>(null);

  const account = state.accounts.find((a) => a.id === state.activeAccountId) || null;

  const load = useCallback(async () => {
    try {
      const next = await call<Store | null>('studio:emotes-get');
      if (!next) return;
      setStore(next);
      setSlots(next.slots);
      setEnabled(next.enabled);
      setShowTitle(next.showTitle !== false);
      setSpeed(Number(next.speed) || 1);
    } catch (err) {
      notify('error', (err as Error).message);
    }
  }, [notify]);

  useEffect(() => {
    load();
  }, [load]);

  /** Saves the whole emote store. Called shortly after a change, so the page has no Save button. */
  const persist = useCallback(
    (next: Partial<Store>) => {
      if (saveTimer.current) window.clearTimeout(saveTimer.current);
      saveTimer.current = window.setTimeout(async () => {
        try {
          const saved = await call<Store>('studio:emotes-save', {
            enabled,
            showTitle,
            speed,
            slots,
            ...next
          });
          setStore(saved);
        } catch (err) {
          notify('error', (err as Error).message);
        }
      }, 350);
    },
    [enabled, showTitle, speed, slots, notify]
  );

  useEffect(
    () => () => {
      if (saveTimer.current) window.clearTimeout(saveTimer.current);
    },
    []
  );

  const play = (id: EmoteId) => {
    setPlaying(id);
    setRun((n) => n + 1);
  };

  const setSlot = (index: number, id: EmoteId) => {
    const next = slots.map((value, i) => (i === index ? id : value));
    setSlots(next);
    persist({ slots: next });
  };

  const resetKeys = () => {
    setSlots(DEFAULT_SLOTS);
    persist({ slots: DEFAULT_SLOTS });
  };

  const addToKey = () => {
    setSlot(addKey, addEmote);
    setAdding(false);
    play(addEmote);
  };

  return (
    <div className="page emotes-page">
      <div className="page-head">
        <div>
          <h1>Emotes</h1>
          <p>Customize and manage your emotes.</p>
        </div>
      </div>

      <div className="emx-row">
        <section className="panel emx-preview">
          <div className="panel-head">
            <h3>Preview</h3>
            <span className="muted">Drag the figure to spin it</span>
          </div>
          <div className="emx-stage">
            <span className="emx-platform" aria-hidden="true" />
            <SkinFigure3D
              key={`${playing || 'idle'}-${run}`}
              skin={account?.localSkin || account?.skinUrl || BEDROCK_SKIN_SRC}
              cape={equippedCape(state.settings.cosmeticLoadout) || account?.localCape || ''}
              height={230}
              angle={-18}
              model={account?.localSkinModel}
              anim={playing}
              speed={speed}
              cosmetics={equippedLook(state.settings.cosmeticLoadout)}
            />
          </div>
          <div className="emx-copy">
            <strong>{playing ? `${labelOf(playing)}!` : 'Try an emote!'}</strong>
            <span>{playing ? descriptionOf(playing) : 'Click an emote to see it in action.'}</span>
            {playing && (
              <button className="ghost small" onClick={() => setPlaying(null)}>
                <Icon.Close size={12} /> Stop
              </button>
            )}
          </div>
        </section>

        <section className="panel emx-list">
          <div className="panel-head">
            <h3>Emotes</h3>
            <button className="primary small" onClick={() => setAdding(true)}>
              + Add Emote
            </button>
          </div>
          <div className="emx-grid">
            {EMOTES.map((emote) => (
              <button
                key={emote.id}
                className={`emx-tile ${playing === emote.id ? 'on' : ''}`}
                onClick={() => play(emote.id)}
                aria-pressed={playing === emote.id}
                title={emote.description}
              >
                <span aria-hidden="true">{emote.icon}</span>
                <strong>{emote.label}</strong>
              </button>
            ))}
          </div>
        </section>
      </div>

      <div className="emx-row">
        <section className="panel">
          <div className="panel-head">
            <h3>Keybinds</h3>
            <button className="ghost small" onClick={resetKeys}>
              Reset
            </button>
          </div>
          <p className="muted">Set custom keybinds for your emotes.</p>
          <div className="emx-keys">
            {slots.map((id, index) => (
              <label className="emx-key" key={index}>
                <b>{index + 1}</b>
                <select
                  value={id}
                  onChange={(e) => setSlot(index, e.target.value as EmoteId)}
                  aria-label={`Key ${index + 1}`}
                >
                  {EMOTES.map((emote) => (
                    <option key={emote.id} value={emote.id}>
                      {emote.label}
                    </option>
                  ))}
                </select>
              </label>
            ))}
          </div>
        </section>

        <section className="panel">
          <div className="panel-head">
            <h3>Emote Settings</h3>
          </div>
          <p className="muted">Additional settings for emotes.</p>

          <label className="toggle">
            <input
              type="checkbox"
              checked={enabled}
              onChange={(e) => {
                setEnabled(e.target.checked);
                persist({ enabled: e.target.checked });
              }}
            />
            <div>
              <strong>Enable Emotes</strong>
              <span>Allow using emotes in-game.</span>
            </div>
          </label>

          <label className="toggle">
            <input
              type="checkbox"
              checked={showTitle}
              onChange={(e) => {
                setShowTitle(e.target.checked);
                persist({ showTitle: e.target.checked });
              }}
            />
            <div>
              <strong>Show Emote Title</strong>
              <span>Display the emote name while using it.</span>
            </div>
          </label>

          <div className="emx-speed">
            <div className="emx-speed-copy">
              <strong>Emote Playback Speed</strong>
              <span>Control the animation speed.</span>
            </div>
            <div className="emx-speed-row">
              <input
                type="range"
                min={0.5}
                max={2}
                step={0.1}
                value={speed}
                onChange={(e) => setSpeed(Number(e.target.value))}
                onPointerUp={() => persist({ speed })}
                onKeyUp={() => persist({ speed })}
                aria-label="Emote playback speed"
              />
              <b>{speed.toFixed(1)}x</b>
            </div>
          </div>

          <p className="muted small">
            The wheel is drawn by the client mod. This page saves the same settings the mod reads.
          </p>
        </section>
      </div>

      {adding && (
        <div className="emx-modal" role="dialog" aria-modal="true" aria-label="Add emote to a key">
          <div className="emx-modal-card">
            <h3>Add emote to a key</h3>
            <p className="muted">Pick an emote and the key that plays it.</p>
            <label className="field">
              <span className="field-label">Emote</span>
              <select value={addEmote} onChange={(e) => setAddEmote(e.target.value as EmoteId)}>
                {EMOTES.map((emote) => (
                  <option key={emote.id} value={emote.id}>
                    {emote.label}
                  </option>
                ))}
              </select>
            </label>
            <label className="field">
              <span className="field-label">Key</span>
              <select value={addKey} onChange={(e) => setAddKey(Number(e.target.value))}>
                {slots.map((id, index) => (
                  <option key={index} value={index}>
                    {index + 1} — {labelOf(id)}
                  </option>
                ))}
              </select>
            </label>
            <div className="emx-modal-actions">
              <button className="ghost" onClick={() => setAdding(false)}>
                Cancel
              </button>
              <button className="primary" onClick={addToKey}>
                Add emote
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
