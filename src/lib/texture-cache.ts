import { useEffect, useState } from 'react';
import { call } from './api';

/**
 * Skin, cape and elytra pictures for the library.
 *
 * `state:get` carries the library list without the pictures, so those megabytes are not copied
 * on every refresh. A page that draws the library asks for the pictures once with
 * `skins:textures`; the answer is kept for the session. When the list of ids changes (an import
 * or a removal) the cache is read again, so a new tile never renders blank.
 */
export interface TextureMaps {
  skins: Record<string, string>;
  capes: Record<string, string>;
  elytras: Record<string, string>;
}

export const EMPTY_TEXTURES: TextureMaps = { skins: {}, capes: {}, elytras: {} };

let cache: TextureMaps | null = null;
let cacheSignature = '';
let pending: Promise<TextureMaps> | null = null;

function signatureOf(lists: { id: string }[][]): string {
  return lists.map((list) => list.map((entry) => entry.id).join(',')).join('|');
}

function load(signature: string): Promise<TextureMaps> {
  if (cache && cacheSignature === signature) return Promise.resolve(cache);
  if (pending && cacheSignature === signature) return pending;
  cache = null;
  cacheSignature = signature;
  pending = call<TextureMaps>('skins:textures')
    .then((maps) => {
      cache = maps || EMPTY_TEXTURES;
      return cache;
    })
    .catch(() => EMPTY_TEXTURES);
  return pending;
}

/** Drops the session copy, so the next page reads the library again after a change. */
export function invalidateLibraryTextures(): void {
  cache = null;
  cacheSignature = '';
  pending = null;
}

export function useLibraryTextures(...lists: { id: string }[][]): TextureMaps {
  const signature = signatureOf(lists);
  const [maps, setMaps] = useState<TextureMaps>(cache && cacheSignature === signature ? cache : EMPTY_TEXTURES);

  useEffect(() => {
    let alive = true;
    if (cache && cacheSignature === signature) {
      setMaps(cache);
      return () => {
        alive = false;
      };
    }
    load(signature).then((next) => {
      if (alive) setMaps(next);
    });
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [signature]);

  return maps;
}

/** A library entry with its picture filled in, falling back to whatever the entry carried. */
export function withPictures<T extends { id: string; dataUrl?: string }>(
  list: T[],
  map: Record<string, string>
): T[] {
  return list.map((entry) => (entry.dataUrl ? entry : { ...entry, dataUrl: map[entry.id] || '' }));
}
