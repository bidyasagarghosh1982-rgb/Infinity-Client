import { useEffect, useState } from 'react';
import { ensureElytraSheet } from './elytra';

/** React helper: the 64x32 wing sheet for any elytra image, falling back to the source. */
export function useElytraSheet(src?: string | null): string | null {
  const [sheet, setSheet] = useState<string | null>(src ?? null);

  useEffect(() => {
    if (!src) {
      setSheet(null);
      return;
    }
    let alive = true;
    // ensureElytraSheet keeps its own bounded cache, so a second copy here only held memory.
    setSheet(src);
    ensureElytraSheet(src).then((next) => {
      if (alive) setSheet(next);
    });
    return () => {
      alive = false;
    };
  }, [src]);

  return sheet;
}
