import { useCallback, useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import { call } from '../lib/api';
import { useApp } from '../lib/app-context';
import { Icon, type IconName } from '../components/Icons';
import { SkinFigure3D, SkinHead } from '../components/SkinRender';
import { CapeSheet, CosmeticIcon3D } from '../components/CosmeticRender';
import { useLibraryTextures, withPictures } from '../lib/texture-cache';
import {
  BEDROCK_SKIN_SRC,
  EMPTY_LOADOUT,
  capeSheet,
  cosmeticById,
  cosmeticsFor,
  equippedLook,
  type CosmeticItem,
  type CosmeticLoadout,
  type CosmeticSlot
} from '../lib/cosmetics';

type TabId = 'skins' | 'capes' | 'elytras' | 'heads' | 'outfits';

const TABS: { id: TabId; label: string; icon: IconName }[] = [
  { id: 'skins', label: 'Skins', icon: 'Sparkles' },
  { id: 'capes', label: 'Capes', icon: 'Cape' },
  { id: 'elytras', label: 'Elytras', icon: 'Wing' },
  { id: 'heads', label: 'Heads', icon: 'User' },
  { id: 'outfits', label: 'Outfits', icon: 'Shirt' }
];

/** Item art inside a tile: every cosmetic is shown as a small 3D object. */
function TileArt({ item }: { item: CosmeticItem; skin: string }) {
  return (
    <span className="cx-tile-icon3d">
      <CosmeticIcon3D item={item} height={72} />
    </span>
  );
}

/** A titled shelf of tiles. Six fit; "See All" wraps the rest instead of scrolling. */
function Shelf({
  title,
  count,
  open,
  onSeeAll,
  children
}: {
  title: string;
  count: number;
  open: boolean;
  onSeeAll: () => void;
  children: ReactNode;
}) {
  return (
    <section className={`cx-row ${open ? 'open' : ''}`}>
      <div className="cx-row-head">
        <h2>{title}</h2>
        {count > 6 && (
          <button className="cx-seeall" onClick={onSeeAll}>
            See All
          </button>
        )}
      </div>
      <div className="cx-tiles">{children}</div>
    </section>
  );
}

/** One cosmetic slot as a shelf of tiles. */
function CosmeticShelf({
  title,
  slot,
  items,
  activeId,
  skin,
  busy,
  onPick,
  open,
  onSeeAll
}: {
  title: string;
  slot: CosmeticSlot;
  items: CosmeticItem[];
  activeId: string;
  skin: string;
  busy: string | null;
  onPick: (item: CosmeticItem) => void;
  open: boolean;
  onSeeAll: () => void;
}) {
  return (
    <Shelf title={title} count={items.length} open={open} onSeeAll={onSeeAll}>
      {items.map((item) => {
        const on = activeId === item.id;
        return (
          <button
            key={item.id}
            className={`cx-tile ${on ? 'on' : ''}`}
            onClick={() => onPick(item)}
            disabled={busy === item.id}
            aria-pressed={on}
            title={on ? `Remove ${item.name}` : `Apply ${item.name}`}
          >
            <span className="cx-tile-art">
              <TileArt item={item} skin={skin} />
            </span>
            <span className="cx-tile-name">{item.name}</span>
            {on && (
              <span className="cx-tile-check">
                <Icon.Check size={11} />
              </span>
            )}
          </button>
        );
      })}
      {items.length === 0 && <p className="muted small">Nothing here yet.</p>}
    </Shelf>
  );
}

export function CosmeticsView() {
  const { state, notify, refresh, setPage } = useApp();
  const [busy, setBusy] = useState<string | null>(null);
  const [tab, setTab] = useState<TabId>('heads');
  const [turn, setTurn] = useState(0);
  const [openRows, setOpenRows] = useState<Record<string, boolean>>({});
  const [preview, setPreview] = useState<{ id: string; name: string; src: string } | null>(null);
  const [importing, setImporting] = useState(false);

  const loadout: CosmeticLoadout = useMemo(
    () => ({ ...EMPTY_LOADOUT, ...(state.settings.cosmeticLoadout || {}) }),
    [state.settings.cosmeticLoadout]
  );
  const account = state.accounts.find((entry) => entry.id === state.activeAccountId) || null;
  const textures = useLibraryTextures(state.skins, state.capes, state.elytras);
  const librarySkins = withPictures(state.skins, textures.skins);
  const libraryElytras = withPictures(state.elytras, textures.elytras);

  const head = cosmeticById(loadout.head);
  const shirt = cosmeticById(loadout.shirt);
  const pants = cosmeticById(loadout.pants);
  const aura = cosmeticById(loadout.aura);
  const cape = cosmeticById(loadout.cape);

  // No worn skin used to leave the stage and the tiles empty (a blank 3D figure). Fall back to the
  // launcher's own default skin, so there is always something to look at and to equip.
  const skinSrc =
    head?.id === 'head-bedrock'
      ? BEDROCK_SKIN_SRC
      : account?.localSkin
        ? account.localSkin
        : account?.skinUrl || BEDROCK_SKIN_SRC;
  const stageSkin = preview?.src || skinSrc;
  const capeSrc = cape ? capeSheet(cape) : account?.localCape || null;
  const currentName = head?.name
    ? head.name
    : account?.name
      ? `${account.name}'s skin`
      : 'Default skin';
  const stageName = preview?.name || currentName;

  /** The worn skin first, then every skin saved in this profile. Tiles only change the preview. */
  const skinTiles = useMemo(
    () => [
      { id: 'worn', name: currentName, src: skinSrc },
      ...librarySkins.map((entry) => ({ id: entry.id, name: entry.name, src: entry.dataUrl }))
    ],
    [librarySkins, currentName, skinSrc]
  );

  const apply = useCallback(
    async (slot: CosmeticSlot, item: CosmeticItem) => {
      const next: CosmeticLoadout = { ...loadout, [slot]: loadout[slot] === item.id ? '' : item.id };
      setBusy(item.id);
      try {
        await call('settings:update', { cosmeticLoadout: next });
        await refresh();
        notify('success', next[slot] ? `${item.name} applied` : `${item.name} removed`);
      } catch (err) {
        notify('error', (err as Error).message);
      } finally {
        setBusy(null);
      }
    },
    [loadout, refresh, notify]
  );

  const importSkin = useCallback(async () => {
    setImporting(true);
    try {
      const file = await call<{ name: string; dataUrl: string } | null>('skins:import', 'skin');
      if (!file) return;
      const saved = await call<{ id: string; name: string; dataUrl: string }>('skins:save', {
        id: `skin-${Date.now()}`,
        name: file.name,
        kind: 'skin',
        dataUrl: file.dataUrl,
        source: 'Imported'
      });
      await refresh();
      setPreview({ id: saved.id, name: saved.name, src: saved.dataUrl });
      notify('success', `${saved.name} added to your skins`);
    } catch (err) {
      notify('error', (err as Error).message);
    } finally {
      setImporting(false);
    }
  }, [refresh, notify]);

  const toggleRow = (key: string) => setOpenRows((prev) => ({ ...prev, [key]: !prev[key] }));
  const rowProps = (key: string) => ({ open: !!openRows[key], onSeeAll: () => toggleRow(key) });

  return (
    <div className="page cosmetics cx-page">
      <div className="cx-head">
        <div className="cx-head-text">
          <h1>
            Cosmetics
            <span className="cx-head-icon" aria-hidden="true">
              <Icon.Sparkles size={17} />
            </span>
          </h1>
          <p>Customize your character with skins, capes, and elytras!</p>
        </div>
        <button className="primary cx-import" onClick={importSkin} disabled={importing}>
          <Icon.Plus size={15} /> {importing ? 'Importing…' : 'Import Skin / Cape'}
        </button>
      </div>

      <div className="cx-body">
        <div className="cx-left">
          <div className="cx-stage">
            <span className="cx-glow" aria-hidden="true" />
            {aura && (
              <span
                className="cx-aura"
                style={{ background: `radial-gradient(circle at 50% 46%, ${aura.colors[0]}, ${aura.colors[1]} 40%, transparent 70%)` }}
                aria-hidden="true"
              />
            )}
            <div className="cx-figure">
              <SkinFigure3D
                key={`${turn}-${stageSkin}`}
                skin={stageSkin}
                cape={capeSrc}
                height={280}
                angle={turn * 90}
                model={account?.localSkinModel}
                cosmetics={equippedLook(loadout)}
              />
            </div>
            <button className="cx-rotate" onClick={() => setTurn((value) => value + 1)}>
              <Icon.Refresh size={15} /> Rotate
            </button>
          </div>

          <div className="cx-current">
            <span className="cx-current-face">
              <SkinHead src={stageSkin} size={40} />
            </span>
            <div className="cx-current-text">
              <strong>{stageName}</strong>
              {preview ? (
                <span className="cx-equipped preview">
                  <i className="cx-dot" /> Preview
                </span>
              ) : (
                <span className="cx-equipped">
                  <i className="cx-dot" /> Equipped
                </span>
              )}
            </div>
          </div>
        </div>

        <div className="cx-right">
          <div className="cx-tabs" role="tablist" aria-label="Cosmetics sections">
            {TABS.map((entry) => {
              const TabIcon = Icon[entry.icon];
              return (
                <button
                  key={entry.id}
                  role="tab"
                  aria-selected={tab === entry.id}
                  className={`cx-tab ${tab === entry.id ? 'on' : ''}`}
                  onClick={() => setTab(entry.id)}
                >
                  <TabIcon size={15} /> {entry.label}
                </button>
              );
            })}
          </div>

          <div className="cx-rows">
            {tab === 'skins' && (
              <>
                <Shelf title="Your Skins" count={skinTiles.length} {...rowProps('skins')}>
                  {skinTiles.map((entry) => {
                    const worn = entry.id === 'worn';
                    const on = preview ? preview.id === entry.id : worn;
                    return (
                      <button
                        key={entry.id}
                        className={`cx-tile ${on ? 'on' : ''}`}
                        onClick={() =>
                          worn
                            ? setPreview(null)
                            : setPreview({ id: entry.id, name: entry.name, src: entry.src })
                        }
                        aria-pressed={on}
                        title={worn ? 'Your worn skin' : `Preview ${entry.name}`}
                      >
                        <span className="cx-tile-art body">
                          <SkinFigure3D skin={entry.src} height={72} interactive={false} />
                        </span>
                        <span className="cx-tile-name">{entry.name}</span>
                        {on && (
                          <span className="cx-tile-check">
                            {worn ? <Icon.Check size={11} /> : <Icon.Eye size={11} />}
                          </span>
                        )}
                      </button>
                    );
                  })}
                </Shelf>

                <CosmeticShelf
                  title="Capes"
                  slot="cape"
                  items={cosmeticsFor('cape')}
                  activeId={loadout.cape}
                  skin={skinSrc}
                  busy={busy}
                  onPick={(item) => apply('cape', item)}
                  {...rowProps('skins-cape')}
                />
              </>
            )}

            {tab === 'capes' && (
              <CosmeticShelf
                title="Capes"
                slot="cape"
                items={cosmeticsFor('cape')}
                activeId={loadout.cape}
                skin={skinSrc}
                busy={busy}
                onPick={(item) => apply('cape', item)}
                {...rowProps('capes')}
              />
            )}

            {tab === 'elytras' && (
              <Shelf title="Elytra Designs" count={libraryElytras.length} {...rowProps('elytras')}>
                {libraryElytras.length === 0 ? (
                  <p className="muted small">No elytra designs yet. Add one on the Elytras page.</p>
                ) : (
                  libraryElytras.map((entry) => (
                    <button
                      key={entry.id}
                      className="cx-tile"
                      onClick={() => setPage('elytras')}
                      title={`Open ${entry.name} on the Elytras page`}
                    >
                      <span className="cx-tile-art">
                        <span className="cx-tile-cape">
                          <CapeSheet src={entry.dataUrl} height={72} />
                        </span>
                      </span>
                      <span className="cx-tile-name">{entry.name}</span>
                    </button>
                  ))
                )}
              </Shelf>
            )}

            {tab === 'heads' && (
              <CosmeticShelf
                title="Heads"
                slot="head"
                items={cosmeticsFor('head')}
                activeId={loadout.head}
                skin={skinSrc}
                busy={busy}
                onPick={(item) => apply('head', item)}
                {...rowProps('heads')}
              />
            )}

            {tab === 'outfits' && (
              <>
                <CosmeticShelf
                  title="Shirts"
                  slot="shirt"
                  items={cosmeticsFor('shirt')}
                  activeId={loadout.shirt}
                  skin={skinSrc}
                  busy={busy}
                  onPick={(item) => apply('shirt', item)}
                  {...rowProps('shirts')}
                />
                <CosmeticShelf
                  title="Pants"
                  slot="pants"
                  items={cosmeticsFor('pants')}
                  activeId={loadout.pants}
                  skin={skinSrc}
                  busy={busy}
                  onPick={(item) => apply('pants', item)}
                  {...rowProps('pants')}
                />
                <CosmeticShelf
                  title="Auras"
                  slot="aura"
                  items={cosmeticsFor('aura')}
                  activeId={loadout.aura}
                  skin={skinSrc}
                  busy={busy}
                  onPick={(item) => apply('aura', item)}
                  {...rowProps('auras')}
                />
              </>
            )}
          </div>
        </div>
      </div>

      <div className="cx-footer">
        <button className="primary cx-done" onClick={() => setPage('home')}>
          <Icon.Check size={17} /> Done
        </button>
        <div className="cx-note">
          <span className="cx-note-icon" aria-hidden="true">
            <Icon.Sparkles size={16} />
          </span>
          <p>
            Cosmetics apply in this launcher and the client mod. Unmodded Minecraft does not receive them over the
            network. Skin tiles only change this preview; wear a skin on the Skins page.
          </p>
        </div>
      </div>

      <p className="muted small cx-legal">
        {shirt ? `${shirt.name} shirt` : 'No shirt'} · {pants ? `${pants.name} pants` : 'No pants'} ·{' '}
        {aura ? `${aura.name} aura` : 'No aura'}. Skins and capes are original art drawn by this launcher.
      </p>
    </div>
  );
}
